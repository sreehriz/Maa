"""Document ingestion, deterministic chunking & clinical review workflow (Stage 3.3)."""

from __future__ import annotations

from agent.app.knowledge.embeddings import EmbeddingProvider, LocalHashedTfidfEmbeddingProvider
from agent.app.knowledge.knowledge_models import (
    ApprovedKnowledgeDocument,
    KnowledgeChunk,
    ReviewStatus,
)


class KnowledgeGovernanceError(ValueError):
    """Raised when clinical governance approval rules are violated."""


def chunk_text_words(
    text: str,
    *,
    max_words: int = 80,
    overlap_words: int = 16,
) -> list[str]:
    """Split text cleanly into overlapping word windows preserving readability."""
    words = text.split()
    if not words:
        return []
    if len(words) <= max_words:
        return [" ".join(words)]

    chunks: list[str] = []
    step = max(1, max_words - overlap_words)
    start = 0
    while start < len(words):
        window = words[start : start + max_words]
        chunks.append(" ".join(window))
        if start + max_words >= len(words):
            break
        start += step
    return chunks


class KnowledgeIngestionPipeline:
    """Ingests metadata-tracked sources, creates chunks & enforces clinician review gates."""

    def __init__(self, *, embedding_provider: EmbeddingProvider | None = None) -> None:
        self.embedding_provider = embedding_provider or LocalHashedTfidfEmbeddingProvider()

    @staticmethod
    def transition_review_status(
        doc: ApprovedKnowledgeDocument,
        *,
        new_status: ReviewStatus,
        clinician_reviewer: str | None = None,
    ) -> ApprovedKnowledgeDocument:
        """Advance clinical review status safely; approving clinical content requires clinician attestation."""
        if new_status == "approved" and doc.document_kind != "app_documentation":
            if not clinician_reviewer or not clinician_reviewer.strip():
                raise KnowledgeGovernanceError(
                    "Clinical/educational materials cannot be marked 'approved' without an explicit "
                    "qualified healthcare reviewer identifier."
                )
        updated = doc.model_copy(
            update={
                "review_status": new_status,
                "is_placeholder_pending_clinical_approval": (new_status != "approved"),
                "reviewed_by_clinician": (
                    clinician_reviewer.strip() if clinician_reviewer else doc.reviewed_by_clinician
                ),
            }
        )
        return updated

    def build_chunks(self, doc: ApprovedKnowledgeDocument) -> list[KnowledgeChunk]:
        """Chunk document text and compute local vectors deterministically."""
        windows = chunk_text_words(doc.content)
        chunks: list[KnowledgeChunk] = []
        for idx, segment in enumerate(windows):
            combined_for_embed = f"{doc.title} {' '.join(doc.keywords)} {segment}"
            vec = self.embedding_provider.embed_text(combined_for_embed)
            chunks.append(
                KnowledgeChunk(
                    chunk_id=f"{doc.source_id}::chunk_{idx}",
                    source_id=doc.source_id,
                    chunk_index=idx,
                    title=doc.title,
                    category=doc.category,
                    approved_by=doc.approved_by,
                    publishing_organisation=doc.publishing_organisation,
                    version=doc.version,
                    section_or_page=doc.section_or_page,
                    source_url=doc.source_url,
                    language=doc.language,
                    review_status=doc.review_status,
                    document_kind=doc.document_kind,
                    text=segment,
                    keywords=list(doc.keywords),
                    embedding=vec,
                )
            )
        return chunks
