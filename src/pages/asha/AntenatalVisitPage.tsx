import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { AshaHeader } from '@/components/asha/AshaHeader';
import { AshaSidebar } from '@/components/asha/AshaSidebar';
import { VisitForm } from '@/components/asha/antenatal/VisitForm';
import { LoadingButton } from '@/components/common/LoadingButton';
import type { PatientAccessCheckResult } from '@/context/MotherStoreContext';
import { ASHA_NOTIFICATIONS_MOCK, ASHA_PROFILE_MOCK } from '@/data/ashaMockData';
import { useAuth } from '@/hooks/useAuth';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import type { AshaNavSection } from '@/types/asha';

export function AntenatalVisitPage() {
  const { motherId } = useParams<{ motherId: string }>();
  const navigate = useNavigate();
  const { user, logout, isLoading } = useAuth();
  const {
    activeAshaId,
    activeWorker,
    getMotherById,
    checkPatientAccess,
    getNextVisitNumber,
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
  const nextVisitNumber = mother ? getNextVisitNumber(mother.motherId) : 1;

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

        <main className="flex-1 mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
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
                Loading mother profile from IndexedDB…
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
                      `Cannot record a visit because this mother belongs to another ASHA worker.`}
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
                <ShieldAlert
                  className="h-6 w-6 shrink-0 text-[#FFCED8]"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold text-[var(--text-primary)]">
                    Mother profile not found
                  </h1>
                  <p className="text-[16px] leading-[1.75] text-[var(--text-muted)]">
                    Cannot record an antenatal visit because this mother profile is not
                    available under your ASHA account.
                  </p>
                </div>
              </div>
              <LoadingButton
                variant="asha"
                onClick={() => navigate('/asha/dashboard?section=mothers')}
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                Return to My Mothers
              </LoadingButton>
            </div>
          ) : (
            <>
              <div>
                <button
                  type="button"
                  onClick={() => navigate(`/asha/mothers/${mother.motherId}`)}
                  className={[
                    'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
                    isDark
                      ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                      : 'border-[#EADBD2] bg-white/85 text-[#49383D] hover:bg-[#FFE8C4]/50',
                  ].join(' ')}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Back to {mother.fullName}&apos;s Profile</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <h1
                  className={[
                    'font-display-heading text-2xl sm:text-3xl text-[var(--text-primary)]',
                    isDark ? 'font-semibold' : 'font-bold',
                  ].join(' ')}
                >
                  Record Antenatal Visit
                </h1>
                <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
                  Recording Visit #{nextVisitNumber} for{' '}
                  <strong className="font-medium text-[var(--text-primary)]">
                    {mother.fullName}
                  </strong>{' '}
                  ({mother.motherId}). Leave unmeasured fields blank.
                </p>
              </div>

              <VisitForm
                mother={mother}
                nextVisitNumber={nextVisitNumber}
                onCancel={() => navigate(`/asha/mothers/${mother.motherId}`)}
                onSaved={(visit) =>
                  navigate(`/asha/mothers/${mother.motherId}/visits/${visit.id}`, {
                    replace: true,
                  })
                }
              />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
