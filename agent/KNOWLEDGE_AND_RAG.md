# MOTHER Knowledge System & Hybrid RAG Architecture (`Stage 3.3`)

## 1. Architecture Overview

Module root: `agent/app/knowledge/`

- `knowledge_models.py` — Typed `ApprovedKnowledgeDocument`, `KnowledgeChunk`, `KnowledgeSearchResult`, 16-category taxonomy, and clinical review status metadata (`imported`, `pending_review`, `approved`, `deprecated`).
- `embeddings.py` — `EmbeddingProvider` interface and offline-compatible `LocalHashedTfidfEmbeddingProvider` (`cosine_similarity`).
- `ingestion.py` — `KnowledgeIngestionPipeline` for deterministic overlapping word chunking (`chunk_text_words`), embedding computation, and clinician-signoff validation (`KnowledgeGovernanceError` prevents marking clinical/educational material `approved` without an explicit qualified healthcare reviewer).
- `retrieval.py` — `ApprovedKnowledgeRepository` hybrid retriever combining BM25-style keyword overlap + local vector cosine similarity (`hybrid_score = 0.65 * kw_score + 0.35 * vec_score`).
- `sources/approved_app_guide.json` — Approved `app_documentation` entries (MOTHER feature guide, ANC glossary, EDD glossary).
- `sources/who_mohfw_pending_catalog.json` — Official WHO & MoHFW / NHM guideline metadata entries strictly marked `review_status: "pending_review"` awaiting verified clinician extraction/approval.

## 2. Provenance & Governance Guarantees

Every imported document preserves `title`, `publishing_organisation`, `publication_date`, `version`, `source_url`, `retrieval_date`, `section_or_page`, `review_status`, `document_kind`, and optional `reviewed_by_clinician`.

- Unapproved documents (`imported`, `pending_review`, `deprecated`) are **never** served as approved medical advice.
- When matching documents exist in `pending_review`, the assistant reports that status honestly and advises consulting an ASHA worker, ANM, or PHC clinician.
- Retrieved chunks are always wrapped via `InputSafetyFilter.wrap_untrusted_knowledge(...)`, checked through `MedicalBoundaryGuard`, and overridden immediately by `DangerSignRouter` if emergency signs appear.
