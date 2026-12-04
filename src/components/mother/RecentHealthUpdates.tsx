import { ArrowRight, FileText } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { HealthUpdateItem } from '@/types/mother';

interface RecentHealthUpdatesProps {
  updates: HealthUpdateItem[];
  onViewAll?: () => void;
  showAll?: boolean;
}

export function RecentHealthUpdates({
  updates,
  onViewAll,
  showAll = false,
}: RecentHealthUpdatesProps) {
  const { isDark } = useTheme();
  const visibleUpdates = showAll ? updates : updates.slice(0, 3);

  return (
    <section
      aria-labelledby="recent-health-updates-heading"
      className={[
        'rounded-3xl border p-6 space-y-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3
            id="recent-health-updates-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            Recent health updates
          </h3>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Sample log entries for demonstration preview
          </p>
        </div>

        {onViewAll && !showAll && (
          <button
            type="button"
            onClick={onViewAll}
            className={[
              'inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer shrink-0',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/75 text-[#49383D] hover:bg-[#FFCED8]/55',
            ].join(' ')}
          >
            <span>View all</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <ul
        className={`bullet-list divide-y ${
          isDark ? 'divide-white/10' : 'divide-[#EADBD2]/75'
        }`}
      >
        {visibleUpdates.map((entry) => (
          <li
            key={entry.id}
            className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span
                className={[
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[var(--text-primary)]',
                  isDark
                    ? 'bg-[#171717] border-white/10'
                    : 'bg-[#FFF4DE] border-[#EADBD2]/80',
                ].join(' ')}
                aria-hidden="true"
              >
                <FileText className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)] truncate">
                  {entry.recordType}
                </p>
                <p className="text-[14px] font-normal leading-[1.43] text-[var(--text-muted)]">
                  {entry.date} • {entry.recordedBy}
                </p>
              </div>
            </div>

            <span
              className={[
                'shrink-0 rounded-xl border px-3 py-1.5 text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]',
                isDark
                  ? 'bg-[#171717] border-[#FFCED8]/30'
                  : 'bg-[#FFDDDD]/55 border-[#FFCED8]/60',
              ].join(' ')}
            >
              {entry.value}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
