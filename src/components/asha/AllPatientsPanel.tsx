import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ChevronRight,
  Layers,
  List,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { PatientDetailDrawer } from '@/components/asha/PatientDetailDrawer';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import type { RegisteredMotherProfile } from '@/types/mother';

interface AllPatientsPanelProps {
  onBackToMyPatients: () => void;
  preselectedWorkerId?: string;
  onClearWorkerFilter?: () => void;
}

type RiskQuickFilter = 'all' | 'high' | 'moderate' | 'normal' | 'due-soon';
type ListViewMode = 'paginated' | 'grouped-by-asha';

const PAGE_SIZE = 12;

export function AllPatientsPanel({
  onBackToMyPatients,
  preselectedWorkerId = 'all',
  onClearWorkerFilter,
}: AllPatientsPanelProps) {
  const { isDark } = useTheme();
  const {
    activeAshaId,
    isSupervisorAuthorized,
    allPatients,
    activeWorkersDirectory,
    appointments,
  } = useMotherStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<RiskQuickFilter>('all');
  const [workerFilter, setWorkerFilter] = useState<string>(preselectedWorkerId);
  const [viewMode, setViewMode] = useState<ListViewMode>('paginated');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedPatient, setSelectedPatient] =
    useState<RegisteredMotherProfile | null>(null);

  useEffect(() => {
    setWorkerFilter(preselectedWorkerId);
    setCurrentPage(1);
  }, [preselectedWorkerId]);

  const dueSoonPatientIds = useMemo(() => {
    const ids = new Set<string>();
    for (const apt of appointments) {
      if (apt.status === 'scheduled') {
        ids.add(apt.motherId);
      }
    }
    return ids;
  }, [appointments]);

  // Live Level-1 KPI metrics across the cluster
  const summaryStats = useMemo(() => {
    const highRiskCount = allPatients.filter((p) => p.status === 'flagged').length;
    const upcomingCount = allPatients.filter(
      (p) =>
        dueSoonPatientIds.has(p.motherId) ||
        (p.nextVisitDateLabel && p.nextVisitDateLabel !== 'Not scheduled yet')
    ).length;
    return {
      totalPatients: allPatients.length,
      highRiskCases: highRiskCount,
      upcomingCheckups: upcomingCount,
      activeAshaWorkers: activeWorkersDirectory.length,
    };
  }, [activeWorkersDirectory.length, allPatients, dueSoonPatientIds]);

  // Level-2 filtered dataset (never resetting drawer scroll on click)
  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPatients.filter((p) => {
      if (workerFilter !== 'all' && p.assignedAshaId !== workerFilter) {
        return false;
      }

      if (riskFilter === 'high' && p.status !== 'flagged') return false;
      if (riskFilter === 'moderate' && p.status !== 'follow-up') return false;
      if (riskFilter === 'normal' && p.status !== 'routine') return false;
      if (
        riskFilter === 'due-soon' &&
        !dueSoonPatientIds.has(p.motherId) &&
        (!p.nextVisitDateLabel || p.nextVisitDateLabel === 'Not scheduled yet')
      ) {
        return false;
      }

      if (!q) return true;
      return (
        p.motherId.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.village.toLowerCase().includes(q) ||
        p.assignedAshaId.toLowerCase().includes(q) ||
        p.assignedAshaName.toLowerCase().includes(q)
      );
    });
  }, [allPatients, dueSoonPatientIds, riskFilter, searchQuery, workerFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedPatients = filteredPatients.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const groupedByWorker = useMemo(() => {
    const groups = new Map<
      string,
      { workerId: string; workerName: string; patients: RegisteredMotherProfile[] }
    >();
    for (const p of pagedPatients) {
      const existing = groups.get(p.assignedAshaId);
      if (existing) {
        existing.patients.push(p);
      } else {
        groups.set(p.assignedAshaId, {
          workerId: p.assignedAshaId,
          workerName: p.assignedAshaName,
          patients: [p],
        });
      }
    }
    return Array.from(groups.values());
  }, [pagedPatients]);

  // Keep drawer synced if patient was reassigned inside drawer
  const activeDrawerPatient = useMemo(() => {
    if (!selectedPatient) return null;
    return (
      allPatients.find((p) => p.motherId === selectedPatient.motherId) ??
      selectedPatient
    );
  }, [allPatients, selectedPatient]);

  // Strictly block regular ASHA workers from reading cross-worker records
  if (!isSupervisorAuthorized) {
    return (
      <section
        aria-labelledby="all-patients-restricted-heading"
        className={[
          'rounded-3xl border p-6 sm:p-8 space-y-5 theme-transition',
          isDark
            ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
            : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
        ].join(' ')}
      >
        <div className="flex items-start gap-4">
          <div
            className={[
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl',
              isDark
                ? 'bg-[#FFCED8]/15 text-[#FFCED8]'
                : 'bg-[#FFDDDD] text-[#7c2937]',
            ].join(' ')}
          >
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="all-patients-restricted-heading"
                className="font-theme-heading text-[20px] font-semibold text-[var(--text-primary)]"
              >
                All Patients Directory — Restricted Access
              </h2>
              <span
                className={[
                  'rounded-full px-2.5 py-0.5 text-[12px] font-medium',
                  isDark
                    ? 'bg-[#FFCED8]/18 text-[#FFCED8]'
                    : 'bg-[#FFCED8] text-[#7c2937]',
                ].join(' ')}
              >
                Supervisor Role Required
              </span>
            </div>
            <p className="text-[15px] leading-[1.7] text-[var(--text-muted)] max-w-2xl">
              To protect maternal confidentiality, cross-worker directories require
              Supervisor access (sign in with a <span className="font-mono">supervisor*</span> ID
              such as <span className="font-mono">supervisor001</span>). Current session:{' '}
              <span className="font-mono font-medium text-[var(--text-primary)]">
                {activeAshaId}
              </span>
              .
            </p>
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--border-subtle)] p-4 flex items-center gap-2 text-[14px] text-[var(--text-muted)]">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Data-access rules enforce assignment isolation in the repository layer.</span>
        </div>
        <LoadingButton variant="asha" onClick={onBackToMyPatients}>
          Go to My Patients
        </LoadingButton>
      </section>
    );
  }

  const filterPills: Array<{ id: RiskQuickFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'high', label: 'High Risk' },
    { id: 'moderate', label: 'Moderate' },
    { id: 'normal', label: 'Normal' },
    { id: 'due-soon', label: 'Due Soon' },
  ];

  function renderPatientCard(patient: RegisteredMotherProfile) {
    const riskBadge =
      patient.status === 'flagged'
        ? {
            label: 'High Risk',
            cls: isDark
              ? 'bg-[#FFCED8]/20 text-[#FFCED8] border-[#FFCED8]/35'
              : 'bg-[#FFDDDD] text-[#7c2937] border-[#e3a3ad]',
          }
        : patient.status === 'follow-up'
          ? {
              label: 'Moderate',
              cls: isDark
                ? 'bg-[#FFE8C4]/20 text-[#FFE8C4] border-[#FFE8C4]/35'
                : 'bg-[#FFE8C4] text-[#49383D] border-[#e8c68f]',
            }
          : {
              label: 'Normal',
              cls: isDark
                ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/35'
                : 'bg-[#eef7ec] text-[#31542d] border-[#c9dfc5]',
            };

    return (
      <button
        key={patient.motherId}
        type="button"
        onClick={() => setSelectedPatient(patient)}
        className={[
          'w-full text-left rounded-2xl border p-4 transition-all focus-brand cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3',
          isDark
            ? 'border-white/10 bg-[#171717] hover:bg-[#232323] hover:border-[#FFE8C4]/35'
            : 'border-[#EADBD2] bg-[#FFF4DE]/30 hover:bg-[#FFF4DE]/75 hover:border-[#e8c68f]',
        ].join(' ')}
      >
        {/* Left: Essential Patient Name, ID & Stage */}
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] font-semibold text-[var(--text-muted)]">
              {patient.motherId}
            </span>
            <span className="font-semibold text-[16px] text-[var(--text-primary)] truncate">
              {patient.fullName}
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${riskBadge.cls}`}
            >
              {riskBadge.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[var(--text-muted)]">
            <span>
              {patient.currentPregnancyWeek !== null
                ? `Week ${patient.currentPregnancyWeek}`
                : 'Week N/A'}
              {patient.currentTrimester ? ` · ${patient.currentTrimester} Trimester` : ''}
            </span>
            <span className="inline-flex items-center gap-1">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {patient.assignedAshaId} ({patient.assignedAshaName.split('(')[0].trim()})
              </span>
            </span>
          </div>
        </div>

        {/* Right: Next Visit + Drill-Down Hint */}
        <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
          <div className="text-left sm:text-right text-[13px]">
            <div className="text-[11px] text-[var(--text-muted)]">Next Visit</div>
            <div className="font-medium text-[var(--text-primary)]">
              {patient.nextVisitDateLabel || 'Not scheduled yet'}
            </div>
          </div>
          <span
            className={[
              'flex h-8 w-8 items-center justify-center rounded-xl border',
              isDark
                ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC]'
                : 'border-[#EADBD2] bg-white text-[#49383D]',
            ].join(' ')}
            aria-hidden="true"
          >
            <ChevronRight className="h-4 w-4" />
          </span>
        </div>
      </button>
    );
  }

  return (
    <div className="space-y-6">
      {/* LEVEL 1 — Cluster Overview KPIs & Quick Search/Filter Bar */}
      <section
        aria-labelledby="all-patients-heading"
        className={[
          'rounded-3xl border p-6 space-y-5 theme-transition',
          isDark
            ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
            : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
        ].join(' ')}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#c45b6b]" aria-hidden="true" />
              <h2
                id="all-patients-heading"
                className="font-theme-heading text-[20px] font-bold text-[var(--text-primary)]"
              >
                All Patients Directory
              </h2>
            </div>
            <p className="mt-1 text-[14px] text-[var(--text-muted)]">
              Progressive cluster overview — search, filter, and click any patient to inspect full
              medical details.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('paginated')}
              aria-pressed={viewMode === 'paginated'}
              className={[
                'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[13px] font-medium cursor-pointer',
                viewMode === 'paginated'
                  ? isDark
                    ? 'border-[#FFE8C4]/45 bg-[#FFE8C4]/15 text-[#FFE8C4]'
                    : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D]'
                  : 'border-[var(--border-subtle)] text-[var(--text-muted)]',
              ].join(' ')}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grouped-by-asha')}
              aria-pressed={viewMode === 'grouped-by-asha'}
              className={[
                'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[13px] font-medium cursor-pointer',
                viewMode === 'grouped-by-asha'
                  ? isDark
                    ? 'border-[#FFE8C4]/45 bg-[#FFE8C4]/15 text-[#FFE8C4]'
                    : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D]'
                  : 'border-[var(--border-subtle)] text-[var(--text-muted)]',
              ].join(' ')}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Group by ASHA</span>
            </button>
          </div>
        </div>

        {/* 4 Compact Summary Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-[var(--border-subtle)] p-4 bg-[var(--bg-surface-inner)]">
            <div className="flex items-center justify-between text-[13px] text-[var(--text-muted)]">
              <span>Total Patients</span>
              <Users className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--text-primary)]">
              {summaryStats.totalPatients}
            </div>
          </div>

          <div
            className={[
              'rounded-2xl border p-4',
              isDark
                ? 'border-[#FFCED8]/30 bg-[#FFCED8]/10'
                : 'border-[#e3a3ad] bg-[#FFDDDD]/45',
            ].join(' ')}
          >
            <div className="flex items-center justify-between text-[13px] text-[var(--text-muted)]">
              <span>High-Risk Cases</span>
              <AlertTriangle className="h-4 w-4 text-[#c45b6b]" aria-hidden="true" />
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--text-primary)]">
              {summaryStats.highRiskCases}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] p-4 bg-[var(--bg-surface-inner)]">
            <div className="flex items-center justify-between text-[13px] text-[var(--text-muted)]">
              <span>Upcoming Check-ups</span>
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--text-primary)]">
              {summaryStats.upcomingCheckups}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] p-4 bg-[var(--bg-surface-inner)]">
            <div className="flex items-center justify-between text-[13px] text-[var(--text-muted)]">
              <span>Active ASHA Workers</span>
              <UserCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--text-primary)]">
              {summaryStats.activeAshaWorkers}
            </div>
          </div>
        </div>

        {/* Fast Search Bar + Worker Filter + Quick Filter Pills */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative md:col-span-2">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search by patient name, ID (P001), village/ward, or ASHA worker…"
                aria-label="Search all patients"
                className={[
                  'h-11 w-full rounded-xl border pl-10 pr-4 text-[14px] focus-brand',
                  isDark
                    ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/40 text-[#49383D]',
                ].join(' ')}
              />
            </div>

            <select
              aria-label="Filter by assigned ASHA worker"
              value={workerFilter}
              onChange={(e) => {
                setWorkerFilter(e.target.value);
                setCurrentPage(1);
                if (e.target.value === 'all' && onClearWorkerFilter) {
                  onClearWorkerFilter();
                }
              }}
              className={[
                'h-11 rounded-xl border px-3 text-[14px] focus-brand',
                isDark
                  ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/40 text-[#49383D]',
              ].join(' ')}
            >
              <option value="all">All ASHA Workers</option>
              {activeWorkersDirectory.map((w) => (
                <option key={w.workerId} value={w.workerId}>
                  {w.workerId} — {w.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick risk filters">
              {filterPills.map((pill) => {
                const active = riskFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setRiskFilter(pill.id);
                      setCurrentPage(1);
                    }}
                    className={[
                      'rounded-full border px-3.5 py-1 text-[13px] font-medium transition-colors cursor-pointer',
                      active
                        ? isDark
                          ? 'border-[#FFE8C4]/55 bg-[#FFE8C4]/20 text-[#FFE8C4]'
                          : 'border-[#49383D] bg-[#49383D] text-[#FFF4DE]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {pill.label}
                  </button>
                );
              })}

              {workerFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setWorkerFilter('all');
                    setCurrentPage(1);
                    onClearWorkerFilter?.();
                  }}
                  className={[
                    'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[12px] font-medium cursor-pointer',
                    isDark
                      ? 'border-[#FFCED8]/45 bg-[#FFCED8]/15 text-[#FFCED8]'
                      : 'border-[#c45b6b]/40 bg-[#FFCED8]/50 text-[#7c2937]',
                  ].join(' ')}
                >
                  <span>Worker: {workerFilter}</span>
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <span className="text-[13px] text-[var(--text-muted)]">
              {filteredPatients.length} matching patient
              {filteredPatients.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* LEVEL 2 — Clean Summary Cards / Grouped List */}
        {pagedPatients.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-[15px] text-[var(--text-muted)]">
            No patients match your active search and filters.
          </div>
        ) : viewMode === 'grouped-by-asha' ? (
          <div className="space-y-4">
            {groupedByWorker.map((group) => (
              <div
                key={group.workerId}
                className="rounded-2xl border border-[var(--border-subtle)] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--border-subtle)]">
                  <span className="font-semibold text-[14px] text-[var(--text-primary)]">
                    {group.workerId} — {group.workerName}
                  </span>
                  <span className="text-[12px] text-[var(--text-muted)]">
                    {group.patients.length} shown on page
                  </span>
                </div>
                <div className="space-y-2">
                  {group.patients.map((p) => renderPatientCard(p))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {pagedPatients.map((p) => renderPatientCard(p))}
          </div>
        )}

        {/* Pagination */}
        {filteredPatients.length > PAGE_SIZE && (
          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)] text-[14px]">
            <span className="text-[var(--text-muted)]">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filteredPatients.length)} of{' '}
              {filteredPatients.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <span>
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* LEVEL 3 — Slide-Over Patient Detail Drawer */}
      <PatientDetailDrawer
        patient={activeDrawerPatient}
        onClose={() => setSelectedPatient(null)}
      />
    </div>
  );
}
