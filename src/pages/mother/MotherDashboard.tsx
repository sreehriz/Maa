import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  User,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LoadingButton } from '@/components/common/LoadingButton';
import { AssistantChatPanel } from '@/components/assistant/AssistantChatPanel';
import { AppointmentCard } from '@/components/mother/AppointmentCard';
import { AshaContactCard } from '@/components/mother/AshaContactCard';
import { HealthMetricCard } from '@/components/mother/HealthMetricCard';
import { MotherHeader } from '@/components/mother/MotherHeader';
import { MotherSidebar } from '@/components/mother/MotherSidebar';
import { PregnancyOverview } from '@/components/mother/PregnancyOverview';
import { PregnancyTimeline } from '@/components/mother/PregnancyTimeline';
import { RecentHealthUpdates } from '@/components/mother/RecentHealthUpdates';
import { ReminderList } from '@/components/mother/ReminderList';
import {
  PREGNANCY_TIMELINE_MOCK,
  REMINDERS_MOCK,
} from '@/data/motherMockData';
import type {
  AntenatalVisitDbRecord,
  AppointmentDbRecord,
  AshaWorkerDbRecord,
} from '@/database/schema';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { motherRepository } from '@/repositories/motherRepository';
import { createPendingMeasurements } from '@/types/measurements';
import type {
  AppointmentItem,
  AshaContactData,
  HealthMetricItem,
  HealthUpdateItem,
  MotherNavSection,
  PregnancyOverviewData,
  RegisteredMotherProfile,
} from '@/types/mother';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'M';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getTrimesterIndex(
  trimester: RegisteredMotherProfile['currentTrimester'],
  week: number | null
): 1 | 2 | 3 {
  if (trimester === 'Third' || (week !== null && week >= 28)) return 3;
  if (trimester === 'Second' || (week !== null && week >= 14)) return 2;
  return 1;
}

function getTrimesterLabel(index: 1 | 2 | 3): string {
  if (index === 3) return '3rd Trimester';
  if (index === 2) return '2nd Trimester';
  return '1st Trimester';
}

export function MotherDashboard() {
  const navigate = useNavigate();
  const { user, logout, isLoading: isAuthLoading } = useAuth();
  const { isDark } = useTheme();

  const [activeSection, setActiveSection] =
    useState<MotherNavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profile, setProfile] = useState<RegisteredMotherProfile | null>(null);
  const [visits, setVisits] = useState<AntenatalVisitDbRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentDbRecord[]>([]);
  const [ashaWorker, setAshaWorker] = useState<AshaWorkerDbRecord | null>(null);
  const [isBundleLoading, setIsBundleLoading] = useState(true);
  const [bundleError, setBundleError] = useState<string | null>(null);

  const loadMotherPortalData = useCallback(async () => {
    if (!user) {
      setIsBundleLoading(false);
      return;
    }
    setIsBundleLoading(true);
    setBundleError(null);
    try {
      const bundle = await motherRepository.getMotherSelfPortalBundle(user.id, {
        role: 'MOTHER',
        actorId: user.id,
        actorPhone: user.identifier,
      });
      if (!bundle) {
        setProfile(null);
        setVisits([]);
        setAppointments([]);
        setAshaWorker(null);
        setBundleError(
          'Your maternal profile could not be found. Please ask your ASHA worker to verify your mobile number.'
        );
        return;
      }
      setProfile(bundle.profile);
      setVisits(bundle.visits);
      setAppointments(bundle.appointments);
      setAshaWorker(bundle.ashaWorker);
    } catch (err) {
      setProfile(null);
      setVisits([]);
      setAppointments([]);
      setAshaWorker(null);
      setBundleError(
        err instanceof Error
          ? err.message
          : 'Unable to load your maternal record from local storage.'
      );
    } finally {
      setIsBundleLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadMotherPortalData();
  }, [loadMotherPortalData]);

  const fullName = profile?.fullName || user?.displayName || 'Mother';
  const firstName = fullName.trim().split(/\s+/)[0] || fullName;
  const initials = computeInitials(fullName);
  const unreadCount = REMINDERS_MOCK.filter((item) => item.unread).length;

  const overviewData = useMemo<PregnancyOverviewData>(() => {
    const week = profile?.currentPregnancyWeek ?? 0;
    const trimesterIdx = getTrimesterIndex(
      profile?.currentTrimester ?? null,
      profile?.currentPregnancyWeek ?? null
    );
    const eddFormatted = profile?.estimatedDueDate
      ? (formatDisplayDate(profile.estimatedDueDate) ??
        profile.estimatedDueDate)
      : 'Not calculated yet';

    return {
      currentWeek: week,
      totalWeeks: 40,
      trimesterLabel: getTrimesterLabel(trimesterIdx),
      trimesterIndex: trimesterIdx,
      estimatedDueDate: eddFormatted,
      encouragingMessage: profile
        ? `Your record (${profile.motherId}) is connected with ${profile.assignedAshaName}. Keep regular check-ups and stay in touch with your ASHA worker.`
        : 'Stay connected with your pregnancy journey and your ASHA worker.',
    };
  }, [profile]);

  const healthMetrics = useMemo<HealthMetricItem[]>(() => {
    const lm = profile?.latestMeasurements ?? createPendingMeasurements();
    const bpRecorded =
      lm.systolicBp.value !== null && lm.diastolicBp.value !== null;

    const statusCaption = (
      status: string,
      recordedAt: string | null,
      fallback: string
    ) => {
      if (status === 'recorded' || status === 'updated') {
        const dt = recordedAt
          ? (formatDisplayDate(recordedAt.slice(0, 10)) ??
            recordedAt.slice(0, 10))
          : '';
        return dt ? `Recorded ${dt}` : 'Recorded by ASHA';
      }
      if (status === 'estimated_demo') return 'Initial baseline estimate';
      return fallback;
    };

    const nextScheduled = appointments.find((a) => a.status === 'scheduled');
    const nextCheckupValue = nextScheduled
      ? (formatDisplayDate(nextScheduled.appointmentDate) ??
        nextScheduled.appointmentDate)
      : profile?.nextVisitDateLabel || 'Not scheduled';

    return [
      {
        id: 'blood-pressure',
        label: 'Blood Pressure',
        value: bpRecorded
          ? `${lm.systolicBp.value}/${lm.diastolicBp.value} mmHg`
          : 'Pending',
        sublabel: bpRecorded
          ? statusCaption(
              lm.systolicBp.measurementStatus,
              lm.systolicBp.recordedAt,
              'ASHA check-up reading'
            )
          : 'Awaiting ASHA check-up',
        tone: 'pink',
      },
      {
        id: 'weight',
        label: 'Weight',
        value:
          lm.weightKg.value !== null ? `${lm.weightKg.value} kg` : 'Pending',
        sublabel:
          lm.weightKg.value !== null
            ? statusCaption(
                lm.weightKg.measurementStatus,
                lm.weightKg.recordedAt,
                'ASHA check-up reading'
              )
            : 'Awaiting ASHA check-up',
        tone: 'peach',
      },
      {
        id: 'haemoglobin',
        label: 'Haemoglobin (Hb)',
        value:
          lm.haemoglobinGdL.value !== null
            ? `${lm.haemoglobinGdL.value} g/dL`
            : 'Pending',
        sublabel:
          lm.haemoglobinGdL.value !== null
            ? statusCaption(
                lm.haemoglobinGdL.measurementStatus,
                lm.haemoglobinGdL.recordedAt,
                'ASHA lab reading'
              )
            : 'Awaiting check-up',
        tone: 'rose',
      },
      {
        id: 'next-checkup',
        label: 'Next Checkup',
        value: nextCheckupValue,
        sublabel: nextScheduled
          ? nextScheduled.location
          : (profile?.healthCentre ?? 'Assigned Health Centre'),
        tone: 'cream',
      },
    ];
  }, [appointments, profile]);

  const upcomingAppointment = useMemo<AppointmentItem>(() => {
    const nextApt =
      appointments.find((a) => a.status === 'scheduled') ?? appointments[0];
    if (!nextApt) {
      return {
        id: 'no-appointment',
        title: 'Antenatal Check-up',
        dateTime: profile?.nextVisitDateLabel || 'Not scheduled yet',
        location: profile?.healthCentre || 'Primary Health Centre',
        ashaWorkerName:
          profile?.assignedAshaName || ashaWorker?.name || 'Assigned ASHA',
        visitNote:
          'Your ASHA worker will schedule your next antenatal visit during your upcoming check-up.',
        statusLabel: 'Pending Schedule',
      };
    }

    const dateLabel =
      formatDisplayDate(nextApt.appointmentDate) ?? nextApt.appointmentDate;
    return {
      id: nextApt.appointmentCode,
      title: nextApt.appointmentType,
      dateTime: nextApt.appointmentTime
        ? `${dateLabel} • ${nextApt.appointmentTime}`
        : dateLabel,
      location: nextApt.location,
      ashaWorkerName:
        ashaWorker?.name ?? profile?.assignedAshaName ?? nextApt.assignedAshaId,
      visitNote:
        nextApt.notes ||
        'Please bring your Mother & Child Protection (MCP) card to your check-up.',
      statusLabel:
        nextApt.status === 'scheduled'
          ? 'Scheduled'
          : nextApt.status.charAt(0).toUpperCase() + nextApt.status.slice(1),
    };
  }, [appointments, ashaWorker, profile]);

  const ashaContact = useMemo<AshaContactData>(() => {
    const name =
      ashaWorker?.name ||
      profile?.assignedAshaName ||
      'Assigned ASHA Worker';
    return {
      name,
      initials: computeInitials(name),
      roleTitle: `ASHA Worker (${ashaWorker?.workerId || profile?.assignedAshaId || 'ASHA'})`,
      areaLabel: ashaWorker
        ? `${ashaWorker.village} • ${ashaWorker.healthCentre}`
        : profile
          ? `${profile.village} • ${profile.healthCentre}`
          : 'Primary Care Cluster',
      phonePlaceholder: ashaWorker?.mobileNumber || 'Recorded at Health Centre',
      availabilityNote:
        'Reach out to your assigned ASHA worker for antenatal questions, check-up reminders, or danger-sign help.',
    };
  }, [ashaWorker, profile]);

  const recentUpdates = useMemo<HealthUpdateItem[]>(() => {
    if (visits.length === 0) {
      return [
        {
          id: 'no-visits-yet',
          recordType: 'Antenatal Check-up',
          date: profile?.createdAtIso
            ? (formatDisplayDate(profile.createdAtIso.slice(0, 10)) ??
              profile.createdAtIso.slice(0, 10))
            : 'Registered',
          value: 'Profile active — awaiting next antenatal visit log',
          recordedBy: profile?.assignedAshaName ?? 'ASHA Worker',
        },
      ];
    }

    return visits.map((visit) => {
      const parts: string[] = [];
      if (
        visit.bloodPressureSystolic !== null &&
        visit.bloodPressureDiastolic !== null
      ) {
        parts.push(
          `BP ${visit.bloodPressureSystolic}/${visit.bloodPressureDiastolic} mmHg`
        );
      }
      if (visit.weightKg !== null) {
        parts.push(`Weight ${visit.weightKg} kg`);
      }
      if (visit.haemoglobin !== null) {
        parts.push(`Hb ${visit.haemoglobin} g/dL`);
      }
      return {
        id: visit.id,
        recordType: `ANC Visit #${visit.visitNumber}`,
        date: formatDisplayDate(visit.visitDate) ?? visit.visitDate,
        value:
          parts.length > 0
            ? parts.join(' • ')
            : visit.observations || 'Check-up recorded',
        recordedBy: visit.recordedBy || profile?.assignedAshaName || 'ASHA Worker',
      };
    });
  }, [profile, visits]);

  async function handleLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex theme-transition">
      <MotherSidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        onLogout={handleLogout}
        isLoggingOut={isAuthLoading}
        unreadCount={unreadCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <MotherHeader
          motherName={firstName}
          initials={initials}
          unreadCount={unreadCount}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onSelectSection={setActiveSection}
        />

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {isBundleLoading ? (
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
                Loading your maternal health record…
              </span>
            </div>
          ) : bundleError || !profile ? (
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
                <AlertTriangle
                  className="h-6 w-6 shrink-0 text-[#FFCED8]"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <h1 className="text-[19px] font-semibold">
                    Account Access Unavailable
                  </h1>
                  <p className="text-[15px] leading-[1.6] text-[var(--text-muted)]">
                    {bundleError ??
                      'No registered maternal record matches this session.'}
                  </p>
                </div>
              </div>
              <LoadingButton
                variant="mother"
                onClick={() => void loadMotherPortalData()}
                icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              >
                Retry Loading Profile
              </LoadingButton>
            </div>
          ) : (
            <>
              {activeSection !== 'overview' && (
                <div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('overview')}
                    className={[
                      'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
                      isDark
                        ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                        : 'border-[#EADBD2] bg-white/85 text-[#49383D] hover:bg-[#FFDDDD]/45',
                    ].join(' ')}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Back to Overview</span>
                  </button>
                </div>
              )}

              {activeSection === 'overview' && (
                <div className="space-y-6 animate-gentle-in">
                  <PregnancyOverview
                    data={overviewData}
                    onViewJourney={() => setActiveSection('pregnancy')}
                  />

                  <section
                    aria-labelledby="health-overview-heading"
                    className="space-y-3"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2
                        id="health-overview-heading"
                        className={[
                          'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
                          isDark ? 'font-semibold' : 'font-bold',
                        ].join(' ')}
                      >
                        Health overview
                      </h2>
                      <span className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                        Patient ID {profile.motherId} • Mobile {profile.mobileNumber}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                      {healthMetrics.map((metric) => (
                        <HealthMetricCard key={metric.id} metric={metric} />
                      ))}
                    </div>
                  </section>

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    <div className="xl:col-span-7">
                      <PregnancyTimeline
                        stages={PREGNANCY_TIMELINE_MOCK}
                        currentTrimester={overviewData.trimesterIndex}
                        currentWeek={overviewData.currentWeek}
                      />
                    </div>

                    <div className="xl:col-span-5 space-y-6">
                      <AppointmentCard
                        appointment={upcomingAppointment}
                        onViewAllAppointments={() =>
                          setActiveSection('appointments')
                        }
                      />
                      <AshaContactCard asha={ashaContact} />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    <div className="xl:col-span-6">
                      <RecentHealthUpdates
                        updates={recentUpdates}
                        onViewAll={() => setActiveSection('records')}
                      />
                    </div>
                    <div className="xl:col-span-6">
                      <ReminderList reminders={REMINDERS_MOCK} />
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'assistant' && (
                <div className="animate-gentle-in">
                  <AssistantChatPanel
                    portal="mother"
                    actor={{ role: 'MOTHER', actorId: profile.motherId }}
                  />
                </div>
              )}

              {activeSection === 'pregnancy' && (
                <div className="space-y-6 animate-gentle-in">
                  <PregnancyOverview data={overviewData} />
                  <PregnancyTimeline
                    stages={PREGNANCY_TIMELINE_MOCK}
                    currentTrimester={overviewData.trimesterIndex}
                    currentWeek={overviewData.currentWeek}
                  />
                </div>
              )}

              {activeSection === 'records' && (
                <div className="space-y-6 animate-gentle-in">
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    {healthMetrics.map((metric) => (
                      <HealthMetricCard key={metric.id} metric={metric} />
                    ))}
                  </div>
                  <RecentHealthUpdates updates={recentUpdates} showAll />
                </div>
              )}

              {activeSection === 'appointments' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-gentle-in">
                  <div className="lg:col-span-7">
                    <AppointmentCard appointment={upcomingAppointment} />
                  </div>
                  <div className="lg:col-span-5">
                    <AshaContactCard asha={ashaContact} />
                  </div>
                </div>
              )}

              {activeSection === 'notifications' && (
                <div className="max-w-3xl animate-gentle-in">
                  <ReminderList reminders={REMINDERS_MOCK} />
                </div>
              )}

              {activeSection === 'asha' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-gentle-in">
                  <div className="lg:col-span-6">
                    <AshaContactCard asha={ashaContact} />
                  </div>
                  <div className="lg:col-span-6">
                    <AppointmentCard appointment={upcomingAppointment} />
                  </div>
                </div>
              )}

              {activeSection === 'profile' && (
                <section
                  aria-labelledby="mother-profile-heading"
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
                          ? 'bg-[#FFCED8]/20 border border-[#FFCED8]/40 font-semibold text-[#ECECEC]'
                          : 'bg-[#FFCED8] font-bold text-[#49383D]',
                      ].join(' ')}
                    >
                      {initials}
                    </div>
                    <div>
                      <h2
                        id="mother-profile-heading"
                        className={[
                          'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
                          isDark ? 'font-semibold' : 'font-bold',
                        ].join(' ')}
                      >
                        {profile.fullName}
                      </h2>
                      <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
                        Assigned to {profile.assignedAshaName} (
                        {profile.assignedAshaId})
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
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Recorded Mobile Number</span>
                      </dt>
                      <dd className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                        {profile.mobileNumber}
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
                        <span>Village &amp; Health Centre</span>
                      </dt>
                      <dd className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                        {profile.village}, {profile.healthCentre}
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
                        <User className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Mother ID</span>
                      </dt>
                      <dd className="mt-1 font-mono text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                        {profile.motherId}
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
                      <dt className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                        Estimated Due Date
                      </dt>
                      <dd className="mt-1 text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]">
                        {overviewData.estimatedDueDate}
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
