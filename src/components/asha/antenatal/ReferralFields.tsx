import { ShieldAlert } from 'lucide-react';
import { VisitFormSection } from '@/components/asha/antenatal/VisitFormSection';
import { useTheme } from '@/hooks/useTheme';
import type {
  AntenatalVisitFormValues,
  ReferralAdvisedStatus,
  ReferralStatus,
} from '@/types/antenatalVisit';
import type { VisitFieldErrors } from '@/utils/visitValidation';

interface ReferralFieldsProps {
  values: AntenatalVisitFormValues;
  errors: VisitFieldErrors;
  onChange: <K extends keyof AntenatalVisitFormValues>(
    field: K,
    value: AntenatalVisitFormValues[K]
  ) => void;
}

const REFERRAL_ADVISED_OPTIONS: Array<{
  value: ReferralAdvisedStatus;
  label: string;
}> = [
  { value: 'no', label: 'No' },
  { value: 'yes', label: 'Yes' },
  { value: 'not-assessed', label: 'Not assessed' },
];

export function ReferralFields({
  values,
  errors,
  onChange,
}: ReferralFieldsProps) {
  const { isDark } = useTheme();

  const inputClass = [
    'h-12 w-full rounded-xl border px-3.5 text-[16px] focus-brand theme-transition',
    isDark
      ? 'border-white/12 bg-[#212121] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
      : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
  ].join(' ');

  const labelClass =
    'block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]';

  return (
    <VisitFormSection
      title="Section F — Referral Information"
      description="Record whether a healthcare referral was advised during this visit."
    >
      {/* Required Clinical Safety Notice */}
      <div
        role="note"
        className={[
          'flex items-start gap-3 rounded-2xl border p-4 text-[14px] leading-[1.55]',
          isDark
            ? 'border-[#FFCED8]/45 bg-[#FFCED8]/12 text-[#ECECEC]'
            : 'border-[#e3a3ad] bg-[#FFDDDD]/55 text-[#49383D]',
        ].join(' ')}
      >
        <ShieldAlert
          className={`h-5 w-5 shrink-0 mt-0.5 ${
            isDark ? 'text-[#FFCED8]' : 'text-[#7c2937]'
          }`}
          aria-hidden="true"
        />
        <p className="text-[14px] leading-[1.55]">
          If the mother reports danger signs or appears seriously unwell, follow the
          applicable government-approved maternal healthcare referral and emergency
          protocol. This form does not replace clinical assessment.
        </p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <span className={labelClass}>Was a referral advised?</span>
          <div
            role="radiogroup"
            aria-label="Was a referral advised"
            className="grid grid-cols-3 gap-2.5"
          >
            {REFERRAL_ADVISED_OPTIONS.map((opt) => {
              const selected = values.referralAdvised === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    onChange('referralAdvised', opt.value);
                    if (opt.value !== 'yes') {
                      onChange('referralStatus', 'not-applicable');
                    } else if (values.referralStatus === 'not-applicable') {
                      onChange('referralStatus', 'pending');
                    }
                  }}
                  className={[
                    'min-h-[44px] rounded-xl border px-3 py-2 text-[14px] transition-colors focus-brand cursor-pointer',
                    selected
                      ? isDark
                        ? 'border-[#FFCED8]/55 bg-[#FFCED8]/20 text-[#ECECEC] font-medium'
                        : 'border-[#FFCED8] bg-[#FFCED8]/70 text-[#49383D] font-medium'
                      : isDark
                        ? 'border-white/12 bg-[#212121] text-[#9B9B9B] hover:text-[#ECECEC]'
                        : 'border-[#EADBD2] bg-white text-[#806D70] hover:text-[#49383D]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {values.referralAdvised === 'yes' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 animate-gentle-in">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="visit-ref-reason" className={labelClass}>
                Reason for Referral *
              </label>
              <input
                id="visit-ref-reason"
                type="text"
                value={values.referralReason}
                onChange={(e) => onChange('referralReason', e.target.value)}
                placeholder="Reason recorded by ASHA worker"
                className={inputClass}
              />
              {errors.referralReason && (
                <p
                  role="alert"
                  className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
                >
                  {errors.referralReason}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="visit-ref-dest" className={labelClass}>
                Referral Destination *
              </label>
              <input
                id="visit-ref-dest"
                type="text"
                value={values.referralDestination}
                onChange={(e) => onChange('referralDestination', e.target.value)}
                placeholder="e.g., Example Rural Health Centre / CHC"
                className={inputClass}
              />
              {errors.referralDestination && (
                <p
                  role="alert"
                  className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
                >
                  {errors.referralDestination}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="visit-ref-date" className={labelClass}>
                Referral Date (Optional)
              </label>
              <input
                id="visit-ref-date"
                type="date"
                value={values.referralDate}
                onChange={(e) => onChange('referralDate', e.target.value)}
                className={inputClass}
              />
              {errors.referralDate && (
                <p
                  role="alert"
                  className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
                >
                  {errors.referralDate}
                </p>
              )}
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="visit-ref-status" className={labelClass}>
                Referral Status
              </label>
              <select
                id="visit-ref-status"
                value={values.referralStatus}
                onChange={(e) =>
                  onChange('referralStatus', e.target.value as ReferralStatus)
                }
                className={`${inputClass} cursor-pointer`}
              >
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
                <option value="not-applicable">Not applicable</option>
              </select>
            </div>
          </div>
        )}
      </div>
    </VisitFormSection>
  );
}
