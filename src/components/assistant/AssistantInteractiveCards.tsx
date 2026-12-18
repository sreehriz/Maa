import { useState } from 'react';
import {
  Activity,
  Bell,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  HeartPulse,
  ListChecks,
  Lock,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { AssistantActionRecord, AssistantPortalType } from '@/types/assistant';

interface AssistantInteractiveCardsProps {
  action: AssistantActionRecord;
  portal: AssistantPortalType;
  isDark: boolean;
  isBusy: boolean;
  onQuickAction: (promptText: string) => void;
}

function getStatusBadge(action: AssistantActionRecord, isDark: boolean) {
  const lifecycle = action.lifecycle_state;
  if (lifecycle === 'pending_external_delivery') {
    return {
      label: 'Pending External Delivery',
      tone: isDark
        ? 'bg-amber-500/20 text-amber-200 border-amber-400/35'
        : 'bg-[#FFE8C4]/85 text-[#49383D] border-[#e8c68f]',
    };
  }
  if (action.status === 'executed') {
    return {
      label: action.action_class === 'READ' ? 'Verified Read' : 'Completed & Saved',
      tone: isDark
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
        : 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (action.status === 'awaiting_confirmation') {
    return {
      label: 'Awaiting Confirmation',
      tone: isDark
        ? 'bg-amber-500/20 text-amber-200 border-amber-400/30'
        : 'bg-[#FFE8C4]/85 text-[#49383D] border-[#e8c68f]',
    };
  }
  if (action.status === 'denied') {
    return {
      label: 'Permission Denied',
      tone: isDark
        ? 'bg-rose-500/20 text-rose-200 border-rose-400/30'
        : 'bg-[#FFDDDD] text-[#7c2937] border-[#e3a3ad]',
    };
  }
  if (action.status === 'blocked') {
    return {
      label: 'Blocked by Policy',
      tone: isDark
        ? 'bg-rose-500/20 text-rose-200 border-rose-400/30'
        : 'bg-[#FFDDDD] text-[#7c2937] border-[#e3a3ad]',
    };
  }
  return {
    label: 'Action Failed',
    tone: isDark
      ? 'bg-rose-500/20 text-rose-200 border-rose-400/30'
      : 'bg-[#FFDDDD] text-[#7c2937] border-[#e3a3ad]',
  };
}

function getCarePillClass(careStatus: string, isDark: boolean): string {
  if (careStatus === 'flagged') {
    return isDark
      ? 'border-rose-400/40 bg-rose-500/20 text-rose-200'
      : 'border-rose-300 bg-[#FFDDDD] text-[#7c2937]';
  }
  if (careStatus === 'follow-up') {
    return isDark
      ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
      : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D]';
  }
  return isDark
    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
    : 'border-emerald-200 bg-emerald-50 text-emerald-800';
}

function getMlRiskPillClass(label: string | null | undefined, isDark: boolean): string {
  const norm = String(label ?? '').trim().toLowerCase();
  if (norm === 'high risk' || norm === 'high_risk' || norm === 'yes') {
    return isDark
      ? 'border-rose-400/40 bg-rose-500/20 text-rose-200'
      : 'border-rose-300 bg-[#FFDDDD] text-[#7c2937]';
  }
  if (norm === 'mid risk') {
    return isDark
      ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
      : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D]';
  }
  if (norm === 'low risk' || norm === 'routine' || norm === 'no') {
    return isDark
      ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
      : 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  return isDark
    ? 'border-white/20 bg-white/10 text-[#d4d4d4]'
    : 'border-[#decbc6] bg-[#FFF4DE] text-[#806D70]';
}

export function AssistantInteractiveCards({
  action,
  portal,
  isDark,
  isBusy,
  onQuickAction,
}: AssistantInteractiveCardsProps) {
  const [expanded, setExpanded] = useState(false);
  const result = action.result ?? null;
  const badge = getStatusBadge(action, isDark);

  const glassSurface = isDark
    ? 'border-white/12 bg-[#171717]/85 backdrop-blur-md text-[#ECECEC] shadow-sm'
    : portal === 'mother'
      ? 'border-[#f2c3c3]/80 bg-[#FFF4DE]/75 backdrop-blur-md text-[#49383D] shadow-sm'
      : 'border-[#e8c68f]/80 bg-[#FFF4DE]/80 backdrop-blur-md text-[#49383D] shadow-sm';

  const innerCard = isDark
    ? 'border-white/10 bg-[#232323]/90 text-[#ECECEC]'
    : 'border-[#EADBD2] bg-white/90 text-[#49383D]';

  const actionBtnClass = isDark
    ? 'rounded-xl border border-white/15 bg-[#2A2A2A] px-3 py-1.5 min-h-[36px] text-[12px] font-medium text-[#ECECEC] hover:bg-[#343434] transition-colors cursor-pointer disabled:opacity-50'
    : portal === 'mother'
      ? 'rounded-xl border border-[#f2c3c3] bg-[#FFDDDD]/80 px-3 py-1.5 min-h-[36px] text-[12px] font-medium text-[#49383D] hover:bg-[#FFCED8] transition-colors cursor-pointer disabled:opacity-50'
      : 'rounded-xl border border-[#e8c68f] bg-[#FFE8C4]/80 px-3 py-1.5 min-h-[36px] text-[12px] font-medium text-[#49383D] hover:bg-[#f7d8a6] transition-colors cursor-pointer disabled:opacity-50';

  const availableSlots =
    result && Array.isArray(result.available_slots)
      ? (result.available_slots as Array<Record<string, unknown>>)
      : [];
  const appointments =
    result && Array.isArray(result.appointments)
      ? (result.appointments as Array<Record<string, unknown>>)
      : [];
  const singleAppointment =
    result && result.appointment_code && !Array.isArray(result.appointments)
      ? (result as Record<string, unknown>)
      : null;
  const patients =
    result && Array.isArray(result.patients)
      ? (result.patients as Array<Record<string, unknown>>)
      : [];
  const profileObj =
    result && result.profile && typeof result.profile === 'object'
      ? (result.profile as Record<string, unknown>)
      : null;
  const visits =
    result && Array.isArray(result.visits)
      ? (result.visits as Array<Record<string, unknown>>)
      : [];
  const reminders =
    result && Array.isArray(result.reminders)
      ? (result.reminders as Array<Record<string, unknown>>)
      : [];
  const singleReminder =
    result && result.reminder_id && result.title
      ? (result as Record<string, unknown>)
      : null;
  const checklist =
    result && Array.isArray(result.checklist) ? (result.checklist as string[]) : [];
  const missingFields =
    result && Array.isArray(result.missing_fields)
      ? (result.missing_fields as string[])
      : [];
  const isDailyTaskSummary =
    action.tool_name === 'generate_daily_task_summary' && result !== null;
  const isCohortMlRisk =
    action.tool_name === 'get_cohort_risk_status' && result !== null;
  const isPatientMlRisk =
    action.tool_name === 'get_patient_ml_risk' && result !== null;
  const isReferralOrNote =
    (action.tool_name === 'prepare_referral_draft' ||
      action.tool_name === 'update_patient_record_notes') &&
    result !== null;

  const gestWeek = Number(profileObj?.gestational_week ?? 0);
  const progressPct =
    gestWeek > 0 ? Math.min(100, Math.max(5, Math.round((gestWeek / 40) * 100))) : 0;

  return (
    <div className={`mt-2.5 rounded-2xl border p-3.5 text-[13px] leading-[1.45] ${glassSurface}`}>
      {/* Header Row with Tool Name + Lifecycle Status Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <ClipboardList className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
          <span className="font-mono text-[12px]">{action.tool_name}</span>
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.tone}`}
        >
          {action.status === 'executed' && action.lifecycle_state !== 'pending_external_delivery' && (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          )}
          {action.lifecycle_state === 'pending_external_delivery' && (
            <Clock className="h-3 w-3" aria-hidden="true" />
          )}
          {action.status === 'denied' && <Lock className="h-3 w-3" aria-hidden="true" />}
          {badge.label}
        </span>
      </div>

      <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)]">{action.summary}</p>

      {/* 1. Interactive Appointment Slot Picker Cards */}
      {availableSlots.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-[12px] font-semibold flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Select a verified clinic slot to book:</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {availableSlots.slice(0, expanded ? 6 : 4).map((slot, idx) => {
              const sDate = String(slot.date ?? '');
              const sTime = String(slot.appointment_time ?? '10:00 AM');
              const sLoc = String(slot.location ?? 'Sub-Centre');
              return (
                <div
                  key={`${String(slot.slot_id ?? idx)}`}
                  className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${innerCard}`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[12.5px]">{sDate}</div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {sTime} · {sLoc}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      onQuickAction(`Schedule appointment on ${sDate} at ${sTime} at ${sLoc}`)
                    }
                    className={actionBtnClass}
                  >
                    Select
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Appointment Cards (with Reschedule & Cancel Actions) */}
      {appointments.length > 0 && (
        <ul className="mt-2.5 space-y-2">
          {appointments.slice(0, expanded ? 8 : 3).map((apt, idx) => {
            const code = String(apt.appointment_code ?? '');
            const aptStatus = String(apt.status ?? 'scheduled');
            return (
              <li
                key={code || idx}
                className={`rounded-xl border p-2.5 flex flex-wrap items-center justify-between gap-2 ${innerCard}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <Calendar className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span>{String(apt.date ?? '')}</span>
                    {apt.appointment_time ? <span>· {String(apt.appointment_time)}</span> : null}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    {String(apt.location ?? 'Clinic')} ·{' '}
                    <span className="font-mono">{code}</span> ({aptStatus})
                  </div>
                </div>
                {aptStatus === 'scheduled' && code && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        onQuickAction(`Reschedule appointment ${code} to next week`)
                      }
                      className={actionBtnClass}
                    >
                      Reschedule
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onQuickAction(`Cancel appointment ${code}`)}
                      className={actionBtnClass}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Confirmed/Updated Single Appointment Card */}
      {singleAppointment && (
        <div className={`mt-2.5 rounded-xl border p-3 ${innerCard}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[13px] flex items-center gap-1.5">
              <Calendar className="h-4 w-4 opacity-80" aria-hidden="true" />
              <span>
                {String(singleAppointment.date ?? '')}
                {singleAppointment.appointment_time
                  ? ` · ${String(singleAppointment.appointment_time)}`
                  : ''}
              </span>
            </div>
            <span className="font-mono text-[11px] opacity-80">
              {String(singleAppointment.appointment_code ?? '')} ·{' '}
              {String(singleAppointment.status ?? 'scheduled').toUpperCase()}
            </span>
          </div>
          {singleAppointment.location ? (
            <p className="mt-1 text-[12px] text-[var(--text-muted)]">
              Location: {String(singleAppointment.location)}
            </p>
          ) : null}
        </div>
      )}

      {/* 3. Pregnancy Progress & Profile Card */}
      {profileObj && result?.found === true && (
        <div className={`mt-2.5 rounded-xl border p-3 space-y-2 ${innerCard}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[13px] flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 opacity-80" aria-hidden="true" />
              <span>{String(profileObj.full_name ?? profileObj.patient_id ?? 'Mother Profile')}</span>
              <span className="font-mono text-[11px] opacity-75">
                ({String(profileObj.patient_id ?? '')})
              </span>
            </div>
            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${getCarePillClass(String(profileObj.care_status ?? 'routine'), isDark)}`}>
              {String(profileObj.care_status ?? 'routine')}
            </span>
          </div>

          {gestWeek > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>
                  Pregnancy Progress: Week {gestWeek} of 40
                  {profileObj.trimester ? ` · ${String(profileObj.trimester)}` : ''}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className={portal === 'mother' ? 'h-full bg-[#e38da1]' : 'h-full bg-[#d8a25e]'}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="text-[11.5px] text-[var(--text-muted)] flex flex-wrap gap-x-3 gap-y-1">
            {profileObj.village ? <span>Village: {String(profileObj.village)}</span> : null}
            {profileObj.edd ? <span>EDD: {String(profileObj.edd)}</span> : null}
            {profileObj.next_visit ? <span>Next visit: {String(profileObj.next_visit)}</span> : null}
          </div>
        </div>
      )}

      {/* 4. Patient Information & Priority Follow-Up Cards */}
      {!isCohortMlRisk && patients.length > 0 && (
        <ul className="mt-2.5 space-y-2">
          {patients.slice(0, expanded ? 20 : 6).map((pat, idx) => {
            const pid = String(pat.patient_id ?? '');
            const care = String(pat.care_status ?? 'routine');
            return (
              <li
                key={pid || idx}
                className={`rounded-xl border p-2.5 flex flex-wrap items-center justify-between gap-2 ${innerCard}`}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[12.5px]">
                    {String(pat.full_name ?? pid)}{' '}
                    <span className="font-mono text-[11px] opacity-75">({pid})</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {pat.village ? `${String(pat.village)} · ` : ''}
                    {pat.gestational_week ? `Week ${String(pat.gestational_week)}` : 'Week —'}
                    {pat.next_visit ? ` · Next visit: ${String(pat.next_visit)}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${getCarePillClass(care, isDark)}`}
                  >
                    {care}
                  </span>
                  {portal === 'asha' && pid && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onQuickAction(`Summarize antenatal visits for ${pid}`)}
                      className={actionBtnClass}
                    >
                      Visits
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* 5. Health Summary Cards (Antenatal Visits) */}
      {visits.length > 0 && (
        <ul className="mt-2.5 space-y-2">
          {visits.slice(0, expanded ? 8 : 3).map((vis, idx) => (
            <li
              key={`${String(vis.visit_id ?? idx)}`}
              className={`rounded-xl border p-2.5 space-y-1 ${innerCard}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-semibold inline-flex items-center gap-1.5">
                  <HeartPulse className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                  <span>{String(vis.visit_date ?? '')} · {String(vis.visit_type ?? '')}</span>
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {vis.systolic_bp ? `BP ${String(vis.systolic_bp)}/${String(vis.diastolic_bp)} mmHg` : 'BP unrecorded'}
                  {vis.weight_kg ? ` · ${String(vis.weight_kg)} kg` : ''}
                  {vis.haemoglobin_g_dl ? ` · Hb ${String(vis.haemoglobin_g_dl)} g/dL` : ''}
                </span>
              </div>
              {vis.observations ? (
                <p className="text-[11.5px] text-[var(--text-muted)]">{String(vis.observations)}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {/* 6. Daily Task Card (ASHA Operational Summary) */}
      {isDailyTaskSummary && (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">{String(result.overdue_count ?? 0)}</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">Overdue</div>
            </div>
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">{String(result.upcoming_week_count ?? 0)}</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">This Week</div>
            </div>
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">{String(result.priority_followup_count ?? 0)}</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">Priority Follow-ups</div>
            </div>
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">{String(result.pending_reminder_count ?? 0)}</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">Reminders</div>
            </div>
          </div>
          {Array.isArray(result.priority_followups) && result.priority_followups.length > 0 && (
            <div className={`rounded-xl border p-2.5 space-y-1 ${innerCard}`}>
              <div className="text-[11.5px] font-semibold flex items-center gap-1.5">
                <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Priority Action Queue:</span>
              </div>
              <ul className="space-y-1 text-[11.5px]">
                {(result.priority_followups as Array<Record<string, unknown>>)
                  .slice(0, expanded ? 8 : 3)
                  .map((item, idx) => (
                    <li key={idx} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>{String(item.full_name ?? item.patient_id)}</strong> (
                        {String(item.patient_id)}) · Next: {String(item.next_visit ?? 'Pending')}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${getCarePillClass(String(item.care_status ?? 'routine'), isDark)}`}>
                        {String(item.care_status ?? 'follow-up')}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 7. Reminder Cards */}
      {reminders.length > 0 && (
        <ul className="mt-2.5 space-y-1.5">
          {reminders.slice(0, expanded ? 10 : 4).map((rem, idx) => {
            const rid = String(rem.reminder_id ?? '');
            const rStatus = String(rem.status ?? 'scheduled');
            return (
              <li
                key={rid || idx}
                className={`rounded-xl border p-2 flex flex-wrap items-center justify-between gap-2 text-[12px] ${innerCard}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Bell className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                  <span>
                    <strong>{String(rem.due_date ?? '')}</strong> — {String(rem.title ?? '')} ({rStatus})
                  </span>
                </span>
                {rid && rStatus !== 'completed' && rStatus !== 'cancelled' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onQuickAction(`complete ${rid}`)}
                    className={actionBtnClass}
                  >
                    Mark Done
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {singleReminder && (
        <div className={`mt-2 rounded-xl border p-2.5 text-[12px] flex items-center gap-2 ${innerCard}`}>
          <Bell className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
          <span>
            <strong>{String(singleReminder.title)}</strong> · Due:{' '}
            <strong>{String(singleReminder.due_date ?? '')}</strong> (
            {String(singleReminder.status ?? 'scheduled')})
          </span>
        </div>
      )}

      {/* 8. Follow-Up Checklist */}
      {checklist.length > 0 && (
        <ul className="mt-2.5 list-disc pl-5 space-y-1 text-[12px]">
          {checklist.slice(0, expanded ? 8 : 4).map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}

      {/* 9. Risk Explanation / Coordination Card (Non-Diagnostic Notice) */}
      {isReferralOrNote && (
        <div className={`mt-2.5 rounded-xl border p-2.5 text-[12px] space-y-1 ${innerCard}`}>
          <div className="font-semibold flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            <span>Care Coordination Update (Non-Diagnostic)</span>
          </div>
          {result.clinician_disclaimer ? (
            <p className="text-[11px] text-[var(--text-muted)]">{String(result.clinician_disclaimer)}</p>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              Updated status: <strong>{String(result.care_status ?? 'routine')}</strong> · Next visit:{' '}
              <strong>{String(result.next_visit ?? 'Pending')}</strong>. Clinical decisions remain with your physician/ANM.
            </p>
          )}
        </div>
      )}

      {/* 10. Cohort ML & Clinical Warning Screening Card */}
      {isCohortMlRisk && result && (
        <div className="mt-2.5 space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">{String(result.total_assigned_evaluated ?? 0)}</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">Assigned Checked</div>
            </div>
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">{String(result.ml_high_risk_count ?? 0)}</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">ML High Risk</div>
            </div>
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">{String(result.clinical_warning_count ?? 0)}</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">Clinical Warnings</div>
            </div>
            <div className={`rounded-xl border p-2 text-center ${innerCard}`}>
              <div className="text-[16px] font-bold">
                {Number(result.incomplete_data_count ?? 0) + Number(result.outdated_data_count ?? 0)}
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)]">Missing / Stale</div>
            </div>
          </div>

          {patients.length > 0 && (
            <ul className="space-y-2">
              {patients.slice(0, expanded ? 15 : 5).map((pat, idx) => {
                const pid = String(pat.patient_id ?? '');
                const care = String(pat.care_status ?? 'routine');
                const m2Label = pat.model_2_label ? String(pat.model_2_label) : 'Incomplete';
                const missingList = Array.isArray(pat.missing_fields)
                  ? (pat.missing_fields as string[])
                  : [];
                const warnings = Array.isArray(pat.recorded_clinical_warnings)
                  ? (pat.recorded_clinical_warnings as string[])
                  : [];
                const outdated = Boolean(pat.measurements_are_outdated);
                return (
                  <li
                    key={pid || idx}
                    className={`rounded-xl border p-2.5 space-y-1.5 ${innerCard}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[12.5px]">
                          {idx + 1}. {String(pat.patient_name ?? pid)}{' '}
                          <span className="font-mono text-[11px] opacity-75">({pid})</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {pat.gestational_week ? `Week ${String(pat.gestational_week)}` : 'Week —'}
                          {pat.next_visit ? ` · Next visit: ${String(pat.next_visit)}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${getMlRiskPillClass(m2Label, isDark)}`}
                        >
                          ML: {m2Label}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${getCarePillClass(care, isDark)}`}
                        >
                          {care}
                        </span>
                      </div>
                    </div>

                    {(warnings.length > 0 || outdated || missingList.length > 0) && (
                      <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                        {warnings.map((w) => (
                          <span
                            key={w}
                            className="rounded-md border border-rose-300/60 bg-[#FFDDDD]/70 px-1.5 py-0.5 text-[#7c2937]"
                          >
                            Warning: {w.replace(/_/g, ' ')}
                          </span>
                        ))}
                        {outdated && (
                          <span className="rounded-md border border-amber-300/70 bg-[#FFE8C4]/80 px-1.5 py-0.5 text-[#49383D]">
                            Outdated vitals (&gt;30d)
                          </span>
                        )}
                        {missingList.length > 0 && (
                          <span className="rounded-md border border-white/40 bg-black/5 px-1.5 py-0.5 text-[var(--text-muted)]">
                            Missing: {missingList.slice(0, 3).join(', ')}
                            {missingList.length > 3 ? ` +${missingList.length - 3}` : ''}
                          </span>
                        )}
                      </div>
                    )}

                    {pid && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onQuickAction(`Check ML risk and recorded vitals for ${pid}`)}
                          className={actionBtnClass}
                        >
                          Inspect ML Risk
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onQuickAction(`Prepare follow-up checklist for ${pid}`)}
                          className={actionBtnClass}
                        >
                          Follow-up Plan
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {result.experimental_disclaimer && (
            <p className="text-[10.5px] leading-relaxed text-[var(--text-muted)] italic">
              {String(result.experimental_disclaimer)}
            </p>
          )}
        </div>
      )}

      {/* 11. Individual Patient Experimental ML Risk & Recorded Clinical Profile Card */}
      {isPatientMlRisk && result && (
        <div className="mt-2.5 space-y-2.5">
          {(() => {
            const m1 = (result.model_1_prediction as Record<string, unknown> | undefined) ?? {};
            const m2 = (result.model_2_prediction as Record<string, unknown> | undefined) ?? {};
            const meas = (result.recorded_measurements as Record<string, unknown> | undefined) ?? {};
            const warnings = Array.isArray(result.recorded_clinical_warnings)
              ? (result.recorded_clinical_warnings as string[])
              : [];
            const factors = Array.isArray(result.top_contributing_recorded_factors)
              ? (result.top_contributing_recorded_factors as string[])
              : [];
            const nextSteps = Array.isArray(result.recommended_asha_next_steps)
              ? (result.recommended_asha_next_steps as string[])
              : [];
            const pid = String(result.patient_id ?? '');
            const m1Label = m1.predicted_label ? String(m1.predicted_label) : 'Incomplete';
            const m2Label = m2.predicted_label ? String(m2.predicted_label) : 'Incomplete';
            return (
              <>
                <div className={`rounded-xl border p-2.5 space-y-2 ${innerCard}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[13px]">
                        {String(result.patient_name ?? pid)}{' '}
                        <span className="font-mono text-[11px] opacity-75">({pid})</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {result.gestational_week ? `Week ${String(result.gestational_week)}` : ''}
                        {result.trimester ? ` · ${String(result.trimester)}` : ''}
                        {result.next_visit ? ` · Next visit: ${String(result.next_visit)}` : ''}
                      </div>
                    </div>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${getCarePillClass(String(result.care_status ?? 'routine'), isDark)}`}
                    >
                      Care: {String(result.care_status ?? 'routine')}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
                    <div className="rounded-lg border border-black/10 p-2 space-y-0.5">
                      <div className="font-semibold flex items-center justify-between gap-1">
                        <span>Model 1 · Obstetric Risk</span>
                        <span
                          className={`rounded-full border px-1.5 py-0.2 text-[10px] uppercase ${getMlRiskPillClass(m1Label, isDark)}`}
                        >
                          {m1Label}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        Status: {String(m1.status ?? 'unknown')} · Ver {String(m1.model_version ?? '—')}
                      </div>
                    </div>
                    <div className="rounded-lg border border-black/10 p-2 space-y-0.5">
                      <div className="font-semibold flex items-center justify-between gap-1">
                        <span>Model 2 · Maternal Vitals</span>
                        <span
                          className={`rounded-full border px-1.5 py-0.2 text-[10px] uppercase ${getMlRiskPillClass(m2Label, isDark)}`}
                        >
                          {m2Label}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        Status: {String(m2.status ?? 'unknown')} · Ver {String(m2.model_version ?? '—')}
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] flex flex-wrap gap-x-3 gap-y-1 text-[var(--text-muted)]">
                    <span>
                      BP:{' '}
                      <strong>
                        {meas.systolic_bp_mmhg && meas.diastolic_bp_mmhg
                          ? `${String(meas.systolic_bp_mmhg)}/${String(meas.diastolic_bp_mmhg)} mmHg`
                          : 'Missing'}
                      </strong>
                    </span>
                    <span>
                      Glucose:{' '}
                      <strong>{meas.blood_sugar_mmol ? `${String(meas.blood_sugar_mmol)} mmol/L` : 'Missing'}</strong>
                    </span>
                    <span>
                      HR: <strong>{meas.heart_rate_bpm ? `${String(meas.heart_rate_bpm)} bpm` : 'Missing'}</strong>
                    </span>
                    <span>
                      Hb: <strong>{meas.haemoglobin_g_dl ? `${String(meas.haemoglobin_g_dl)} g/dL` : 'Missing'}</strong>
                    </span>
                  </div>

                  {(warnings.length > 0 || Boolean(result.measurements_are_outdated)) && (
                    <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                      {warnings.map((w) => (
                        <span
                          key={w}
                          className="rounded-md border border-rose-300/60 bg-[#FFDDDD]/70 px-1.5 py-0.5 text-[#7c2937]"
                        >
                          Recorded warning: {w.replace(/_/g, ' ')}
                        </span>
                      ))}
                      {Boolean(result.measurements_are_outdated) && (
                        <span className="rounded-md border border-amber-300/70 bg-[#FFE8C4]/80 px-1.5 py-0.5 text-[#49383D]">
                          Outdated measurements — collect fresh vitals
                        </span>
                      )}
                    </div>
                  )}

                  {factors.length > 0 && (
                    <div className="text-[11px] space-y-0.5">
                      <div className="font-semibold">Observed Factors:</div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-muted)]">
                        {factors.map((f, idx) => (
                          <li key={idx}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {nextSteps.length > 0 && (
                    <div className="text-[11px] space-y-0.5">
                      <div className="font-semibold">Recommended ASHA Actions:</div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-muted)]">
                        {nextSteps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pid && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onQuickAction(`Summarize antenatal visits for ${pid}`)}
                        className={actionBtnClass}
                      >
                        ANC History
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onQuickAction(`Prepare follow-up checklist for ${pid}`)}
                        className={actionBtnClass}
                      >
                        Follow-up Checklist
                      </button>
                    </div>
                  )}
                </div>

                {result.prediction_timestamp_utc && (
                  <p className="text-[10.5px] text-[var(--text-muted)]">
                    Evaluated: {String(result.prediction_timestamp_utc)} ·{' '}
                    {String(result.experimental_disclaimer ?? '')}
                  </p>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Missing Profile Fields */}
      {missingFields.length > 0 && (
        <div className="mt-2 text-[12px]">
          <span className="font-medium">Missing / unrecorded fields:</span>{' '}
          <span className="font-mono">{missingFields.join(', ')}</span>
        </div>
      )}

      {/* Expand/Collapse Toggle when list results exceed compact preview */}
      {(patients.length > 6 || appointments.length > 3 || visits.length > 3 || availableSlots.length > 4) && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium underline underline-offset-2 cursor-pointer"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Show fewer items</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Expand all items</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}

/** Contextual 1-tap quick-reply suggestions derived safely from the latest turn. */
export function buildContextualQuickReplies(params: {
  portal: AssistantPortalType;
  lastToolName?: string;
  lastIntent?: string | null;
  status?: string;
}): Array<{ label: string; prompt: string }> {
  const { portal, lastToolName, status } = params;
  if (status === 'escalated') {
    return portal === 'mother'
      ? [{ label: 'Contact my ASHA worker', prompt: 'Please connect me with my ASHA worker.' }]
      : [{ label: 'Daily priority tasks', prompt: 'Generate daily task summary.' }];
  }
  if (portal === 'mother') {
    if (lastToolName === 'list_appointments') {
      return [
        { label: 'Schedule next week', prompt: 'Check available slots to schedule next week.' },
        { label: 'Set reminder day before', prompt: 'Remind me the previous day.' },
      ];
    }
    if (lastToolName === 'schedule_appointment' || lastToolName === 'reschedule_appointment') {
      return [
        { label: 'Remind me day before', prompt: 'Remind me the previous day.' },
        { label: 'View my appointments', prompt: 'When is my next appointment?' },
      ];
    }
    return [
      { label: 'Book checkup next week', prompt: 'Check available appointment slots next week.' },
      { label: 'View health summary', prompt: 'Show me my previous checkups.' },
      { label: 'Ask about ANC', prompt: 'Why are antenatal visits important during pregnancy?' },
    ];
  }

  if (lastToolName === 'search_assigned_mothers') {
    return [
      { label: 'Cohort ML risk check', prompt: 'Are any mothers at risk today?' },
      { label: 'Daily task summary', prompt: 'Generate daily task summary.' },
      { label: 'Pending follow-ups', prompt: 'Which mothers need follow-up?' },
    ];
  }
  if (lastToolName === 'get_cohort_risk_status') {
    return [
      { label: 'Inspect second patient', prompt: 'Tell me more about the second patient.' },
      { label: 'Daily task summary', prompt: 'Generate daily task summary.' },
    ];
  }
  if (lastToolName === 'get_patient_ml_risk') {
    return [
      { label: 'All mothers at risk', prompt: 'Are any mothers at risk today?' },
      { label: 'Pending follow-ups', prompt: 'Which mothers need follow-up?' },
    ];
  }
  return [
    { label: 'Mothers at risk today', prompt: 'Are any mothers at risk today?' },
    { label: 'Assigned mothers', prompt: 'Show my assigned mothers.' },
    { label: 'Daily task summary', prompt: 'Generate daily task summary.' },
    { label: 'Priority follow-ups', prompt: 'Which mothers need follow-up?' },
  ];
}

export { ShieldAlert, Sparkles };
