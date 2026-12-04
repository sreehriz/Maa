import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  ClipboardPlus,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { AshaHeader } from '@/components/asha/AshaHeader';
import { AshaSidebar } from '@/components/asha/AshaSidebar';
import { SYMPTOM_LABELS } from '@/components/asha/antenatal/SymptomSelector';
import { LoadingButton } from '@/components/common/LoadingButton';
import type { PatientAccessCheckResult } from '@/context/MotherStoreContext';
import { ASHA_NOTIFICATIONS_MOCK, ASHA_PROFILE_MOCK } from '@/data/ashaMockData';
import { useAuth } from '@/hooks/useAuth';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import type { VisitType } from '@/types/antenatalVisit';
import type { AshaNavSection } from '@/types/asha';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

const VISIT_TYPE_LABELS: Record<VisitType, string> = {
  'home-visit': 'Home visit',
  'health-centre-visit': 'Health centre visit',
  'hospital-visit': 'Hospital visit',
  other: 'Other',
};

export function VisitDetailsPage() {
  const { motherId, visitId } = useParams<{
    motherId: string;
    visitId: string;
  }>();
  const navigate = useNavigate();
  const { user, logout, isLoading } = useAuth();
  const {
    activeAshaId,
    activeWorker,
    getMotherById,
    checkPatientAccess,
    getVisitById,
    isLoading: isDbLoading,
    dbError,
    reloadFromDatabase,
  } = useMotherStore();
  const { isDark } = useTheme();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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
  const visit =
    motherId && visitId && mother ? getVisitById(motherId, visitId) : null;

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

  const cardClass = [
    'rounded-3xl border p-6 space-y-4 theme-transition',
    isDark
      ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
      : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
  ].join(' ');

  const tileClass = [
    'rounded-2xl border p-4 space-y-1',
    isDark
      ? 'border-white/10 bg-[#171717]'
      : 'border-[#EADBD2] bg-[#FFF4DE]/45',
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

        <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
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
                Loading antenatal visit details from IndexedDB…
              </span>
            </div>
          ) : dbError ? (
            <div role="alert" className={cardClass}>
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-6 w-6 shrink-0 text-[#FFCED8]" aria-hidden="true" />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold text-[var(--text-primary)]">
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
            <div role="alert" className={cardClass}>
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-6 w-6 shrink-0 text-[#FFCED8]" aria-hidden="true" />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Access Denied — Confidential Visit Record
                  </h1>
                  <p className="text-[15px] leading-[1.7] text-[var(--text-muted)]">
                    {accessCheck.message ||
                      'You are not authorized to view antenatal visits for a mother assigned to another ASHA worker.'}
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
          ) : !mother || !visit ? (
            <div className={cardClass}>
              <div className="flex items-start gap-3">
                <ShieldAlert
                  className="h-6 w-6 shrink-0 text-[#FFCED8]"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Visit record not found
                  </h1>
                  <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
                    This antenatal visit record could not be found under your ASHA
                    worker session.
                  </p>
                </div>
              </div>
              <LoadingButton
                variant="asha"
                onClick={() =>
                  navigate(
                    mother
                      ? `/asha/mothers/${mother.motherId}`
                      : '/asha/dashboard?section=mothers'
                  )
                }
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                {mother ? 'Back to Mother Profile' : 'Return to My Mothers'}
              </LoadingButton>
            </div>
          ) : (
            <div className="space-y-6 animate-gentle-in">
              {/* Header Bar */}
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => navigate(`/asha/mothers/${mother.motherId}`)}
                    className={[
                      'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                        : 'border-[#EADBD2] bg-[#FFF4DE]/70 text-[#49383D] hover:bg-[#FFE8C4]/60',
                    ].join(' ')}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Back to Mother Profile</span>
                  </button>

                  <LoadingButton
                    variant="asha"
                    onClick={() =>
                      navigate(`/asha/mothers/${mother.motherId}/visits/new`)
                    }
                    icon={<ClipboardPlus className="h-4 w-4" aria-hidden="true" />}
                  >
                    Record Another Visit
                  </LoadingButton>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={[
                          'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium',
                          isDark
                            ? 'bg-[#FFE8C4]/18 text-[#FFE8C4] border border-[#FFE8C4]/35'
                            : 'bg-[#FFE8C4] text-[#49383D]',
                        ].join(' ')}
                      >
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Visit #{visit.visitNumber}</span>
                      </span>
                      <span className="font-mono text-[13px] text-[var(--text-muted)]">
                        {visit.id}
                      </span>
                    </div>

                    <h1
                      className={[
                        'font-display-heading text-2xl sm:text-3xl text-[var(--text-primary)]',
                        isDark ? 'font-semibold' : 'font-bold',
                      ].join(' ')}
                    >
                      {mother.fullName} — Antenatal Visit #{visit.visitNumber}
                    </h1>
                    <p className="text-[15px] text-[var(--text-muted)]">
                      {formatDisplayDate(visit.visitDate) ?? visit.visitDate} •{' '}
                      {VISIT_TYPE_LABELS[visit.visitType]} • {visit.visitLocation}
                    </p>
                  </div>
                </div>
              </div>

              {/* Measurements & Gestation */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className={`${cardClass} lg:col-span-6`}>
                  <h2 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Recorded Measurements
                  </h2>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className={tileClass}>
                      <dt className="text-[14px] text-[var(--text-muted)]">
                        Blood Pressure
                      </dt>
                      <dd className="text-[16px] font-medium text-[var(--text-primary)]">
                        {visit.bloodPressureSystolic !== null &&
                        visit.bloodPressureDiastolic !== null
                          ? `${visit.bloodPressureSystolic}/${visit.bloodPressureDiastolic} mmHg`
                          : 'Not measured'}
                      </dd>
                    </div>
                    <div className={tileClass}>
                      <dt className="text-[14px] text-[var(--text-muted)]">Weight</dt>
                      <dd className="text-[16px] font-medium text-[var(--text-primary)]">
                        {visit.weightKg !== null
                          ? `${visit.weightKg} kg`
                          : 'Not measured'}
                      </dd>
                    </div>
                    <div className={tileClass}>
                      <dt className="text-[14px] text-[var(--text-muted)]">
                        Haemoglobin
                      </dt>
                      <dd className="text-[16px] font-medium text-[var(--text-primary)]">
                        {visit.haemoglobin !== null
                          ? `${visit.haemoglobin} g/dL`
                          : 'Not measured'}
                      </dd>
                    </div>
                    <div className={tileClass}>
                      <dt className="text-[14px] text-[var(--text-muted)]">
                        Gestational Age
                      </dt>
                      <dd className="text-[16px] font-medium text-[var(--text-primary)]">
                        {visit.gestationalAgeWeeks !== null
                          ? `${visit.gestationalAgeWeeks}w ${
                              visit.gestationalAgeDays ?? 0
                            }d (${
                              visit.gestationalAgeSource === 'calculated-from-lmp'
                                ? 'Calculated from LMP'
                                : 'Entered'
                            })`
                          : 'Not available'}
                      </dd>
                    </div>
                    <div className={`${tileClass} sm:col-span-2`}>
                      <dt className="text-[14px] text-[var(--text-muted)]">
                        Other Measurements
                      </dt>
                      <dd className="text-[16px] text-[var(--text-primary)]">
                        {visit.otherMeasurements || 'Not recorded'}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className={`${cardClass} lg:col-span-6`}>
                  <h2 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Symptoms &amp; Observations
                  </h2>
                  <div className="space-y-3">
                    <div className={tileClass}>
                      <span className="block text-[14px] text-[var(--text-muted)]">
                        Reported Symptoms
                      </span>
                      <span className="block text-[16px] font-medium text-[var(--text-primary)]">
                        {visit.symptomAssessment === 'not-assessed'
                          ? 'Unknown / Not assessed'
                          : visit.symptomAssessment === 'none-reported'
                            ? 'No symptoms reported'
                            : visit.symptoms
                                .map((s) => SYMPTOM_LABELS[s])
                                .join(', ')}
                      </span>
                      {visit.symptomNotes && (
                        <p className="text-[14px] text-[var(--text-muted)] pt-1">
                          {visit.symptomNotes}
                        </p>
                      )}
                    </div>

                    <div className={tileClass}>
                      <span className="block text-[14px] text-[var(--text-muted)]">
                        General Observations
                      </span>
                      <span className="block text-[16px] text-[var(--text-primary)]">
                        {visit.observations || 'Not recorded'}
                      </span>
                    </div>

                    <div className={tileClass}>
                      <span className="block text-[14px] text-[var(--text-muted)]">
                        Mother&apos;s Concerns &amp; Worker Notes
                      </span>
                      <span className="block text-[15px] text-[var(--text-primary)]">
                        Concerns: {visit.mothersConcerns || 'Not recorded'}
                      </span>
                      <span className="block text-[15px] text-[var(--text-muted)]">
                        Notes: {visit.workerNotes || 'Not recorded'}
                      </span>
                      {visit.informationCommunicated && (
                        <span className="block text-[15px] text-[var(--text-muted)]">
                          Communicated: {visit.informationCommunicated}
                        </span>
                      )}
                    </div>
                  </div>
                </section>
              </div>

              {/* Referral & Follow-up */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <section className={cardClass}>
                  <h2 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Referral Information
                  </h2>
                  <div className={tileClass}>
                    <p className="text-[15px] text-[var(--text-primary)]">
                      Referral Advised:{' '}
                      <strong className="capitalize">
                        {visit.referralAdvised.replace('-', ' ')}
                      </strong>
                    </p>
                    {visit.referralAdvised === 'yes' && (
                      <>
                        <p className="text-[14px] text-[var(--text-muted)]">
                          Reason: {visit.referralReason || 'Not recorded'}
                        </p>
                        <p className="text-[14px] text-[var(--text-muted)]">
                          Destination: {visit.referralDestination || 'Not recorded'}
                        </p>
                        <p className="text-[14px] text-[var(--text-muted)]">
                          Date:{' '}
                          {formatDisplayDate(visit.referralDate) ?? 'Not provided'} •
                          Status: {visit.referralStatus}
                        </p>
                      </>
                    )}
                  </div>
                </section>

                <section className={cardClass}>
                  <h2 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Follow-up Information
                  </h2>
                  <div className={tileClass}>
                    <p className="text-[15px] text-[var(--text-primary)]">
                      Follow-up Required:{' '}
                      <strong>{visit.followUpRequired ? 'Yes' : 'No'}</strong>
                    </p>
                    {visit.followUpRequired && (
                      <>
                        <p className="text-[14px] text-[var(--text-muted)]">
                          Next Follow-up Date:{' '}
                          {formatDisplayDate(visit.nextFollowUpDate) ??
                            visit.nextFollowUpDate}
                        </p>
                        <p className="text-[14px] text-[var(--text-muted)]">
                          Purpose: {visit.followUpPurpose || 'Not recorded'}
                        </p>
                        {visit.followUpNotes && (
                          <p className="text-[14px] text-[var(--text-muted)]">
                            Notes: {visit.followUpNotes}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
