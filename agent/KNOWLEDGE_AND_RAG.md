# MOTHER Knowledge System & Hybrid RAG Architecture (`Stage 3.3`)

## 1. Architecture Overview

Module root: `agent/app/knowledge/`

- `knowledge_models.py` — Typed `ApprovedKnowledgeDocument`, `KnowledgeChunk`, `KnowledgeSearchResult`, 16-category taxonomy, and clinical review status metadata (`imported`, `pending_review`, `approved`, `deprecated`).
- `embeddings.py` — `EmbeddingProvider` interface and offline-compatible `LocalHashedTfidfEmbeddingProvider` (`cosine_similarity`).
- `ingestion.py` — `KnowledgeIngestionPipeline` for deterministic overlapping word chunking (`chunk_text_words`), embedding computation, and clinician-signoff validation (`KnowledgeGovernanceError` prevents marking clinical/educational material `approved` without an explicit qualified healthcare reviewer).
- `retrieval.py` — `ApprovedKnowledgeRepository` hybrid retriever combining BM25-style keyword overlap + local vector cosine similarity (`hybrid_score = 0.65 * kw_score + 0.35 * vec_score`).
- `sources/approved_app_guide.json` — Approved `app_documentation` entries (MOTHER feature guide, ANC glossary, EDD glossary).
- `sources/who_mohfw_pending_catalog.json` — Official WHO & MoHFW / NHM guideline metadata entries strictly marked `review_status: "pending_review"` awaiting verified clinician extraction/approval.

## 2. Provenance, Missing Sources & Governance Guarantees

Every imported document preserves `title`, `publishing_organisation`, `publication_date`, `version`, `source_url`, `retrieval_date`, `section_or_page`, `review_status`, `document_kind`, `supersedes_source_id`, and optional `reviewed_by_clinician`.

- Unapproved documents (`imported`, `pending_review`, `deprecated`) and superseded older documents (`supersedes_source_id`) are **never** served as approved medical advice.
- Missing full-text clinical sources currently cataloged as `pending_review` (awaiting extraction and clinical board approval):
  1. `who-anc-2016-pending` — WHO Recommendations on Antenatal Care for a Positive Pregnancy Experience
  2. `mohfw-pmsma-anc-pending` — MoHFW PMSMA Maternal Health Guidelines
  3. `nhm-asha-home-postnatal-pending` — NHM Home-Based Care for Young Child & Mother (Postnatal & Breastfeeding)
- When matching documents exist in `pending_review`, the assistant reports that status honestly and advises consulting an ASHA worker, ANM, or PHC clinician.
- Retrieved chunks are always wrapped via `InputSafetyFilter.wrap_untrusted_knowledge(...)`, checked through `MedicalBoundaryGuard`, and overridden immediately by `DangerSignRouter` if emergency signs appear.
