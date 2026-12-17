import { assistantApiClient, AssistantNetworkError } from '@/services/assistantApiClient';
import type { AssistantActorIdentity } from '@/types/assistant';

export interface ClinicalKnowledgeInventoryItem {
  source_id: string;
  title: string;
  category: string;
  approved_by: string;
  version: string;
  language: string;
  available_languages: string[];
  publishing_organisation: string;
  publication_date: string;
  last_reviewed_date?: string | null;
  review_due_date?: string | null;
  source_url: string;
  section_or_page: string;
  review_status:
    | 'imported'
    | 'pending_review'
    | 'modifications_requested'
    | 'approved'
    | 'rejected'
    | 'withdrawn'
    | 'deprecated';
  document_kind: 'app_documentation' | 'educational_material' | 'clinical_protocol';
  evidence_classification: string;
  reviewed_by_clinician?: string | null;
  review_notes?: string | null;
  content: string;
  is_placeholder_pending_clinical_approval: boolean;
  is_expired: boolean;
  effective_active_for_rag: boolean;
  revision_history: string[];
}

export interface ClinicalReviewAuditEntry {
  audit_id: string;
  source_id: string;
  decision: 'approve' | 'reject' | 'request_modifications' | 'withdraw';
  previous_status: string;
  new_status: string;
  previous_version: string;
  new_version: string;
  clinician_reviewer: string;
  actor_id: string;
  review_notes: string;
  reviewed_at_utc: string;
}

export interface ClinicalGovernanceInventoryResponse {
  as_of_date: string;
  total_sources: number;
  status_counts: Record<string, number>;
  items: ClinicalKnowledgeInventoryItem[];
  audit_trail: ClinicalReviewAuditEntry[];
}

export async function fetchClinicalGovernanceInventory(
  actor: AssistantActorIdentity
): Promise<ClinicalGovernanceInventoryResponse> {
  const token = await assistantApiClient.getSessionToken(actor);
  const resp = await fetch('/api/clinical-governance/inventory', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (resp.status === 401 || resp.status === 403) {
    const body = (await resp.json().catch(() => ({}))) as { detail?: string };
    throw new AssistantNetworkError(
      body.detail ||
        'Explicit server-side clinical reviewer authorization is required before viewing or modifying clinical knowledge.',
      'auth'
    );
  }
  if (!resp.ok) {
    throw new AssistantNetworkError(
      `Unable to load clinical knowledge inventory (HTTP ${resp.status}).`,
      'server'
    );
  }
  return (await resp.json()) as ClinicalGovernanceInventoryResponse;
}

export async function submitClinicalReviewDecision(params: {
  actor: AssistantActorIdentity;
  sourceId: string;
  decision: 'approve' | 'reject' | 'request_modifications' | 'withdraw';
  clinicianReviewer: string;
  reviewNotes: string;
  updatedContent?: string;
  reviewDueDate?: string;
}): Promise<{
  document: ClinicalKnowledgeInventoryItem;
  audit_entry: ClinicalReviewAuditEntry;
}> {
  const token = await assistantApiClient.getSessionToken(params.actor);
  const resp = await fetch('/api/clinical-governance/review', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      source_id: params.sourceId,
      decision: params.decision,
      clinician_reviewer: params.clinicianReviewer,
      review_notes: params.reviewNotes,
      updated_content: params.updatedContent || null,
      review_due_date: params.reviewDueDate || null,
    }),
  });
  if (resp.status === 401 || resp.status === 403) {
    const body = (await resp.json().catch(() => ({}))) as { detail?: string };
    throw new AssistantNetworkError(
      body.detail || 'Unauthorized clinical review action.',
      'auth'
    );
  }
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { detail?: string };
    throw new AssistantNetworkError(
      body.detail || `Clinical review submission failed (HTTP ${resp.status}).`,
      'server'
    );
  }
  return (await resp.json()) as {
    document: ClinicalKnowledgeInventoryItem;
    audit_entry: ClinicalReviewAuditEntry;
  };
}
