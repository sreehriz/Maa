import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Info,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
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
  MotherPreferredLanguage,
  MotherRegistrationInput,
  PregnancyConfirmationType,
  RegisteredMotherProfile,
} from '@/types/mother';
import {
  validateAllRegistrationFields,
  validatePersonalStep,
  validatePregnancyStep,
  validateSupportAndConsentStep,
  type RegistrationFieldErrors,
} from '@/utils/formValidation';
import {
  calculateAgeFromDob,
  calculatePregnancyFromLmp,
  formatDisplayDate,
} from '@/utils/pregnancyCalculations';
import { sanitizeDigits } from '@/utils/validation';

interface MotherRegistrationFormProps {
  onSuccessNavigate: (motherId: string) => void;
  onCancel: () => void;
}

const STEPS: RegistrationStep[] = [
  { id: 1, label: 'Personal Info' },
  { id: 2, label: 'Pregnancy Info' },
  { id: 3, label: 'Contact & Consent' },
  { id: 4, label: 'Review & Confirm' },
];

const LANGUAGES: MotherPreferredLanguage[] = [
  'Hindi',
  'English',
  'Kannada',
  'Marathi',
  'Tamil',
  'Telugu',
  'Bengali',
  'Other',
];

const RELATIONSHIPS = [
  'Husband',
  'Mother',
  'Mother-in-law',
  'Father',
  'Sister',
  'Brother',
  'Other Family Member',
];

export function MotherRegistrationForm({
  onSuccessNavigate,
  onCancel,
}: MotherRegistrationFormProps) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const { registerMother, activeAshaId, activeWorker } = useMotherStore();

  const defaultAshaName =
    activeWorker?.name || user?.displayName || ASHA_PROFILE_MOCK.fullName;
  const defaultAshaId = activeAshaId;
  const defaultHealthCentre =
    activeWorker?.healthCentre ||
    user?.regionLabel ||
    ASHA_PROFILE_MOCK.healthCentre;

  const [step, setStep] = useState<number>(1);
  const [values, setValues] = useState<MotherRegistrationInput>({
    fullName: '',
    dateOfBirth: '',
    age: '',
    mobileNumber: '',
    alternateContactNumber: '',
    address: '',
    village: '',
    district: '',
    state: '',
    pinCode: '',
    preferredLanguage: 'Hindi',

    lmpUnknown: false,
    lmpDate: '',
    estimatedDueDate: '',
    pregnancyConfirmationDate: '',
    currentPregnancyWeek: '',
    previousPregnancies: '',
    pregnancyType: 'not-confirmed',

    emergencyContactName: '',
    emergencyRelationship: 'Husband',
    emergencyContactNumber: '',
    assignedAshaId: defaultAshaId,
    assignedAshaName: defaultAshaName,
    healthCentre: defaultHealthCentre,

    consentGiven: false,
  });

  const [errors, setErrors] = useState<RegistrationFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdMother, setCreatedMother] = useState<RegisteredMotherProfile | null>(
    null
  );

  const lmpPreview =
    !values.lmpUnknown && values.lmpDate
      ? calculatePregnancyFromLmp(values.lmpDate)
      : null;

  function updateField<K extends keyof MotherRegistrationInput>(
    field: K,
    value: MotherRegistrationInput[K]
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

  function handleDobChange(dobIso: string) {
    const calculated = calculateAgeFromDob(dobIso);
    setValues((prev) => ({
      ...prev,
      dateOfBirth: dobIso,
      age: calculated !== null ? String(calculated) : prev.age,
    }));
    if (errors.dateOfBirth) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.dateOfBirth;
        return next;
      });
    }
  }

  function handleLmpChange(lmpIso: string) {
    const calc = calculatePregnancyFromLmp(lmpIso);
    setValues((prev) => ({
      ...prev,
      lmpDate: lmpIso,
      currentPregnancyWeek: calc ? String(calc.weeks) : prev.currentPregnancyWeek,
      estimatedDueDate: calc ? calc.estimatedDueDateIso : prev.estimatedDueDate,
    }));
    if (errors.lmpDate) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.lmpDate;
        return next;
      });
    }
  }

  function handleLmpUnknownToggle(checked: boolean) {
    setValues((prev) => ({
      ...prev,
      lmpUnknown: checked,
      lmpDate: checked ? '' : prev.lmpDate,
      estimatedDueDate: checked ? '' : prev.estimatedDueDate,
      currentPregnancyWeek: checked ? '' : prev.currentPregnancyWeek,
    }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next.lmpDate;
      delete next.estimatedDueDate;
      delete next.currentPregnancyWeek;
      return next;
    });
  }

  function handleNextStep() {
    let stepErrors: RegistrationFieldErrors = {};
    if (step === 1) stepErrors = validatePersonalStep(values);
    if (step === 2) stepErrors = validatePregnancyStep(values);
    if (step === 3) stepErrors = validateSupportAndConsentStep(values);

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
    if (isSubmitting || createdMother) return;

    const allErrors = validateAllRegistrationFields(values);
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      setSubmitError('Please review highlighted fields before submitting.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const created = await registerMother(values);
      setCreatedMother(created);
      window.setTimeout(() => {
        onSuccessNavigate(created.motherId);
      }, 950);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Unable to save registration in prototype repository.'
      );
      setIsSubmitting(false);
    }
  }

  const inputClass = [
    'h-12 w-full rounded-xl border px-3.5 text-[16px] focus-brand theme-transition',
    isDark
      ? 'border-white/12 bg-[#171717] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
      : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
  ].join(' ');

  const cardClass = [
    'rounded-3xl border p-6 sm:p-8 space-y-6 theme-transition',
    isDark
      ? 'border-white/12 bg-[#2A2A2A] shadow-[0_12px_36px_rgba(0,0,0,0.34)]'
      : 'border-[#EADBD2] bg-white shadow-[0_10px_32px_rgba(73,56,61,0.06)]',
  ].join(' ');

  const labelClass =
    'block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]';

  function renderError(field: keyof MotherRegistrationInput) {
    const msg = errors[field];
    if (!msg) return null;
    return (
      <p
        role="alert"
        className={`mt-1 text-[14px] leading-[1.43] ${
          isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'
        }`}
      >
        {msg}
      </p>
    );
  }

  if (createdMother) {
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
              Mother registered in prototype
            </h2>
            <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
              <strong className="font-semibold text-[var(--text-primary)]">
                {createdMother.fullName}
              </strong>{' '}
              has been saved to local IndexedDB storage with Patient ID{' '}
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {createdMother.motherId}
              </span>
              . Opening her profile...
            </p>
          </div>
        </div>

        <LoadingButton
          variant="asha"
          fullWidth
          onClick={() => onSuccessNavigate(createdMother.motherId)}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          Open Mother Profile ({createdMother.motherId})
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

        {/* STEP 1 — PERSONAL INFORMATION */}
        {step === 1 && (
          <div className="space-y-5 animate-gentle-in">
            <div className="space-y-1">
              <h2 className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]">
                Section A: Personal Information
              </h2>
              <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
                Collect essential contact and residence details for maternal follow-up. No
                Aadhaar or government ID numbers are collected.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="reg-fullname" className={labelClass}>
                  Full Name *
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  value={values.fullName}
                  onChange={(e) => updateField('fullName', e.target.value)}
                  placeholder="Enter mother's full name"
                  className={inputClass}
                  required
                />
                {renderError('fullName')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-dob" className={labelClass}>
                  Date of Birth *
                </label>
                <input
                  id="reg-dob"
                  type="date"
                  value={values.dateOfBirth}
                  onChange={(e) => handleDobChange(e.target.value)}
                  className={inputClass}
                  required
                />
                {renderError('dateOfBirth')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-age" className={labelClass}>
                  Age (Years)
                </label>
                <input
                  id="reg-age"
                  type="text"
                  readOnly
                  value={values.age ? `${values.age} years` : 'Calculated from DOB'}
                  className={`${inputClass} opacity-85 cursor-default`}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-mobile" className={labelClass}>
                  Mobile Number *
                </label>
                <input
                  id="reg-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={values.mobileNumber}
                  onChange={(e) =>
                    updateField('mobileNumber', sanitizeDigits(e.target.value))
                  }
                  placeholder="10-digit Indian mobile"
                  className={inputClass}
                  required
                />
                {renderError('mobileNumber')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-alt-mobile" className={labelClass}>
                  Alternate Contact Number (Optional)
                </label>
                <input
                  id="reg-alt-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={values.alternateContactNumber}
                  onChange={(e) =>
                    updateField(
                      'alternateContactNumber',
                      sanitizeDigits(e.target.value)
                    )
                  }
                  placeholder="Optional 10-digit number"
                  className={inputClass}
                />
                {renderError('alternateContactNumber')}
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="reg-address" className={labelClass}>
                  Address *
                </label>
                <input
                  id="reg-address"
                  type="text"
                  value={values.address}
                  onChange={(e) => updateField('address', e.target.value)}
                  placeholder="House / street / landmark"
                  className={inputClass}
                  required
                />
                {renderError('address')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-village" className={labelClass}>
                  Village / Ward *
                </label>
                <input
                  id="reg-village"
                  type="text"
                  value={values.village}
                  onChange={(e) => updateField('village', e.target.value)}
                  placeholder="e.g., Rampur Central"
                  className={inputClass}
                  required
                />
                {renderError('village')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-district" className={labelClass}>
                  District *
                </label>
                <input
                  id="reg-district"
                  type="text"
                  value={values.district}
                  onChange={(e) => updateField('district', e.target.value)}
                  placeholder="e.g., Mandya"
                  className={inputClass}
                  required
                />
                {renderError('district')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-state" className={labelClass}>
                  State *
                </label>
                <input
                  id="reg-state"
                  type="text"
                  value={values.state}
                  onChange={(e) => updateField('state', e.target.value)}
                  placeholder="e.g., Karnataka"
                  className={inputClass}
                  required
                />
                {renderError('state')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-pin" className={labelClass}>
                  PIN Code *
                </label>
                <input
                  id="reg-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={values.pinCode}
                  onChange={(e) =>
                    updateField('pinCode', sanitizeDigits(e.target.value))
                  }
                  placeholder="6-digit PIN code"
                  className={inputClass}
                  required
                />
                {renderError('pinCode')}
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="reg-lang" className={labelClass}>
                  Preferred Language *
                </label>
                <select
                  id="reg-lang"
                  value={values.preferredLanguage}
                  onChange={(e) =>
                    updateField(
                      'preferredLanguage',
                      e.target.value as MotherPreferredLanguage
                    )
                  }
                  className={`${inputClass} cursor-pointer`}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
                {renderError('preferredLanguage')}
              </div>
            </div>
          </div>
        )}

        {/* STEP 2 — PREGNANCY INFORMATION */}
        {step === 2 && (
          <div className="space-y-5 animate-gentle-in">
            <div className="space-y-1">
              <h2 className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]">
                Section B: Pregnancy Information
              </h2>
              <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
                Record available pregnancy dates. If the Last Menstrual Period (LMP) is
                unknown, mark it as unknown rather than guessing dates.
              </p>
            </div>

            <div
              className={[
                'rounded-2xl border p-4 flex items-start gap-3',
                isDark
                  ? 'border-white/10 bg-[#171717]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/60',
              ].join(' ')}
            >
              <input
                id="reg-lmp-unknown"
                type="checkbox"
                checked={values.lmpUnknown}
                onChange={(e) => handleLmpUnknownToggle(e.target.checked)}
                className="mt-1 h-4.5 w-4.5 rounded accent-[#49383D] cursor-pointer"
              />
              <label
                htmlFor="reg-lmp-unknown"
                className="text-[14px] leading-[1.5] text-[var(--text-primary)] cursor-pointer"
              >
                <span className="font-medium block">
                  Last Menstrual Period (LMP) is unknown
                </span>
                <span className="text-[var(--text-muted)]">
                  Leave LMP blank and do not auto-calculate a definitive due date.
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="reg-lmp" className={labelClass}>
                  Last Menstrual Period (LMP) {!values.lmpUnknown && '*'}
                </label>
                <input
                  id="reg-lmp"
                  type="date"
                  disabled={values.lmpUnknown}
                  value={values.lmpDate}
                  onChange={(e) => handleLmpChange(e.target.value)}
                  className={`${inputClass} disabled:opacity-50 disabled:cursor-not-allowed`}
                />
                {renderError('lmpDate')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-edd" className={labelClass}>
                  Estimated Due Date (EDD — Estimated)
                </label>
                <input
                  id="reg-edd"
                  type="date"
                  value={values.estimatedDueDate}
                  onChange={(e) => updateField('estimatedDueDate', e.target.value)}
                  className={inputClass}
                />
                <p className="text-[13px] text-[var(--text-muted)]">
                  {lmpPreview
                    ? `Estimated from LMP: ${formatDisplayDate(lmpPreview.estimatedDueDateIso)}`
                    : 'Leave blank if unavailable; never auto-invented when LMP is unknown.'}
                </p>
                {renderError('estimatedDueDate')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-week" className={labelClass}>
                  Current Pregnancy Week (Estimated)
                </label>
                <input
                  id="reg-week"
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={values.currentPregnancyWeek}
                  onChange={(e) =>
                    updateField(
                      'currentPregnancyWeek',
                      sanitizeDigits(e.target.value)
                    )
                  }
                  placeholder={
                    lmpPreview ? `Calculated: ${lmpPreview.weeks}` : 'Optional (1–42)'
                  }
                  className={inputClass}
                />
                {renderError('currentPregnancyWeek')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-confirm-date" className={labelClass}>
                  Pregnancy Confirmation Date (Optional)
                </label>
                <input
                  id="reg-confirm-date"
                  type="date"
                  value={values.pregnancyConfirmationDate}
                  onChange={(e) =>
                    updateField('pregnancyConfirmationDate', e.target.value)
                  }
                  className={inputClass}
                />
                {renderError('pregnancyConfirmationDate')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-prev-preg" className={labelClass}>
                  Previous Pregnancies (Optional)
                </label>
                <input
                  id="reg-prev-preg"
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={values.previousPregnancies}
                  onChange={(e) =>
                    updateField(
                      'previousPregnancies',
                      sanitizeDigits(e.target.value)
                    )
                  }
                  placeholder="e.g., 0, 1, 2"
                  className={inputClass}
                />
                {renderError('previousPregnancies')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-preg-type" className={labelClass}>
                  Pregnancy Type (If Clinically Confirmed)
                </label>
                <select
                  id="reg-preg-type"
                  value={values.pregnancyType}
                  onChange={(e) =>
                    updateField(
                      'pregnancyType',
                      e.target.value as PregnancyConfirmationType
                    )
                  }
                  className={`${inputClass} cursor-pointer`}
                >
                  <option value="not-confirmed">Not clinically confirmed / Unknown</option>
                  <option value="single">Single (Confirmed)</option>
                  <option value="multiple">Multiple (Confirmed)</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3 — CONTACT, SUPPORT & CONSENT */}
        {step === 3 && (
          <div className="space-y-5 animate-gentle-in">
            <div className="space-y-1">
              <h2 className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]">
                Section C &amp; D: Support Contact and Consent
              </h2>
              <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
                Provide an emergency family contact and confirm prototype consent for
                maternal follow-up.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="reg-em-name" className={labelClass}>
                  Emergency Contact Name *
                </label>
                <input
                  id="reg-em-name"
                  type="text"
                  value={values.emergencyContactName}
                  onChange={(e) =>
                    updateField('emergencyContactName', e.target.value)
                  }
                  placeholder="Family member or caregiver name"
                  className={inputClass}
                  required
                />
                {renderError('emergencyContactName')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-em-rel" className={labelClass}>
                  Relationship *
                </label>
                <select
                  id="reg-em-rel"
                  value={values.emergencyRelationship}
                  onChange={(e) =>
                    updateField('emergencyRelationship', e.target.value)
                  }
                  className={`${inputClass} cursor-pointer`}
                >
                  {RELATIONSHIPS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
                {renderError('emergencyRelationship')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-em-phone" className={labelClass}>
                  Emergency Contact Number *
                </label>
                <input
                  id="reg-em-phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={values.emergencyContactNumber}
                  onChange={(e) =>
                    updateField(
                      'emergencyContactNumber',
                      sanitizeDigits(e.target.value)
                    )
                  }
                  placeholder="10-digit Indian mobile"
                  className={inputClass}
                  required
                />
                {renderError('emergencyContactNumber')}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-health-centre" className={labelClass}>
                  Health Centre *
                </label>
                <input
                  id="reg-health-centre"
                  type="text"
                  value={values.healthCentre}
                  onChange={(e) => updateField('healthCentre', e.target.value)}
                  className={inputClass}
                  required
                />
                {renderError('healthCentre')}
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="reg-asha" className={labelClass}>
                  Assigned ASHA Worker
                </label>
                <input
                  id="reg-asha"
                  type="text"
                  readOnly
                  value={`${values.assignedAshaName} (${values.assignedAshaId})`}
                  className={`${inputClass} opacity-85 cursor-default`}
                />
              </div>
            </div>

            {/* Prototype Consent Box */}
            <div
              className={[
                'rounded-2xl border p-4 sm:p-5 space-y-3',
                isDark
                  ? 'border-white/12 bg-[#171717]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/55',
              ].join(' ')}
            >
              <div className="flex items-start gap-2.5">
                <ShieldCheck
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    isDark ? 'text-[#FFE8C4]' : 'text-[#49383D]'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                    Informed Follow-up Consent (Prototype Notice)
                  </h3>
                  <p className="text-[14px] leading-[1.6] text-[var(--text-muted)]">
                    Information recorded here is used solely for maternal healthcare
                    follow-up and visit continuity under your assigned ASHA worker. This
                    is a prototype consent interface and not a substitute for a legally
                    reviewed consent workflow.
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-3 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={values.consentGiven}
                  onChange={(e) => updateField('consentGiven', e.target.checked)}
                  className="mt-1 h-4.5 w-4.5 rounded accent-[#49383D] cursor-pointer"
                />
                <span className="text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]">
                  I confirm the mother has consented to recording these details for
                  prototype maternal follow-up. *
                </span>
              </label>
              {renderError('consentGiven')}
            </div>
          </div>
        )}

        {/* STEP 4 — CONFIRMATION REVIEW */}
        {step === 4 && (
          <div className="space-y-5 animate-gentle-in">
            <div className="space-y-1">
              <h2 className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]">
                Review &amp; Confirm Registration
              </h2>
              <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
                Verify details before saving to IndexedDB and assigning the next
                available Patient ID (<code className="font-mono text-[14px]">P001…</code>).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div
                className={[
                  'rounded-2xl border p-4 space-y-2',
                  isDark
                    ? 'border-white/10 bg-[#171717]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/45',
                ].join(' ')}
              >
                <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Personal Details
                </h3>
                <dl className="space-y-1 text-[14px] leading-[1.5]">
                  <div>
                    <dt className="inline text-[var(--text-muted)]">Name: </dt>
                    <dd className="inline font-medium text-[var(--text-primary)]">
                      {values.fullName}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">DOB / Age: </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {formatDisplayDate(values.dateOfBirth)} ({values.age} yrs)
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">Mobile: </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      +91 {values.mobileNumber}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">Location: </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {values.village}, {values.district}, {values.state} — {values.pinCode}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">Language: </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {values.preferredLanguage}
                    </dd>
                  </div>
                </dl>
              </div>

              <div
                className={[
                  'rounded-2xl border p-4 space-y-2',
                  isDark
                    ? 'border-white/10 bg-[#171717]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/45',
                ].join(' ')}
              >
                <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Pregnancy &amp; Support
                </h3>
                <dl className="space-y-1 text-[14px] leading-[1.5]">
                  <div>
                    <dt className="inline text-[var(--text-muted)]">LMP: </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {values.lmpUnknown
                        ? 'Unknown (recorded as unknown)'
                        : formatDisplayDate(values.lmpDate) ?? 'Not provided'}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">
                      Estimated Due Date:{' '}
                    </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {values.estimatedDueDate
                        ? `${formatDisplayDate(values.estimatedDueDate)} (Estimated)`
                        : 'Not available'}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">
                      Pregnancy Week:{' '}
                    </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {values.currentPregnancyWeek
                        ? `Week ${values.currentPregnancyWeek} (Estimated)`
                        : 'Not available'}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">
                      Emergency Contact:{' '}
                    </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {values.emergencyContactName} ({values.emergencyRelationship}) • +91{' '}
                      {values.emergencyContactNumber}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-[var(--text-muted)]">Assigned ASHA: </dt>
                    <dd className="inline text-[var(--text-primary)]">
                      {values.assignedAshaName} ({values.assignedAshaId})
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div
              className={[
                'flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-[14px] leading-[1.43]',
                isDark
                  ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/55 text-[#806D70]',
              ].join(' ')}
            >
              <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Saved locally in browser <strong>IndexedDB</strong> (
                <code className="font-mono">MotherHealthcareDB</code>) so records persist
                across refreshes, logout/login, and browser restarts. Passwords and OTPs are
                never stored.
              </span>
            </div>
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
              key="reg-next-step-btn"
              variant="asha"
              onClick={handleNextStep}
              icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Next Step
            </LoadingButton>
          ) : (
            <LoadingButton
              key="reg-confirm-submit-btn"
              type="submit"
              variant="asha"
              isLoading={isSubmitting}
              loadingText="Registering..."
              icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
            >
              Confirm &amp; Register Mother
            </LoadingButton>
          )}
        </div>
      </form>
    </div>
  );
}
