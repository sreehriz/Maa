"""Hybrid keyword + local vector RAG retrieval with strict clinical governance."""

from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path

from agent.app.knowledge.embeddings import (
    EmbeddingProvider,
    LocalHashedTfidfEmbeddingProvider,
    cosine_similarity,
)
from agent.app.knowledge.ingestion import KnowledgeIngestionPipeline
from agent.app.knowledge.knowledge_models import (
    ApprovedKnowledgeDocument,
    KnowledgeChunk,
    KnowledgeSearchResult,
)

_DEFAULT_APP_GUIDE_PATH = (
    Path(__file__).resolve().parent / "sources" / "approved_app_guide.json"
)
_DEFAULT_PENDING_CATALOG_PATH = (
    Path(__file__).resolve().parent / "sources" / "who_mohfw_pending_catalog.json"
)

_WORD_RE = re.compile(r"[A-Za-z0-9\u0900-\u097F\u0C80-\u0CFF\u0D00-\u0D7F]{3,}")
_STOPWORDS: frozenset[str] = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "about",
        "tell",
        "what",
        "when",
        "where",
        "which",
        "how",
        "can",
        "could",
        "would",
        "should",
        "you",
        "your",
        "are",
        "was",
        "were",
        "this",
        "that",
        "from",
        "into",
        "have",
        "has",
        "does",
        "did",
        "know",
        "need",
        "explain",
        "please",
    }
)


class KnowledgeRetriever(ABC):
    """Abstract interface for retrieving strictly approved knowledge sources."""

    @abstractmethod
    def retrieve(
        self,
        query: str,
        *,
        language_code: str = "en",
        category: str | None = None,
    ) -> KnowledgeSearchResult:
        """Retrieve relevant approved content or honestly report unavailability."""


class ApprovedKnowledgeRepository(KnowledgeRetriever):
    """Hybrid keyword + local vector RAG over governance-approved MOTHER documents."""

    def __init__(
        self,
        *,
        documents: list[ApprovedKnowledgeDocument] | None = None,
        embedding_provider: EmbeddingProvider | None = None,
    ) -> None:
        self._embedder = embedding_provider or LocalHashedTfidfEmbeddingProvider()
        self._pipeline = KnowledgeIngestionPipeline(embedding_provider=self._embedder)
        self._documents: list[ApprovedKnowledgeDocument] = []
        self._chunks: list[KnowledgeChunk] = []

        if documents is not None:
            for item in documents:
                self.add_document(item)
        else:
            for source_path, default_kind in (
                (_DEFAULT_APP_GUIDE_PATH, "app_documentation"),
                (_DEFAULT_PENDING_CATALOG_PATH, "clinical_protocol"),
            ):
                if source_path.exists():
                    with source_path.open("r", encoding="utf-8") as handle:
                        raw_docs = json.load(handle)
                    for item in raw_docs:
                        if "document_kind" not in item:
                            item["document_kind"] = default_kind
                        self.add_document(ApprovedKnowledgeDocument.model_validate(item))

    def add_document(self, doc: ApprovedKnowledgeDocument) -> None:
        """Register and index a provenance-tracked document into hybrid chunks."""
        self._documents = [d for d in self._documents if d.source_id != doc.source_id]
        self._documents.append(doc)
        self._chunks = [c for c in self._chunks if c.source_id != doc.source_id]
        self._chunks.extend(self._pipeline.build_chunks(doc))

    def get_document(self, source_id: str) -> ApprovedKnowledgeDocument | None:
        """Return one governance-tracked document by source_id if present."""
        for doc in self._documents:
            if doc.source_id == source_id:
                return doc
        return None

    def add_approved_document(self, doc: ApprovedKnowledgeDocument) -> None:
        """Backward-compatible Stage 1 method registering an approved document."""
        if doc.review_status != "approved" or doc.is_placeholder_pending_clinical_approval:
            self.add_document(doc)
            return
        self.add_document(doc)

    def list_documents(self, *, review_status: str | None = None) -> list[ApprovedKnowledgeDocument]:
        """Inspect tracked sources filtered optionally by governance status."""
        if review_status is None:
            return list(self._documents)
        return [d for d in self._documents if d.review_status == review_status]

    def retrieve(
        self,
        query: str,
        *,
        language_code: str = "en",
        category: str | None = None,
        as_of_date: str | None = None,
    ) -> KnowledgeSearchResult:
        raw_tokens = set(_WORD_RE.findall(query.lower()))
        tokens = {tok for tok in raw_tokens if tok not in _STOPWORDS} or raw_tokens
        if not tokens:
            return KnowledgeSearchResult(
                found=False,
                documents=[],
                chunks=[],
                unavailable_notice=(
                    "Please share a clearer question so I can look up approved MOTHER guidance."
                ),
            )

        today_iso = as_of_date or datetime.now(timezone.utc).date().isoformat()
        query_vec = self._embedder.embed_text(query)
        doc_by_id = {d.source_id: d for d in self._documents}
        superseded_ids = {
            d.supersedes_source_id
            for d in self._documents
            if d.review_status == "approved"
            and not d.is_placeholder_pending_clinical_approval
            and d.supersedes_source_id
        }
        pending_matches = 0
        expired_matches = 0
        scored_chunks: list[tuple[float, KnowledgeChunk]] = []

        for chunk in self._chunks:
            parent = doc_by_id.get(chunk.source_id)
            if parent is None:
                continue
            if chunk.source_id in superseded_ids or parent.review_status in (
                "deprecated",
                "rejected",
                "withdrawn",
            ):
                continue
            if category and chunk.category != category:
                continue

            haystack = f"{chunk.title} {' '.join(chunk.keywords)} {chunk.text}".lower()
            haystack_words = set(_WORD_RE.findall(haystack))
            matched_exact = [
                tok for tok in tokens if tok in haystack_words or tok in {kw.lower() for kw in chunk.keywords}
            ]
            exact_hits = len(matched_exact)
            substring_hits = sum(1 for tok in tokens if tok in haystack)

            # Prevent generic single-word overlap (e.g. "care") from dragging app glossary into clinical queries
            if (
                parent.document_kind == "app_documentation"
                and exact_hits <= 1
                and matched_exact == ["care"]
            ):
                continue
            if parent.document_kind == "app_documentation":
                kw_words = {str(kw).strip().lower() for kw in chunk.keywords}
                if not any(tok in kw_words for tok in tokens):
                    continue

            missing_clinician_attestation = (
                parent.document_kind == "clinical_protocol"
                and not (parent.reviewed_by_clinician or "").strip()
            )
            if (
                parent.review_status != "approved"
                or parent.is_placeholder_pending_clinical_approval
                or missing_clinician_attestation
            ):
                if exact_hits > 0:
                    pending_matches += 1
                continue

            if parent.review_due_date and parent.review_due_date < today_iso:
                if exact_hits > 0:
                    expired_matches += 1
                continue

            if exact_hits == 0 and substring_hits == 0:
                continue

            kw_score = min(1.0, (exact_hits * 1.0 + substring_hits * 0.35) / max(1, len(tokens)))
            vec_score = cosine_similarity(query_vec, chunk.embedding)
            lang_bonus = 0.08 if chunk.language == language_code else 0.0
            hybrid_score = (0.65 * kw_score) + (0.35 * vec_score) + lang_bonus
            if exact_hits == 0 and hybrid_score < 0.35:
                continue
            scored_chunks.append((hybrid_score, chunk))

        scored_chunks.sort(key=lambda pair: pair[0], reverse=True)
        top_chunks = [chunk for _, chunk in scored_chunks[:3]]

        seen_sources: set[str] = set()
        top_docs: list[ApprovedKnowledgeDocument] = []
        for chunk in top_chunks:
            if chunk.source_id in seen_sources:
                continue
            seen_sources.add(chunk.source_id)
            parent = doc_by_id.get(chunk.source_id)
            if parent is not None:
                top_docs.append(parent)

        if not top_docs:
            if expired_matches > 0 and pending_matches == 0:
                notice = (
                    "Matching guidance has passed its clinical review due date and is paused "
                    "for re-verification. Please consult your ASHA worker, ANM, or PHC clinician."
                )
            elif pending_matches > 0:
                notice = (
                    "Matching maternal clinical guidelines are cataloged in pending_review status awaiting "
                    "qualified clinician approval before they can be used as clinical guidance. Please consult "
                    "your ASHA worker, ANM, or Primary Health Centre clinician."
                )
            else:
                notice = (
                    "Reliable approved information for this question is not loaded in MOTHER's verified "
                    "knowledge base yet. Please consult your ASHA worker, ANM, or PHC clinician rather than "
                    "relying on unverified advice."
                )
            return KnowledgeSearchResult(
                found=False,
                documents=[],
                chunks=[],
                unavailable_notice=notice,
                pending_review_count=pending_matches,
                expired_count=expired_matches,
            )

        return KnowledgeSearchResult(
            found=True,
            documents=top_docs,
            chunks=top_chunks,
            pending_review_count=pending_matches,
            expired_count=expired_matches,
        )
