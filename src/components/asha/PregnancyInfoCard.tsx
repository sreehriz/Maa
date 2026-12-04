import { CalendarHeart } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { RegisteredMotherProfile } from '@/types/mother';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

interface PregnancyInfoCardProps {
  mother: RegisteredMotherProfile;
}

export function PregnancyInfoCard({ mother }: PregnancyInfoCardProps) {
  const { isDark } = useTheme();

  function renderPregnancyType(type: RegisteredMotherProfile['pregnancyType']) {
    if (type === 'single') return 'Single (Clinically confirmed)';
    if (type === 'multiple') return 'Multiple (Clinically confirmed)';
    return 'Not clinically confirmed / Unknown';
  }

  function renderEddLabel() {
    if (!mother.estimatedDueDate) {
      return 'Not available (LMP unknown)';
    }
    const formatted = formatDisplayDate(mother.estimatedDueDate) ?? mother.estimatedDueDate;
    return mother.eddSource === 'calculated-from-lmp'
      ? `${formatted} (Estimated from LMP)`
      : `${formatted} (Estimated)`;
  }

  const tileClass = [
    'rounded-2xl border p-4',
    isDark
      ? 'border-white/10 bg-[#171717]'
      : 'border-[#EADBD2] bg-[#FFF4DE]/45',
  ].join(' ');

  return (
    <section
      aria-labelledby="pregnancy-info-heading"
      className={[
        'rounded-3xl border p-6 space-y-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            id="pregnancy-info-heading"
            className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]"
          >
            Pregnancy overview
          </h2>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Unknown or unavailable dates are explicitly preserved without estimation.
          </p>
        </div>
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
            isDark
              ? 'bg-[#FFCED8]/15 text-[#FFCED8]'
              : 'bg-[#FFDDDD]/75 text-[#49383D]'
          }`}
          aria-hidden="true"
        >
          <CalendarHeart className="h-5 w-5" />
        </span>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className={tileClass}>
          <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Last Menstrual Period (LMP)
          </dt>
          <dd className="mt-1 text-[16px] font-medium leading-[1.6] text-[var(--text-primary)]">
            {mother.lmpUnknown
              ? 'Unknown (Recorded as unknown)'
              : formatDisplayDate(mother.lmpDate) ?? 'Not recorded'}
          </dd>
        </div>

        <div className={tileClass}>
          <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Estimated Due Date (EDD)
          </dt>
          <dd className="mt-1 text-[16px] font-medium leading-[1.6] text-[var(--text-primary)]">
            {renderEddLabel()}
          </dd>
        </div>

        <div className={tileClass}>
          <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Current Trimester
          </dt>
          <dd className="mt-1 text-[16px] font-medium leading-[1.6] text-[var(--text-primary)]">
            {mother.currentTrimester
              ? `${mother.currentTrimester} trimester (Estimated)`
              : 'Not determined'}
          </dd>
        </div>

        <div className={tileClass}>
          <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Pregnancy Week
          </dt>
          <dd className="mt-1 text-[16px] font-medium leading-[1.6] text-[var(--text-primary)]">
            {mother.currentPregnancyWeek !== null
              ? `Week ${mother.currentPregnancyWeek} (Estimated)`
              : 'Not available'}
          </dd>
        </div>

        <div className={tileClass}>
          <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Pregnancy Confirmation Date
          </dt>
          <dd className="mt-1 text-[16px] font-normal leading-[1.6] text-[var(--text-primary)]">
            {formatDisplayDate(mother.pregnancyConfirmationDate) ?? 'Not recorded'}
          </dd>
        </div>

        <div className={tileClass}>
          <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Previous Pregnancies &amp; Type
          </dt>
          <dd className="mt-1 text-[16px] font-normal leading-[1.6] text-[var(--text-primary)]">
            {mother.previousPregnancies !== null &&
            mother.previousPregnancies !== undefined
              ? `${mother.previousPregnancies} previous • `
              : ''}
            {renderPregnancyType(mother.pregnancyType)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
