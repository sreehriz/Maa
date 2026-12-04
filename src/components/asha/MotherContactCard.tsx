import { Lock, MapPin, Phone, ShieldAlert } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import type { RegisteredMotherProfile } from '@/types/mother';

interface MotherContactCardProps {
  mother: RegisteredMotherProfile;
}

export function MotherContactCard({ mother }: MotherContactCardProps) {
  const { isDark } = useTheme();

  const tileClass = [
    'rounded-2xl border p-4 space-y-1',
    isDark
      ? 'border-white/10 bg-[#171717]'
      : 'border-[#EADBD2] bg-[#FFF4DE]/45',
  ].join(' ');

  return (
    <section
      aria-labelledby="mother-contact-heading"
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
            id="mother-contact-heading"
            className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]"
          >
            Contact &amp; support details
          </h2>
          <p className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            Registered contact and family emergency details.
          </p>
        </div>
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
            isDark
              ? 'bg-[#FFE8C4]/15 text-[#FFE8C4]'
              : 'bg-[#FFE8C4] text-[#49383D]'
          }`}
          aria-hidden="true"
        >
          <Phone className="h-5 w-5" />
        </span>
      </div>

      <dl className="space-y-3">
        <div className={tileClass}>
          <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Registered Mobile &amp; Language
          </dt>
          <dd className="text-[16px] font-medium leading-[1.6] text-[var(--text-primary)]">
            +91 {mother.mobileNumber}
            {mother.alternateContactNumber
              ? ` • Alt: +91 ${mother.alternateContactNumber}`
              : ''}
          </dd>
          <dd className="text-[14px] text-[var(--text-muted)]">
            Preferred Language: {mother.preferredLanguage}
          </dd>
        </div>

        <div className={tileClass}>
          <dt className="flex items-center gap-1.5 text-[14px] leading-[1.43] text-[var(--text-muted)]">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Address</span>
          </dt>
          <dd className="text-[16px] font-normal leading-[1.6] text-[var(--text-primary)]">
            {mother.address}
          </dd>
          <dd className="text-[14px] text-[var(--text-muted)]">
            {mother.village}, {mother.district}, {mother.state} — {mother.pinCode}
          </dd>
        </div>

        <div className={tileClass}>
          <dt className="flex items-center gap-1.5 text-[14px] leading-[1.43] text-[var(--text-muted)]">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Emergency Contact</span>
          </dt>
          <dd className="text-[16px] font-medium leading-[1.6] text-[var(--text-primary)]">
            {mother.emergencyContactName} ({mother.emergencyRelationship})
          </dd>
          <dd className="text-[14px] text-[var(--text-muted)]">
            +91 {mother.emergencyContactNumber} • {mother.healthCentre}
          </dd>
        </div>
      </dl>

      <div
        className={[
          'flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-[13px] leading-[1.5]',
          isDark
            ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
            : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#806D70]',
        ].join(' ')}
      >
        <Lock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Accessible only within the assigned ASHA worker session. Calling and messaging
          integrations are deferred to a future phase.
        </span>
      </div>
    </section>
  );
}
