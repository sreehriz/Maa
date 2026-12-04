import { AlertTriangle, Bell, Info } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { AshaNotificationItem } from '@/types/asha';

interface AshaNotificationsPanelProps {
  notifications: AshaNotificationItem[];
}

export function AshaNotificationsPanel({ notifications }: AshaNotificationsPanelProps) {
  const { isDark } = useTheme();

  return (
    <section
      aria-labelledby="asha-notifications-heading"
      className={[
        'rounded-3xl border p-6 space-y-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3
            id="asha-notifications-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            Alerts &amp; notifications
          </h3>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Follow-up alerts are visually separated from routine schedule notices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[14px] leading-[1.43]">
          <span
            className={[
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium',
              isDark
                ? 'bg-[#FFCED8]/15 border-[#FFCED8]/40 text-[#FFCED8]'
                : 'bg-[#FFDDDD]/80 border-[#e3a3ad] text-[#7c2937]',
            ].join(' ')}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Flagged Case</span>
          </span>
          <span
            className={[
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-normal',
              isDark
                ? 'bg-[#171717] border-white/12 text-[#ECECEC]'
                : 'bg-[#FFF4DE] border-[#EADBD2] text-[#49383D]',
            ].join(' ')}
          >
            <Info className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            <span>Informational</span>
          </span>
        </div>
      </div>

      <ul className="bullet-list space-y-[6px]">
        {notifications.map((item) => {
          const isFlagged = item.category === 'flagged';

          return (
            <li
              key={item.id}
              className={[
                'rounded-2xl border p-4 flex items-start gap-3.5 transition-colors',
                isFlagged
                  ? isDark
                    ? 'border-[#FFCED8]/45 bg-[#FFCED8]/10'
                    : 'border-[#e3a3ad] bg-[#FFDDDD]/45'
                  : isDark
                    ? 'border-white/10 bg-[#171717]/90'
                    : 'border-[#EADBD2]/85 bg-[#FFF4DE]/45',
              ].join(' ')}
            >
              <span
                className={[
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                  isFlagged
                    ? isDark
                      ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                      : 'bg-[#FFCED8] text-[#7c2937]'
                    : isDark
                      ? 'bg-[#2A2A2A] border border-white/10 text-[#ECECEC]'
                      : 'bg-white border border-[#EADBD2] text-[#49383D]',
                ].join(' ')}
                aria-hidden="true"
              >
                {isFlagged ? (
                  <AlertTriangle className="h-4.5 w-4.5" />
                ) : (
                  <Bell className="h-4.5 w-4.5" />
                )}
              </span>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-[16px] font-semibold leading-[1.4] text-[var(--text-primary)]">
                      {item.title}
                    </h4>
                    {item.unread && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isDark ? 'bg-[#FFCED8]' : 'bg-[#7c2937]'
                        }`}
                        aria-label="Unread"
                      />
                    )}
                  </div>
                  <span className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                    {item.timeLabel}
                  </span>
                </div>

                <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
                  {item.description}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
