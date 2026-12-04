import type { ReactNode } from 'react';
import { useTheme } from '@/hooks/useTheme';

interface VisitFormSectionProps {
  title: string;
  description?: string;
  badge?: string;
  children: ReactNode;
}

export function VisitFormSection({
  title,
  description,
  badge,
  children,
}: VisitFormSectionProps) {
  const { isDark } = useTheme();

  return (
    <section
      className={[
        'rounded-2xl border p-4 sm:p-5 space-y-4 theme-transition',
        isDark
          ? 'border-white/10 bg-[#171717]/85'
          : 'border-[#EADBD2] bg-[#FFF4DE]/40',
      ].join(' ')}
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[17px] font-semibold leading-[1.4] text-[var(--text-primary)]">
            {title}
          </h3>
          {badge && (
            <span
              className={[
                'rounded-full px-2.5 py-0.5 text-[12px] font-medium',
                isDark
                  ? 'bg-[#2A2A2A] border border-white/10 text-[#9B9B9B]'
                  : 'bg-white border border-[#EADBD2] text-[#806D70]',
              ].join(' ')}
            >
              {badge}
            </span>
          )}
        </div>
        {description && (
          <p className="text-[14px] leading-[1.5] text-[var(--text-muted)]">
            {description}
          </p>
        )}
      </div>

      {children}
    </section>
  );
}
