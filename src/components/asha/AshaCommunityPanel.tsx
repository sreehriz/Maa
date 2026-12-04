import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldAlert,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { CommunityMessage } from '@/types/community';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';

function formatMessageTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateSeparator(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);

  const today = new Date();
  const todayKey = today.toISOString().slice(0, 10);
  const yesterday = new Date(today.getTime() - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const dateKey = dt.toISOString().slice(0, 10);

  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterday) return 'Yesterday';

  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function AshaCommunityPanel() {
  const { isDark } = useTheme();
  const {
    activeAshaId,
    activeWorker,
    activeWorkersDirectory,
    communityMessages,
    latestCommunityMessage,
    isCommunityLoading,
    communitySyncError,
    communityBackendMode,
    communityConnectionState,
    sendCommunityMessage,
    retryCommunityMessage,
    markCommunityAsRead,
  } = useMotherStore();

  const [draftText, setDraftText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [showMembersDrawer, setShowMembersDrawer] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    markCommunityAsRead();
  }, [communityMessages.length, markCommunityAsRead]);

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [communityMessages.length]);

  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
    }
    function handleOffline() {
      setIsOnline(false);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const groupedByDate = useMemo(() => {
    const groups: Array<{
      dateLabel: string;
      messages: CommunityMessage[];
    }> = [];
    for (const msg of communityMessages) {
      const label = formatDateSeparator(msg.createdAt);
      const last = groups[groups.length - 1];
      if (!last || last.dateLabel !== label) {
        groups.push({ dateLabel: label, messages: [msg] });
      } else {
        last.messages.push(msg);
      }
    }
    return groups;
  }, [communityMessages]);

  async function submitMessage() {
    const text = draftText.trim();
    if (!text || isSending) return;
    setIsSending(true);
    setSendError(null);
    try {
      await sendCommunityMessage(text, false);
      setDraftText('');
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Unable to send message locally.'
      );
    } finally {
      setIsSending(false);
    }
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void submitMessage();
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submitMessage();
    }
  }

  async function handleRetry(messageId: string) {
    if (retryingId) return;
    setRetryingId(messageId);
    setSendError(null);
    try {
      await retryCommunityMessage(messageId);
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Retry failed. Please try again.'
      );
    } finally {
      setRetryingId(null);
    }
  }

  const senderDisplayName = activeWorker?.name ?? activeAshaId;

  return (
    <section
      aria-labelledby="asha-community-heading"
      className={[
        'rounded-3xl border overflow-hidden flex flex-col theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.06)]',
      ].join(' ')}
    >
      {/* WhatsApp-Style Group Header */}
      <header
        className={[
          'px-5 py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3',
          isDark
            ? 'border-white/10 bg-[#171717]'
            : 'border-[#EADBD2] bg-gradient-to-r from-[#FFF4DE] via-[#FFE8C4]/55 to-[#FFDDDD]/35',
        ].join(' ')}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={[
              'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl',
              isDark
                ? 'bg-[#FFE8C4]/18 text-[#FFE8C4] border border-[#FFE8C4]/35'
                : 'bg-[#FFE8C4] text-[#49383D] ring-1 ring-[#e8c68f]',
            ].join(' ')}
          >
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="min-w-0 space-y-0.5">
            <h2
              id="asha-community-heading"
              className={[
                'font-display-heading text-[20px] leading-[1.3] text-[var(--text-primary)] truncate',
                isDark ? 'font-semibold' : 'font-bold',
              ].join(' ')}
            >
              Mother — ASHA Community
            </h2>
            <p className="text-[13px] leading-[1.5] text-[var(--text-muted)]">
              A shared space for ASHA workers to communicate, coordinate and
              support one another.
            </p>
            {latestCommunityMessage && (
              <p className="text-[12px] text-[var(--text-muted)] truncate">
                Latest: <span className="font-medium text-[var(--text-primary)]">{latestCommunityMessage.senderName} ({latestCommunityMessage.senderId})</span>{' '}
                — {latestCommunityMessage.content}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={[
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium border',
              isOnline
                ? isDark
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                  : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]'
                : isDark
                  ? 'border-[#FFCED8]/40 bg-[#FFCED8]/15 text-[#FFCED8]'
                  : 'border-[#e3a3ad] bg-[#FFDDDD] text-[#7c2937]',
            ].join(' ')}
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {!isOnline || communityConnectionState === 'offline'
                ? 'Offline Mode — Cached Locally'
                : communityBackendMode === 'supabase-realtime'
                  ? communityConnectionState === 'connected'
                    ? 'Supabase Realtime Connected'
                    : communityConnectionState === 'error'
                      ? 'Realtime Reconnecting…'
                      : 'Connecting Supabase Realtime…'
                  : 'Cross-Tab Sync (Local Fallback)'}
            </span>
          </span>

          <button
            type="button"
            onClick={() => setShowMembersDrawer((prev) => !prev)}
            className={[
              'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[13px] font-medium transition-colors focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#333333]'
                : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFF4DE]',
            ].join(' ')}
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{activeWorkersDirectory.length} Members</span>
          </button>
        </div>
      </header>

      {/* Operational Privacy & Offline Sync Guardrail */}
      <div
        className={[
          'px-5 py-2.5 border-b flex items-center gap-2 text-[13px]',
          isDark
            ? 'border-white/10 bg-[#212121] text-[#9B9B9B]'
            : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#806D70]',
        ].join(' ')}
      >
        <ShieldAlert className="h-4 w-4 shrink-0 text-[#FFE8C4]" aria-hidden="true" />
        <span>
          Share general coordination updates only — do not post patient names,
          phone numbers, or private clinical records.{' '}
          {communityBackendMode === 'supabase-realtime'
            ? 'Messages sync live across devices via Supabase Realtime.'
            : 'Using BroadcastChannel + localStorage fallback across same-origin localhost tabs (add Supabase credentials in .env.local for cross-port/cross-device sync).'}
        </span>
      </div>

      {/* Main Split: Chat Canvas + Optional Members Drawer */}
      <div className="flex flex-1 min-h-[460px] max-h-[600px]">
        {/* Scrollable Chat History */}
        <div
          className={[
            'flex-1 flex flex-col min-w-0',
            isDark
              ? 'bg-[#212121]'
              : 'bg-gradient-to-b from-[#FFF4DE]/35 via-[#FFFFFF] to-[#FFE8C4]/20',
          ].join(' ')}
        >
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
            {isCommunityLoading ? (
              <div
                role="status"
                className="h-full flex flex-col items-center justify-center text-center py-12 px-4 space-y-3"
              >
                <Loader2
                  className="h-7 w-7 animate-spin text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <p className="text-[14px] text-[var(--text-muted)]">
                  Loading ASHA Community conversation…
                </p>
              </div>
            ) : communityMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4 space-y-3">
                <div
                  className={[
                    'flex h-14 w-14 items-center justify-center rounded-2xl',
                    isDark
                      ? 'bg-[#2A2A2A] text-[#FFE8C4]'
                      : 'bg-[#FFF4DE] text-[#49383D] border border-[#EADBD2]',
                  ].join(' ')}
                >
                  <MessageCircle className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="space-y-1 max-w-md">
                  <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">
                    Start the ASHA Community conversation
                  </h3>
                  <p className="text-[14px] leading-[1.6] text-[var(--text-muted)]">
                    No messages yet. Post a field coordination update as{' '}
                    <span className="font-mono font-medium text-[var(--text-primary)]">
                      {activeAshaId}
                    </span>{' '}
                    — messages sync across open sessions and persist across reloads.
                  </p>
                </div>
              </div>
            ) : (
              groupedByDate.map((group) => (
                <div key={group.dateLabel} className="space-y-3">
                  {/* Date Separator */}
                  <div className="flex justify-center">
                    <span
                      className={[
                        'rounded-full px-3 py-0.5 text-[12px] font-medium border',
                        isDark
                          ? 'border-white/10 bg-[#2A2A2A] text-[#9B9B9B]'
                          : 'border-[#EADBD2] bg-white text-[#806D70]',
                      ].join(' ')}
                    >
                      {group.dateLabel}
                    </span>
                  </div>

                  {/* Message Bubbles */}
                  <div className="space-y-2.5">
                    {group.messages.map((msg) => {
                      const isMine = msg.senderId === activeAshaId;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${
                            isMine ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div
                            className={[
                              'max-w-[85%] sm:max-w-[72%] rounded-2xl px-4 py-2.5 space-y-1.5 border shadow-sm',
                              isMine
                                ? isDark
                                  ? 'rounded-tr-sm border-[#FFE8C4]/30 bg-[#32302B] text-[#ECECEC]'
                                  : 'rounded-tr-sm border-[#e8c68f] bg-[#FFE8C4]/85 text-[#49383D]'
                                : isDark
                                  ? 'rounded-tl-sm border-white/10 bg-[#2A2A2A] text-[#ECECEC]'
                                  : 'rounded-tl-sm border-[#EADBD2] bg-white text-[#49383D]',
                            ].join(' ')}
                          >
                            <div className="flex flex-wrap items-center gap-2 text-[12px]">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {isMine ? `${msg.senderName} (You)` : msg.senderName}
                              </span>
                              <span
                                className={[
                                  'font-mono rounded-md px-1.5 py-0.5 text-[11px]',
                                  isDark
                                    ? 'bg-[#171717] text-[#FFE8C4]'
                                    : 'bg-[#FFF4DE] text-[#806D70]',
                                ].join(' ')}
                              >
                                {msg.senderId}
                              </span>
                              <span className="text-[11px] text-[var(--text-muted)]">
                                • {msg.senderRole}
                              </span>
                            </div>

                            <p className="text-[15px] leading-[1.55] whitespace-pre-wrap break-words">
                              {msg.content}
                            </p>

                            <div className="flex items-center justify-end gap-2 text-[11px] text-[var(--text-muted)]">
                              <span>{formatMessageTime(msg.createdAt)}</span>
                              {isMine && msg.deliveryStatus === 'sending' && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  Sending…
                                </span>
                              )}
                              {isMine && msg.deliveryStatus === 'sent' && (
                                <span className="inline-flex items-center gap-1">
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                  Sent live
                                </span>
                              )}
                              {isMine && msg.deliveryStatus === 'sent-local' && (
                                <span className="inline-flex items-center gap-1">
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                  Saved locally
                                </span>
                              )}
                              {isMine && msg.deliveryStatus === 'failed' && (
                                <button
                                  type="button"
                                  onClick={() => void handleRetry(msg.id)}
                                  disabled={retryingId === msg.id}
                                  className="inline-flex items-center gap-1 text-[#FFCED8] font-medium underline cursor-pointer"
                                >
                                  <AlertCircle className="h-3 w-3" aria-hidden="true" />
                                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                  <span>
                                    {retryingId === msg.id
                                      ? 'Retrying...'
                                      : 'Failed — Retry'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
            <div ref={bottomAnchorRef} />
          </div>

          {(sendError || communitySyncError) && (
            <div
              role="alert"
              className={`mx-4 mb-2 rounded-xl border px-3 py-2 text-[13px] ${
                isDark
                  ? 'border-[#FFCED8]/40 bg-[#FFCED8]/12 text-[#ECECEC]'
                  : 'border-[#e3a3ad] bg-[#FFDDDD]/60 text-[#49383D]'
              }`}
            >
              {sendError || communitySyncError}
            </div>
          )}

          {/* Message Composer */}
          <form
            onSubmit={handleFormSubmit}
            className={[
              'p-3 sm:p-4 border-t space-y-2',
              isDark
                ? 'border-white/10 bg-[#171717]'
                : 'border-[#EADBD2] bg-white',
            ].join(' ')}
          >
            <div className="flex items-end gap-2.5">
              <textarea
                rows={2}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
                placeholder={`Write a message to ASHA Community as ${senderDisplayName} (${activeAshaId})…`}
                aria-label="Community message text"
                className={[
                  'flex-1 resize-none rounded-2xl border px-4 py-2.5 text-[15px] leading-[1.45] focus-brand',
                  isDark
                    ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] placeholder:text-[#9B9B9B]/70'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/40 text-[#49383D] placeholder:text-[#806D70]/70',
                ].join(' ')}
              />
              <button
                type="submit"
                disabled={!draftText.trim() || isSending}
                aria-label="Send community message"
                className={[
                  'inline-flex h-11 items-center gap-2 rounded-2xl px-4 text-[14px] font-medium transition-colors focus-brand disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed shrink-0',
                  isDark
                    ? 'bg-[#FFE8C4] text-[#212121] hover:bg-[#FFF4DE]'
                    : 'bg-[#FFE8C4] text-[#49383D] border border-[#e8c68f] hover:bg-[#FFCED8]/70',
                ].join(' ')}
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{isSending ? 'Sending...' : 'Send'}</span>
              </button>
            </div>
            <p className="text-[12px] text-[var(--text-muted)]">
              Authenticated sender:{' '}
              <span className="font-mono font-medium text-[var(--text-primary)]">
                {activeAshaId}
              </span>{' '}
              ({senderDisplayName}). Press Enter to send, Shift+Enter for new line.
            </p>
          </form>
        </div>

        {/* Members Side Drawer */}
        {showMembersDrawer && (
          <aside
            aria-label="ASHA Community members"
            className={[
              'w-72 border-l flex flex-col shrink-0',
              isDark
                ? 'border-white/10 bg-[#171717]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/35',
            ].join(' ')}
          >
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                Community Members ({activeWorkersDirectory.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowMembersDrawer(false)}
                aria-label="Close members list"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] px-4">
              {activeWorkersDirectory.map((member) => (
                <li key={member.workerId} className="py-2.5 text-[13px] space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {member.name}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                      {member.workerId}
                    </span>
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)] flex items-center justify-between">
                    <span>{member.village}</span>
                    <span>{member.assignedPatientsCount} patients</span>
                  </div>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </section>
  );
}
