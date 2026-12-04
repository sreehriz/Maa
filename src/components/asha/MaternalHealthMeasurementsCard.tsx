import { useState, type FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Droplets,
  Edit3,
  HeartPulse,
  Scale,
  Stethoscope,
  Thermometer,
  X,
} from 'lucide-react';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useTheme } from '@/hooks/useTheme';
import {
  createPendingMeasurements,
  MEASUREMENT_STATUS_LABELS,
  type HealthMeasurementEntry,
  type HealthMeasurementsEditInput,
  type MeasurementStatus,
  type PatientHealthMeasurements,
} from '@/types/measurements';
import {
  validateHealthMeasurementsInput,
  type MeasurementFieldErrors,
} from '@/utils/measurementUtils';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

interface MaternalHealthMeasurementsCardProps {
  measurements?: PatientHealthMeasurements;
  activeAshaId: string;
  canEdit: boolean;
  onSaveMeasurements: (input: HealthMeasurementsEditInput) => Promise<void>;
}

function toInitialFormValues(
  m: PatientHealthMeasurements
): HealthMeasurementsEditInput {
  const numStr = (entry: HealthMeasurementEntry): string =>
    entry.value !== null ? String(entry.value) : '';

  return {
    measurementDate: new Date().toISOString().slice(0, 10),
    systolicBp: numStr(m.systolicBp),
    diastolicBp: numStr(m.diastolicBp),
    weightKg: numStr(m.weightKg),
    bloodSugarMgDl: numStr(m.bloodSugarMgDl),
    haemoglobinGdL: numStr(m.haemoglobinGdL),
    heartRateBpm: numStr(m.heartRateBpm),
    bodyTempC: numStr(m.bodyTempC),
    otherMeasurements: m.otherMeasurements.textValue ?? '',
    notes: '',
  };
}

export function MaternalHealthMeasurementsCard({
  measurements,
  activeAshaId,
  canEdit,
  onSaveMeasurements,
}: MaternalHealthMeasurementsCardProps) {
  const { isDark } = useTheme();
  const safeMeasurements = measurements ?? createPendingMeasurements();

  const [isEditing, setIsEditing] = useState(false);
  const [formValues, setFormValues] = useState<HealthMeasurementsEditInput>(() =>
    toInitialFormValues(safeMeasurements)
  );
  const [fieldErrors, setFieldErrors] = useState<MeasurementFieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function handleOpenEdit() {
    setFormValues(toInitialFormValues(safeMeasurements));
    setFieldErrors({});
    setSaveError(null);
    setSaveSuccess(null);
    setIsEditing(true);
  }

  function renderStatusBadge(status: MeasurementStatus) {
    const label = MEASUREMENT_STATUS_LABELS[status];
    if (status === 'recorded') {
      return (
        <span
          className={[
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium',
            isDark
              ? 'bg-emerald-500/18 text-emerald-200 border border-emerald-400/35'
              : 'bg-[#eef7ec] text-[#31542d] border border-[#c9dfc5]',
          ].join(' ')}
        >
          {label}
        </span>
      );
    }
    if (status === 'updated') {
      return (
        <span
          className={[
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium',
            isDark
              ? 'bg-[#FFCED8]/20 text-[#FFCED8] border border-[#FFCED8]/35'
              : 'bg-[#FFDDDD] text-[#7c2937] border border-[#e3a3ad]',
          ].join(' ')}
        >
          {label}
        </span>
      );
    }
    if (status === 'estimated_demo') {
      return null;
    }
    return (
      <span
        className={[
          'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium border border-dashed',
          isDark
            ? 'border-white/20 text-[#9B9B9B]'
            : 'border-[#EADBD2] text-[#806D70]',
        ].join(' ')}
      >
        {label}
      </span>
    );
  }

  function renderMetaCaption(entry: HealthMeasurementEntry): string {
    if (entry.measurementStatus === 'estimated_demo') {
      return 'Initial baseline record — update during ASHA check-up';
    }
    if (entry.measurementStatus === 'pending' || entry.value === null) {
      return 'No actual measurement recorded yet';
    }
    const datePart = entry.recordedAt
      ? (formatDisplayDate(entry.recordedAt.slice(0, 10)) ??
        entry.recordedAt.slice(0, 10))
      : 'Today';
    const workerPart = entry.recordedByAshaId || activeAshaId;
    return `${datePart} • Worker ${workerPart}`;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSaving) return;

    const validationErrors = validateHealthMeasurementsInput(formValues);
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      return;
    }

    setFieldErrors({});
    setSaveError(null);
    setIsSaving(true);
    try {
      await onSaveMeasurements(formValues);
      setIsEditing(false);
      setSaveSuccess(
        'Maternal health measurements saved to IndexedDB and logged to antenatal visit history.'
      );
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Unable to save measurements right now.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  const bpCombinedStatus: MeasurementStatus =
    safeMeasurements.systolicBp.value !== null &&
    safeMeasurements.diastolicBp.value !== null
      ? safeMeasurements.systolicBp.measurementStatus
      : 'pending';

  const inputClass = [
    'h-11 w-full rounded-xl border px-3 text-[15px] focus-brand theme-transition',
    isDark
      ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
      : 'border-[#EADBD2] bg-white text-[#49383D]',
  ].join(' ');

  const measurementCards = [
    {
      title: 'Blood pressure',
      icon: Activity,
      entry: safeMeasurements.systolicBp,
      status: bpCombinedStatus,
      displayValue:
        safeMeasurements.systolicBp.value !== null &&
        safeMeasurements.diastolicBp.value !== null
          ? `${safeMeasurements.systolicBp.value}/${safeMeasurements.diastolicBp.value} mmHg`
          : null,
      meta: renderMetaCaption(safeMeasurements.systolicBp),
    },
    {
      title: 'Weight',
      icon: Scale,
      entry: safeMeasurements.weightKg,
      status: safeMeasurements.weightKg.measurementStatus,
      displayValue:
        safeMeasurements.weightKg.value !== null
          ? `${safeMeasurements.weightKg.value} kg`
          : null,
      meta: renderMetaCaption(safeMeasurements.weightKg),
    },
    {
      title: 'Blood sugar',
      icon: Droplets,
      entry: safeMeasurements.bloodSugarMgDl,
      status: safeMeasurements.bloodSugarMgDl.measurementStatus,
      displayValue:
        safeMeasurements.bloodSugarMgDl.value !== null
          ? `${safeMeasurements.bloodSugarMgDl.value} mg/dL`
          : null,
      meta: renderMetaCaption(safeMeasurements.bloodSugarMgDl),
    },
    {
      title: 'Haemoglobin',
      icon: Droplets,
      entry: safeMeasurements.haemoglobinGdL,
      status: safeMeasurements.haemoglobinGdL.measurementStatus,
      displayValue:
        safeMeasurements.haemoglobinGdL.value !== null
          ? `${safeMeasurements.haemoglobinGdL.value} g/dL`
          : null,
      meta: renderMetaCaption(safeMeasurements.haemoglobinGdL),
    },
    {
      title: 'Heart rate',
      icon: HeartPulse,
      entry: safeMeasurements.heartRateBpm,
      status: safeMeasurements.heartRateBpm.measurementStatus,
      displayValue:
        safeMeasurements.heartRateBpm.value !== null
          ? `${safeMeasurements.heartRateBpm.value} bpm`
          : null,
      meta: renderMetaCaption(safeMeasurements.heartRateBpm),
    },
    {
      title: 'Body temperature',
      icon: Thermometer,
      entry: safeMeasurements.bodyTempC,
      status: safeMeasurements.bodyTempC.measurementStatus,
      displayValue:
        safeMeasurements.bodyTempC.value !== null
          ? `${safeMeasurements.bodyTempC.value} °C`
          : null,
      meta: renderMetaCaption(safeMeasurements.bodyTempC),
    },
  ];

  return (
    <section
      aria-labelledby="profile-health-empty-heading"
      className={[
        'rounded-3xl border p-6 space-y-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="profile-health-empty-heading"
            className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]"
          >
            Maternal Health Measurements
          </h2>
          <p className="mt-1 text-[15px] font-normal leading-[1.65] text-[var(--text-muted)]">
            Tracks maternal vital measurements and updates recorded by your ASHA team.
          </p>
        </div>

        {canEdit && !isEditing && (
          <LoadingButton
            variant="outline"
            onClick={handleOpenEdit}
            icon={<Edit3 className="h-4 w-4" aria-hidden="true" />}
          >
            Edit Measurements
          </LoadingButton>
        )}
      </div>

      {saveSuccess && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-[14px] ${
            isDark
              ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
              : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className={`rounded-2xl border px-4 py-3 text-[14px] ${
            isDark
              ? 'border-[#FFCED8]/40 bg-[#FFCED8]/12 text-[#ECECEC]'
              : 'border-[#e3a3ad] bg-[#FFDDDD]/60 text-[#49383D]'
          }`}
        >
          {saveError}
        </div>
      )}

      {isEditing ? (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="meas-date"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Measurement Date
              </label>
              <input
                id="meas-date"
                type="date"
                value={formValues.measurementDate}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, measurementDate: e.target.value }))
                }
                className={inputClass}
              />
              {fieldErrors.measurementDate && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.measurementDate}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-sys"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Systolic BP (mmHg)
              </label>
              <input
                id="meas-sys"
                type="number"
                inputMode="numeric"
                value={formValues.systolicBp}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, systolicBp: e.target.value }))
                }
                placeholder="e.g., 120"
                className={inputClass}
              />
              {fieldErrors.systolicBp && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.systolicBp}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-dia"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Diastolic BP (mmHg)
              </label>
              <input
                id="meas-dia"
                type="number"
                inputMode="numeric"
                value={formValues.diastolicBp}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, diastolicBp: e.target.value }))
                }
                placeholder="e.g., 80"
                className={inputClass}
              />
              {fieldErrors.diastolicBp && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.diastolicBp}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-weight"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Weight (kg)
              </label>
              <input
                id="meas-weight"
                type="number"
                step="0.1"
                inputMode="decimal"
                value={formValues.weightKg}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, weightKg: e.target.value }))
                }
                placeholder="e.g., 58.5"
                className={inputClass}
              />
              {fieldErrors.weightKg && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.weightKg}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-bs"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Blood Sugar (mg/dL)
              </label>
              <input
                id="meas-bs"
                type="number"
                inputMode="numeric"
                value={formValues.bloodSugarMgDl}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, bloodSugarMgDl: e.target.value }))
                }
                placeholder="e.g., 104"
                className={inputClass}
              />
              {fieldErrors.bloodSugarMgDl && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.bloodSugarMgDl}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-hb"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Haemoglobin (g/dL)
              </label>
              <input
                id="meas-hb"
                type="number"
                step="0.1"
                inputMode="decimal"
                value={formValues.haemoglobinGdL}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, haemoglobinGdL: e.target.value }))
                }
                placeholder="e.g., 11.4"
                className={inputClass}
              />
              {fieldErrors.haemoglobinGdL && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.haemoglobinGdL}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-hr"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Heart Rate (bpm)
              </label>
              <input
                id="meas-hr"
                type="number"
                inputMode="numeric"
                value={formValues.heartRateBpm}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, heartRateBpm: e.target.value }))
                }
                placeholder="e.g., 78"
                className={inputClass}
              />
              {fieldErrors.heartRateBpm && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.heartRateBpm}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-temp"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Body Temperature (°C)
              </label>
              <input
                id="meas-temp"
                type="number"
                step="0.1"
                inputMode="decimal"
                value={formValues.bodyTempC}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, bodyTempC: e.target.value }))
                }
                placeholder="e.g., 36.8"
                className={inputClass}
              />
              {fieldErrors.bodyTempC && (
                <p className="text-[12px] text-[#e17b89]">
                  {fieldErrors.bodyTempC}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="meas-other"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Other Maternal Health Measurements
              </label>
              <input
                id="meas-other"
                type="text"
                value={formValues.otherMeasurements}
                onChange={(e) =>
                  setFormValues((p) => ({
                    ...p,
                    otherMeasurements: e.target.value,
                  }))
                }
                placeholder="e.g., Pedal edema absent, fetal heart sound audible"
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="meas-notes"
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Visit Session Note (logged in Visit History)
              </label>
              <input
                id="meas-notes"
                type="text"
                value={formValues.notes ?? ''}
                onChange={(e) =>
                  setFormValues((p) => ({ ...p, notes: e.target.value }))
                }
                placeholder={`Recorded by ${activeAshaId}`}
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
            <p className="text-[13px] text-[var(--text-muted)]">
              Saving as{' '}
              <span className="font-mono font-medium text-[var(--text-primary)]">
                {activeAshaId}
              </span>
              . Updates replace baseline estimates with actual ASHA-verified records and append a session in Visit History.
            </p>
            <div className="flex items-center gap-2">
              <LoadingButton
                type="button"
                variant="outline"
                onClick={() => setIsEditing(false)}
                icon={<X className="h-4 w-4" aria-hidden="true" />}
              >
                Cancel
              </LoadingButton>
              <LoadingButton
                type="submit"
                variant="asha"
                isLoading={isSaving}
                loadingText="Saving..."
              >
                Save Measurements
              </LoadingButton>
            </div>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {measurementCards.map((item) => {
            const Icon = item.icon;
            const hasValue = Boolean(item.displayValue);
            return (
              <div
                key={item.title}
                className={[
                  'rounded-2xl border p-4 space-y-2.5 flex flex-col justify-between',
                  hasValue
                    ? isDark
                      ? 'border-white/12 bg-[#171717]'
                      : 'border-[#EADBD2] bg-[#FFF4DE]/55'
                    : isDark
                      ? 'border-dashed border-white/15 bg-[#171717]/75'
                      : 'border-dashed border-[#EADBD2] bg-[#FFF4DE]/30',
                ].join(' ')}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-medium text-[var(--text-primary)]">
                      {item.title}
                    </span>
                    <Icon
                      className="h-4 w-4 text-[var(--text-muted)] shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="text-[19px] font-semibold leading-[1.3] text-[var(--text-primary)]">
                    {item.displayValue ?? 'Not measured'}
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div>{renderStatusBadge(item.status)}</div>
                  <p className="text-[12px] leading-[1.4] text-[var(--text-muted)]">
                    {item.meta}
                  </p>
                </div>
              </div>
            );
          })}

          {/* Other Available Maternal Measurements */}
          <div
            className={[
              'rounded-2xl border p-4 space-y-2.5 flex flex-col justify-between sm:col-span-2',
              safeMeasurements.otherMeasurements.textValue
                ? isDark
                  ? 'border-white/12 bg-[#171717]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/55'
                : isDark
                  ? 'border-dashed border-white/15 bg-[#171717]/75'
                  : 'border-dashed border-[#EADBD2] bg-[#FFF4DE]/30',
            ].join(' ')}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-medium text-[var(--text-primary)]">
                  Other available measurements
                </span>
                <Stethoscope
                  className="h-4 w-4 text-[var(--text-muted)] shrink-0"
                  aria-hidden="true"
                />
              </div>
              <div className="text-[15px] leading-[1.5] text-[var(--text-primary)]">
                {safeMeasurements.otherMeasurements.textValue ??
                  'No additional antenatal measurements recorded yet.'}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div>
                {renderStatusBadge(
                  safeMeasurements.otherMeasurements.textValue
                    ? safeMeasurements.otherMeasurements.measurementStatus
                    : 'pending'
                )}
              </div>
              <p className="text-[12px] text-[var(--text-muted)]">
                {safeMeasurements.otherMeasurements.measurementStatus ===
                'estimated_demo'
                  ? 'Initial baseline record note'
                  : safeMeasurements.otherMeasurements.recordedByAshaId
                    ? `Updated by ${safeMeasurements.otherMeasurements.recordedByAshaId}`
                    : 'Optional field note recorded during check-up'}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
