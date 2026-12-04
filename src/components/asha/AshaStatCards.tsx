import { AlertTriangle, CalendarClock, Heart, Users } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { AshaNavSection, AshaStatItem } from '@/types/asha';

interface AshaStatCardsProps {
  stats: AshaStatItem[];
  onSelectSection: (section: AshaNavSection) => void;
}

const DARK_TONE_STYLES = {
  peach: {
    card: 'hover:border-[#FFE8C4]/45',
    iconBg: 'bg-[#FFE8C4]/15 text-[#FFE8C4]',
    accent: 'bg-[#FFE8C4]/80',
  },
  pink: {
    card: 'hover:border-[#FFCED8]/45',
    iconBg: 'bg-[#FFCED8]/15 text-[#FFCED8]',
    accent: 'bg-[#FFCED8]/80',
  },
  cream: {
    card: 'hover:border-[#FFF4DE]/45',
    iconBg: 'bg-[#FFF4DE]/15 text-[#FFF4DE]',
    accent: 'bg-[#FFF4DE]/80',
  },
  rose: {
    card: 'hover:border-[#FFDDDD]/50',
    iconBg: 'bg-[#FFDDDD]/18 text-[#FFCED8]',
    accent: 'bg-[#FFCED8]',
  },
} as const;

const LIGHT_TONE_STYLES = {
  peach: {
    card: 'hover:border-[#e8c68f]',
    iconBg: 'bg-[#FFE8C4] text-[#49383D]',
    accent: 'bg-[#FFE8C4]',
  },
  pink: {
    card: 'hover:border-[#FFCED8]',
    iconBg: 'bg-[#FFCED8]/70 text-[#49383D]',
    accent: 'bg-[#FFCED8]',
  },
  cream: {
    card: 'hover:border-[#e3cfb0]',
    iconBg: 'bg-[#FFF4DE] text-[#49383D] ring-1 ring-[#EADBD2]',
    accent: 'bg-[#FFE8C4]',
  },
  rose: {
    card: 'hover:border-[#e3a3ad]',
    iconBg: 'bg-[#FFDDDD] text-[#7c2937]',
    accent: 'bg-[#FFCED8]',
  },
} as const;

function renderStatIcon(id: AshaStatItem['id']) {
  switch (id) {
    case 'total-mothers':
      return <Users className="h-5 w-5" aria-hidden="true" />;
    case 'active-pregnancies':
      return <Heart className="h-5 w-5" aria-hidden="true" />;
    case 'upcoming-visits':
      return <CalendarClock className="h-5 w-5" aria-hidden="true" />;
    case 'flagged-cases':
      return <AlertTriangle className="h-5 w-5" aria-hidden="true" />;
  }
}

export function AshaStatCards({ stats, onSelectSection }: AshaStatCardsProps) {
  const { isDark } = useTheme();

  return (
    <section aria-labelledby="asha-stats-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="asha-stats-heading"
          className={[
            'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
            isDark ? 'font-semibold' : 'font-bold',
          ].join(' ')}
        >
          Cluster overview
        </h2>
        <span className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
          Sample demonstration summary
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {stats.map((stat) => {
          const styles = isDark
            ? DARK_TONE_STYLES[stat.tone]
            : LIGHT_TONE_STYLES[stat.tone];

          return (
            <button
              key={stat.id}
              type="button"
              onClick={() => onSelectSection(stat.targetSection)}
              className={[
                'relative w-full text-left overflow-hidden rounded-2xl border p-5 theme-transition cursor-pointer focus-brand',
                'hover:-translate-y-0.5',
                isDark
                  ? 'border-white/10 bg-[#2A2A2A] shadow-[0_4px_18px_rgba(0,0,0,0.22)] hover:shadow-[0_10px_28px_rgba(0,0,0,0.34)]'
                  : 'border-[#EADBD2] bg-white shadow-[0_4px_18px_rgba(73,56,61,0.04)] hover:shadow-[0_10px_26px_rgba(73,56,61,0.07)]',
                styles.card,
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 top-0 h-1 ${styles.accent}`}
              />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium leading-[1.43] text-[var(--text-muted)]">
                    {stat.label}
                  </p>
                  <p
                    className={[
                      'font-theme-heading mt-2 text-2xl sm:text-[28px] leading-tight text-[var(--text-primary)]',
                      isDark ? 'font-semibold' : 'font-bold',
                    ].join(' ')}
                  >
                    {stat.value}
                  </p>
                </div>

                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${styles.iconBg}`}
                >
                  {renderStatIcon(stat.id)}
                </span>
              </div>

              <p
                className={`mt-3 pt-2.5 border-t text-[14px] font-normal leading-[1.43] text-[var(--text-muted)] ${
                  isDark ? 'border-white/10' : 'border-[#EADBD2]/60'
                }`}
              >
                {stat.helperText}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
