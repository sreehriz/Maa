import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, BadgeCheck, Building2, Loader2, MapPin, Phone, RefreshCw, UserPlus } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AllPatientsPanel } from '@/components/asha/AllPatientsPanel';
import { AssistantChatPanel } from '@/components/assistant/AssistantChatPanel';
import { AshaCommunityPanel } from '@/components/asha/AshaCommunityPanel';
import { AshaHeader } from '@/components/asha/AshaHeader';
import { AshaHealthRecordsPanel } from '@/components/asha/AshaHealthRecordsPanel';
import { AshaNotificationsPanel } from '@/components/asha/AshaNotificationsPanel';
import { AshaSidebar } from '@/components/asha/AshaSidebar';
import { AshaStatCards } from '@/components/asha/AshaStatCards';
import { AshaWorkersDirectoryPanel } from '@/components/asha/AshaWorkersDirectoryPanel';
import { AssignedMothersTable } from '@/components/asha/AssignedMothersTable';
import { FlaggedCasesPanel } from '@/components/asha/FlaggedCasesPanel';
import { VisitsFollowUpsPanel } from '@/components/asha/VisitsFollowUpsPanel';
import { ClinicalGovernancePanel } from '@/components/governance/ClinicalGovernancePanel';
import { LoadingButton } from '@/components/common/LoadingButton';
import {
  ASHA_NOTIFICATIONS_MOCK,
  ASHA_PROFILE_MOCK,
  ASHA_STATS_MOCK,
} from '@/data/ashaMockData';
import { useAuth } from '@/hooks/useAuth';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import type {
  AshaNavSection,
  FlaggedCaseItem,
  ScheduledVisitItem,
} from '@/types/asha';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

const VALID_SECTIONS: AshaNavSection[] = [
  'overview',
  'assistant',
  'mothers',
  'workers',
  'all-patients',
  'clinical-governance',
  'community',
  'visits',
  'records',
  'notifications',
  'profile',
];

export function AshaDashboard() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, logout, isLoading } = useAuth();
  const {
    activeAshaId,
    activeWorker,
    activeWorkersDirectory,
    isSupervisorAuthorized,
    mothers,
    appointments,
    unreadCommunityCount,
    chronologicalMeasurements,
    totalMothersCount,
    activePregnanciesCount,
    upcomingVisitsCount,
    flaggedCasesCount,
    pendingFollowUpsCount,
    isLoading: isDbLoading,
    dbError,
    reloadFromDatabase,
  } = useMotherStore();
  const { isDark } = useTheme();

  const initialSectionParam = searchParams.get('section') as AshaNavSection | null;
  const [activeSection, setActiveSection] = useState<AshaNavSection>(
    initialSectionParam && VALID_SECTIONS.includes(initialSectionParam)
      ? initialSectionParam
      : 'overview'
  );
  const [selectedWorkerFilter, setSelectedWorkerFilter] = useState<string>('all');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const sectionParam = searchParams.get('section') as AshaNavSection | null;
    if (sectionParam && VALID_SECTIONS.includes(sectionParam)) {
      setActiveSection(sectionParam);
    }
  }, [searchParams]);

  function handleSectionChange(section: AshaNavSection) {
    setActiveSection(section);
    if (section === 'overview') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ section }, { replace: true });
    }
  }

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

  const liveStats = useMemo(
    () =>
      ASHA_STATS_MOCK.map((stat) => {
        if (stat.id === 'total-mothers') {
          return { ...stat, value: totalMothersCount };
        }
        if (stat.id === 'active-pregnancies') {
          return { ...stat, value: activePregnanciesCount };
        }
        if (stat.id === 'upcoming-visits') {
          return { ...stat, value: upcomingVisitsCount };
        }
        if (stat.id === 'flagged-cases') {
          return {
            ...stat,
            label: 'Follow-ups Pending',
            value: pendingFollowUpsCount,
            helperText: `${flaggedCasesCount} high-risk flagged`,
          };
        }
        return stat;
      }),
    [
      totalMothersCount,
      activePregnanciesCount,
      upcomingVisitsCount,
      flaggedCasesCount,
      pendingFollowUpsCount,
    ]
  );

  const liveFlaggedCases = useMemo<FlaggedCaseItem[]>(
    () =>
      mothers
        .filter((m) => m.status === 'flagged' || m.status === 'follow-up')
        .slice(0, 5)
        .map((m) => ({
          id: m.motherId,
          motherName: `${m.fullName} (${m.motherId})`,
          village: m.village,
          gestationWeek: m.currentPregnancyWeek ?? 0,
          flagReason:
            m.status === 'flagged'
              ? 'Hospital register high-risk indicator (dataset)'
              : 'Scheduled ANC follow-up attention',
          loggedDate:
            formatDisplayDate(m.updatedAtIso.slice(0, 10)) ??
            m.updatedAtIso.slice(0, 10),
          priority: m.status === 'flagged' ? 'attention' : 'follow-up',
          sampleDetail: m.summaryNote,
        })),
    [mothers]
  );

  const liveScheduledVisits = useMemo<ScheduledVisitItem[]>(() => {
    const motherMap = new Map(mothers.map((m) => [m.motherId, m]));
    const todayIso = new Date().toISOString().slice(0, 10);

    return appointments
      .filter((apt) => apt.status === 'scheduled')
      .map((apt) => {
        const mother = motherMap.get(apt.motherId);
        const status: ScheduledVisitItem['status'] =
          apt.appointmentDate === todayIso
            ? 'Today'
            : apt.appointmentDate < todayIso
              ? 'Follow-up Due'
              : 'Upcoming';

        return {
          id: apt.appointmentCode,
          motherName: mother
            ? `${mother.fullName} (${mother.motherId})`
            : apt.motherId,
          village: mother?.village ?? 'Assigned cluster',
          visitType: apt.appointmentType,
          dateTime: `${
            formatDisplayDate(apt.appointmentDate) ?? apt.appointmentDate
          }${apt.appointmentTime ? ` · ${apt.appointmentTime}` : ''}`,
          location: apt.location,
          status,
        };
      });
  }, [appointments, mothers]);

  async function handleLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex theme-transition">
      <AshaSidebar
        activeSection={activeSection}
        onSelectSection={handleSectionChange}
        onLogout={handleLogout}
        isLoggingOut={isLoading}
        unreadCount={unreadCount}
        unreadCommunityCount={unreadCommunityCount}
        isSupervisor={isSupervisorAuthorized}
        workerId={workerId}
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
          isSupervisor={isSupervisorAuthorized}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onSelectSection={handleSectionChange}
        />

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {isDbLoading && (
            <div
              role="status"
              className={[
                'rounded-3xl border p-6 flex items-center gap-3 theme-transition',
                isDark
                  ? 'border-white/10 bg-[#2A2A2A] text-[#ECECEC]'
                  : 'border-[#EADBD2] bg-white text-[#49383D]',
              ].join(' ')}
            >
              <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
              <span className="text-[15px]">
                Loading maternal health records from local IndexedDB storage…
              </span>
            </div>
          )}

          {!isDbLoading && dbError && (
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
                <AlertTriangle
                  className="h-5 w-5 shrink-0 mt-0.5 text-[#FFCED8]"
                  aria-hidden="true"
                />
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
          )}

          {!isDbLoading && !dbError && (
            <>
              {/* Quick Action Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
            {activeSection !== 'overview' ? (
              <button
                type="button"
                onClick={() => handleSectionChange('overview')}
                className={[
                  'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
                  isDark
                    ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                    : 'border-[#EADBD2] bg-white/85 text-[#49383D] hover:bg-[#FFE8C4]/50',
                ].join(' ')}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to Overview</span>
              </button>
            ) : (
              <div />
            )}

            <LoadingButton
              variant="asha"
              onClick={() => navigate('/asha/mothers/register')}
              icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              Add New Mother
            </LoadingButton>
          </div>

          {activeSection === 'overview' && (
            <div className="space-y-6 animate-gentle-in">
              <AshaStatCards
                stats={liveStats}
                onSelectSection={handleSectionChange}
              />

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-7">
                  <FlaggedCasesPanel
                    cases={liveFlaggedCases}
                    onViewAllMothers={() => handleSectionChange('mothers')}
                  />
                </div>
                <div className="xl:col-span-5">
                  <VisitsFollowUpsPanel
                    visits={liveScheduledVisits}
                    onViewAll={() => handleSectionChange('visits')}
                  />
                </div>
              </div>

              <AssignedMothersTable mothers={mothers} compact />

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-6">
                  <AshaHealthRecordsPanel
                    records={chronologicalMeasurements}
                    onViewAll={() => handleSectionChange('records')}
                  />
                </div>
                <div className="xl:col-span-6">
                  <AshaNotificationsPanel notifications={ASHA_NOTIFICATIONS_MOCK} />
                </div>
              </div>
            </div>
          )}

          {activeSection === 'assistant' && (
            <div className="animate-gentle-in">
              <AssistantChatPanel
                portal="asha"
                actor={{
                  role:
                    user?.role === 'SUPERVISOR' || user?.role === 'ADMIN'
                      ? user.role
                      : 'ASHA_WORKER',
                  actorId: workerId || user?.id || 'ASHA001',
                }}
              />
            </div>
          )}

          {activeSection === 'mothers' && (
            <div className="space-y-6 animate-gentle-in">
              <AssignedMothersTable mothers={mothers} />
            </div>
          )}

          {activeSection === 'workers' && (
            <div className="space-y-6 animate-gentle-in">
              <AshaWorkersDirectoryPanel
                onBackToMyPatients={() => handleSectionChange('mothers')}
                onViewWorkerPatients={(targetWorkerId) => {
                  setSelectedWorkerFilter(targetWorkerId);
                  handleSectionChange('all-patients');
                }}
              />
            </div>
          )}

          {activeSection === 'all-patients' && (
            <div className="space-y-6 animate-gentle-in">
              <AllPatientsPanel
                onBackToMyPatients={() => handleSectionChange('mothers')}
                preselectedWorkerId={selectedWorkerFilter}
                onClearWorkerFilter={() => setSelectedWorkerFilter('all')}
              />
            </div>
          )}

          {activeSection === 'clinical-governance' &&
            (user?.role === 'SUPERVISOR' || user?.role === 'ADMIN') && (
              <div className="animate-gentle-in">
                <ClinicalGovernancePanel
                  actor={{
                    role: user.role,
                    actorId: workerId || user.id || 'SUPERVISOR001',
                  }}
                />
              </div>
            )}

          {activeSection === 'community' && (
            <div className="animate-gentle-in">
              <AshaCommunityPanel />
            </div>
          )}

          {activeSection === 'visits' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-gentle-in">
              <div className="lg:col-span-7">
                <VisitsFollowUpsPanel visits={liveScheduledVisits} showAll />
              </div>
              <div className="lg:col-span-5">
                <FlaggedCasesPanel cases={liveFlaggedCases} />
              </div>
            </div>
          )}

          {activeSection === 'records' && (
            <div className="space-y-6 animate-gentle-in">
              <AshaHealthRecordsPanel records={chronologicalMeasurements} showAll />
            </div>
          )}

          {activeSection === 'notifications' && (
            <div className="max-w-3xl animate-gentle-in">
              <AshaNotificationsPanel notifications={ASHA_NOTIFICATIONS_MOCK} />
            </div>
          )}

          {activeSection === 'profile' && (
            <section
              aria-labelledby="asha-profile-heading"
              className={[
                'max-w-2xl rounded-3xl border p-6 sm:p-8 space-y-6 animate-gentle-in theme-transition',
                isDark
                  ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
                  : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
              ].join(' ')}
            >
              <div className="flex items-center gap-4">
                <div
                  className={[
                    'font-theme-heading flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-xl',
                    isDark
                      ? 'bg-[#FFE8C4]/20 border border-[#FFE8C4]/40 font-semibold text-[#FFE8C4]'
                      : 'bg-[#FFE8C4] font-bold text-[#49383D]',
                  ].join(' ')}
                >
                  {ASHA_PROFILE_MOCK.initials}
                </div>
                <div>
                  <h2
                    id="asha-profile-heading"
                    className={[
                      'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
                      isDark ? 'font-semibold' : 'font-bold',
                    ].join(' ')}
                  >
                    {user?.displayName || ASHA_PROFILE_MOCK.fullName}
                  </h2>
                  <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
                    {isSupervisorAuthorized
                      ? `Supervisor Profile (${activeWorkersDirectory.length} ASHA workers overseen)`
                      : 'ASHA Worker Profile'}
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div
                  className={[
                    'rounded-2xl border p-4',
                    isDark
                      ? 'border-white/10 bg-[#171717]'
                      : 'border-[#EADBD2] bg-[#FFF4DE]/45',
                  ].join(' ')}
                >
                  <dt className="flex items-center gap-1.5 text-[14px] leading-[1.43] text-[var(--text-muted)]">
                    <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isSupervisorAuthorized ? 'Supervisor ID' : 'ASHA Worker ID'}</span>
                  </dt>
                  <dd className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                    {isSupervisorAuthorized ? workerId.toLowerCase() : workerId}
                  </dd>
                </div>

                <div
                  className={[
                    'rounded-2xl border p-4',
                    isDark
                      ? 'border-white/10 bg-[#171717]'
                      : 'border-[#EADBD2] bg-[#FFF4DE]/45',
                  ].join(' ')}
                >
                  <dt className="flex items-center gap-1.5 text-[14px] leading-[1.43] text-[var(--text-muted)]">
                    <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Health Centre</span>
                  </dt>
                  <dd className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                    {healthCentre}
                  </dd>
                </div>

                <div
                  className={[
                    'rounded-2xl border p-4',
                    isDark
                      ? 'border-white/10 bg-[#171717]'
                      : 'border-[#EADBD2] bg-[#FFF4DE]/45',
                  ].join(' ')}
                >
                  <dt className="flex items-center gap-1.5 text-[14px] leading-[1.43] text-[var(--text-muted)]">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Assigned Cluster</span>
                  </dt>
                  <dd className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                    {activeWorker?.village || ASHA_PROFILE_MOCK.clusterName} ({totalMothersCount} assigned patients)
                  </dd>
                </div>

                <div
                  className={[
                    'rounded-2xl border p-4',
                    isDark
                      ? 'border-white/10 bg-[#171717]'
                      : 'border-[#EADBD2] bg-[#FFF4DE]/45',
                  ].join(' ')}
                >
                  <dt className="flex items-center gap-1.5 text-[14px] leading-[1.43] text-[var(--text-muted)]">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Registered Contact</span>
                  </dt>
                  <dd className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                    {activeWorker?.mobileNumber || user?.identifier || ASHA_PROFILE_MOCK.phonePlaceholder}
                  </dd>
                </div>
              </dl>
            </section>
          )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
