import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  fetchClinicalGovernanceInventory,
  submitClinicalReviewDecision,
  type ClinicalGovernanceInventoryResponse,
  type ClinicalKnowledgeInventoryItem,
} from '@/services/clinicalGovernanceApiClient';
import { useTheme } from '@/hooks/useTheme';
import type { AssistantActorIdentity } from '@/types/assistant';

interface ClinicalGovernancePanelProps {
  actor: AssistantActorIdentity;
}

export function ClinicalGovernancePanel({ actor }: ClinicalGovernancePanelProps) {
  const { isDark } = useTheme();
  const [inventory, setInventory] = useState<ClinicalGovernanceInventoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<ClinicalKnowledgeInventoryItem | null>(null);
  const [reviewerName, setReviewerName] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [updatedContent, setUpdatedContent] = useState('');
  const [reviewDueDate, setReviewDueDate] = useState('2027-06-30');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchClinicalGovernanceInventory(actor);
      setInventory(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load clinical knowledge governance.'
      );
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  async function handleDecision(
    decision: 'approve' | 'reject' | 'request_modifications' | 'withdraw'
  ) {
    if (!selectedSource) return;
    setSubmitting(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await submitClinicalReviewDecision({
        actor,
        sourceId: selectedSource.source_id,
        decision,
        clinicianReviewer: reviewerName,
        reviewNotes,
        updatedContent: updatedContent.trim() || undefined,
        reviewDueDate: reviewDueDate.trim() || undefined,
      });
      setFeedback(
        `Audit ${res.audit_entry.audit_id}: ${res.document.source_id} moved to '${res.document.review_status}' (v${res.document.version}).`
      );
      setSelectedSource(null);
      setReviewNotes('');
      await loadInventory();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Review action failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="clinical-governance-heading"
      className={[
        'rounded-3xl border p-6 space-y-6 shadow-sm theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] text-[#ECECEC]'
          : 'border-[#EADBD2] bg-white text-[#49383D]',
      ].join(' ')}
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-black/10 dark:border-white/10 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <h2
              id="clinical-governance-heading"
              className="font-display-heading text-[20px] font-bold"
            >
              Clinical Knowledge Review &amp; Approval Workflow
            </h2>
          </div>
          <p className="text-[13px] text-[var(--text-muted)]">
            Human clinician sign-off required before WHO/MoHFW guidelines become active in RAG.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadInventory()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#EADBD2] dark:border-white/15 px-3 py-1.5 text-[12px] font-medium cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh inventory</span>
        </button>
      </header>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 dark:border-amber-400/35 dark:bg-amber-950/35 p-4 text-[13px] flex items-start gap-2.5 text-amber-950 dark:text-amber-100"
        >
          <Lock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">Clinical Reviewer Authorization / Service Notice</p>
            <p>{errorMsg}</p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-300 bg-emerald-50 dark:border-emerald-400/35 dark:bg-emerald-950/35 p-3 text-[13px] flex items-center gap-2 text-emerald-900 dark:text-emerald-100"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {inventory && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-[#EADBD2] dark:border-white/10 p-3">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Total Tracked</div>
              <div className="text-[20px] font-bold">{inventory.total_sources}</div>
            </div>
            <div className="rounded-2xl border border-[#EADBD2] dark:border-white/10 p-3">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Pending Clinician Review</div>
              <div className="text-[20px] font-bold text-amber-600">
                {inventory.status_counts.pending_review ?? 0}
              </div>
            </div>
            <div className="rounded-2xl border border-[#EADBD2] dark:border-white/10 p-3">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Approved</div>
              <div className="text-[20px] font-bold text-emerald-600">
                {inventory.status_counts.approved ?? 0}
              </div>
            </div>
            <div className="rounded-2xl border border-[#EADBD2] dark:border-white/10 p-3">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Audit Entries</div>
              <div className="text-[20px] font-bold">{inventory.audit_trail.length}</div>
            </div>
          </div>

          <div className="space-y-3">
            {inventory.items.map((item) => (
              <div
                key={item.source_id}
                className="rounded-2xl border border-[#EADBD2] dark:border-white/10 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[15px] flex items-center gap-2">
                    <BookOpenCheck className="h-4 w-4 opacity-75" />
                    <span>{item.title}</span>
                  </div>
                  <span className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium">
                    {item.review_status} · v{item.version}
                  </span>
                </div>
                <p className="text-[12px] text-[var(--text-muted)]">
                  {item.publishing_organisation} · Evidence: {item.evidence_classification} ·
                  Published: {item.publication_date} · Review due: {item.review_due_date ?? 'unset'}
                </p>
                <p className="text-[13px]">{item.content}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px]">
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    {item.effective_active_for_rag ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Active in RAG
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-600" /> Blocked until human
                        clinical approval
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSource(item);
                      setUpdatedContent(item.content);
                      setReviewDueDate(item.review_due_date ?? '2027-06-30');
                    }}
                    className="rounded-xl bg-[#FFE8C4] text-[#49383D] px-3 py-1 text-[12px] font-semibold cursor-pointer"
                  >
                    Review Entry
                  </button>
                </div>
              </div>
            ))}
          </div>

          {selectedSource && (
            <div className="rounded-2xl border-2 border-[#e8c68f] bg-[#FFF4DE]/60 dark:bg-[#171717] p-4 space-y-3">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Clinical Review Decision: {selectedSource.source_id}</span>
              </div>
              <input
                type="text"
                placeholder="Qualified Clinician Reviewer Name & Reg ID (e.g. Dr. Priya Menon, OBGYN)"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                className="w-full rounded-xl border border-[#EADBD2] dark:border-white/15 bg-white dark:bg-[#2A2A2A] px-3 py-2 text-[13px]"
              />
              <textarea
                rows={3}
                placeholder="Verified guideline summary content (non-placeholder required before approval)"
                value={updatedContent}
                onChange={(e) => setUpdatedContent(e.target.value)}
                className="w-full rounded-xl border border-[#EADBD2] dark:border-white/15 bg-white dark:bg-[#2A2A2A] px-3 py-2 text-[13px]"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Review rationale / notes (min 5 chars)"
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  className="rounded-xl border border-[#EADBD2] dark:border-white/15 bg-white dark:bg-[#2A2A2A] px-3 py-2 text-[13px]"
                />
                <input
                  type="date"
                  value={reviewDueDate}
                  onChange={(e) => setReviewDueDate(e.target.value)}
                  className="rounded-xl border border-[#EADBD2] dark:border-white/15 bg-white dark:bg-[#2A2A2A] px-3 py-2 text-[13px]"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('approve')}
                  className="rounded-xl bg-emerald-600 text-white px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('request_modifications')}
                  className="rounded-xl bg-amber-500 text-white px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Request Modifications
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('reject')}
                  className="rounded-xl bg-rose-600 text-white px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('withdraw')}
                  className="rounded-xl border border-[#EADBD2] dark:border-white/15 px-3.5 py-1.5 text-[12px] font-medium cursor-pointer disabled:opacity-50"
                >
                  Withdraw Outdated
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSource(null)}
                  className="rounded-xl px-3 py-1.5 text-[12px] text-[var(--text-muted)] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {inventory.audit_trail.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-black/10 dark:border-white/10">
              <h3 className="text-[13px] font-semibold flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" /> Clinical Governance Audit Trail
              </h3>
              <ul className="space-y-1 text-[12px] text-[var(--text-muted)]">
                {inventory.audit_trail.map((aud) => (
                  <li key={aud.audit_id}>
                    <strong>{aud.reviewed_at_utc}</strong> — {aud.source_id}:{' '}
                    {aud.previous_status} → {aud.new_status} (v{aud.previous_version} → v
                    {aud.new_version}) by {aud.clinician_reviewer} ({aud.review_notes})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
