import { CalendarHeart } from 'lucide-react';
import logoImg from '@/assets/images/logo.jpg';
import { useTheme } from '@/hooks/useTheme';
import type { PregnancyOverviewData } from '@/types/mother';

interface PregnancyOverviewProps {
  data: PregnancyOverviewData;
  onViewJourney?: () => void;
}

export function PregnancyOverview({ data, onViewJourney }: PregnancyOverviewProps) {
  const { isDark } = useTheme();
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round((data.currentWeek / data.totalWeeks) * 100))
  );

  return (
    <section
      aria-labelledby="pregnancy-overview-heading"
      className={[
        'relative overflow-hidden rounded-3xl border p-6 sm:p-8 theme-transition',
        isDark
          ? 'border-white/10 bg-gradient-to-br from-[#2A2A2A] via-[#262626] to-[#1E1E1E] shadow-[0_14px_38px_rgba(0,0,0,0.32)]'
          : 'border-[#EADBD2] bg-gradient-to-br from-[#FFDDDD]/70 via-[#FFF4DE] to-[#FFE8C4]/65 shadow-[0_12px_36px_rgba(73,56,61,0.06)]',
      ].join(' ')}
    >
      <div
        aria-hidden="true"
        className={[
          'pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full blur-3xl',
          isDark ? 'bg-[#FFCED8]/10' : 'bg-[#FFCED8]/45',
        ].join(' ')}
      />

      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex-1 space-y-5">
          <div className="space-y-2">
            <h2
              id="pregnancy-overview-heading"
              className={[
                'font-display-heading text-[19px] sm:text-3xl leading-[1.3] tracking-normal text-[var(--text-primary)]',
                isDark ? 'font-semibold' : 'font-bold',
              ].join(' ')}
            >
              Your pregnancy journey
            </h2>
            <p
              className={[
                'text-[16px] font-normal leading-[1.75] max-w-xl',
                isDark ? 'text-[#9B9B9B]' : 'text-[#49383D]/85',
              ].join(' ')}
            >
              {data.encouragingMessage}
            </p>
          </div>

          {/* Key Pregnancy Metrics Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div
              className={[
                'rounded-2xl border px-4 py-3 theme-transition',
                isDark
                  ? 'border-white/10 bg-[#171717]/80'
                  : 'border-white/85 bg-white/75 backdrop-blur-sm',
              ].join(' ')}
            >
              <span className="block text-[14px] font-normal leading-[1.43] text-[var(--text-muted)]">
                Pregnancy Week
              </span>
              <span
                className={[
                  'font-theme-heading mt-1 block text-[19px] leading-[1.4] text-[var(--text-primary)]',
                  isDark ? 'font-semibold' : 'font-bold',
                ].join(' ')}
              >
                {data.currentWeek} weeks
              </span>
            </div>

            <div
              className={[
                'rounded-2xl border px-4 py-3 theme-transition',
                isDark
                  ? 'border-white/10 bg-[#171717]/80'
                  : 'border-white/85 bg-white/75 backdrop-blur-sm',
              ].join(' ')}
            >
              <span className="block text-[14px] font-normal leading-[1.43] text-[var(--text-muted)]">
                Current Stage
              </span>
              <span
                className={[
                  'font-theme-heading mt-1 block text-[19px] leading-[1.4] text-[var(--text-primary)]',
                  isDark ? 'font-semibold' : 'font-bold',
                ].join(' ')}
              >
                {data.trimesterLabel}
              </span>
            </div>

            <div
              className={[
                'rounded-2xl border px-4 py-3 theme-transition',
                isDark
                  ? 'border-white/10 bg-[#171717]/80'
                  : 'border-white/85 bg-white/75 backdrop-blur-sm',
              ].join(' ')}
            >
              <span className="block text-[14px] font-normal leading-[1.43] text-[var(--text-muted)]">
                Estimated Due Date
              </span>
              <span
                className={[
                  'font-theme-heading mt-1 flex items-center gap-1.5 text-[19px] leading-[1.4] text-[var(--text-primary)]',
                  isDark ? 'font-semibold' : 'font-bold',
                ].join(' ')}
              >
                <CalendarHeart
                  className={`h-4 w-4 shrink-0 ${isDark ? 'text-[#FFCED8]' : 'text-[#806D70]'}`}
                  aria-hidden="true"
                />
                <span>{data.estimatedDueDate}</span>
              </span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-2 pt-1 max-w-xl">
            <div className="flex items-center justify-between text-[14px] leading-[1.43] text-[var(--text-muted)]">
              <span>
                Week {data.currentWeek} of {data.totalWeeks}
              </span>
              <span className="text-[var(--text-primary)] font-medium">{progressPercent}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={data.currentWeek}
              aria-valuemin={0}
              aria-valuemax={data.totalWeeks}
              aria-label={`Pregnancy progress: week ${data.currentWeek} of ${data.totalWeeks}`}
              className={[
                'h-3 w-full overflow-hidden rounded-full border p-0.5',
                isDark ? 'border-white/10 bg-[#171717]' : 'border-[#EADBD2] bg-white/80',
              ].join(' ')}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#FFCED8] via-[#FFDDDD] to-[#FFE8C4] transition-all duration-500"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Medallion */}
        <div className="shrink-0 flex flex-col items-center justify-center self-center md:self-auto">
          <div
            className={[
              'relative flex h-36 w-36 sm:h-40 sm:w-40 items-center justify-center rounded-full border p-4 theme-transition',
              isDark
                ? 'border-white/15 bg-[#171717] shadow-[0_10px_28px_rgba(0,0,0,0.45)] ring-4 ring-[#FFCED8]/20'
                : 'border-white/90 bg-white/80 shadow-[0_10px_28px_rgba(255,206,216,0.4)] ring-4 ring-[#FFCED8]/45',
            ].join(' ')}
          >
            <img
              src={logoImg}
              alt="Mother and child line-art illustration"
              className={[
                'h-24 w-28 object-contain select-none transition-all duration-200',
                isDark
                  ? 'invert mix-blend-screen contrast-[1.08]'
                  : 'mix-blend-multiply brightness-[1.03] contrast-[1.05]',
              ].join(' ')}
            />
          </div>
          {onViewJourney && (
            <button
              type="button"
              onClick={onViewJourney}
              className={[
                'mt-3 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
                isDark
                  ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#2F2F2F]'
                  : 'border-[#EADBD2] bg-white/80 text-[#49383D] hover:bg-[#FFCED8]/60',
              ].join(' ')}
            >
              View trimester timeline
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
