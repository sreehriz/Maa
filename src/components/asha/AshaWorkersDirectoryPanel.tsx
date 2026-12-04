import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Lock,
  MapPin,
  Phone,
  Search,
  UserCog,
  Users,
} from 'lucide-react';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';

interface AshaWorkersDirectoryPanelProps {
  onBackToMyPatients: () => void;
  onViewWorkerPatients: (workerId: string) => void;
}

type SortBy = 'worker-id' | 'high-risk-desc' | 'patients-desc';

export function AshaWorkersDirectoryPanel({
  onBackToMyPatients,
  onViewWorkerPatients,
}: AshaWorkersDirectoryPanelProps) {
  const { isDark } = useTheme();
  const {
    activeAshaId,
    isSupervisorAuthorized,
    activeWorkersDirectory,
    allPatients,
  } = useMotherStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [wardFilter, setWardFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortBy>('worker-id');

  const uniqueWards = useMemo(
    () =>
      Array.from(new Set(activeWorkersDirectory.map((w) => w.village))).sort(),
    [activeWorkersDirectory]
  );

  const workerRows = useMemo(() => {
    const countsByWorker = new Map<
      string,
      { total: number; highRisk: number; followUp: number }
    >();

    for (const patient of allPatients) {
      const current = countsByWorker.get(patient.assignedAshaId) ?? {
        total: 0,
        highRisk: 0,
        followUp: 0,
      };
      current.total += 1;
      if (patient.status === 'flagged') current.highRisk += 1;
      if (patient.status === 'follow-up') current.followUp += 1;
      countsByWorker.set(patient.assignedAshaId, current);
    }

    const q = searchQuery.trim().toLowerCase();
    const enriched = activeWorkersDirectory
      .map((worker) => {
        const stats = countsByWorker.get(worker.workerId) ?? {
          total: worker.assignedPatientsCount,
          highRisk: 0,
          followUp: 0,
        };
        return {
          worker,
          activePatientsCount: stats.total,
          highRiskCount: stats.highRisk,
          followUpCount: stats.followUp,
        };
      })
      .filter(({ worker }) => {
        if (wardFilter !== 'all' && worker.village !== wardFilter) {
          return false;
        }
        if (!q) return true;
        return (
          worker.workerId.toLowerCase().includes(q) ||
          worker.name.toLowerCase().includes(q) ||
          worker.village.toLowerCase().includes(q) ||
          worker.healthCentre.toLowerCase().includes(q)
        );
      });

    enriched.sort((a, b) => {
      if (sortBy === 'high-risk-desc') {
        return (
          b.highRiskCount - a.highRiskCount ||
          a.worker.workerId.localeCompare(b.worker.workerId)
        );
      }
      if (sortBy === 'patients-desc') {
        return (
          b.activePatientsCount - a.activePatientsCount ||
          a.worker.workerId.localeCompare(b.worker.workerId)
        );
      }
      return a.worker.workerId.localeCompare(b.worker.workerId);
    });

    return enriched;
  }, [activeWorkersDirectory, allPatients, searchQuery, sortBy, wardFilter]);

  if (!isSupervisorAuthorized) {
    return (
      <section
        aria-labelledby="asha-directory-restricted-heading"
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
          <div className="space-y-1.5">
            <h2
              id="asha-directory-restricted-heading"
              className="font-theme-heading text-[20px] font-semibold text-[var(--text-primary)]"
            >
              ASHA Workers Directory — Supervisor Access Only
            </h2>
            <p className="text-[15px] text-[var(--text-muted)]">
              Your current session (<span className="font-mono">{activeAshaId}</span>) does not
              have cluster supervisor privileges.
            </p>
          </div>
        </div>
        <LoadingButton variant="asha" onClick={onBackToMyPatients}>
          Go to My Patients
        </LoadingButton>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="asha-workers-directory-heading"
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
            <UserCog className="h-5 w-5 text-[#c45b6b]" aria-hidden="true" />
            <h2
              id="asha-workers-directory-heading"
              className="font-theme-heading text-[20px] font-bold text-[var(--text-primary)]"
            >
              ASHA Workers Directory ({activeWorkersDirectory.length})
            </h2>
          </div>
          <p className="mt-1 text-[14px] text-[var(--text-muted)]">
            Cluster oversight of registered ASHA workers, assigned wards, caseloads, and
            high-risk counts.
          </p>
        </div>
      </div>

      {/* Search, Ward & Sort Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search worker ID, name, or ward…"
            aria-label="Search ASHA workers"
            className={[
              'h-11 w-full rounded-xl border pl-10 pr-3 text-[14px] focus-brand',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/40 text-[#49383D]',
            ].join(' ')}
          />
        </div>

        <select
          aria-label="Filter by assigned ward or area"
          value={wardFilter}
          onChange={(e) => setWardFilter(e.target.value)}
          className={[
            'h-11 rounded-xl border px-3 text-[14px] focus-brand',
            isDark
              ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/40 text-[#49383D]',
          ].join(' ')}
        >
          <option value="all">All Wards / Villages</option>
          {uniqueWards.map((ward) => (
            <option key={ward} value={ward}>
              {ward}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort ASHA workers"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortBy)}
          className={[
            'h-11 rounded-xl border px-3 text-[14px] focus-brand',
            isDark
              ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/40 text-[#49383D]',
          ].join(' ')}
        >
          <option value="worker-id">Sort by Worker ID</option>
          <option value="high-risk-desc">Sort by High-Risk Cases (High → Low)</option>
          <option value="patients-desc">Sort by Active Patients (High → Low)</option>
        </select>
      </div>

      {/* Workers Card Grid */}
      {workerRows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-[15px] text-[var(--text-muted)]">
          No ASHA workers match your filter criteria.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {workerRows.map(
            ({ worker, activePatientsCount, highRiskCount, followUpCount }) => (
              <article
                key={worker.workerId}
                className={[
                  'rounded-2xl border p-4 flex flex-col justify-between gap-4 transition-colors',
                  isDark
                    ? 'border-white/10 bg-[#171717]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/30',
                ].join(' ')}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[12px] font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                        {worker.workerId}
                      </span>
                      <h3 className="mt-1.5 text-[16px] font-semibold text-[var(--text-primary)] truncate">
                        {worker.name}
                      </h3>
                    </div>
                  </div>

                  <div className="space-y-1 text-[13px] text-[var(--text-muted)]">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {worker.village} · {worker.healthCentre}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{worker.mobileNumber}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 text-[13px]">
                    <div className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-surface)]">
                      <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        <Users className="h-3 w-3" aria-hidden="true" />
                        <span>Active Patients</span>
                      </div>
                      <div className="mt-0.5 text-[17px] font-bold text-[var(--text-primary)]">
                        {activePatientsCount}
                      </div>
                    </div>

                    <div
                      className={[
                        'rounded-xl border p-2.5',
                        highRiskCount > 0
                          ? isDark
                            ? 'border-[#FFCED8]/35 bg-[#FFCED8]/12'
                            : 'border-[#e3a3ad] bg-[#FFDDDD]/55'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        <AlertTriangle className="h-3 w-3 text-[#c45b6b]" aria-hidden="true" />
                        <span>High-Risk Cases</span>
                      </div>
                      <div className="mt-0.5 text-[17px] font-bold text-[var(--text-primary)]">
                        {highRiskCount}
                        {followUpCount > 0 && (
                          <span className="ml-1.5 text-[11px] font-normal text-[var(--text-muted)]">
                            (+{followUpCount} mod.)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onViewWorkerPatients(worker.workerId)}
                  className={[
                    'w-full inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-[13px] font-medium transition-colors focus-brand cursor-pointer',
                    isDark
                      ? 'border-[#FFE8C4]/35 bg-[#FFE8C4]/15 text-[#FFE8C4] hover:bg-[#FFE8C4]/25'
                      : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D] hover:bg-[#FFCED8]/60',
                  ].join(' ')}
                >
                  <span>Filter All Patients ({activePatientsCount})</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </article>
            )
          )}
        </div>
      )}
    </section>
  );
}
