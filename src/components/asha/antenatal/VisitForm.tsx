import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ShieldAlert } from 'lucide-react';
import { FollowUpFields } from '@/components/asha/antenatal/FollowUpFields';
import { MeasurementFields } from '@/components/asha/antenatal/MeasurementFields';
import { ReferralFields } from '@/components/asha/antenatal/ReferralFields';
import { SymptomSelector } from '@/components/asha/antenatal/SymptomSelector';
import { VisitFormSection } from '@/components/asha/antenatal/VisitFormSection';
import { VisitSummary } from '@/components/asha/antenatal/VisitSummary';
import {
  RegistrationStepIndicator,
  type RegistrationStep,
} from '@/components/asha/RegistrationStepIndicator';
import { LoadingButton } from '@/components/common/LoadingButton';
import { ASHA_PROFILE_MOCK } from '@/data/ashaMockData';
import { useAuth } from '@/hooks/useAuth';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import type {
  AntenatalVisit,
  AntenatalVisitFormValues,
  VisitType,
} from '@/types/antenatalVisit';
import type { RegisteredMotherProfile } from '@/types/mother';
import {
  calculatePregnancyFromLmp,
  formatDisplayDate,
  formatIsoDate,
} from '@/utils/pregnancyCalculations';
import { sanitizeDigits } from '@/utils/validation';
import {
  validateAllVisitFields,
  validateMeasurementsAndSymptoms,
  validateNotesReferralAndFollowUp,
  validateVisitInfoAndPregnancy,
  type VisitFieldErrors,
} from '@/utils/visitValidation';

interface VisitFormProps {
  mother: RegisteredMotherProfile;
  nextVisitNumber: number;
  onSaved: (visit: AntenatalVisit) => void;
  onCancel: () => void;
}

const STEPS: RegistrationStep[] = [
  { id: 1, label: 'Visit & Pregnancy' },
  { id: 2, label: 'Vitals & Symptoms' },
  { id: 3, label: 'Notes & Referral' },
  { id: 4, label: 'Review & Save' },
];

export function VisitForm({
  mother,
  nextVisitNumber,
  onSaved,
  onCancel,
}: VisitFormProps) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const { recordAntenatalVisit } = useMotherStore();

  const lmpCalc =
    !mother.lmpUnknown && mother.lmpDate
      ? calculatePregnancyFromLmp(mother.lmpDate)
      : null;

  const initialWeeks =
    lmpCalc?.weeks ?? mother.currentPregnancyWeek ?? null;

  const [step, setStep] = useState<number>(1);
  const [values, setValues] = useState<AntenatalVisitFormValues>({
    visitDate: formatIsoDate(new Date()),
    visitType: 'health-centre-visit',
    visitLocation: mother.healthCentre || ASHA_PROFILE_MOCK.healthCentre,
    recordedBy: user?.displayName || ASHA_PROFILE_MOCK.fullName,

    gestationalAgeWeeks: initialWeeks !== null ? String(initialWeeks) : '',
    gestationalAgeDays: '',

    bloodPressureSystolic: '',
    bloodPressureDiastolic: '',
    weightKg: '',
    haemoglobin: '',
    otherMeasurements: '',

    symptomAssessment: 'none-reported',
    symptoms: [],
    symptomNotes: '',

    observations: '',
    mothersConcerns: '',
    workerNotes: '',
    informationCommunicated: '',

    referralAdvised: 'no',
    referralReason: '',
    referralDestination: mother.healthCentre || ASHA_PROFILE_MOCK.healthCentre,
    referralDate: '',
    referralStatus: 'not-applicable',

    followUpRequired: false,
    nextFollowUpDate: '',
    followUpPurpose: '',
    followUpNotes: '',
  });

  const [errors, setErrors] = useState<VisitFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedVisit, setSavedVisit] = useState<AntenatalVisit | null>(null);

  function updateField<K extends keyof AntenatalVisitFormValues>(
    field: K,
    value: AntenatalVisitFormValues[K]
  ) {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (submitError) setSubmitError(null);
  }

  function handleNextStep() {
    let stepErrors: VisitFieldErrors = {};
    if (step === 1) stepErrors = validateVisitInfoAndPregnancy(values);
    if (step === 2) stepErrors = validateMeasurementsAndSymptoms(values);
    if (step === 3) stepErrors = validateNotesReferralAndFollowUp(values);

    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      return;
    }
    setErrors({});
    setStep((prev) => Math.min(4, prev + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handlePreviousStep() {
    setErrors({});
    setStep((prev) => Math.max(1, prev - 1));
  }

  async function handleFinalSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting || savedVisit) return;

    const allErrors = validateAllVisitFields(values);
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      setSubmitError('Please resolve highlighted validation errors before saving.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const saved = await recordAntenatalVisit(mother.motherId, values);
      setSavedVisit(saved);
      window.setTimeout(() => {
        onSaved(saved);
      }, 900);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to save antenatal visit.'
      );
      setIsSubmitting(false);
    }
  }

  const inputClass = [
    'h-12 w-full rounded-xl border px-3.5 text-[16px] focus-brand theme-transition',
    isDark
      ? 'border-white/12 bg-[#212121] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
      : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
  ].join(' ');

  const textareaClass = [
    'w-full rounded-xl border p-3 text-[15px] leading-[1.5] focus-brand theme-transition',
    isDark
      ? 'border-white/12 bg-[#212121] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
      : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
  ].join(' ');

  const cardClass = [
    'rounded-3xl border p-5 sm:p-8 space-y-6 theme-transition',
    isDark
      ? 'border-white/12 bg-[#2A2A2A] shadow-[0_12px_36px_rgba(0,0,0,0.34)]'
      : 'border-[#EADBD2] bg-white shadow-[0_10px_32px_rgba(73,56,61,0.06)]',
  ].join(' ');

  const labelClass =
    'block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]';

  if (savedVisit) {
    return (
      <div className={cardClass} role="status" aria-live="polite">
        <div className="flex items-start gap-4">
          <span
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
              isDark
                ? 'bg-emerald-500/18 text-emerald-300 border border-emerald-400/35'
                : 'bg-[#eef7ec] text-[#31542d] border border-[#c9dfc5]'
            }`}
          >
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="space-y-2">
            <h2
              className={[
                'font-display-heading text-xl sm:text-2xl text-[var(--text-primary)]',
                isDark ? 'font-semibold' : 'font-bold',
              ].join(' ')}
            >
              Antenatal visit #{savedVisit.visitNumber} saved
            </h2>
            <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
              Recorded for{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {mother.fullName}
              </strong>{' '}
              ({savedVisit.id}). Opening visit details...
            </p>
          </div>
        </div>

        <LoadingButton
          variant="asha"
          fullWidth
          onClick={() => onSaved(savedVisit)}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          View Visit Details
        </LoadingButton>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <RegistrationStepIndicator steps={STEPS} currentStep={step} />

      <form onSubmit={handleFinalSubmit} noValidate className={cardClass}>
        {submitError && (
          <div
            role="alert"
            className={[
              'flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[14px] leading-[1.43]',
              isDark
                ? 'border-[#FFCED8]/40 bg-[#FFCED8]/12 text-[#ECECEC]'
                : 'border-[#e3a3ad] bg-[#FFDDDD]/55 text-[#49383D]',
            ].join(' ')}
          >
            <ShieldAlert
              className={`h-4 w-4 shrink-0 mt-0.5 ${
                isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'
              }`}
              aria-hidden="true"
            />
            <span>{submitError}</span>
          </div>
        )}

        {/* STEP 1 — SECTION A & SECTION B */}
        {step === 1 && (
          <div className="space-y-5 animate-gentle-in">
            <VisitFormSection
              title="Section A — Visit Information"
              badge={`Visit #${nextVisitNumber}`}
              description="Visit number is automatically determined from existing visits for this mother."
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="visit-date" className={labelClass}>
                    Visit Date *
                  </label>
                  <input
                    id="visit-date"
                    type="date"
                    value={values.visitDate}
                    onChange={(e) => updateField('visitDate', e.target.value)}
                    className={inputClass}
                    required
                  />
                  {errors.visitDate && (
                    <p
                      role="alert"
                      className={`text-[13px] ${
                        isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'
                      }`}
                    >
                      {errors.visitDate}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="visit-type" className={labelClass}>
                    Visit Type *
                  </label>
                  <select
                    id="visit-type"
                    value={values.visitType}
                    onChange={(e) =>
                      updateField('visitType', e.target.value as VisitType)
                    }
                    className={`${inputClass} cursor-pointer`}
                  >
                    <option value="home-visit">Home visit</option>
                    <option value="health-centre-visit">Health centre visit</option>
                    <option value="hospital-visit">Hospital visit</option>
                    <option value="other">Other</option>
                  </select>
                  {errors.visitType && (
                    <p
                      role="alert"
                      className={`text-[13px] ${
                        isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'
                      }`}
                    >
                      {errors.visitType}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="visit-location" className={labelClass}>
                    Visit Location *
                  </label>
                  <input
                    id="visit-location"
                    type="text"
                    value={values.visitLocation}
                    onChange={(e) => updateField('visitLocation', e.target.value)}
                    placeholder="e.g., Rampur North or Health Centre"
                    className={inputClass}
                    required
                  />
                  {errors.visitLocation && (
                    <p
                      role="alert"
                      className={`text-[13px] ${
                        isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'
                      }`}
                    >
                      {errors.visitLocation}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="visit-conducted-by" className={labelClass}>
                    Visit Conducted By
                  </label>
                  <input
                    id="visit-conducted-by"
                    type="text"
                    readOnly
                    value={values.recordedBy}
                    className={`${inputClass} opacity-85 cursor-default`}
                  />
                </div>
              </div>
            </VisitFormSection>

            <VisitFormSection
              title="Section B — Pregnancy Reference"
              badge="Read-only profile dates"
              description="Profile LMP and EDD remain untouched. Gestational age recorded here applies only to this visit."
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[14px]">
                <div
                  className={`rounded-xl border p-3 ${
                    isDark
                      ? 'border-white/10 bg-[#212121]'
                      : 'border-[#EADBD2] bg-white'
                  }`}
                >
                  <span className="block text-[var(--text-muted)]">Profile LMP</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {mother.lmpUnknown
                      ? 'Unknown'
                      : formatDisplayDate(mother.lmpDate) ?? 'Not recorded'}
                  </span>
                </div>

                <div
                  className={`rounded-xl border p-3 ${
                    isDark
                      ? 'border-white/10 bg-[#212121]'
                      : 'border-[#EADBD2] bg-white'
                  }`}
                >
                  <span className="block text-[var(--text-muted)]">
                    Profile EDD (Estimated)
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {mother.estimatedDueDate
                      ? formatDisplayDate(mother.estimatedDueDate) ??
                        mother.estimatedDueDate
                      : 'Not available'}
                  </span>
                </div>

                <div
                  className={`rounded-xl border p-3 ${
                    isDark
                      ? 'border-white/10 bg-[#212121]'
                      : 'border-[#EADBD2] bg-white'
                  }`}
                >
                  <span className="block text-[var(--text-muted)]">
                    Profile Trimester
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {mother.currentTrimester
                      ? `${mother.currentTrimester} trimester`
                      : 'Not determined'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="space-y-1.5">
                  <label htmlFor="visit-ga-weeks" className={labelClass}>
                    Gestational Age — Weeks (Optional)
                  </label>
                  <input
                    id="visit-ga-weeks"
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={values.gestationalAgeWeeks}
                    onChange={(e) =>
                      updateField(
                        'gestationalAgeWeeks',
                        sanitizeDigits(e.target.value)
                      )
                    }
                    placeholder={
                      lmpCalc
                        ? `Calculated from LMP: ${lmpCalc.weeks}`
                        : 'Leave blank if unknown'
                    }
                    className={inputClass}
                  />
                  {errors.gestationalAgeWeeks && (
                    <p
                      role="alert"
                      className={`text-[13px] ${
                        isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'
                      }`}
                    >
                      {errors.gestationalAgeWeeks}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="visit-ga-days" className={labelClass}>
                    Gestational Age — Days (0–6, Optional)
                  </label>
                  <input
                    id="visit-ga-days"
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={values.gestationalAgeDays}
                    onChange={(e) =>
                      updateField(
                        'gestationalAgeDays',
                        sanitizeDigits(e.target.value)
                      )
                    }
                    placeholder="0 to 6"
                    className={inputClass}
                  />
                  {errors.gestationalAgeDays && (
                    <p
                      role="alert"
                      className={`text-[13px] ${
                        isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'
                      }`}
                    >
                      {errors.gestationalAgeDays}
                    </p>
                  )}
                </div>
              </div>
            </VisitFormSection>
          </div>
        )}

        {/* STEP 2 — SECTION C & SECTION D */}
        {step === 2 && (
          <div className="space-y-5 animate-gentle-in">
            <MeasurementFields
              values={values}
              errors={errors}
              onChange={updateField}
            />
            <SymptomSelector
              values={values}
              errors={errors}
              onChange={updateField}
            />
          </div>
        )}

        {/* STEP 3 — SECTION E, F & G */}
        {step === 3 && (
          <div className="space-y-5 animate-gentle-in">
            <VisitFormSection
              title="Section E — Observations and Notes"
              badge="Optional"
              description="Record observations, the mother's concerns, and information shared. No treatment instructions are auto-generated."
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="visit-obs" className={labelClass}>
                    General Observations
                  </label>
                  <textarea
                    id="visit-obs"
                    rows={2}
                    value={values.observations}
                    onChange={(e) => updateField('observations', e.target.value)}
                    placeholder="General appearance and visit context..."
                    className={textareaClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="visit-concerns" className={labelClass}>
                    Mother&apos;s Concerns
                  </label>
                  <textarea
                    id="visit-concerns"
                    rows={2}
                    value={values.mothersConcerns}
                    onChange={(e) =>
                      updateField('mothersConcerns', e.target.value)
                    }
                    placeholder="Questions or concerns shared by the mother..."
                    className={textareaClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="visit-worker-notes" className={labelClass}>
                    ASHA Worker Notes
                  </label>
                  <textarea
                    id="visit-worker-notes"
                    rows={2}
                    value={values.workerNotes}
                    onChange={(e) => updateField('workerNotes', e.target.value)}
                    placeholder="Coordination or visit notes..."
                    className={textareaClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="visit-info-comm" className={labelClass}>
                    Advice or Information Communicated
                  </label>
                  <textarea
                    id="visit-info-comm"
                    rows={2}
                    value={values.informationCommunicated}
                    onChange={(e) =>
                      updateField('informationCommunicated', e.target.value)
                    }
                    placeholder="Information shared during the visit..."
                    className={textareaClass}
                  />
                </div>
              </div>
            </VisitFormSection>

            <ReferralFields
              values={values}
              errors={errors}
              onChange={updateField}
            />

            <FollowUpFields
              values={values}
              errors={errors}
              onChange={updateField}
            />
          </div>
        )}

        {/* STEP 4 — REVIEW & SAVE */}
        {step === 4 && (
          <div className="animate-gentle-in">
            <VisitSummary
              mother={mother}
              visitNumber={nextVisitNumber}
              values={values}
            />
          </div>
        )}

        {/* Navigation Footer */}
        <div
          className={`pt-4 border-t flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 ${
            isDark ? 'border-white/10' : 'border-[#EADBD2]'
          }`}
        >
          {step === 1 ? (
            <LoadingButton variant="outline" onClick={onCancel}>
              Cancel
            </LoadingButton>
          ) : (
            <LoadingButton
              variant="outline"
              onClick={handlePreviousStep}
              icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
            >
              Previous
            </LoadingButton>
          )}

          {step < 4 ? (
            <LoadingButton
              variant="asha"
              onClick={handleNextStep}
              icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Next Step
            </LoadingButton>
          ) : (
            <LoadingButton
              type="submit"
              variant="asha"
              isLoading={isSubmitting}
              loadingText="Saving visit..."
              icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
            >
              Confirm &amp; Save Visit
            </LoadingButton>
          )}
        </div>
      </form>
    </div>
  );
}
