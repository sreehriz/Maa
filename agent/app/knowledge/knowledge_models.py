"""Strict provenance, governance & chunking schemas for maternal health RAG (Stages 3.3 & 4.3)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ReviewStatus = Literal[
    "imported",
    "pending_review",
    "modifications_requested",
    "approved",
    "rejected",
    "withdrawn",
    "deprecated",
]
DocumentKind = Literal["app_documentation", "educational_material", "clinical_protocol"]
EvidenceClassification = Literal[
    "app_workflow_guidance",
    "who_guideline",
    "mohfw_nhm_guideline",
    "clinical_consensus",
    "pending_evidence_grading",
]
ClinicalReviewAction = Literal["approve", "reject", "request_modifications", "withdraw"]

KNOWLEDGE_CATEGORIES: tuple[str, ...] = (
    "app_feature",
    "maternal_education",
    "pregnancy_basics",
    "first_trimester",
    "second_trimester",
    "third_trimester",
    "antenatal_care",
    "nutrition_and_hydration",
    "maternal_health_monitoring",
    "pregnancy_warning_signs",
    "hospital_visits_and_referrals",
    "postnatal_care",
    "breastfeeding_education",
    "newborn_care",
    "maternal_mental_wellbeing",
    "asha_worker_resources",
)

_CATEGORY_PATTERN = r"^(" + "|".join(KNOWLEDGE_CATEGORIES) + r")$"


class ApprovedKnowledgeDocument(BaseModel):
    """Structured knowledge unit with mandatory provenance, review dates, and clinical approval status."""

    model_config = ConfigDict(extra="forbid")

    source_id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    category: str = Field(..., pattern=_CATEGORY_PATTERN)
    approved_by: str = Field(..., min_length=1)
    version: str = Field(..., min_length=1)
    language: str = Field(default="en")
    keywords: list[str] = Field(default_factory=list)
    content: str = Field(..., min_length=1)
    is_placeholder_pending_clinical_approval: bool = False

    # Stage 3.3 & 4.3 Provenance, Evidence Grading & Clinical Governance Metadata
    publishing_organisation: str = Field(default="MOTHER Clinical Knowledge Governance")
    publication_date: str = Field(default="2026-01-01")
    last_reviewed_date: str | None = Field(default=None)
    review_due_date: str | None = Field(default=None)
    source_url: str = Field(default="")
    retrieval_date: str = Field(default="2026-12-17")
    section_or_page: str = Field(default="Section 1")
    review_status: ReviewStatus = "approved"
    document_kind: DocumentKind = "educational_material"
    evidence_classification: EvidenceClassification = "pending_evidence_grading"
    available_languages: list[str] = Field(default_factory=lambda: ["en"])
    reviewed_by_clinician: str | None = None
    review_notes: str | None = None
    supersedes_source_id: str | None = None
    revision_history: list[str] = Field(default_factory=list)


class KnowledgeChunk(BaseModel):
    """Indexed text chunk derived deterministically from a governance-tracked document."""

    model_config = ConfigDict(extra="forbid")

    chunk_id: str
    source_id: str
    chunk_index: int
    title: str
    category: str
    approved_by: str
    publishing_organisation: str
    version: str
    section_or_page: str
    source_url: str
    language: str
    review_status: ReviewStatus
    document_kind: DocumentKind
    text: str
    keywords: list[str] = Field(default_factory=list)
    embedding: list[float] = Field(default_factory=list)


class KnowledgeSearchResult(BaseModel):
    """Retrieved excerpts strictly restricted to valid, non-expired, approved knowledge documents."""

    model_config = ConfigDict(extra="forbid")

    found: bool
    documents: list[ApprovedKnowledgeDocument] = Field(default_factory=list)
    chunks: list[KnowledgeChunk] = Field(default_factory=list)
    unavailable_notice: str | None = None
    pending_review_count: int = 0
    expired_count: int = 0


class ClinicalReviewDecisionRequest(BaseModel):
    """Validated clinical reviewer workflow submission (approve, reject, modify, withdraw)."""

    model_config = ConfigDict(extra="forbid")

    source_id: str = Field(..., min_length=1, max_length=100)
    decision: ClinicalReviewAction
    clinician_reviewer: str = Field(..., min_length=3, max_length=120)
    review_notes: str = Field(..., min_length=5, max_length=600)
    updated_content: str | None = Field(default=None, max_length=6000)
    review_due_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class ClinicalReviewAuditEntry(BaseModel):
    """Immutable audit record capturing clinical governance decisions without patient PII."""

    model_config = ConfigDict(extra="forbid")

    audit_id: str
    source_id: str
    decision: ClinicalReviewAction
    previous_status: ReviewStatus
    new_status: ReviewStatus
    previous_version: str
    new_version: str
    clinician_reviewer: str
    actor_id: str
    review_notes: str
    reviewed_at_utc: str
