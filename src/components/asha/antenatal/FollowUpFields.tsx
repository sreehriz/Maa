import { VisitFormSection } from '@/components/asha/antenatal/VisitFormSection';
import { useTheme } from '@/hooks/useTheme';
import type { AntenatalVisitFormValues } from '@/types/antenatalVisit';
import type { VisitFieldErrors } from '@/utils/visitValidation';

interface FollowUpFieldsProps {
  values: AntenatalVisitFormValues;
  errors: VisitFieldErrors;
  onChange: <K extends keyof AntenatalVisitFormValues>(
    field: K,
    value: AntenatalVisitFormValues[K]
  ) => void;
}

export function FollowUpFields({
  values,
  errors,
  onChange,
}: FollowUpFieldsProps) {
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
      title="Section G — Follow-up"
      description="Schedule a follow-up entry only if a follow-up visit is required."
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <span className={labelClass}>Follow-up required?</span>
          <div
            role="radiogroup"
            aria-label="Follow-up required"
            className="grid grid-cols-2 gap-2.5 max-w-xs"
          >
            {[
              { value: false, label: 'No' },
              { value: true, label: 'Yes' },
            ].map((opt) => {
              const selected = values.followUpRequired === opt.value;
              return (
                <button
                  key={opt.label}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange('followUpRequired', opt.value)}
                  className={[
                    'min-h-[44px] rounded-xl border px-3 py-2 text-[14px] transition-colors focus-brand cursor-pointer',
                    selected
                      ? isDark
                        ? 'border-[#FFE8C4]/55 bg-[#FFE8C4]/18 text-[#ECECEC] font-medium'
                        : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D] font-medium'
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

        {values.followUpRequired && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 animate-gentle-in">
            <div className="space-y-1.5">
              <label htmlFor="visit-followup-date" className={labelClass}>
                Next Follow-up Date *
              </label>
              <input
                id="visit-followup-date"
                type="date"
                value={values.nextFollowUpDate}
                onChange={(e) => onChange('nextFollowUpDate', e.target.value)}
                className={inputClass}
              />
              {errors.nextFollowUpDate && (
                <p
                  role="alert"
                  className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
                >
                  {errors.nextFollowUpDate}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="visit-followup-purpose" className={labelClass}>
                Follow-up Purpose *
              </label>
              <input
                id="visit-followup-purpose"
                type="text"
                value={values.followUpPurpose}
                onChange={(e) => onChange('followUpPurpose', e.target.value)}
                placeholder="e.g., Routine ANC check-up or BP re-check"
                className={inputClass}
              />
              {errors.followUpPurpose && (
                <p
                  role="alert"
                  className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
                >
                  {errors.followUpPurpose}
                </p>
              )}
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="visit-followup-notes" className={labelClass}>
                Additional Follow-up Notes (Optional)
              </label>
              <textarea
                id="visit-followup-notes"
                rows={2}
                value={values.followUpNotes}
                onChange={(e) => onChange('followUpNotes', e.target.value)}
                placeholder="Optional coordination notes for next visit..."
                className={[
                  'w-full rounded-xl border p-3 text-[15px] leading-[1.5] focus-brand theme-transition',
                  isDark
                    ? 'border-white/12 bg-[#212121] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
                    : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
                ].join(' ')}
              />
            </div>
          </div>
        )}
      </div>
    </VisitFormSection>
  );
}
