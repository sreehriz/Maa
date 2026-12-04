import { useState } from 'react';
import { AlertTriangle, ArrowRight, ChevronDown, ChevronUp, MapPin } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { FlaggedCaseItem } from '@/types/asha';

interface FlaggedCasesPanelProps {
  cases: FlaggedCaseItem[];
  onViewAllMothers?: () => void;
}

export function FlaggedCasesPanel({ cases, onViewAllMothers }: FlaggedCasesPanelProps) {
  const { isDark } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(cases[0]?.id ?? null);

  return (
    <section
      aria-labelledby="flagged-cases-heading"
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
            id="flagged-cases-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            Clinically flagged cases
          </h3>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Sample follow-up queue — review-only demonstration indicators, not ML predictions.
          </p>
        </div>

        {onViewAllMothers && (
          <button
            type="button"
            onClick={onViewAllMothers}
            className={[
              'inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer shrink-0',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/75 text-[#49383D] hover:bg-[#FFE8C4]/65',
            ].join(' ')}
          >
            <span>Open My Mothers</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <ul className="bullet-list space-y-[6px]">
        {cases.map((item) => {
          const isExpanded = expandedId === item.id;
          const isAttention = item.priority === 'attention';

          return (
            <li
              key={item.id}
              className={[
                'rounded-2xl border p-4 transition-colors',
                isAttention
                  ? isDark
                    ? 'border-[#FFCED8]/40 bg-[#FFCED8]/8'
                    : 'border-[#e3a3ad] bg-[#FFDDDD]/40'
                  : isDark
                    ? 'border-[#FFE8C4]/30 bg-[#171717]/85'
                    : 'border-[#eed0a2] bg-[#FFF4DE]/55',
              ].join(' ')}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={[
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl mt-0.5',
                      isAttention
                        ? isDark
                          ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                          : 'bg-[#FFCED8] text-[#7c2937]'
                        : isDark
                          ? 'bg-[#FFE8C4]/18 text-[#FFE8C4]'
                          : 'bg-[#FFE8C4] text-[#49383D]',
                    ].join(' ')}
                    aria-hidden="true"
                  >
                    <AlertTriangle className="h-4.5 w-4.5" />
                  </span>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-[16px] font-semibold leading-[1.4] text-[var(--text-primary)]">
                        {item.motherName}
                      </h4>
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-[14px] font-medium leading-[1.43]',
                          isAttention
                            ? isDark
                              ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                              : 'bg-[#FFCED8] text-[#7c2937]'
                            : isDark
                              ? 'bg-[#FFE8C4]/20 text-[#FFE8C4]'
                              : 'bg-[#FFE8C4] text-[#49383D]',
                        ].join(' ')}
                      >
                        {isAttention ? 'Attention Needed' : 'Follow-up Due'}
                      </span>
                    </div>

                    <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]/90">
                      {item.flagReason}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[14px] leading-[1.43] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{item.village}</span>
                      </span>
                      <span>•</span>
                      <span>Week {item.gestationWeek}</span>
                      <span>•</span>
                      <span>Logged {item.loggedDate}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : item.id)}
                  aria-expanded={isExpanded}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer shrink-0',
                    isDark
                      ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                      : 'border-[#EADBD2] bg-white/90 text-[#49383D] hover:bg-white',
                  ].join(' ')}
                >
                  <span>{isExpanded ? 'Hide note' : 'View note'}</span>
                  {isExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              {isExpanded && (
                <div
                  className={[
                    'mt-3 pt-3 border-t text-[16px] font-normal leading-[1.75] text-[var(--text-muted)] animate-gentle-in',
                    isDark ? 'border-white/10' : 'border-[#EADBD2]/80',
                  ].join(' ')}
                >
                  {item.sampleDetail}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
