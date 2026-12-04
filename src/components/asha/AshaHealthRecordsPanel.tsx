import { FileText } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '@/hooks/useTheme';
import type { ChronologicalMeasurementEntry } from '@/types/antenatalVisit';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

interface AshaHealthRecordsPanelProps {
  records: ChronologicalMeasurementEntry[];
  onViewAll?: () => void;
  showAll?: boolean;
}

export function AshaHealthRecordsPanel({
  records,
  onViewAll,
  showAll = false,
}: AshaHealthRecordsPanelProps) {
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const visibleRecords = showAll ? records : records.slice(0, 4);

  return (
    <section
      aria-labelledby="asha-records-heading"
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
            id="asha-records-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            Chronological health records
          </h3>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Factual measurement history over time from recorded visits (no risk scoring).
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

      {visibleRecords.length === 0 ? (
        <p
          className={[
            'rounded-2xl border border-dashed p-5 text-[16px] leading-[1.75] text-[var(--text-muted)]',
            isDark
              ? 'border-white/15 bg-[#171717]/70'
              : 'border-[#EADBD2] bg-[#FFF4DE]/35',
          ].join(' ')}
        >
          No antenatal measurements have been recorded yet.
        </p>
      ) : (
        <ul
          className={`bullet-list divide-y ${
            isDark ? 'divide-white/10' : 'divide-[#EADBD2]/75'
          }`}
        >
          {visibleRecords.map((record) => (
            <li
              key={record.id}
              className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
            >
              <button
                type="button"
                onClick={() =>
                  navigate(
                    `/asha/mothers/${record.motherId}/visits/${record.visitId}`
                  )
                }
                className="flex items-start gap-3 min-w-0 text-left hover:opacity-85 transition-opacity focus-brand cursor-pointer rounded-xl"
              >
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
                    {record.motherName} — {record.measurementType}
                  </p>
                  <p className="text-[14px] font-normal leading-[1.43] text-[var(--text-muted)]">
                    {formatDisplayDate(record.visitDate) ?? record.visitDate} • Visit #
                    {record.visitNumber} • {record.visitLocation}
                  </p>
                </div>
              </button>

              <span
                className={[
                  'shrink-0 rounded-xl border px-3 py-1.5 text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]',
                  isDark
                    ? 'bg-[#171717] border-[#FFE8C4]/30'
                    : 'bg-[#FFE8C4]/45 border-[#e8c68f]',
                ].join(' ')}
              >
                {record.formattedValue}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
