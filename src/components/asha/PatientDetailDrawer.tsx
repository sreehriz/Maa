import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  CalendarClock,
  FileText,
  MapPin,
  Phone,
  Stethoscope,
  UserCheck,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import { MEASUREMENT_STATUS_LABELS } from '@/types/measurements';
import type { RegisteredMotherProfile } from '@/types/mother';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

type DrawerTab = 'overview' | 'visits' | 'asha' | 'alerts';

interface PatientDetailDrawerProps {
  patient: RegisteredMotherProfile | null;
  onClose: () => void;
}

const RISK_LABEL_MAP = {
  flagged: 'High Risk',
  'follow-up': 'Moderate',
  routine: 'Normal',
} as const;

export function PatientDetailDrawer({
  patient,
  onClose,
}: PatientDetailDrawerProps) {
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const {
    getVisitsForMother,
    getAppointmentsForMother,
    activeWorkersDirectory,
    reassignPatientToAsha,
  } = useMotherStore();

  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');
  const [selectedNextAsha, setSelectedNextAsha] = useState('');
  const [reassignStatus, setReassignStatus] = useState<string | null>(null);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [isReassigning, setIsReassigning] = useState(false);

  useEffect(() => {
    if (!patient) return;
    setActiveTab('overview');
    setSelectedNextAsha(patient.assignedAshaId);
    setReassignStatus(null);
    setReassignError(null);
  }, [patient]);

  useEffect(() => {
    if (!patient) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, patient]);

  if (!patient) return null;

  const visits = getVisitsForMother(patient.motherId);
  const appointments = getAppointmentsForMother(patient.motherId);
  const assignedWorker = activeWorkersDirectory.find(
    (w) => w.workerId === patient.assignedAshaId
  );
  const lm = patient.latestMeasurements;

  async function handleConfirmReassign() {
    if (!patient || !selectedNextAsha || selectedNextAsha === patient.assignedAshaId) {
      return;
    }
    setIsReassigning(true);
    setReassignError(null);
    setReassignStatus(null);
    try {
      const updated = await reassignPatientToAsha(
        patient.motherId,
        selectedNextAsha,
        'Supervisor reassignment from Patient Detail Drawer'
      );
      setReassignStatus(
        `Reassigned to ${updated.assignedAshaId} (${updated.assignedAshaName}).`
      );
    } catch (err) {
      setReassignError(
        err instanceof Error ? err.message : 'Unable to reassign ASHA worker.'
      );
    } finally {
      setIsReassigning(false);
    }
  }

  const vitalRows = [
    {
      label: 'Blood Pressure',
      value:
        lm?.systolicBp.value !== null &&
        lm?.systolicBp.value !== undefined &&
        lm?.diastolicBp.value !== null &&
        lm?.diastolicBp.value !== undefined
          ? `${lm.systolicBp.value}/${lm.diastolicBp.value} mmHg`
          : 'Not recorded',
      status: lm?.systolicBp.measurementStatus ?? 'pending',
    },
    {
      label: 'Weight',
      value:
        lm?.weightKg.value !== null && lm?.weightKg.value !== undefined
          ? `${lm.weightKg.value} kg`
          : 'Not recorded',
      status: lm?.weightKg.measurementStatus ?? 'pending',
    },
    {
      label: 'Blood Sugar',
      value:
        lm?.bloodSugarMgDl.value !== null && lm?.bloodSugarMgDl.value !== undefined
          ? `${lm.bloodSugarMgDl.value} mg/dL`
          : 'Not recorded',
      status: lm?.bloodSugarMgDl.measurementStatus ?? 'pending',
    },
    {
      label: 'Haemoglobin',
      value:
        lm?.haemoglobinGdL.value !== null && lm?.haemoglobinGdL.value !== undefined
          ? `${lm.haemoglobinGdL.value} g/dL`
          : 'Not recorded',
      status: lm?.haemoglobinGdL.measurementStatus ?? 'pending',
    },
    {
      label: 'Heart Rate',
      value:
        lm?.heartRateBpm.value !== null && lm?.heartRateBpm.value !== undefined
          ? `${lm.heartRateBpm.value} bpm`
          : 'Not recorded',
      status: lm?.heartRateBpm.measurementStatus ?? 'pending',
    },
    {
      label: 'Body Temp',
      value:
        lm?.bodyTempC.value !== null && lm?.bodyTempC.value !== undefined
          ? `${lm.bodyTempC.value} °C`
          : 'Not recorded',
      status: lm?.bodyTempC.measurementStatus ?? 'pending',
    },
  ];

  const tabItems: Array<{ id: DrawerTab; label: string }> = [
    { id: 'overview', label: 'Overview & Vitals' },
    { id: 'visits', label: `Visit History (${visits.length})` },
    { id: 'asha', label: 'Assigned ASHA & Notes' },
    { id: 'alerts', label: `Alerts & Reminders (${appointments.length})` },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-drawer-title"
    >
      {/* Backdrop */}
      <div
        className={`fixed inset-0 backdrop-blur-xs transition-opacity ${
          isDark ? 'bg-black/65' : 'bg-[#49383D]/35'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-Over Sheet */}
      <aside
        className={[
          'relative z-10 w-full max-w-2xl h-full overflow-y-auto border-l flex flex-col shadow-2xl theme-transition',
          isDark
            ? 'border-white/10 bg-[#212121] text-[#ECECEC]'
            : 'border-[#EADBD2] bg-white text-[#49383D]',
        ].join(' ')}
      >
        {/* Sticky Drawer Header */}
        <header
          className={[
            'sticky top-0 z-10 px-6 py-5 border-b space-y-4',
            isDark
              ? 'border-white/10 bg-[#171717]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/70',
          ].join(' ')}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[12px] font-semibold px-2.5 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  {patient.motherId}
                </span>
                <span
                  className={[
                    'rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
                    patient.status === 'flagged'
                      ? isDark
                        ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                        : 'bg-[#FFCED8] text-[#7c2937]'
                      : patient.status === 'follow-up'
                        ? isDark
                          ? 'bg-[#FFE8C4]/20 text-[#FFE8C4]'
                          : 'bg-[#FFE8C4] text-[#49383D]'
                        : isDark
                          ? 'bg-emerald-500/18 text-emerald-200'
                          : 'bg-[#eef7ec] text-[#31542d]',
                  ].join(' ')}
                >
                  {RISK_LABEL_MAP[patient.status]}
                </span>
                <span className="text-[13px] text-[var(--text-muted)]">
                  {patient.currentPregnancyWeek !== null
                    ? `Week ${patient.currentPregnancyWeek}`
                    : 'Week N/A'}
                  {patient.currentTrimester ? ` · ${patient.currentTrimester} Trimester` : ''}
                </span>
              </div>
              <h3
                id="patient-drawer-title"
                className="text-[20px] font-bold text-[var(--text-primary)] truncate"
              >
                {patient.fullName}
              </h3>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate(`/asha/mothers/${patient.motherId}`)}
                className={[
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] font-medium transition-colors focus-brand cursor-pointer',
                  isDark
                    ? 'border-[#FFE8C4]/40 bg-[#FFE8C4]/15 text-[#FFE8C4] hover:bg-[#FFE8C4]/25'
                    : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D] hover:bg-[#FFCED8]/60',
                ].join(' ')}
              >
                <span>Full Chart</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close patient detail drawer"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 4 Structured Drawer Tabs */}
          <div role="tablist" aria-label="Patient details sections" className="flex flex-wrap gap-2">
            {tabItems.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={selected}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={[
                    'rounded-xl px-3 py-1.5 text-[13px] font-medium transition-colors focus-brand cursor-pointer',
                    selected
                      ? isDark
                        ? 'bg-[#2A2A2A] text-[#FFE8C4] ring-1 ring-[#FFE8C4]/35'
                        : 'bg-white text-[#49383D] shadow-sm ring-1 ring-[#e8c68f]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Drawer Tab Content */}
        <div className="p-6 space-y-6 flex-1">
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[14px]">
                <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5 bg-[var(--bg-surface)]">
                  <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Village &amp; Health Centre</span>
                  </div>
                  <div className="mt-1 font-medium text-[var(--text-primary)]">
                    {patient.village} • {patient.healthCentre}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5 bg-[var(--bg-surface)]">
                  <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Recorded Mobile</span>
                  </div>
                  <div className="mt-1 font-medium text-[var(--text-primary)]">
                    {patient.mobileNumber}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5 bg-[var(--bg-surface)]">
                  <div className="text-[12px] text-[var(--text-muted)]">
                    Estimated Due Date (EDD)
                  </div>
                  <div className="mt-1 font-medium text-[var(--text-primary)]">
                    {patient.estimatedDueDate
                      ? (formatDisplayDate(patient.estimatedDueDate) ??
                        patient.estimatedDueDate)
                      : 'Not recorded'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] p-3.5 bg-[var(--bg-surface)]">
                  <div className="text-[12px] text-[var(--text-muted)]">
                    Age &amp; Previous Pregnancies
                  </div>
                  <div className="mt-1 font-medium text-[var(--text-primary)]">
                    {patient.age !== null ? `${patient.age} yrs` : 'Age N/A'} • Parity:{' '}
                    {patient.previousPregnancies ?? 'N/A'}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  <h4 className="text-[16px] font-semibold text-[var(--text-primary)]">
                    Latest Maternal Health Measurements
                  </h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {vitalRows.map((item) => (
                    <div
                      key={item.label}
                      className="rounded-2xl border border-[var(--border-subtle)] p-3.5 flex items-center justify-between gap-2 bg-[var(--bg-surface)]"
                    >
                      <div>
                        <div className="text-[12px] text-[var(--text-muted)]">
                          {item.label}
                        </div>
                        <div className="text-[15px] font-semibold text-[var(--text-primary)] mt-0.5">
                          {item.value}
                        </div>
                      </div>
                      <span className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                        {MEASUREMENT_STATUS_LABELS[item.status]}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'visits' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-[16px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>Antenatal Visit History</span>
                </h4>
              </div>

              {visits.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-5 text-[14px] text-[var(--text-muted)]">
                  No antenatal visit logs recorded for {patient.fullName} yet.
                </p>
              ) : (
                <ul className="space-y-3">
                  {visits.map((v) => (
                    <li
                      key={v.id}
                      className="rounded-2xl border border-[var(--border-subtle)] p-4 bg-[var(--bg-surface)] space-y-2 text-[14px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Visit #{v.visitNumber} •{' '}
                          {formatDisplayDate(v.visitDate) ?? v.visitDate}
                        </span>
                        <span className="text-[12px] text-[var(--text-muted)]">
                          {v.visitLocation}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-3 text-[13px] text-[var(--text-muted)]">
                        <span>
                          BP:{' '}
                          <strong className="font-medium text-[var(--text-primary)]">
                            {v.bloodPressureSystolic !== null &&
                            v.bloodPressureDiastolic !== null
                              ? `${v.bloodPressureSystolic}/${v.bloodPressureDiastolic} mmHg`
                              : 'N/A'}
                          </strong>
                        </span>
                        <span>
                          Weight:{' '}
                          <strong className="font-medium text-[var(--text-primary)]">
                            {v.weightKg !== null ? `${v.weightKg} kg` : 'N/A'}
                          </strong>
                        </span>
                        <span>
                          Hb:{' '}
                          <strong className="font-medium text-[var(--text-primary)]">
                            {v.haemoglobin !== null ? `${v.haemoglobin} g/dL` : 'N/A'}
                          </strong>
                        </span>
                      </div>
                      {v.observations && (
                        <p className="text-[13px] text-[var(--text-muted)]">
                          {v.observations}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'asha' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[var(--border-subtle)] p-4 bg-[var(--bg-surface)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <UserCheck className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>Assigned ASHA Worker</span>
                </div>
                <p className="text-[14px] text-[var(--text-primary)]">
                  {patient.assignedAshaName}{' '}
                  <span className="font-mono text-[13px] text-[var(--text-muted)]">
                    ({patient.assignedAshaId})
                  </span>
                </p>
                {assignedWorker && (
                  <p className="text-[13px] text-[var(--text-muted)]">
                    Cluster: {assignedWorker.village} • {assignedWorker.healthCentre} • Mobile:{' '}
                    {assignedWorker.mobileNumber}
                  </p>
                )}
              </div>

              {/* Supervisor Reassignment Control */}
              <div className="rounded-2xl border border-[var(--border-subtle)] p-4 bg-[var(--bg-surface)] space-y-3">
                <h4 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  Reassign Patient to Another ASHA Worker
                </h4>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <select
                    aria-label={`Reassign ${patient.motherId} to ASHA worker`}
                    value={selectedNextAsha}
                    onChange={(e) => setSelectedNextAsha(e.target.value)}
                    className={[
                      'h-10 flex-1 rounded-xl border px-3 text-[14px] focus-brand',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                        : 'border-[#EADBD2] bg-white text-[#49383D]',
                    ].join(' ')}
                  >
                    {activeWorkersDirectory.map((w) => (
                      <option key={w.workerId} value={w.workerId}>
                        {w.workerId} — {w.name} ({w.village})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={
                      isReassigning ||
                      !selectedNextAsha ||
                      selectedNextAsha === patient.assignedAshaId
                    }
                    onClick={() => void handleConfirmReassign()}
                    className={[
                      'h-10 rounded-xl px-4 text-[14px] font-medium transition-colors disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed',
                      isDark
                        ? 'bg-[#FFE8C4] text-[#212121]'
                        : 'bg-[#FFE8C4] text-[#49383D] border border-[#e8c68f]',
                    ].join(' ')}
                  >
                    {isReassigning ? 'Updating…' : 'Confirm Reassign'}
                  </button>
                </div>
                {reassignStatus && (
                  <p className="text-[13px] text-emerald-600 dark:text-emerald-300">
                    {reassignStatus}
                  </p>
                )}
                {reassignError && (
                  <p className="text-[13px] text-[#FFCED8]">{reassignError}</p>
                )}
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] p-4 bg-[var(--bg-surface)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <FileText className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>Clinical Summary &amp; Dataset Notes</span>
                </div>
                <p className="text-[14px] leading-[1.6] text-[var(--text-muted)]">
                  {patient.summaryNote || 'No additional summary notes recorded.'}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'alerts' && (
            <div className="space-y-4">
              {patient.status === 'flagged' && (
                <div
                  role="alert"
                  className={[
                    'rounded-2xl border p-4 flex items-start gap-3 text-[14px]',
                    isDark
                      ? 'border-[#FFCED8]/45 bg-[#FFCED8]/15 text-[#ECECEC]'
                      : 'border-[#e3a3ad] bg-[#FFDDDD]/70 text-[#49383D]',
                  ].join(' ')}
                >
                  <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#c45b6b]" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">High-Risk Priority Alert</div>
                    <p className="text-[var(--text-muted)] mt-0.5">
                      {patient.summaryNote}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <h4 className="text-[15px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <BellRing className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>Scheduled Appointments &amp; Follow-Ups</span>
                </h4>
                {appointments.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-4 text-[14px] text-[var(--text-muted)]">
                    No appointments scheduled yet. Next visit label: {patient.nextVisitDateLabel}.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {appointments.map((apt) => (
                      <li
                        key={apt.appointmentCode}
                        className="rounded-2xl border border-[var(--border-subtle)] p-3.5 bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 text-[14px]"
                      >
                        <div>
                          <div className="font-medium text-[var(--text-primary)]">
                            {apt.appointmentType}
                          </div>
                          <div className="text-[12px] text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5">
                            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {formatDisplayDate(apt.appointmentDate) ?? apt.appointmentDate}
                              {apt.appointmentTime ? ` · ${apt.appointmentTime}` : ''} ·{' '}
                              {apt.location}
                            </span>
                          </div>
                        </div>
                        <span className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[12px] capitalize">
                          {apt.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
