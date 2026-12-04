import { VisitFormSection } from '@/components/asha/antenatal/VisitFormSection';
import { useTheme } from '@/hooks/useTheme';
import type { AntenatalVisitFormValues } from '@/types/antenatalVisit';
import type { VisitFieldErrors } from '@/utils/visitValidation';
import { sanitizeDigits } from '@/utils/validation';

interface MeasurementFieldsProps {
  values: AntenatalVisitFormValues;
  errors: VisitFieldErrors;
  onChange: <K extends keyof AntenatalVisitFormValues>(
    field: K,
    value: AntenatalVisitFormValues[K]
  ) => void;
}

function sanitizeDecimalInput(value: string): string {
  const cleaned = value.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('')}`;
}

export function MeasurementFields({
  values,
  errors,
  onChange,
}: MeasurementFieldsProps) {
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
      title="Section C — Health Measurements"
      badge="Optional if not measured"
      description="Leave any measurement blank if it was not taken during this visit. Missing measurements are never auto-filled."
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label htmlFor="visit-bp-sys" className={labelClass}>
            Blood Pressure — Systolic (mmHg)
          </label>
          <div className="relative">
            <input
              id="visit-bp-sys"
              type="text"
              inputMode="numeric"
              maxLength={3}
              value={values.bloodPressureSystolic}
              onChange={(e) =>
                onChange('bloodPressureSystolic', sanitizeDigits(e.target.value))
              }
              placeholder="e.g., 120"
              className={`${inputClass} pr-16`}
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-muted)]">
              mmHg
            </span>
          </div>
          {errors.bloodPressureSystolic && (
            <p
              role="alert"
              className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
            >
              {errors.bloodPressureSystolic}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="visit-bp-dia" className={labelClass}>
            Blood Pressure — Diastolic (mmHg)
          </label>
          <div className="relative">
            <input
              id="visit-bp-dia"
              type="text"
              inputMode="numeric"
              maxLength={3}
              value={values.bloodPressureDiastolic}
              onChange={(e) =>
                onChange('bloodPressureDiastolic', sanitizeDigits(e.target.value))
              }
              placeholder="e.g., 80"
              className={`${inputClass} pr-16`}
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-muted)]">
              mmHg
            </span>
          </div>
          {errors.bloodPressureDiastolic && (
            <p
              role="alert"
              className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
            >
              {errors.bloodPressureDiastolic}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="visit-weight" className={labelClass}>
            Weight (kg)
          </label>
          <div className="relative">
            <input
              id="visit-weight"
              type="text"
              inputMode="decimal"
              maxLength={6}
              value={values.weightKg}
              onChange={(e) =>
                onChange('weightKg', sanitizeDecimalInput(e.target.value))
              }
              placeholder="e.g., 58.5"
              className={`${inputClass} pr-12`}
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-muted)]">
              kg
            </span>
          </div>
          {errors.weightKg && (
            <p
              role="alert"
              className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
            >
              {errors.weightKg}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="visit-hb" className={labelClass}>
            Haemoglobin (g/dL — Optional)
          </label>
          <div className="relative">
            <input
              id="visit-hb"
              type="text"
              inputMode="decimal"
              maxLength={5}
              value={values.haemoglobin}
              onChange={(e) =>
                onChange('haemoglobin', sanitizeDecimalInput(e.target.value))
              }
              placeholder="e.g., 11.2"
              className={`${inputClass} pr-14`}
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-muted)]">
              g/dL
            </span>
          </div>
          {errors.haemoglobin && (
            <p
              role="alert"
              className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
            >
              {errors.haemoglobin}
            </p>
          )}
        </div>

        <div className="sm:col-span-2 space-y-1.5">
          <label htmlFor="visit-other-meas" className={labelClass}>
            Other Measurements / Notes (Optional)
          </label>
          <input
            id="visit-other-meas"
            type="text"
            value={values.otherMeasurements}
            onChange={(e) => onChange('otherMeasurements', e.target.value)}
            placeholder="Any additional measurements taken (e.g., temperature, pulse)"
            className={inputClass}
          />
        </div>
      </div>
    </VisitFormSection>
  );
}
