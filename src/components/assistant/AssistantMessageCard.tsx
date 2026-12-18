import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AssistantInteractiveCards } from '@/components/assistant/AssistantInteractiveCards';
import { SafeMarkdownText } from '@/components/assistant/SafeMarkdownText';
import { useTheme } from '@/hooks/useTheme';
import type {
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
  onQuickAction?: (promptText: string) => void;
  onSpeakMessage?: (text: string, languageCode: AssistantLanguageCode) => void;
  onStopSpeaking?: () => void;
  onPauseSpeaking?: () => void;
  onResumeSpeaking?: () => void;
  isSpeakingThisMessage?: boolean;
  isPausedThisMessage?: boolean;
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

export function AssistantMessageCard({
  message,
  portal,
  isBusy,
  onConfirmAction,
  onCancelAction,
  onRetryMessage,
  onQuickAction,
  onSpeakMessage,
  onStopSpeaking,
  onPauseSpeaking,
  onResumeSpeaking,
  isSpeakingThisMessage = false,
  isPausedThisMessage = false,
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

        {isUser ? (
          <p className="whitespace-pre-wrap text-[15px] leading-[1.6]">{message.text}</p>
        ) : (
          <SafeMarkdownText text={message.text} />
        )}

        {resp?.actions && resp.actions.length > 0 && (
          <div className="mt-2 space-y-2">
            {resp.actions.map((act, idx) => (
              <AssistantInteractiveCards
                key={`${act.tool_name}-${idx}`}
                action={act}
                portal={portal}
                isDark={isDark}
                isBusy={isBusy}
                onQuickAction={(promptText) => onQuickAction?.(promptText)}
              />
            ))}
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
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {isSpeakingThisMessage ? (
              <>
                {isPausedThisMessage ? (
                  onResumeSpeaking && (
                    <button
                      type="button"
                      onClick={onResumeSpeaking}
                      className={[
                        'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors focus-brand cursor-pointer',
                        isDark
                          ? 'border-white/15 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                          : 'border-[#EADBD2] bg-[#FFF4DE] text-[#49383D] hover:bg-[#FFE8C4]',
                      ].join(' ')}
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Resume</span>
                    </button>
                  )
                ) : (
                  onPauseSpeaking && (
                    <button
                      type="button"
                      onClick={onPauseSpeaking}
                      className={[
                        'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors focus-brand cursor-pointer',
                        isDark
                          ? 'border-white/15 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                          : 'border-[#EADBD2] bg-[#FFF4DE] text-[#49383D] hover:bg-[#FFE8C4]',
                      ].join(' ')}
                    >
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      <span>Pause</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => onStopSpeaking?.()}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors focus-brand cursor-pointer',
                    isDark
                      ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                      : 'border-[#EADBD2] bg-[#FFF4DE]/80 text-[#49383D] hover:bg-[#FFE8C4]/70',
                  ].join(' ')}
                >
                  <VolumeX className="h-3 w-3" aria-hidden="true" />
                  <span>Stop audio</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-label="Replay audio"
                disabled={!voiceOutputSupported}
                onClick={() => {
                  const lang =
                    (resp?.language?.active_language as AssistantLanguageCode | undefined) ?? 'en';
                  onSpeakMessage(resp?.speech_text ?? message.text, lang);
                }}
                className={[
                  'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors focus-brand cursor-pointer disabled:opacity-45',
                  isDark
                    ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/80 text-[#49383D] hover:bg-[#FFE8C4]/70',
                ].join(' ')}
              >
                <Volume2 className="h-3 w-3" aria-hidden="true" />
                <span>Replay</span>
              </button>
            )}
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
