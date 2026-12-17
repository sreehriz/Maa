import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  HelpCircle,
  Lock,
  RefreshCw,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type {
  AssistantActionRecord,
  AssistantChatMessage,
  AssistantLanguageCode,
  AssistantPortalType,
} from '@/types/assistant';

interface AssistantMessageCardProps {
  message: AssistantChatMessage;
  portal: AssistantPortalType;
  isBusy: boolean;
  onConfirmAction: (sourceMessageId: string, confirmationToken: string) => void;
  onCancelAction: (sourceMessageId: string) => void;
  onRetryMessage: (retryText: string) => void;
  onSpeakMessage?: (text: string, languageCode: AssistantLanguageCode) => void;
  onStopSpeaking?: () => void;
  isSpeakingThisMessage?: boolean;
  voiceOutputSupported?: boolean;
}

function formatTime(iso: string): string {
  try {
    const dt = new Date(iso);
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderStructuredActionSummary(action: AssistantActionRecord, isDark: boolean) {
  const result = action.result;

  const badgeTone =
    action.status === 'executed'
      ? isDark
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : action.status === 'awaiting_confirmation'
        ? isDark
          ? 'bg-amber-500/20 text-amber-200 border-amber-400/30'
          : 'bg-[#FFE8C4]/80 text-[#49383D] border-[#e8c68f]'
        : isDark
          ? 'bg-rose-500/20 text-rose-200 border-rose-400/30'
          : 'bg-[#FFDDDD] text-[#7c2937] border-[#e3a3ad]';

  const statusLabel =
    action.status === 'executed'
      ? action.action_class === 'READ'
        ? 'Verified Read'
        : 'Saved'
      : action.status === 'awaiting_confirmation'
        ? 'Awaiting Confirmation'
        : action.status === 'denied'
          ? 'Permission Denied'
          : action.status === 'blocked'
            ? 'Blocked by Policy'
            : 'Action Failed';

  const missingFields =
    result && Array.isArray(result.missing_fields)
      ? (result.missing_fields as string[])
      : [];
  const appointments =
    result && Array.isArray(result.appointments)
      ? (result.appointments as Array<Record<string, unknown>>)
      : [];
  const visits =
    result && Array.isArray(result.visits)
      ? (result.visits as Array<Record<string, unknown>>)
      : [];
  const checklist =
    result && Array.isArray(result.checklist)
      ? (result.checklist as string[])
      : [];

  return (
    <div
      key={`${action.tool_name}-${action.summary}`}
      className={[
        'mt-2 rounded-2xl border p-3 text-[13px] leading-[1.45]',
        isDark
          ? 'border-white/10 bg-[#171717] text-[#ECECEC]'
          : 'border-[#EADBD2] bg-[#FFF4DE]/65 text-[#49383D]',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <ClipboardList className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
          <span className="font-mono text-[12px]">{action.tool_name}</span>
        </span>
        <span
          className={[
            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
            badgeTone,
          ].join(' ')}
        >
          {action.status === 'executed' && (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          )}
          {action.status === 'denied' && (
            <Lock className="h-3 w-3" aria-hidden="true" />
          )}
          {statusLabel}
        </span>
      </div>

      <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">{action.summary}</p>

      {appointments.length > 0 && (
        <ul className="mt-2 space-y-1">
          {appointments.slice(0, 3).map((apt, idx) => (
            <li
              key={`${String(apt.appointment_code ?? idx)}`}
              className="flex items-center gap-2 text-[12px]"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
              <span>
                <strong>{String(apt.date ?? '')}</strong> — {String(apt.location ?? 'Clinic')} (
                {String(apt.status ?? 'scheduled')})
              </span>
            </li>
          ))}
        </ul>
      )}

      {visits.length > 0 && (
        <ul className="mt-2 space-y-1">
          {visits.slice(0, 3).map((vis, idx) => (
            <li key={`${String(vis.visit_id ?? idx)}`} className="text-[12px]">
              <strong>{String(vis.visit_date ?? '')}</strong> · {String(vis.visit_type ?? '')}
              {vis.systolic_bp ? ` · BP ${String(vis.systolic_bp)}/${String(vis.diastolic_bp)}` : ''}
            </li>
          ))}
        </ul>
      )}

      {checklist.length > 0 && (
        <ul className="mt-2 list-disc pl-4 space-y-0.5 text-[12px]">
          {checklist.slice(0, 4).map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}

      {missingFields.length > 0 && (
        <div className="mt-2 text-[12px]">
          <span className="font-medium">Missing / unrecorded fields:</span>{' '}
          <span className="font-mono">{missingFields.join(', ')}</span>
        </div>
      )}
    </div>
  );
}

export function AssistantMessageCard({
  message,
  portal,
  isBusy,
  onConfirmAction,
  onCancelAction,
  onRetryMessage,
  onSpeakMessage,
  onStopSpeaking,
  isSpeakingThisMessage = false,
  voiceOutputSupported = false,
}: AssistantMessageCardProps) {
  const { isDark } = useTheme();
  const isUser = message.role === 'user';
  const resp = message.response;

  const isEscalated =
    resp?.status === 'escalated' || resp?.safety_flags.danger_sign_escalated;
  const isClarification = resp?.status === 'clarification_needed';
  const isDenied = resp?.status === 'denied';
  const isUnavailable =
    message.errorType === 'offline' ||
    resp?.status === 'offline_unavailable' ||
    resp?.status === 'provider_unavailable';
  const isFailed =
    Boolean(message.errorType && message.errorType !== 'offline') ||
    resp?.status === 'error';
  const isOutOfScope = resp?.status === 'out_of_scope';
  const isCompletedAiOnly =
    !isUser &&
    resp?.status === 'completed' &&
    (!resp.actions || resp.actions.length === 0) &&
    !isEscalated;
  const awaitingConfirmation =
    resp?.status === 'awaiting_confirmation' &&
    Boolean(resp.confirmation_token) &&
    !message.confirmationResolution;

  const userBubbleClasses =
    portal === 'mother'
      ? isDark
        ? 'bg-[#FFCED8]/20 border border-[#FFCED8]/40 text-[#ECECEC]'
        : 'bg-[#FFDDDD] border border-[#f3c4c4] text-[#49383D]'
      : isDark
        ? 'bg-[#FFE8C4]/20 border border-[#FFE8C4]/40 text-[#ECECEC]'
        : 'bg-[#FFE8C4] border border-[#ebd0a4] text-[#49383D]';

  const assistantBubbleClasses = isEscalated
    ? isDark
      ? 'bg-rose-950/55 border-rose-400/50 text-[#ECECEC]'
      : 'bg-[#FFDDDD] border-[#d97788] text-[#49383D]'
    : isDark
      ? 'bg-[#2A2A2A] border-white/12 text-[#ECECEC]'
      : 'bg-white border-[#EADBD2] text-[#49383D]';

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <article
        className={[
          'max-w-[92%] sm:max-w-[82%] rounded-2xl border px-4 py-3 shadow-xs transition-colors',
          isUser ? userBubbleClasses : assistantBubbleClasses,
        ].join(' ')}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] mb-1">
          <span className="font-semibold uppercase tracking-wide">
            {isUser
              ? 'You'
              : portal === 'mother'
                ? 'MOTHER Assistant'
                : 'ASHA Coordinator Assistant'}
          </span>
          <div className="flex items-center gap-2">
            {resp?.language && !isUser && (
              <span
                className={[
                  'rounded-full px-2 py-0.5 text-[10px] border',
                  isDark
                    ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/70 text-[#806D70]',
                ].join(' ')}
              >
                {resp.language.language_name}
                {resp.language.is_mixed_language ? ' · Mixed' : ''}
              </span>
            )}
            <time dateTime={message.timestampIso}>{formatTime(message.timestampIso)}</time>
          </div>
        </div>

        {isClarification && (
          <div
            className={[
              'mb-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
              isDark
                ? 'border-[#FFE8C4]/35 bg-[#FFE8C4]/15 text-[#FFE8C4]'
                : 'border-[#e8c68f] bg-[#FFE8C4]/70 text-[#49383D]',
            ].join(' ')}
          >
            <HelpCircle className="h-3 w-3" aria-hidden="true" />
            <span>Clarification needed</span>
          </div>
        )}

        {isDenied && (
          <div
            className={[
              'mb-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
              isDark
                ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                : 'border-[#e3a3ad] bg-[#FFDDDD] text-[#7c2937]',
            ].join(' ')}
          >
            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
            <span>Action restricted by policy</span>
          </div>
        )}

        {isUnavailable && (
          <div
            className={[
              'mb-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
              isDark
                ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900',
            ].join(' ')}
          >
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            <span>
              {message.errorType === 'offline' || resp?.status === 'offline_unavailable'
                ? 'Offline · Service Unavailable'
                : 'AI Service Temporarily Unavailable'}
            </span>
          </div>
        )}

        {isFailed && (
          <div
            className={[
              'mb-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
              isDark
                ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                : 'border-[#e3a3ad] bg-[#FFDDDD] text-[#7c2937]',
            ].join(' ')}
          >
            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
            <span>Request Failed · No Changes Applied</span>
          </div>
        )}

        {isOutOfScope && (
          <div
            className={[
              'mb-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
              isDark
                ? 'border-white/15 bg-[#171717] text-[#9B9B9B]'
                : 'border-[#EADBD2] bg-[#FFF4DE] text-[#806D70]',
            ].join(' ')}
          >
            <HelpCircle className="h-3 w-3" aria-hidden="true" />
            <span>Out of Maternal Scope</span>
          </div>
        )}

        {isCompletedAiOnly && (
          <div
            className={[
              'mb-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
              isDark
                ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800',
            ].join(' ')}
          >
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            <span>AI Response Generated</span>
          </div>
        )}

        <p className="whitespace-pre-wrap text-[15px] leading-[1.6]">{message.text}</p>

        {resp?.actions && resp.actions.length > 0 && (
          <div className="mt-2 space-y-2">
            {resp.actions.map((act) => renderStructuredActionSummary(act, isDark))}
          </div>
        )}

        {awaitingConfirmation && resp?.confirmation_token && (
          <div
            className={[
              'mt-3 rounded-2xl border p-3 space-y-2.5',
              isDark
                ? 'border-[#FFE8C4]/35 bg-[#171717]'
                : 'border-[#e8c68f] bg-[#FFF4DE]',
            ].join(' ')}
          >
            <p className="text-[13px] font-medium flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>Explicit confirmation required before proceeding:</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onConfirmAction(message.id, resp.confirmation_token!)}
                className={[
                  'rounded-xl px-3.5 py-1.5 text-[13px] font-medium transition-colors focus-brand cursor-pointer disabled:opacity-50',
                  portal === 'mother'
                    ? 'bg-[#FFCED8] text-[#49383D] hover:bg-[#f6b8c6]'
                    : 'bg-[#FFE8C4] text-[#49383D] hover:bg-[#f6d9a8]',
                ].join(' ')}
              >
                Confirm &amp; Proceed
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onCancelAction(message.id)}
                className={[
                  'rounded-xl border px-3.5 py-1.5 text-[13px] font-medium transition-colors focus-brand cursor-pointer disabled:opacity-50',
                  isDark
                    ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                    : 'border-[#EADBD2] bg-white text-[#806D70] hover:text-[#49383D]',
                ].join(' ')}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {message.confirmationResolution && (
          <p className="mt-2 text-[12px] italic text-[var(--text-muted)]">
            {message.confirmationResolution === 'confirmed'
              ? 'Confirmed by user.'
              : 'Cancelled by user.'}
          </p>
        )}

        {resp?.source_references && resp.source_references.length > 0 && (
          <div className="mt-2.5 pt-2 border-t border-black/10 dark:border-white/10 flex flex-wrap gap-1.5">
            {resp.source_references.map((src) => (
              <span
                key={src.source_id}
                className={[
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px]',
                  isDark
                    ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/70 text-[#806D70]',
                ].join(' ')}
              >
                <BookOpen className="h-3 w-3" aria-hidden="true" />
                <span>
                  {src.title} ({src.publishing_organisation ?? src.approved_by}
                  {src.section_or_page ? ` · ${src.section_or_page}` : ''})
                </span>
              </span>
            ))}
          </div>
        )}

        {!isUser && message.text.trim() && onSpeakMessage && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!voiceOutputSupported && !isSpeakingThisMessage}
              onClick={() => {
                if (isSpeakingThisMessage && onStopSpeaking) {
                  onStopSpeaking();
                } else {
                  const lang = (resp?.language?.active_language as AssistantLanguageCode | undefined) ?? 'en';
                  onSpeakMessage(message.text, lang);
                }
              }}
              className={[
                'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors focus-brand cursor-pointer disabled:opacity-45',
                isDark
                  ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/80 text-[#49383D] hover:bg-[#FFE8C4]/70',
              ].join(' ')}
            >
              {isSpeakingThisMessage ? (
                <>
                  <VolumeX className="h-3 w-3" aria-hidden="true" />
                  <span>Stop audio</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                  <span>Read aloud</span>
                </>
              )}
            </button>
          </div>
        )}

        {message.retryableInputText && (
          <div className="mt-2.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRetryMessage(message.retryableInputText!)}
              className={[
                'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-colors focus-brand cursor-pointer disabled:opacity-50',
                isDark
                  ? 'border-white/15 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                  : 'border-[#EADBD2] bg-[#FFF4DE] text-[#49383D] hover:bg-[#FFE8C4]',
              ].join(' ')}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry sending</span>
            </button>
          </div>
        )}
      </article>
    </div>
  );
}
