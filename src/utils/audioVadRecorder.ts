/**
 * Browser Web Audio Voice Activity Detection (VAD) & Ambient Noise Floor Guard (Stage 4).
 *
 * Measures normalized RMS microphone volume cleanly, surfaces live waveform level updates,
 * prevents premature recording cutoff on long pauses/sentences, and signals natural end-of-speech
 * ~1.5s after the user finishes speaking.
 */

export interface AudioVadOptions {
  minRecordingMsBeforeAutoStop?: number;
  silenceHangoverMs?: number;
  onLevel?: (level: number, isSpeechActive: boolean) => void;
  onEndOfSpeech?: () => void;
}

export interface AudioVadHandle {
  stop: () => void;
}

/** Computes normalized [0..1] RMS amplitude from 8-bit unsigned PCM time-domain samples (center=128). */
export function computeAudioFrameRms(timeDomainSamples: ArrayLike<number>): number {
  const len = timeDomainSamples.length;
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const centered = (timeDomainSamples[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / len);
  return Math.min(1, Math.max(0, rms));
}

export interface VadDecisionState {
  speechDetected: boolean;
  noiseFloor: number;
  lastSpeechAtMs: number;
}

/** Pure state transition helper for unit-testing speech onset and pause termination cleanly. */
export function evaluateVadFrame(
  prev: VadDecisionState,
  rmsLevel: number,
  nowMs: number,
  startedAtMs: number,
  options?: { minRecordingMsBeforeAutoStop?: number; silenceHangoverMs?: number }
): { nextState: VadDecisionState; isSpeechActive: boolean; shouldAutoStop: boolean } {
  const minRecordMs = options?.minRecordingMsBeforeAutoStop ?? 1000;
  const hangoverMs = options?.silenceHangoverMs ?? 1500;

  const threshold = Math.max(0.032, prev.noiseFloor * 1.85);
  const isSpeechActive = rmsLevel >= threshold;

  let nextFloor = prev.noiseFloor;
  if (!isSpeechActive) {
    nextFloor = prev.noiseFloor * 0.9 + rmsLevel * 0.1;
  }

  const nextSpeechDetected = prev.speechDetected || isSpeechActive;
  const nextLastSpeechAt = isSpeechActive ? nowMs : prev.lastSpeechAtMs;

  const elapsedMs = nowMs - startedAtMs;
  const silentSinceSpeechMs = nowMs - nextLastSpeechAt;
  const shouldAutoStop =
    nextSpeechDetected &&
    elapsedMs >= minRecordMs &&
    nextLastSpeechAt > 0 &&
    silentSinceSpeechMs >= hangoverMs;

  return {
    nextState: {
      speechDetected: nextSpeechDetected,
      noiseFloor: Math.min(0.15, Math.max(0.008, nextFloor)),
      lastSpeechAtMs: nextLastSpeechAt,
    },
    isSpeechActive,
    shouldAutoStop,
  };
}

export function startAudioVadMonitor(
  stream: MediaStream,
  options: AudioVadOptions = {}
): AudioVadHandle {
  const AudioCtx =
    typeof window !== 'undefined'
      ? (window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext)
      : undefined;

  if (!AudioCtx) {
    return { stop: () => {} };
  }

  let closed = false;
  let timerId: ReturnType<typeof setInterval> | null = null;
  let ctx: AudioContext | null = null;

  try {
    ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const samples = new Uint8Array(analyser.frequencyBinCount);
    const startedAtMs = Date.now();
    let vadState: VadDecisionState = {
      speechDetected: false,
      noiseFloor: 0.015,
      lastSpeechAtMs: 0,
    };

    timerId = setInterval(() => {
      if (closed) return;
      analyser.getByteTimeDomainData(samples);
      const rms = computeAudioFrameRms(samples);
      const res = evaluateVadFrame(vadState, rms, Date.now(), startedAtMs, options);
      vadState = res.nextState;
      options.onLevel?.(rms, res.isSpeechActive);
      if (res.shouldAutoStop) {
        closed = true;
        if (timerId !== null) clearInterval(timerId);
        options.onEndOfSpeech?.();
      }
    }, 100);
  } catch {
    return { stop: () => {} };
  }

  return {
    stop: () => {
      if (closed) return;
      closed = true;
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
