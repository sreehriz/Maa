import { Activity, CalendarCheck, Droplets, Scale } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { HealthMetricItem, MetricAccentTone } from '@/types/mother';

interface HealthMetricCardProps {
  metric: HealthMetricItem;
}

const DARK_TONE_STYLES: Record<
  MetricAccentTone,
  { card: string; iconBg: string; accent: string }
> = {
  pink: {
    card: 'hover:border-[#FFCED8]/45',
    iconBg: 'bg-[#FFCED8]/15 text-[#FFCED8]',
    accent: 'bg-[#FFCED8]/80',
  },
  rose: {
    card: 'hover:border-[#FFDDDD]/45',
    iconBg: 'bg-[#FFDDDD]/15 text-[#FFDDDD]',
    accent: 'bg-[#FFDDDD]/80',
  },
  peach: {
    card: 'hover:border-[#FFE8C4]/45',
    iconBg: 'bg-[#FFE8C4]/15 text-[#FFE8C4]',
    accent: 'bg-[#FFE8C4]/80',
  },
  cream: {
    card: 'hover:border-[#FFF4DE]/45',
    iconBg: 'bg-[#FFF4DE]/15 text-[#FFF4DE]',
    accent: 'bg-[#FFF4DE]/80',
  },
};

const LIGHT_TONE_STYLES: Record<
  MetricAccentTone,
  { card: string; iconBg: string; accent: string }
> = {
  pink: {
    card: 'hover:border-[#FFCED8]',
    iconBg: 'bg-[#FFCED8]/65 text-[#49383D]',
    accent: 'bg-[#FFCED8]',
  },
  rose: {
    card: 'hover:border-[#f3c4c4]',
    iconBg: 'bg-[#FFDDDD] text-[#49383D]',
    accent: 'bg-[#FFDDDD]',
  },
  peach: {
    card: 'hover:border-[#f0cf9f]',
    iconBg: 'bg-[#FFE8C4] text-[#49383D]',
    accent: 'bg-[#FFE8C4]',
  },
  cream: {
    card: 'hover:border-[#e3cfb0]',
    iconBg: 'bg-[#FFF4DE] text-[#49383D] ring-1 ring-[#EADBD2]',
    accent: 'bg-[#FFE8C4]',
  },
};

function renderMetricIcon(id: HealthMetricItem['id']) {
  switch (id) {
    case 'blood-pressure':
      return <Activity className="h-5 w-5" aria-hidden="true" />;
    case 'weight':
      return <Scale className="h-5 w-5" aria-hidden="true" />;
    case 'haemoglobin':
      return <Droplets className="h-5 w-5" aria-hidden="true" />;
    case 'next-checkup':
      return <CalendarCheck className="h-5 w-5" aria-hidden="true" />;
  }
}

export function HealthMetricCard({ metric }: HealthMetricCardProps) {
  const { isDark } = useTheme();
  const styles = isDark ? DARK_TONE_STYLES[metric.tone] : LIGHT_TONE_STYLES[metric.tone];

  return (
    <article
      className={[
        'relative overflow-hidden rounded-2xl border p-5 theme-transition',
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
            {metric.label}
          </p>
          <p
            className={[
              'font-theme-heading mt-2 text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            {metric.value}
          </p>
        </div>

        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${styles.iconBg}`}
        >
          {renderMetricIcon(metric.id)}
        </span>
      </div>

      <div
        className={`mt-4 pt-3 border-t space-y-1 ${
          isDark ? 'border-white/10' : 'border-[#EADBD2]/60'
        }`}
      >
        {metric.recordedDate && (
          <p className="text-[14px] font-normal leading-[1.43] text-[var(--text-primary)]/85">
            {metric.recordedDate}
          </p>
        )}
        <p className="text-[14px] font-normal leading-[1.43] text-[var(--text-muted)]">
          {metric.sublabel}
        </p>
      </div>
    </article>
  );
}
