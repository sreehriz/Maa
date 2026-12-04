import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardPlus,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { AshaHeader } from '@/components/asha/AshaHeader';
import { AshaSidebar } from '@/components/asha/AshaSidebar';
import { ExperimentalMlScreeningSection } from '@/components/asha/ExperimentalMlScreeningSection';
import { MaternalHealthMeasurementsCard } from '@/components/asha/MaternalHealthMeasurementsCard';
import { MotherContactCard } from '@/components/asha/MotherContactCard';
import { MotherProfileHeader } from '@/components/asha/MotherProfileHeader';
import { PregnancyInfoCard } from '@/components/asha/PregnancyInfoCard';
import { LoadingButton } from '@/components/common/LoadingButton';
import { ASHA_NOTIFICATIONS_MOCK, ASHA_PROFILE_MOCK } from '@/data/ashaMockData';
import { useAuth } from '@/hooks/useAuth';
import { useMotherStore } from '@/hooks/useMotherStore';
import type { PatientAccessCheckResult } from '@/context/MotherStoreContext';
import { useTheme } from '@/hooks/useTheme';
import type { AshaNavSection } from '@/types/asha';
import { MEASUREMENT_STATUS_LABELS } from '@/types/measurements';
import type {
  MotherPreferredLanguage,
  MotherProfileUpdateInput,
  MotherRegistrationInput,
  PregnancyConfirmationType,
  RegisteredMotherProfile,
} from '@/types/mother';
import {
  validatePersonalStep,
  validatePregnancyStep,
  type RegistrationFieldErrors,
} from '@/utils/formValidation';
import {
  calculateAgeFromDob,
  calculatePregnancyFromLmp,
  formatDisplayDate,
} from '@/utils/pregnancyCalculations';
import type { VisitType } from '@/types/antenatalVisit';
import { sanitizeDigits } from '@/utils/validation';

function toUpdateValues(mother: RegisteredMotherProfile): MotherProfileUpdateInput {
  return {
    fullName: mother.fullName,
    dateOfBirth: mother.dateOfBirth,
    age: mother.age !== null ? String(mother.age) : '',
    mobileNumber: mother.mobileNumber,
    alternateContactNumber: mother.alternateContactNumber ?? '',
    address: mother.address,
    village: mother.village,
    district: mother.district,
    state: mother.state,
    pinCode: mother.pinCode,
    preferredLanguage: mother.preferredLanguage,
    lmpUnknown: mother.lmpUnknown,
    lmpDate: mother.lmpDate ?? '',
    estimatedDueDate: mother.estimatedDueDate ?? '',
    pregnancyConfirmationDate: mother.pregnancyConfirmationDate ?? '',
    currentPregnancyWeek:
      mother.currentPregnancyWeek !== null
        ? String(mother.currentPregnancyWeek)
        : '',
    previousPregnancies:
      mother.previousPregnancies !== null &&
      mother.previousPregnancies !== undefined
        ? String(mother.previousPregnancies)
        : '',
    pregnancyType: mother.pregnancyType,
    emergencyContactName: mother.emergencyContactName,
    emergencyRelationship: mother.emergencyRelationship,
    emergencyContactNumber: mother.emergencyContactNumber,
    healthCentre: mother.healthCentre,
  };
}

export function MotherProfilePage() {
  const { motherId } = useParams<{ motherId: string }>();
  const navigate = useNavigate();
  const { user, logout, isLoading } = useAuth();
  const {
    activeAshaId,
    activeWorker,
    isSupervisorAuthorized,
    getMotherById,
    checkPatientAccess,
    getVisitsForMother,
    updateMother,
    updatePatientMeasurements,
    archiveMother,
    isLoading: isDbLoading,
    dbError,
    reloadFromDatabase,
  } = useMotherStore();
  const { isDark } = useTheme();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showRecordsNotice, setShowRecordsNotice] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [editErrors, setEditErrors] = useState<RegistrationFieldErrors>({});
  const [accessCheck, setAccessCheck] = useState<PatientAccessCheckResult | null>(
    null
  );

  useEffect(() => {
    let active = true;
    if (!motherId || isDbLoading) return;
    void checkPatientAccess(motherId).then((res) => {
      if (active) setAccessCheck(res);
    });
    return () => {
      active = false;
    };
  }, [checkPatientAccess, isDbLoading, motherId]);

  const mother =
    accessCheck?.status === 'forbidden'
      ? null
      : (motherId ? getMotherById(motherId) : null) ??
        accessCheck?.profile ??
        null;
  const motherVisits = mother ? getVisitsForMother(mother.motherId) : [];

  const VISIT_TYPE_LABELS: Record<VisitType, string> = {
    'home-visit': 'Home visit',
    'health-centre-visit': 'Health centre visit',
    'hospital-visit': 'Hospital visit',
    other: 'Other',
  };
  const [editValues, setEditValues] = useState<MotherProfileUpdateInput | null>(
    () => (mother ? toUpdateValues(mother) : null)
  );

  useEffect(() => {
    if (mother && !isEditing) {
      setEditValues(toUpdateValues(mother));
    }
  }, [mother, isEditing]);

  const firstName =
    activeWorker?.name?.trim().split(/\s+/)[0] ||
    user?.displayName?.trim().split(/\s+/)[0] ||
    ASHA_PROFILE_MOCK.firstName;
  const workerId = activeAshaId;
  const healthCentre =
    activeWorker?.healthCentre ||
    user?.regionLabel ||
    ASHA_PROFILE_MOCK.healthCentre;
  const unreadCount = ASHA_NOTIFICATIONS_MOCK.filter((item) => item.unread).length;

  function handleSelectSection(section: AshaNavSection) {
    navigate(`/asha/dashboard?section=${section}`);
  }

  async function handleLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  function handleToggleEdit() {
    if (!mother) return;
    setEditErrors({});
    setSaveMessage(null);
    setEditValues(toUpdateValues(mother));
    setIsEditing((prev) => !prev);
  }

  async function handleSaveEdit(event: FormEvent) {
    event.preventDefault();
    if (!mother || !editValues || isSaving) return;

    const validationInput: MotherRegistrationInput = {
      ...editValues,
      assignedAshaId: mother.assignedAshaId,
      assignedAshaName: mother.assignedAshaName,
      consentGiven: true,
    };

    const combinedErrors: RegistrationFieldErrors = {
      ...validatePersonalStep(validationInput),
      ...validatePregnancyStep(validationInput),
    };

    if (!editValues.emergencyContactName.trim()) {
      combinedErrors.emergencyContactName = 'Please enter an emergency contact name.';
    }
    if (!/^[6-9]\d{9}$/.test(sanitizeDigits(editValues.emergencyContactNumber))) {
      combinedErrors.emergencyContactNumber =
        'Enter a valid 10-digit Indian mobile number.';
    }

    if (Object.keys(combinedErrors).length > 0) {
      setEditErrors(combinedErrors);
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      await updateMother(mother.motherId, editValues);
      setIsEditing(false);
      setSaveMessage('Profile changes saved locally in IndexedDB.');
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save profile updates.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleArchiveMother() {
    if (!mother || isArchiving) return;
    const confirmed = window.confirm(
      `Archive mother profile ${mother.fullName} (${mother.motherId})? Archived records remain preserved in IndexedDB history and are hidden from active rosters.`
    );
    if (!confirmed) return;

    setIsArchiving(true);
    setSaveError(null);
    try {
      await archiveMother(mother.motherId);
      navigate('/asha/dashboard?section=mothers', { replace: true });
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to archive mother profile.'
      );
      setIsArchiving(false);
    }
  }

  const inputClass = [
    'h-11 w-full rounded-xl border px-3 text-[15px] focus-brand theme-transition',
    isDark
      ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
      : 'border-[#EADBD2] bg-white text-[#49383D]',
  ].join(' ');

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex theme-transition">
      <AshaSidebar
        activeSection="mothers"
        onSelectSection={handleSelectSection}
        onLogout={handleLogout}
        isLoggingOut={isLoading}
        unreadCount={unreadCount}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <AshaHeader
          firstName={firstName}
          initials={ASHA_PROFILE_MOCK.initials}
          workerId={workerId}
          healthCentre={healthCentre}
          unreadCount={unreadCount}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onSelectSection={handleSelectSection}
        />

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {isDbLoading ? (
            <div
              role="status"
              className={[
                'max-w-xl rounded-3xl border p-6 flex items-center gap-3 theme-transition',
                isDark
                  ? 'border-white/10 bg-[#2A2A2A] text-[#ECECEC]'
                  : 'border-[#EADBD2] bg-white text-[#49383D]',
              ].join(' ')}
            >
              <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
              <span className="text-[15px]">
                Loading profile from local IndexedDB storage…
              </span>
            </div>
          ) : dbError ? (
            <div
              role="alert"
              className={[
                'max-w-xl rounded-3xl border p-8 space-y-4 theme-transition',
                isDark
                  ? 'border-[#FFCED8]/40 bg-[#FFCED8]/10 text-[#ECECEC]'
                  : 'border-[#e3a3ad] bg-[#FFDDDD]/60 text-[#49383D]',
              ].join(' ')}
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-6 w-6 shrink-0 text-[#FFCED8]" aria-hidden="true" />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold">
                    Local Database Unavailable
                  </h1>
                  <p className="text-[15px] leading-[1.6] text-[var(--text-muted)]">
                    {dbError}
                  </p>
                </div>
              </div>
              <LoadingButton
                variant="asha"
                onClick={() => void reloadFromDatabase()}
                icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              >
                Retry Database Load
              </LoadingButton>
            </div>
          ) : accessCheck?.status === 'forbidden' ? (
            <div
              role="alert"
              className={[
                'max-w-xl rounded-3xl border p-8 space-y-4 theme-transition',
                isDark
                  ? 'border-[#FFCED8]/40 bg-[#FFCED8]/10 text-[#ECECEC]'
                  : 'border-[#e3a3ad] bg-[#FFDDDD]/60 text-[#49383D]',
              ].join(' ')}
            >
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-6 w-6 shrink-0 text-[#FFCED8]" aria-hidden="true" />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold">
                    Access Denied — Confidential Record
                  </h1>
                  <p className="text-[15px] leading-[1.7] text-[var(--text-muted)]">
                    {accessCheck.message ||
                      `This patient profile is not assigned to your ASHA Worker ID (${workerId}).`}
                  </p>
                </div>
              </div>
              <LoadingButton
                variant="asha"
                onClick={() => navigate('/asha/dashboard?section=mothers')}
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                Return to My Patients
              </LoadingButton>
            </div>
          ) : !mother ? (
            <div
              className={[
                'max-w-xl rounded-3xl border p-8 space-y-4 theme-transition',
                isDark
                  ? 'border-white/12 bg-[#2A2A2A]'
                  : 'border-[#EADBD2] bg-white',
              ].join(' ')}
            >
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-6 w-6 shrink-0 text-[#FFCED8]" aria-hidden="true" />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Profile not available
                  </h1>
                  <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
                    This prototype mother profile could not be found under your assigned ASHA
                    worker account ({workerId}).
                  </p>
                </div>
              </div>
              <LoadingButton
                variant="asha"
                onClick={() => navigate('/asha/dashboard?section=mothers')}
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                Return to My Patients
              </LoadingButton>
            </div>
          ) : (
            <div className="space-y-6 animate-gentle-in">
              {saveError && (
                <div
                  role="alert"
                  className={[
                    'rounded-2xl border px-4 py-3 text-[15px]',
                    isDark
                      ? 'border-[#FFCED8]/40 bg-[#FFCED8]/12 text-[#ECECEC]'
                      : 'border-[#e3a3ad] bg-[#FFDDDD]/60 text-[#49383D]',
                  ].join(' ')}
                >
                  {saveError}
                </div>
              )}

              <MotherProfileHeader
                mother={mother}
                isEditing={isEditing}
                isArchiving={isArchiving}
                onToggleEdit={handleToggleEdit}
                onArchiveMother={handleArchiveMother}
                onRecordVisit={() =>
                  navigate(`/asha/mothers/${mother.motherId}/visits/new`)
                }
                onBackToMothers={() => navigate('/asha/dashboard?section=mothers')}
                onViewHealthRecords={() => {
                  setShowRecordsNotice((prev) => !prev);
                  document
                    .getElementById('profile-health-empty-heading')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />

              {saveMessage && (
                <div
                  role="status"
                  className={[
                    'flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-[14px] leading-[1.43]',
                    isDark
                      ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                      : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]',
                  ].join(' ')}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saveMessage}</span>
                </div>
              )}

              {showRecordsNotice && (
                <div
                  role="status"
                  className={[
                    'flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-[14px] leading-[1.43] animate-gentle-in',
                    isDark
                      ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC]'
                      : 'border-[#EADBD2] bg-white text-[#49383D]',
                  ].join(' ')}
                >
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>
                    Detailed longitudinal health records and clinical attachments will be
                    available in Phase 1C.2 and Phase 1C.3.
                  </span>
                </div>
              )}

              {/* Inline Edit Profile Drawer */}
              {isEditing && editValues && (
                <form
                  onSubmit={handleSaveEdit}
                  noValidate
                  className={[
                    'rounded-3xl border p-6 space-y-5 animate-gentle-in',
                    isDark
                      ? 'border-[#FFE8C4]/35 bg-[#2A2A2A]'
                      : 'border-[#e8c68f] bg-white',
                  ].join(' ')}
                >
                  <h2 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Edit Profile Details
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={editValues.fullName}
                        onChange={(e) =>
                          setEditValues({ ...editValues, fullName: e.target.value })
                        }
                        className={inputClass}
                      />
                      {editErrors.fullName && (
                        <p className="text-[13px] text-[#FFCED8]">{editErrors.fullName}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Date of Birth
                      </label>
                      <input
                        type="date"
                        value={editValues.dateOfBirth}
                        onChange={(e) => {
                          const dob = e.target.value;
                          const calcAge = calculateAgeFromDob(dob);
                          setEditValues({
                            ...editValues,
                            dateOfBirth: dob,
                            age: calcAge !== null ? String(calcAge) : editValues.age,
                          });
                        }}
                        className={inputClass}
                      />
                      {editErrors.dateOfBirth && (
                        <p className="text-[13px] text-[#FFCED8]">{editErrors.dateOfBirth}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Mobile Number
                      </label>
                      <input
                        type="tel"
                        maxLength={10}
                        value={editValues.mobileNumber}
                        onChange={(e) =>
                          setEditValues({
                            ...editValues,
                            mobileNumber: sanitizeDigits(e.target.value),
                          })
                        }
                        className={inputClass}
                      />
                      {editErrors.mobileNumber && (
                        <p className="text-[13px] text-[#FFCED8]">{editErrors.mobileNumber}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Village / Ward
                      </label>
                      <input
                        type="text"
                        value={editValues.village}
                        onChange={(e) =>
                          setEditValues({ ...editValues, village: e.target.value })
                        }
                        className={inputClass}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Preferred Language
                      </label>
                      <select
                        value={editValues.preferredLanguage}
                        onChange={(e) =>
                          setEditValues({
                            ...editValues,
                            preferredLanguage: e.target.value as MotherPreferredLanguage,
                          })
                        }
                        className={inputClass}
                      >
                        <option value="Hindi">Hindi</option>
                        <option value="English">English</option>
                        <option value="Kannada">Kannada</option>
                        <option value="Marathi">Marathi</option>
                        <option value="Tamil">Tamil</option>
                        <option value="Telugu">Telugu</option>
                        <option value="Bengali">Bengali</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Pregnancy Type
                      </label>
                      <select
                        value={editValues.pregnancyType}
                        onChange={(e) =>
                          setEditValues({
                            ...editValues,
                            pregnancyType: e.target.value as PregnancyConfirmationType,
                          })
                        }
                        className={inputClass}
                      >
                        <option value="not-confirmed">Not clinically confirmed</option>
                        <option value="single">Single (Confirmed)</option>
                        <option value="multiple">Multiple (Confirmed)</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        LMP Date
                      </label>
                      <input
                        type="date"
                        disabled={editValues.lmpUnknown}
                        value={editValues.lmpDate}
                        onChange={(e) => {
                          const lmp = e.target.value;
                          const calc = calculatePregnancyFromLmp(lmp);
                          setEditValues({
                            ...editValues,
                            lmpDate: lmp,
                            currentPregnancyWeek: calc
                              ? String(calc.weeks)
                              : editValues.currentPregnancyWeek,
                            estimatedDueDate: calc
                              ? calc.estimatedDueDateIso
                              : editValues.estimatedDueDate,
                          });
                        }}
                        className={`${inputClass} disabled:opacity-50`}
                      />
                      <label className="inline-flex items-center gap-2 pt-1 text-[13px] text-[var(--text-muted)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editValues.lmpUnknown}
                          onChange={(e) =>
                            setEditValues({
                              ...editValues,
                              lmpUnknown: e.target.checked,
                              lmpDate: e.target.checked ? '' : editValues.lmpDate,
                              estimatedDueDate: e.target.checked
                                ? ''
                                : editValues.estimatedDueDate,
                              currentPregnancyWeek: e.target.checked
                                ? ''
                                : editValues.currentPregnancyWeek,
                            })
                          }
                        />
                        <span>LMP is unknown</span>
                      </label>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Emergency Contact Name
                      </label>
                      <input
                        type="text"
                        value={editValues.emergencyContactName}
                        onChange={(e) =>
                          setEditValues({
                            ...editValues,
                            emergencyContactName: e.target.value,
                          })
                        }
                        className={inputClass}
                      />
                      {editErrors.emergencyContactName && (
                        <p className="text-[13px] text-[#FFCED8]">
                          {editErrors.emergencyContactName}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[14px] font-medium text-[var(--text-primary)]">
                        Emergency Contact Number
                      </label>
                      <input
                        type="tel"
                        maxLength={10}
                        value={editValues.emergencyContactNumber}
                        onChange={(e) =>
                          setEditValues({
                            ...editValues,
                            emergencyContactNumber: sanitizeDigits(e.target.value),
                          })
                        }
                        className={inputClass}
                      />
                      {editErrors.emergencyContactNumber && (
                        <p className="text-[13px] text-[#FFCED8]">
                          {editErrors.emergencyContactNumber}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                    <LoadingButton variant="outline" onClick={handleToggleEdit}>
                      Cancel
                    </LoadingButton>
                    <LoadingButton type="submit" variant="asha" isLoading={isSaving}>
                      Save Changes
                    </LoadingButton>
                  </div>
                </form>
              )}

              {/* Pregnancy Overview & Contact Info */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-7">
                  <PregnancyInfoCard mother={mother} />
                </div>
                <div className="xl:col-span-5">
                  <MotherContactCard mother={mother} />
                </div>
              </div>

              {/* ASHA Assignment & Dataset Summary */}
              <section
                aria-labelledby="asha-assignment-summary-heading"
                className={[
                  'rounded-3xl border p-6 space-y-4 theme-transition',
                  isDark
                    ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
                    : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="asha-assignment-summary-heading"
                    className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]"
                  >
                    ASHA Assignment &amp; Dataset Details
                  </h2>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[14px]">
                  <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5">
                    <dt className="text-[var(--text-muted)]">ASHA Worker ID</dt>
                    <dd className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
                      {mother.assignedAshaId}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5">
                    <dt className="text-[var(--text-muted)]">ASHA Worker Name</dt>
                    <dd className="mt-1 font-medium text-[var(--text-primary)]">
                      {mother.assignedAshaName}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5">
                    <dt className="text-[var(--text-muted)]">Assigned At</dt>
                    <dd className="mt-1 text-[var(--text-primary)]">
                      {mother.assignedAtIso
                        ? (formatDisplayDate(mother.assignedAtIso.slice(0, 10)) ??
                          mother.assignedAtIso.slice(0, 10))
                        : 'Recorded on seed'}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5">
                    <dt className="text-[var(--text-muted)]">Assignment Status</dt>
                    <dd className="mt-1 capitalize text-[var(--text-primary)]">
                      {mother.assignmentStatus ?? 'assigned'}
                    </dd>
                  </div>
                </dl>

                {mother.extraDatasetFields && (
                  <div className="rounded-2xl border border-[var(--border-subtle)] p-4 text-[14px] text-[var(--text-muted)] space-y-1">
                    <div className="font-medium text-[var(--text-primary)]">
                      Preserved Dataset Attributes
                    </div>
                    <p className="leading-[1.6]">{mother.summaryNote}</p>
                  </div>
                )}
              </section>

              {/* Maternal Health Measurements (Editable with Source & Verification Tracking) */}
              <MaternalHealthMeasurementsCard
                measurements={mother.latestMeasurements}
                activeAshaId={activeAshaId}
                canEdit={
                  isSupervisorAuthorized ||
                  mother.assignedAshaId === activeAshaId
                }
                onSaveMeasurements={async (editInput) => {
                  await updatePatientMeasurements(mother.motherId, editInput);
                }}
              />

              {/* Experimental ML Screening Support (Separate from Confirmed Records) */}
              <ExperimentalMlScreeningSection
                mother={mother}
                visits={motherVisits}
                actor={{
                  role: user?.role ?? 'ASHA_WORKER',
                  actorId:
                    user?.role === 'ASHA_WORKER'
                      ? activeAshaId
                      : user?.id ?? '',
                  actorPhone: user?.identifier,
                }}
                canRunScreening={
                  isSupervisorAuthorized ||
                  mother.assignedAshaId === activeAshaId
                }
              />

              {/* Visit History Section (Newest First) */}
              <section
                aria-labelledby="profile-visit-history-heading"
                className={[
                  'rounded-3xl border p-6 space-y-4 theme-transition',
                  isDark
                    ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
                    : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CalendarClock
                      className="h-5 w-5 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    <h2
                      id="profile-visit-history-heading"
                      className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]"
                    >
                      Visit history ({motherVisits.length})
                    </h2>
                  </div>

                  <LoadingButton
                    variant="asha"
                    onClick={() =>
                      navigate(`/asha/mothers/${mother.motherId}/visits/new`)
                    }
                    icon={<ClipboardPlus className="h-4 w-4" aria-hidden="true" />}
                    className="min-h-[42px] px-4 py-2"
                  >
                    Record Antenatal Visit
                  </LoadingButton>
                </div>

                {motherVisits.length === 0 ? (
                  <p
                    className={[
                      'rounded-2xl border border-dashed p-5 text-[16px] leading-[1.75] text-[var(--text-muted)]',
                      isDark
                        ? 'border-white/15 bg-[#171717]/70'
                        : 'border-[#EADBD2] bg-[#FFF4DE]/35',
                    ].join(' ')}
                  >
                    No antenatal visits have been recorded for this profile yet. Click
                    &ldquo;Record Antenatal Visit&rdquo; above to log the first visit.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {motherVisits.map((visit) => (
                      <li
                        key={visit.id}
                        className={[
                          'rounded-2xl border p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4',
                          isDark
                            ? 'border-white/10 bg-[#171717]'
                            : 'border-[#EADBD2] bg-[#FFF4DE]/45',
                        ].join(' ')}
                      >
                        <div className="space-y-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={[
                                'rounded-full px-2.5 py-0.5 text-[13px] font-medium',
                                isDark
                                  ? 'bg-[#FFE8C4]/18 text-[#FFE8C4]'
                                  : 'bg-[#FFE8C4] text-[#49383D]',
                              ].join(' ')}
                            >
                              Visit #{visit.visitNumber}
                            </span>
                            {visit.measurementStatus &&
                              visit.measurementStatus !== 'estimated_demo' && (
                              <span
                                className={[
                                  'rounded-full border px-2.5 py-0.5 text-[12px] font-medium',
                                  isDark
                                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                                    : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]',
                                ].join(' ')}
                              >
                                {MEASUREMENT_STATUS_LABELS[visit.measurementStatus]}
                              </span>
                            )}
                            <span className="text-[15px] font-medium text-[var(--text-primary)]">
                              {formatDisplayDate(visit.visitDate) ?? visit.visitDate}
                            </span>
                            <span className="text-[14px] text-[var(--text-muted)]">
                              • {VISIT_TYPE_LABELS[visit.visitType]} •{' '}
                              {visit.visitLocation}
                            </span>
                            {visit.referralAdvised === 'yes' && (
                              <span
                                className={[
                                  'rounded-full px-2.5 py-0.5 text-[12px] font-medium',
                                  isDark
                                    ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                                    : 'bg-[#FFCED8] text-[#7c2937]',
                                ].join(' ')}
                              >
                                Referral advised
                              </span>
                            )}
                            {visit.followUpRequired && (
                              <span
                                className={[
                                  'rounded-full border px-2.5 py-0.5 text-[12px] font-medium',
                                  isDark
                                    ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC]'
                                    : 'border-[#EADBD2] bg-white text-[#49383D]',
                                ].join(' ')}
                              >
                                Follow-up:{' '}
                                {formatDisplayDate(visit.nextFollowUpDate) ??
                                  visit.nextFollowUpDate}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-[var(--text-muted)]">
                            <span>
                              BP:{' '}
                              <strong className="font-normal text-[var(--text-primary)]">
                                {visit.bloodPressureSystolic !== null &&
                                visit.bloodPressureDiastolic !== null
                                  ? `${visit.bloodPressureSystolic}/${visit.bloodPressureDiastolic} mmHg`
                                  : 'Not measured'}
                              </strong>
                            </span>
                            <span>
                              Weight:{' '}
                              <strong className="font-normal text-[var(--text-primary)]">
                                {visit.weightKg !== null
                                  ? `${visit.weightKg} kg`
                                  : 'Not measured'}
                              </strong>
                            </span>
                            <span>
                              Hb:{' '}
                              <strong className="font-normal text-[var(--text-primary)]">
                                {visit.haemoglobin !== null
                                  ? `${visit.haemoglobin} g/dL`
                                  : 'Not measured'}
                              </strong>
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/asha/mothers/${mother.motherId}/visits/${visit.id}`
                            )
                          }
                          className={[
                            'inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-[14px] font-medium transition-colors focus-brand cursor-pointer shrink-0',
                            isDark
                              ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                              : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFE8C4]/65',
                          ].join(' ')}
                        >
                          <span>View Visit Details</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
