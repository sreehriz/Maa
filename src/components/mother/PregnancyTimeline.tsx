import { CheckCircle2, Circle } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { TrimesterStage } from '@/types/mother';

interface PregnancyTimelineProps {
  stages: TrimesterStage[];
  currentTrimester: 1 | 2 | 3;
  currentWeek: number;
}

export function PregnancyTimeline({
  stages,
  currentTrimester,
  currentWeek,
}: PregnancyTimelineProps) {
  const { isDark } = useTheme();

  return (
    <section
      aria-labelledby="pregnancy-timeline-heading"
      className={[
        'rounded-3xl border p-6 space-y-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="space-y-1.5">
        <h3
          id="pregnancy-timeline-heading"
          className={[
            'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
            isDark ? 'font-semibold' : 'font-bold',
          ].join(' ')}
        >
          Pregnancy journey
        </h3>
        <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
          Illustrative trimester overview only — not personalized medical instructions.
        </p>
      </div>

      <ol className="space-y-4">
        {stages.map((stage, index) => {
          const isCompleted = stage.trimesterNumber < currentTrimester;
          const isCurrent = stage.trimesterNumber === currentTrimester;
          const isLast = index === stages.length - 1;

          return (
            <li key={stage.id} className="relative flex gap-4">
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={[
                    'absolute left-[15px] top-9 bottom-[-16px] w-0.5',
                    isCompleted
                      ? isDark
                        ? 'bg-[#FFCED8]/60'
                        : 'bg-[#FFCED8]'
                      : isDark
                        ? 'bg-white/12'
                        : 'bg-[#EADBD2]',
                  ].join(' ')}
                />
              )}

              {/* Step Node */}
              <div className="relative z-10 shrink-0 pt-0.5">
                {isCompleted ? (
                  <span
                    className={[
                      'flex h-8 w-8 items-center justify-center rounded-full',
                      isDark
                        ? 'bg-[#FFCED8]/20 text-[#FFCED8] border border-[#FFCED8]/40'
                        : 'bg-[#FFCED8] text-[#49383D]',
                    ].join(' ')}
                  >
                    <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />
                  </span>
                ) : isCurrent ? (
                  <span
                    className={[
                      'flex h-8 w-8 items-center justify-center rounded-full',
                      isDark
                        ? 'bg-[#FFCED8] text-[#171717] ring-4 ring-[#FFCED8]/20'
                        : 'bg-[#49383D] text-[#FFF4DE] ring-4 ring-[#FFCED8]/65',
                    ].join(' ')}
                  >
                    <span className="text-[14px] font-semibold">{stage.trimesterNumber}</span>
                  </span>
                ) : (
                  <span
                    className={[
                      'flex h-8 w-8 items-center justify-center rounded-full border',
                      isDark
                        ? 'border-white/15 bg-[#171717] text-[#9B9B9B]'
                        : 'border-[#EADBD2] bg-[#FFF4DE] text-[#806D70]',
                    ].join(' ')}
                  >
                    <Circle className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
              </div>

              {/* Stage Card */}
              <div
                className={[
                  'flex-1 rounded-2xl border p-4 sm:p-5 theme-transition',
                  isCurrent
                    ? isDark
                      ? 'border-[#FFCED8]/45 bg-[#171717]'
                      : 'border-[#FFCED8] bg-gradient-to-br from-[#FFDDDD]/55 to-[#FFF4DE]/75'
                    : isDark
                      ? 'border-white/10 bg-[#212121]/85'
                      : 'border-[#EADBD2]/80 bg-[#FFF4DE]/35',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4
                      className={[
                        'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
                        isDark ? 'font-semibold' : 'font-bold',
                      ].join(' ')}
                    >
                      {stage.title}
                    </h4>
                    {isCurrent && (
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-[14px] font-medium leading-[1.43]',
                          isDark
                            ? 'bg-[#FFCED8]/20 border border-[#FFCED8]/45 text-[#FFCED8]'
                            : 'bg-[#FFCED8] text-[#49383D]',
                        ].join(' ')}
                      >
                        Current • Week {currentWeek}
                      </span>
                    )}
                    {isCompleted && (
                      <span
                        className={[
                          'rounded-full border px-2.5 py-0.5 text-[14px] font-normal leading-[1.43]',
                          isDark
                            ? 'bg-[#2A2A2A] border-white/10 text-[#9B9B9B]'
                            : 'bg-white/80 border-[#EADBD2] text-[#806D70]',
                        ].join(' ')}
                      >
                        Completed stage
                      </span>
                    )}
                  </div>
                  <span className="text-[14px] font-medium leading-[1.43] text-[var(--text-muted)]">
                    {stage.weekRange}
                  </span>
                </div>

                <p className="mt-2 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
                  {stage.description}
                </p>

                <ul className="bullet-list mt-4 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]/90">
                  {stage.milestones.map((milestone) => (
                    <li key={milestone} className="flex items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]"
                      />
                      <span>{milestone}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
