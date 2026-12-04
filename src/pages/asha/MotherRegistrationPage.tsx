import { useState } from 'react';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AshaHeader } from '@/components/asha/AshaHeader';
import { AshaSidebar } from '@/components/asha/AshaSidebar';
import { MotherRegistrationForm } from '@/components/asha/MotherRegistrationForm';
import { LoadingButton } from '@/components/common/LoadingButton';
import { ASHA_NOTIFICATIONS_MOCK, ASHA_PROFILE_MOCK } from '@/data/ashaMockData';
import { useAuth } from '@/hooks/useAuth';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import type { AshaNavSection } from '@/types/asha';

export function MotherRegistrationPage() {
  const navigate = useNavigate();
  const { user, logout, isLoading } = useAuth();
  const { activeAshaId, activeWorker, dbError, reloadFromDatabase } =
    useMotherStore();
  const { isDark } = useTheme();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate('/asha/dashboard?section=mothers')}
              className={[
                'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
                isDark
                  ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                  : 'border-[#EADBD2] bg-white/85 text-[#49383D] hover:bg-[#FFE8C4]/50',
              ].join(' ')}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to My Mothers</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <h1
              className={[
                'font-display-heading text-2xl sm:text-3xl text-[var(--text-primary)]',
                isDark ? 'font-semibold' : 'font-bold',
              ].join(' ')}
            >
              Register New Mother
            </h1>
            <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
              Create an individual maternal care profile under your ASHA cluster. Unknown
              pregnancy dates can be left blank safely.
            </p>
          </div>

          {dbError ? (
            <div
              role="alert"
              className={[
                'rounded-3xl border p-6 space-y-4 theme-transition',
                isDark
                  ? 'border-[#FFCED8]/40 bg-[#FFCED8]/10 text-[#ECECEC]'
                  : 'border-[#e3a3ad] bg-[#FFDDDD]/60 text-[#49383D]',
              ].join(' ')}
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#FFCED8]" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-[18px] font-semibold">
                    Local Database Unavailable
                  </h2>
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
          ) : (
            <MotherRegistrationForm
              onCancel={() => navigate('/asha/dashboard?section=mothers')}
              onSuccessNavigate={(motherId) =>
                navigate(`/asha/mothers/${motherId}`, { replace: true })
              }
            />
          )}
        </main>
      </div>
    </div>
  );
}
