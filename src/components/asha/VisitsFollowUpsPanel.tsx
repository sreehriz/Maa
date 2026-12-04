import { useState } from 'react';
import { CalendarClock, ClipboardPlus, Info, MapPin } from 'lucide-react';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useTheme } from '@/hooks/useTheme';
import type { ScheduledVisitItem } from '@/types/asha';

interface VisitsFollowUpsPanelProps {
  visits: ScheduledVisitItem[];
  onViewAll?: () => void;
  showAll?: boolean;
}

export function VisitsFollowUpsPanel({
  visits,
  onViewAll,
  showAll = false,
}: VisitsFollowUpsPanelProps) {
  const { isDark } = useTheme();
  const [showRecordNotice, setShowRecordNotice] = useState(false);
  const visibleVisits = showAll ? visits : visits.slice(0, 3);

  function getBadgeClasses(status: ScheduledVisitItem['status']) {
    if (status === 'Today') {
      return isDark
        ? 'bg-[#FFE8C4]/20 text-[#FFE8C4]'
        : 'bg-[#FFE8C4] text-[#49383D]';
    }
    if (status === 'Follow-up Due') {
      return isDark
        ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
        : 'bg-[#FFCED8] text-[#7c2937]';
    }
    return isDark
      ? 'bg-[#2A2A2A] border border-white/10 text-[#9B9B9B]'
      : 'bg-white border border-[#EADBD2] text-[#806D70]';
  }

  return (
    <section
      aria-labelledby="visits-followups-heading"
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
            id="visits-followups-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            Visits &amp; follow-ups
          </h3>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Upcoming antenatal appointments and home visit schedule (sample).
          </p>
        </div>

        {onViewAll && !showAll && (
          <button
            type="button"
            onClick={onViewAll}
            className={[
              'rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer shrink-0',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/75 text-[#49383D] hover:bg-[#FFE8C4]/65',
            ].join(' ')}
          >
            View all
          </button>
        )}
      </div>

      <ul className="bullet-list space-y-[6px]">
        {visibleVisits.map((visit) => (
          <li
            key={visit.id}
            className={[
              'rounded-2xl border p-4 space-y-2',
              isDark
                ? 'border-white/10 bg-[#171717]/90'
                : 'border-[#EADBD2]/85 bg-[#FFF4DE]/45',
            ].join(' ')}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock
                  className={`h-4 w-4 shrink-0 ${
                    isDark ? 'text-[#FFE8C4]' : 'text-[#806D70]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[16px] font-semibold text-[var(--text-primary)]">
                  {visit.motherName}
                </span>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[14px] font-medium leading-[1.43] ${getBadgeClasses(
                  visit.status
                )}`}
              >
                {visit.status}
              </span>
            </div>

            <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]/90">
              {visit.visitType}
            </p>

            <div className="flex flex-wrap items-center gap-3 text-[14px] leading-[1.43] text-[var(--text-muted)]">
              <span>{visit.dateTime}</span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{visit.location}</span>
              </span>
            </div>
          </li>
        ))}
      </ul>

      {showRecordNotice && (
        <div
          role="status"
          className={[
            'flex items-start gap-2.5 rounded-2xl border p-3.5 text-[14px] leading-[1.43] animate-gentle-in',
            isDark
              ? 'border-[#FFE8C4]/35 bg-[#171717] text-[#ECECEC]'
              : 'border-[#e8c68f] bg-[#FFE8C4]/45 text-[#49383D]',
          ].join(' ')}
        >
          <Info
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              isDark ? 'text-[#FFE8C4]' : 'text-[#806D70]'
            }`}
            aria-hidden="true"
          />
          <span>
            Antenatal visit recording and offline IndexedDB sync will be added in Phase 2 &amp;
            Phase 3. No data was modified in this frontend preview.
          </span>
        </div>
      )}

      <LoadingButton
        variant="asha"
        fullWidth
        onClick={() => setShowRecordNotice((prev) => !prev)}
        icon={<ClipboardPlus className="h-4 w-4" aria-hidden="true" />}
      >
        Record Antenatal Visit (Phase 2)
      </LoadingButton>
    </section>
  );
}
