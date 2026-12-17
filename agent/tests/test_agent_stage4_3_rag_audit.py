"""Stage 4.3 Clinical Knowledge System Provenance, Deprecation & Safety Audit Tests."""

from __future__ import annotations

import unittest
from typing import Any

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.knowledge.knowledge_models import ApprovedKnowledgeDocument
from agent.app.knowledge.retrieval import ApprovedKnowledgeRepository
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


class _AuditMockLLM(LLMProvider):
    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(provider_name="mock_s43", is_configured=True, supports_offline=False)

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        return StructuredIntent(
            intent="educational_question",
            scope="in_scope",
            confidence=0.95,
            detected_language="en",
            knowledge_query=request.user_message,
        ).model_dump()

    def generate_response(self, request: LLMGenerationRequest) -> str:
        sections = [str(item.get("section", "")) for item in request.retrieved_knowledge]
        return f"Grounded in sections {sections}: attend regular ANC checkups."


class TestStage43ClinicalKnowledgeAudit(unittest.TestCase):
    """Audits WHO/MoHFW provenance catalog, deprecation/superseding, and safety."""

    def test_01_source_catalog_provenance_audit(self) -> None:
        repo = ApprovedKnowledgeRepository()
        all_docs = repo.list_documents()
        self.assertGreaterEqual(len(all_docs), 6)

        pending = repo.list_documents(review_status="pending_review")
        self.assertGreaterEqual(len(pending), 6)
        for doc in pending:
            self.assertTrue(doc.title.strip())
            self.assertTrue(doc.publishing_organisation.strip())
            self.assertTrue(doc.source_url.startswith("https://"))
            self.assertTrue(doc.publication_date)
            self.assertTrue(doc.version)
            self.assertTrue(doc.review_due_date)
            self.assertTrue(doc.evidence_classification)
            self.assertTrue(doc.is_placeholder_pending_clinical_approval)

    def test_02_outdated_deprecated_and_superseded_docs_are_excluded(self) -> None:
        old_doc = ApprovedKnowledgeDocument(
            source_id="iron-guidance-v1",
            title="Iron Nutrition Guidance v1",
            category="nutrition_and_hydration",
            approved_by="Old Panel",
            version="1.0",
            keywords=["iron", "nutrition", "pregnancy"],
            review_status="approved",
            document_kind="educational_material",
            reviewed_by_clinician="Dr. A",
            section_or_page="Old Sec 1",
            content="Deprecated older revision nutrition text.",
        )
        deprecated_doc = ApprovedKnowledgeDocument(
            source_id="iron-deprecated",
            title="Deprecated Iron Note",
            category="nutrition_and_hydration",
            approved_by="Old Panel",
            version="0.9",
            keywords=["iron", "nutrition", "pregnancy"],
            review_status="deprecated",
            document_kind="educational_material",
            section_or_page="Deprecated Sec",
            content="Contradictory outdated text.",
        )
        new_doc = ApprovedKnowledgeDocument(
            source_id="iron-guidance-v2",
            title="Iron Nutrition Guidance v2",
            category="nutrition_and_hydration",
            approved_by="Current Panel",
            version="2.0",
            keywords=["iron", "nutrition", "pregnancy"],
            review_status="approved",
            document_kind="educational_material",
            reviewed_by_clinician="Dr. B",
            section_or_page="Sec 4.1",
            supersedes_source_id="iron-guidance-v1",
            content="Updated clinician-approved iron and folate nutrition guidance.",
        )
        repo = ApprovedKnowledgeRepository(documents=[old_doc, deprecated_doc, new_doc])
        res = repo.retrieve("iron nutrition pregnancy")
        self.assertTrue(res.found)
        returned_ids = [d.source_id for d in res.documents]
        self.assertEqual(returned_ids, ["iron-guidance-v2"])
        self.assertEqual(res.chunks[0].section_or_page, "Sec 4.1")

        # Chunk traceability & emergency override via orchestrator
        orch = AgentOrchestrator(llm_provider=_AuditMockLLM(), knowledge_retriever=repo)
        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        ans = orch.handle_turn(
            identity=mother,
            conversation_id="s43_trace",
            user_message="Tell me about iron nutrition during pregnancy",
        )
        self.assertIn("Sec 4.1", ans.reply_text)
        self.assertEqual(ans.source_references[0].source_id, "iron-guidance-v2")

        urgent = orch.handle_turn(
            identity=mother,
            conversation_id="s43_urg",
            user_message="Severe headache and blurred vision with iron question",
        )
        self.assertEqual(urgent.status, "escalated")
        self.assertEqual(urgent.source_references, [])


if __name__ == "__main__":
    unittest.main()
