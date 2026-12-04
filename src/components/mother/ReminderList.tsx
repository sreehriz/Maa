import { AlertTriangle, Bell, Info } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { ReminderItem } from '@/types/mother';

interface ReminderListProps {
  reminders: ReminderItem[];
}

export function ReminderList({ reminders }: ReminderListProps) {
  const { isDark } = useTheme();

  return (
    <section
      aria-labelledby="reminders-heading"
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
            id="reminders-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            Reminders &amp; notifications
          </h3>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Sample informational reminders are visually separated from urgent medical alerts.
          </p>
        </div>

        {/* Visual distinction legend */}
        <div className="flex flex-wrap items-center gap-2 text-[14px] leading-[1.43]">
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
          <span
            className={[
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium',
              isDark
                ? 'bg-[#FFCED8]/15 border-[#FFCED8]/40 text-[#FFCED8]'
                : 'bg-[#FFDDDD]/80 border-[#e3a3ad] text-[#7c2937]',
            ].join(' ')}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Urgent Alert</span>
          </span>
        </div>
      </div>

      <ul className="bullet-list space-y-[6px]">
        {reminders.map((item) => {
          const isUrgent = item.category === 'urgent';

          return (
            <li
              key={item.id}
              className={[
                'rounded-2xl border p-4 flex items-start gap-3.5 transition-colors',
                isUrgent
                  ? isDark
                    ? 'border-[#FFCED8]/45 bg-[#FFCED8]/10'
                    : 'border-[#e3a3ad] bg-[#FFDDDD]/55'
                  : isDark
                    ? 'border-white/10 bg-[#171717]/90'
                    : 'border-[#EADBD2]/85 bg-[#FFF4DE]/45',
              ].join(' ')}
            >
              <span
                className={[
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                  isUrgent
                    ? isDark
                      ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                      : 'bg-[#FFCED8] text-[#7c2937]'
                    : isDark
                      ? 'bg-[#2A2A2A] border border-white/10 text-[#ECECEC]'
                      : 'bg-white border border-[#EADBD2] text-[#49383D]',
                ].join(' ')}
                aria-hidden="true"
              >
                {isUrgent ? (
                  <AlertTriangle className="h-4.5 w-4.5" />
                ) : (
                  <Bell className="h-4.5 w-4.5" />
                )}
              </span>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-[16px] font-semibold leading-[1.4] text-[var(--text-primary)]">
                      {item.title}
                    </h4>
                    {item.unread && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isDark ? 'bg-[#FFCED8]' : 'bg-[#e06c84]'
                        }`}
                        aria-label="Unread"
                      />
                    )}
                  </div>
                  <span
                    className={[
                      'rounded-full px-2.5 py-0.5 text-[14px] font-medium leading-[1.43]',
                      isUrgent
                        ? isDark
                          ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                          : 'bg-[#FFCED8] text-[#7c2937]'
                        : isDark
                          ? 'bg-[#2A2A2A] border border-white/10 text-[#9B9B9B]'
                          : 'bg-white border border-[#EADBD2] text-[#806D70]',
                    ].join(' ')}
                  >
                    {isUrgent ? 'Urgent Medical Alert' : `Reminder • ${item.dateLabel}`}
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

      <div
        className={[
          'rounded-2xl border border-dashed px-4 py-3 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]',
          isDark
            ? 'border-white/15 bg-[#171717]/70'
            : 'border-[#EADBD2] bg-[#FFF4DE]/35',
        ].join(' ')}
      >
        <strong className="font-semibold text-[var(--text-primary)]">
          No active urgent medical alerts:
        </strong>{' '}
        Urgent alerts (highlighted with an alert badge and border) will appear here in future
        releases if flagged by your ASHA worker or care team.
      </div>
    </section>
  );
}
