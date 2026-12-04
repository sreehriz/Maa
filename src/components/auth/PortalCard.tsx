import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';

interface PortalCardProps {
  title: string;
  description: string;
  ctaLabel: string;
  icon: ReactNode;
  tone: 'mother' | 'asha';
  onSelect: () => void;
}

const DARK_TONE_STYLES = {
  mother: {
    ambient: 'portal-ambient-shadow--mother',
    card: [
      'bg-[#2A2A2A]/88 border-white/12',
      'hover:border-[#FFCED8]/45',
      'shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),0_10px_28px_rgba(0,0,0,0.32)]',
    ].join(' '),
    iconBox:
      'bg-[#FFCED8]/15 backdrop-blur-md text-[#FFCED8] border border-[#FFCED8]/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]',
    cta: [
      'portal-cta portal-cta-mother',
      'bg-[#FFCED8]/16 backdrop-blur-md text-[#ECECEC]',
      'border border-[#FFCED8]/45',
      'shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_14px_rgba(0,0,0,0.28)]',
    ].join(' '),
    accentBar: 'bg-[#FFCED8]/80',
  },
  asha: {
    ambient: 'portal-ambient-shadow--asha',
    card: [
      'bg-[#2A2A2A]/88 border-white/12',
      'hover:border-[#FFE8C4]/45',
      'shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),0_10px_28px_rgba(0,0,0,0.32)]',
    ].join(' '),
    iconBox:
      'bg-[#FFE8C4]/15 backdrop-blur-md text-[#FFE8C4] border border-[#FFE8C4]/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]',
    cta: [
      'portal-cta portal-cta-asha',
      'bg-[#FFE8C4]/16 backdrop-blur-md text-[#ECECEC]',
      'border border-[#FFE8C4]/45',
      'shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_14px_rgba(0,0,0,0.28)]',
    ].join(' '),
    accentBar: 'bg-[#FFE8C4]/80',
  },
} as const;

const LIGHT_TONE_STYLES = {
  mother: {
    ambient: 'portal-ambient-shadow--mother',
    card: [
      'bg-gradient-to-br from-[#FFF4DE]/80 via-[#FFDDDD]/42 to-white/70',
      'border-white/85 ring-1 ring-[#EADBD2]/75',
      'hover:border-white hover:ring-[#FFCED8]',
      'shadow-[inset_0_1px_1px_rgba(255,255,255,0.92),0_10px_28px_rgba(73,56,61,0.06)]',
    ].join(' '),
    iconBox:
      'bg-[#FFDDDD]/75 backdrop-blur-md text-[#49383D] border border-white/80 ring-1 ring-[#FFCED8]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]',
    cta: [
      'portal-cta portal-cta-mother',
      'bg-[#FFCED8]/60 backdrop-blur-md text-[#49383D]',
      'border border-white/80 ring-1 ring-[#f2b5c2]/75',
      'shadow-[inset_0_1px_0_rgba(255,255,255,0.88),0_4px_14px_rgba(255,206,216,0.4)]',
    ].join(' '),
    accentBar: 'bg-[#FFCED8]/90',
  },
  asha: {
    ambient: 'portal-ambient-shadow--asha',
    card: [
      'bg-gradient-to-br from-[#FFF4DE]/84 via-[#FFE8C4]/45 to-white/70',
      'border-white/85 ring-1 ring-[#EADBD2]/75',
      'hover:border-white hover:ring-[#eed0a2]',
      'shadow-[inset_0_1px_1px_rgba(255,255,255,0.92),0_10px_28px_rgba(73,56,61,0.06)]',
    ].join(' '),
    iconBox:
      'bg-[#FFE8C4]/75 backdrop-blur-md text-[#49383D] border border-white/80 ring-1 ring-[#e8c68f]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]',
    cta: [
      'portal-cta portal-cta-asha',
      'bg-[#FFE8C4]/65 backdrop-blur-md text-[#49383D]',
      'border border-white/80 ring-1 ring-[#e8c68f]/80',
      'shadow-[inset_0_1px_0_rgba(255,255,255,0.88),0_4px_14px_rgba(255,232,196,0.48)]',
    ].join(' '),
    accentBar: 'bg-[#FFE8C4]/95',
  },
} as const;

export function PortalCard({
  title,
  description,
  ctaLabel,
  icon,
  tone,
  onSelect,
}: PortalCardProps) {
  const { isDark } = useTheme();
  const styles = isDark ? DARK_TONE_STYLES[tone] : LIGHT_TONE_STYLES[tone];

  return (
    <div className="portal-option-shell">
      <div aria-hidden="true" className={`portal-ambient-shadow ${styles.ambient}`} />

      <button
        type="button"
        onClick={onSelect}
        className={[
          'portal-glass-card group relative z-10 w-full text-left rounded-2xl border p-5 sm:p-6',
          'backdrop-blur-xl backdrop-saturate-150 transition-all duration-250 ease-out cursor-pointer',
          'hover:-translate-y-0.5 active:translate-y-0 focus-brand overflow-hidden',
          styles.card,
        ].join(' ')}
      >
        <span
          aria-hidden="true"
          className={[
            'pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent',
            isDark ? 'via-white/25' : 'via-white/95',
          ].join(' ')}
        />

        <span
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 w-1.5 ${styles.accentBar}`}
        />

        <div className="pl-2 flex flex-col gap-4">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-105 ${styles.iconBox}`}
              aria-hidden="true"
            >
              {icon}
            </div>

            <div className="flex-1 min-w-0">
              <h3
                className={[
                  'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
                  isDark ? 'font-semibold' : 'font-bold',
                ].join(' ')}
              >
                {title}
              </h3>
              <p className="mt-2 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
                {description}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end pt-1">
            <span
              className={`inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[14px] font-medium leading-[1.43] transition-all duration-200 ${styles.cta}`}
            >
              <span>{ctaLabel}</span>
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </span>
          </div>
        </div>
      </button>
    </div>
  );
}
