import { useState } from 'react';
import { ArrowRight, Calendar, Clock, HeartHandshake, MapPin } from 'lucide-react';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useTheme } from '@/hooks/useTheme';
import type { AppointmentItem } from '@/types/mother';

interface AppointmentCardProps {
  appointment: AppointmentItem;
  onViewAllAppointments?: () => void;
}

export function AppointmentCard({
  appointment,
  onViewAllAppointments,
}: AppointmentCardProps) {
  const { isDark } = useTheme();
  const [showDetails, setShowDetails] = useState(false);

  return (
    <section
      aria-labelledby="upcoming-appointment-heading"
      className={[
        'rounded-3xl border p-6 flex flex-col justify-between gap-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={[
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[14px] font-medium leading-[1.43]',
              isDark
                ? 'border border-[#FFCED8]/35 bg-[#FFCED8]/15 text-[#FFCED8]'
                : 'bg-[#FFDDDD]/80 text-[#49383D]',
            ].join(' ')}
          >
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{appointment.statusLabel}</span>
          </span>
          <span className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
            Sample Schedule
          </span>
        </div>

        <div>
          <h3
            id="upcoming-appointment-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            {appointment.title}
          </h3>
        </div>

        <dl className="space-y-3 text-[var(--text-primary)]">
          <div className="flex items-start gap-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                isDark ? 'bg-[#171717] text-[#9B9B9B]' : 'bg-[#FFF4DE] text-[#806D70]'
              }`}
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                Date &amp; Time
              </dt>
              <dd className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                {appointment.dateTime}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                isDark ? 'bg-[#171717] text-[#9B9B9B]' : 'bg-[#FFF4DE] text-[#806D70]'
              }`}
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                Location / Health Centre
              </dt>
              <dd className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                {appointment.location}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                isDark
                  ? 'bg-[#FFE8C4]/15 text-[#FFE8C4]'
                  : 'bg-[#FFE8C4]/75 text-[#49383D]'
              }`}
            >
              <HeartHandshake className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                Assigned ASHA Worker
              </dt>
              <dd className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                {appointment.ashaWorkerName}
              </dd>
            </div>
          </div>
        </dl>

        {showDetails && (
          <div
            className={[
              'rounded-2xl border p-4 space-y-2 animate-gentle-in',
              isDark
                ? 'border-white/10 bg-[#171717]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/75',
            ].join(' ')}
          >
            <p className="text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]">
              Visit Note (Demonstration)
            </p>
            <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
              {appointment.visitNote}
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
        <LoadingButton
          variant="mother"
          fullWidth
          onClick={() => setShowDetails((prev) => !prev)}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          {showDetails ? 'Hide details' : 'View details'}
        </LoadingButton>
        {onViewAllAppointments && (
          <button
            type="button"
            onClick={onViewAllAppointments}
            className={[
              'min-h-[48px] rounded-xl border px-4 py-2.5 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer shrink-0',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/60 text-[#49383D] hover:bg-[#FFF4DE]',
            ].join(' ')}
          >
            All visits
          </button>
        )}
      </div>
    </section>
  );
}
