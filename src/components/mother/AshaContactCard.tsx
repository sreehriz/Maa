import { useState } from 'react';
import { HeartHandshake, Info, Phone } from 'lucide-react';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useTheme } from '@/hooks/useTheme';
import type { AshaContactData } from '@/types/mother';

interface AshaContactCardProps {
  asha: AshaContactData;
}

export function AshaContactCard({ asha }: AshaContactCardProps) {
  const { isDark } = useTheme();
  const [showDemoNotice, setShowDemoNotice] = useState(false);

  return (
    <section
      aria-labelledby="asha-contact-heading"
      className={[
        'rounded-3xl border p-6 flex flex-col justify-between gap-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-gradient-to-br from-[#FFF4DE] via-white to-[#FFE8C4]/45 shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span
            className={[
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[14px] font-medium leading-[1.43]',
              isDark
                ? 'border border-[#FFE8C4]/35 bg-[#FFE8C4]/15 text-[#FFE8C4]'
                : 'bg-[#FFE8C4] text-[#49383D]',
            ].join(' ')}
          >
            <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{asha.roleTitle}</span>
          </span>
        </div>

        <div className="flex items-center gap-4">
          <div
            className={[
              'font-theme-heading flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border text-[19px]',
              isDark
                ? 'bg-[#FFE8C4]/18 border-[#FFE8C4]/35 font-semibold text-[#FFE8C4]'
                : 'bg-[#FFE8C4] border-white ring-2 ring-[#eed0a2]/75 font-bold text-[#49383D] shadow-sm',
            ].join(' ')}
          >
            {asha.initials}
          </div>

          <div className="min-w-0">
            <h3
              id="asha-contact-heading"
              className={[
                'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)] truncate',
                isDark ? 'font-semibold' : 'font-bold',
              ].join(' ')}
            >
              {asha.name}
            </h3>
            <p className="text-[14px] font-normal leading-[1.43] text-[var(--text-muted)]">
              {asha.areaLabel}
            </p>
          </div>
        </div>

        <div
          className={[
            'rounded-2xl border px-4 py-3 flex items-center gap-3',
            isDark
              ? 'border-white/10 bg-[#171717]'
              : 'border-[#EADBD2] bg-white/85',
          ].join(' ')}
        >
          <span
            className={[
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
              isDark ? 'bg-[#FFE8C4]/15 text-[#FFE8C4]' : 'bg-[#FFE8C4]/75 text-[#49383D]',
            ].join(' ')}
            aria-hidden="true"
          >
            <Phone className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="block text-[14px] leading-[1.43] text-[var(--text-muted)]">
              Contact Number
            </span>
            <span className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
              {asha.phonePlaceholder}
            </span>
          </div>
        </div>

        <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
          {asha.availabilityNote}
        </p>

        {showDemoNotice && (
          <div
            role="status"
            className={[
              'flex items-start gap-2.5 rounded-2xl border p-3.5 text-[14px] leading-[1.43] animate-gentle-in',
              isDark
                ? 'border-[#FFE8C4]/35 bg-[#171717] text-[#ECECEC]'
                : 'border-[#eed0a2] bg-[#FFE8C4]/45 text-[#49383D]',
            ].join(' ')}
          >
            <Info
              className={`h-4 w-4 shrink-0 mt-0.5 ${isDark ? 'text-[#FFE8C4]' : 'text-[#806D70]'}`}
              aria-hidden="true"
            />
            <span>
              Direct calling and in-app messaging with your ASHA worker will be enabled in a
              future phase. No call or message was placed in this demonstration preview.
            </span>
          </div>
        )}
      </div>

      <LoadingButton
        variant="asha"
        fullWidth
        onClick={() => setShowDemoNotice((prev) => !prev)}
        icon={<Phone className="h-4 w-4" aria-hidden="true" />}
      >
        Contact ASHA Worker
      </LoadingButton>
    </section>
  );
}
