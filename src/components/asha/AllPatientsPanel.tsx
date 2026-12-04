import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Lock,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

interface AllPatientsPanelProps {
  onBackToMyPatients: () => void;
}

const PAGE_SIZE = 20;

export function AllPatientsPanel({ onBackToMyPatients }: AllPatientsPanelProps) {
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const {
    activeAshaId,
    isSupervisorAuthorized,
    allPatients,
    activeWorkersDirectory,
    reassignPatientToAsha,
  } = useMotherStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [workerFilter, setWorkerFilter] = useState('all');
  const [villageFilter, setVillageFilter] = useState('all');
  const [centreFilter, setCentreFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [reassignMessage, setReassignMessage] = useState<string | null>(null);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [busyPatientId, setBusyPatientId] = useState<string | null>(null);

  const uniqueVillages = useMemo(
    () => Array.from(new Set(allPatients.map((p) => p.village))).sort(),
    [allPatients]
  );

  const uniqueCentres = useMemo(
    () => Array.from(new Set(allPatients.map((p) => p.healthCentre))).sort(),
    [allPatients]
  );

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPatients.filter((p) => {
      const matchesWorker =
        workerFilter === 'all' || p.assignedAshaId === workerFilter;
      const matchesVillage =
        villageFilter === 'all' || p.village === villageFilter;
      const matchesCentre =
        centreFilter === 'all' || p.healthCentre === centreFilter;
      const matchesQuery =
        !q ||
        p.motherId.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.assignedAshaId.toLowerCase().includes(q) ||
        p.village.toLowerCase().includes(q);
      return (
        matchesWorker && matchesVillage && matchesCentre && matchesQuery
      );
    });
  }, [allPatients, centreFilter, searchQuery, villageFilter, workerFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedPatients = filteredPatients.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  async function handleReassign(patientId: string, nextAshaId: string) {
    if (!nextAshaId || busyPatientId) return;
    setBusyPatientId(patientId);
    setReassignError(null);
    setReassignMessage(null);
    try {
      const updated = await reassignPatientToAsha(
        patientId,
        nextAshaId,
        'Manual supervisor reassignment from All Patients directory'
      );
      setReassignMessage(
        `Reassigned ${updated.motherId} (${updated.fullName}) to ${updated.assignedAshaId} (${updated.assignedAshaName}).`
      );
    } catch (err) {
      setReassignError(
        err instanceof Error ? err.message : 'Unable to reassign patient.'
      );
    } finally {
      setBusyPatientId(null);
    }
  }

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
                className={[
                  'font-theme-heading text-[20px] leading-[1.35] text-[var(--text-primary)]',
                  isDark ? 'font-semibold' : 'font-bold',
                ].join(' ')}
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
              To protect maternal privacy and confidentiality, cross-worker
              patient directories are available only to authorized supervisors or
              district medical officers. Your current session (
              <span className="font-mono font-medium text-[var(--text-primary)]">
                {activeAshaId}
              </span>
              , role <span className="font-mono">ASHA_WORKER</span>) is scoped
              at the repository level to view only mothers explicitly assigned
              to your worker ID.
            </p>
          </div>
        </div>

        <div
          className={[
            'rounded-2xl border p-4 space-y-2 text-[14px] leading-[1.6]',
            isDark
              ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/55 text-[#49383D]',
          ].join(' ')}
        >
          <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Prototype Security &amp; Backend Note</span>
          </div>
          <p>
            No third login portal has been exposed in this phase. Both data-access
            methods (<span className="font-mono">getAllPatients</span> and{' '}
            <span className="font-mono">getPatientById</span>) enforce role and
            assignment ownership checks in the repository layer, while production
            multi-device authorization will be enforced on the backend server in
            Phase 5.
          </p>
        </div>

        <div>
          <LoadingButton variant="asha" onClick={onBackToMyPatients}>
            Go to My Patients
          </LoadingButton>
        </div>
      </section>
    );
  }

  return (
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
            <ShieldCheck className="h-5 w-5 text-[#FFE8C4]" aria-hidden="true" />
            <h2
              id="all-patients-heading"
              className={[
                'font-theme-heading text-[20px] leading-[1.35] text-[var(--text-primary)]',
                isDark ? 'font-semibold' : 'font-bold',
              ].join(' ')}
            >
              All Patients Directory ({allPatients.length})
            </h2>
          </div>
          <p className="mt-1 text-[15px] text-[var(--text-muted)]">
            Supervisor view across {activeWorkersDirectory.length} active ASHA
            workers.
          </p>
        </div>
      </div>

      {reassignMessage && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-[14px] ${
            isDark
              ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
              : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]'
          }`}
        >
          {reassignMessage}
        </div>
      )}

      {reassignError && (
        <div
          role="alert"
          className={`rounded-xl border px-4 py-3 text-[14px] ${
            isDark
              ? 'border-[#FFCED8]/40 bg-[#FFCED8]/12 text-[#ECECEC]'
              : 'border-[#e3a3ad] bg-[#FFDDDD]/55 text-[#49383D]'
          }`}
        >
          {reassignError}
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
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
            placeholder="Search ID, name, ASHA ID..."
            aria-label="Search all patients"
            className={[
              'h-11 w-full rounded-xl border pl-10 pr-3 text-[14px] focus-brand',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#49383D]',
            ].join(' ')}
          />
        </div>

        <select
          aria-label="Filter by ASHA worker"
          value={workerFilter}
          onChange={(e) => {
            setWorkerFilter(e.target.value);
            setCurrentPage(1);
          }}
          className={[
            'h-11 rounded-xl border px-3 text-[14px] focus-brand',
            isDark
              ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#49383D]',
          ].join(' ')}
        >
          <option value="all">All ASHA Workers</option>
          {activeWorkersDirectory.map((w) => (
            <option key={w.workerId} value={w.workerId}>
              {w.workerId} — {w.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by village"
          value={villageFilter}
          onChange={(e) => {
            setVillageFilter(e.target.value);
            setCurrentPage(1);
          }}
          className={[
            'h-11 rounded-xl border px-3 text-[14px] focus-brand',
            isDark
              ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#49383D]',
          ].join(' ')}
        >
          <option value="all">All Villages</option>
          {uniqueVillages.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by health centre"
          value={centreFilter}
          onChange={(e) => {
            setCentreFilter(e.target.value);
            setCurrentPage(1);
          }}
          className={[
            'h-11 rounded-xl border px-3 text-[14px] focus-brand',
            isDark
              ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#49383D]',
          ].join(' ')}
        >
          <option value="all">All Health Centres</option>
          {uniqueCentres.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-[14px] text-[var(--text-muted)]">
              <th className="py-3 pr-4 font-medium">Patient ID &amp; Name</th>
              <th className="py-3 px-4 font-medium">Village / Centre</th>
              <th className="py-3 px-4 font-medium">Pregnancy / EDD</th>
              <th className="py-3 px-4 font-medium">Assigned ASHA</th>
              <th className="py-3 px-4 font-medium">Reassign ASHA</th>
              <th className="py-3 pl-4 font-medium text-right">Profile</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {pagedPatients.map((p) => (
              <tr key={p.motherId} className="text-[14px]">
                <td className="py-3.5 pr-4">
                  <div className="font-mono text-[12px] font-semibold text-[var(--text-muted)]">
                    {p.motherId}
                  </div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {p.fullName} {p.age !== null ? `(${p.age} yrs)` : ''}
                  </div>
                </td>
                <td className="py-3.5 px-4 text-[var(--text-muted)]">
                  <div className="flex items-center gap-1 text-[var(--text-primary)]">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{p.village}</span>
                  </div>
                  <div className="text-[12px]">{p.healthCentre}</div>
                </td>
                <td className="py-3.5 px-4">
                  <div className="text-[var(--text-primary)]">
                    {p.currentPregnancyWeek !== null
                      ? `Week ${p.currentPregnancyWeek}`
                      : 'Week unavailable'}
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)]">
                    EDD:{' '}
                    {formatDisplayDate(p.estimatedDueDate) ?? 'Not recorded'}
                  </div>
                </td>
                <td className="py-3.5 px-4">
                  <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{p.assignedAshaId}</span>
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)]">
                    {p.assignedAshaName}
                  </div>
                </td>
                <td className="py-3.5 px-4">
                  <select
                    aria-label={`Reassign ${p.motherId}`}
                    value={p.assignedAshaId}
                    disabled={busyPatientId === p.motherId}
                    onChange={(e) => void handleReassign(p.motherId, e.target.value)}
                    className={[
                      'h-9 rounded-lg border px-2 text-[13px] focus-brand',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                        : 'border-[#EADBD2] bg-white text-[#49383D]',
                    ].join(' ')}
                  >
                    {activeWorkersDirectory.map((w) => (
                      <option key={w.workerId} value={w.workerId}>
                        {w.workerId} ({w.assignedPatientsCount})
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-3.5 pl-4 text-right">
                  <button
                    type="button"
                    onClick={() => navigate(`/asha/mothers/${p.motherId}`)}
                    className={[
                      'inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[13px] font-medium focus-brand cursor-pointer',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                        : 'border-[#EADBD2] bg-[#FFF4DE]/70 text-[#49383D]',
                    ].join(' ')}
                  >
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filteredPatients.length > PAGE_SIZE && (
        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-[14px]">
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
  );
}
