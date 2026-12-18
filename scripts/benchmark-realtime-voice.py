"""Live latency benchmark for MOTHER streaming LLM + Edge Neural TTS + Gemini STT."""

from __future__ import annotations

import json
import os
import statistics
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from agent.app.core.intent_models import AssistantTurnResponse
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.data.dev_seed import build_dev_synthetic_clinic_store
from agent.app.providers.llm.runtime_validator import load_server_env_with_dotenv
from agent.app.providers.speech_to_text.openai_compatible_stt import create_stt_provider_from_env
from agent.app.providers.text_to_speech.edge_neural_tts import EdgeNeuralTTSProvider
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


def _load_env_file() -> None:
    env_path = ROOT_DIR / "agent" / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        clean = line.strip()
        if not clean or clean.startswith("#") or "=" not in clean:
            continue
        k, v = clean.split("=", 1)
        if k.strip() and k.strip() not in os.environ:
            os.environ[k.strip()] = v.strip().strip('"').strip("'")


def main() -> None:
    _load_env_file()
    env = load_server_env_with_dotenv()
    store = build_dev_synthetic_clinic_store()
    orch = AgentOrchestrator(data_store=store)
    tts = EdgeNeuralTTSProvider()
    stt = create_stt_provider_from_env(env)

    mother = TrustedActorIdentity(
        portal="MOTHER",
        actor=AccessActorContext(role="MOTHER", actor_id="P001"),
    )
    asha = TrustedActorIdentity(
        portal="ASHA_PORTAL",
        actor=AccessActorContext(
            role="ASHA_WORKER",
            actor_id="ASHA001",
            assigned_patient_ids=tuple(f"P{i:03d}" for i in range(1, 11)),
        ),
    )

    prompts = [
        ("mother_en_education", "bench-mother-en", mother, "en", "What should I eat during my second trimester?"),
        ("mother_ml_greeting", "bench-mother-ml", mother, "ml", "ഗർഭകാലത്ത് ഇരുമ്പ് ഗുളിക എന്തിനാണ്?"),
        ("asha_cohort_ml", "bench-asha-cohort", asha, "en", "Are any mothers at risk today?"),
        ("asha_followup_second", "bench-asha-cohort", asha, "en", "Tell me more about the second patient"),
        ("asha_kn_tasks", "bench-asha-kn", asha, "kn", "ನನ್ನ ತಾಯಂದಿರ ಪಟ್ಟಿಯನ್ನು ತೋರಿಸಿ"),
    ]

    stream_results = []
    for label, conv_id, actor, lang, prompt in prompts:
        t0 = time.perf_counter()
        ttft_ms = None
        first_phrase_ms = None
        ttfa_ms = None
        final_turn: AssistantTurnResponse | None = None
        accum = ""
        for ev in orch.handle_turn_stream(
            identity=actor,
            conversation_id=conv_id,
            user_message=prompt,
            preferred_language=lang,
        ):
            ev_type = ev.get("event")
            if ev_type == "text_delta":
                delta_text = str(ev.get("delta") or "")
                if ttft_ms is None and delta_text.strip():
                    ttft_ms = round((time.perf_counter() - t0) * 1000, 1)
                accum += delta_text
                if first_phrase_ms is None and (any(c in accum for c in ".!?।") or len(accum) >= 90):
                    first_phrase_ms = round((time.perf_counter() - t0) * 1000, 1)
                    # Measure immediate incremental TTS synthesis on the first sentence
                    t_tts = time.perf_counter()
                    syn = tts.synthesize(accum[:220], language_code=lang)
                    tts_first_chunk_ms = round((time.perf_counter() - t_tts) * 1000, 1)
                    if syn.audio_bytes:
                        ttfa_ms = round((time.perf_counter() - t0) * 1000, 1)
                    else:
                        tts_first_chunk_ms = -1.0
            elif ev_type == "final":
                final_turn = AssistantTurnResponse.model_validate(ev.get("response"))
        total_ms = round((time.perf_counter() - t0) * 1000, 1)

        if first_phrase_ms is None and final_turn is not None:
            first_phrase_ms = total_ms
            t_tts = time.perf_counter()
            syn = tts.synthesize((final_turn.speech_text or final_turn.reply_text)[:220], language_code=lang)
            tts_first_chunk_ms = round((time.perf_counter() - t_tts) * 1000, 1) if syn.audio_bytes else -1.0
            ttfa_ms = round((time.perf_counter() - t0) * 1000, 1) if syn.audio_bytes else None
        elif first_phrase_ms is None:
            tts_first_chunk_ms = -1.0

        stream_results.append(
            {
                "label": label,
                "lang": lang,
                "status": final_turn.status if final_turn else "unknown",
                "tools": [a.tool_name for a in (final_turn.actions if final_turn else [])],
                "ttft_ms": ttft_ms,
                "first_phrase_ms": first_phrase_ms,
                "tts_chunk_ms": locals().get("tts_first_chunk_ms"),
                "ttfa_ms": ttfa_ms,
                "total_turn_ms": total_ms,
                "reply_chars": len(final_turn.reply_text) if final_turn else 0,
            }
        )

    # Measure direct Edge TTS latency & Gemini STT roundtrip latency for ml & kn
    stt_latencies = []
    for lang, phrase in (
        ("ml", "അടുത്ത പരിശോധന എപ്പോഴാണ്?"),
        ("kn", "ಮುಂದಿನ ತಪಾಸಣೆ ಯಾವಾಗ?"),
    ):
        t_syn0 = time.perf_counter()
        syn = tts.synthesize(phrase, language_code=lang)
        syn_ms = round((time.perf_counter() - t_syn0) * 1000, 1)
        stt_ms = None
        transcript = None
        confidence = None
        if syn.audio_bytes:
            t_stt0 = time.perf_counter()
            tr = stt.transcribe(syn.audio_bytes, mime_type="audio/mpeg", language_hint="auto")
            stt_ms = round((time.perf_counter() - t_stt0) * 1000, 1)
            transcript = tr.text
            confidence = tr.confidence
        stt_latencies.append(
            {
                "lang": lang,
                "tts_ms": syn_ms,
                "stt_ms": stt_ms,
                "confidence": confidence,
                "transcript": transcript,
            }
        )

    summary = {
        "ttft_median_ms": statistics.median([r["ttft_ms"] for r in stream_results if r["ttft_ms"] is not None]),
        "ttfa_median_ms": statistics.median([r["ttfa_ms"] for r in stream_results if r["ttfa_ms"] is not None]),
        "total_turn_median_ms": statistics.median([r["total_turn_ms"] for r in stream_results]),
        "stream_results": stream_results,
        "tts_stt_roundtrip": stt_latencies,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
