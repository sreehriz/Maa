import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { ArrowRight, MapPin, Search, Upload, UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useMotherStore } from '@/hooks/useMotherStore';
import { useTheme } from '@/hooks/useTheme';
import {
  inspectCsvDataset,
  type DatasetImportSummary,
  type DatasetInspectionReport,
} from '@/services/datasetImportService';
import type { CasePriorityStatus } from '@/types/asha';
import type { RegisteredMotherProfile } from '@/types/mother';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

interface AssignedMothersTableProps {
  mothers: RegisteredMotherProfile[];
  compact?: boolean;
}

const FILTER_OPTIONS: Array<{ value: 'all' | CasePriorityStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'follow-up', label: 'Follow-up' },
  { value: 'routine', label: 'Routine' },
];

const TRIMESTER_OPTIONS: Array<{
  value: 'all' | 'First' | 'Second' | 'Third';
  label: string;
}> = [
  { value: 'all', label: 'All Trimesters' },
  { value: 'First', label: 'First Trimester' },
  { value: 'Second', label: 'Second Trimester' },
  { value: 'Third', label: 'Third Trimester' },
];

export function AssignedMothersTable({
  mothers,
  compact = false,
}: AssignedMothersTableProps) {
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const { activeAshaId, visits, importDatasetCsv } =
    useMotherStore();

  const PAGE_SIZE = 20;
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CasePriorityStatus>('all');
  const [trimesterFilter, setTrimesterFilter] = useState<
    'all' | 'First' | 'Second' | 'Third'
  >('all');
  const [villageFilter, setVillageFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    csvText: string;
    report: DatasetInspectionReport;
  } | null>(null);
  const [importSummary, setImportSummary] = useState<DatasetImportSummary | null>(
    null
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const latestVisitByMother = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of visits) {
      const existing = map.get(v.motherId);
      if (!existing || v.visitDate > existing) {
        map.set(v.motherId, v.visitDate);
      }
    }
    return map;
  }, [visits]);

  const uniqueVillages = useMemo(
    () => Array.from(new Set(mothers.map((m) => m.village))).sort(),
    [mothers]
  );

  const filteredMothers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mothers.filter((mother) => {
      const matchesStatus =
        statusFilter === 'all' || mother.status === statusFilter;
      const matchesTrimester =
        trimesterFilter === 'all' || mother.currentTrimester === trimesterFilter;
      const matchesVillage =
        villageFilter === 'all' || mother.village === villageFilter;
      const matchesSearch =
        !q ||
        mother.fullName.toLowerCase().includes(q) ||
        mother.village.toLowerCase().includes(q) ||
        mother.motherId.toLowerCase().includes(q) ||
        mother.mobileNumber.includes(q);
      return matchesStatus && matchesTrimester && matchesVillage && matchesSearch;
    });
  }, [mothers, searchQuery, statusFilter, trimesterFilter, villageFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMothers.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const displayedMothers = compact
    ? filteredMothers.slice(0, 5)
    : filteredMothers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  async function handleDatasetFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSummary(null);

    try {
      const text = await file.text();
      const report = inspectCsvDataset(text);
      if (report.rowCount === 0) {
        setImportError('The selected CSV file has no data rows.');
        return;
      }
      setImportPreview({ fileName: file.name, csvText: text, report });
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not read CSV file.'
      );
    } finally {
      event.target.value = '';
    }
  }

  async function handleConfirmDatasetImport() {
    if (!importPreview || isImporting) return;
    setIsImporting(true);
    setImportError(null);
    try {
      const summary = await importDatasetCsv(importPreview.csvText);
      setImportSummary(summary);
      setImportPreview(null);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Dataset import failed.'
      );
    } finally {
      setIsImporting(false);
    }
  }

  function renderStatusBadge(status: CasePriorityStatus) {
    if (status === 'flagged') {
      return (
        <span
          className={[
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-[14px] font-medium leading-[1.43]',
            isDark
              ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
              : 'bg-[#FFCED8] text-[#7c2937]',
          ].join(' ')}
        >
          Flagged
        </span>
      );
    }
    if (status === 'follow-up') {
      return (
        <span
          className={[
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-[14px] font-medium leading-[1.43]',
            isDark
              ? 'bg-[#FFE8C4]/20 text-[#FFE8C4]'
              : 'bg-[#FFE8C4] text-[#49383D]',
          ].join(' ')}
        >
          Follow-up
        </span>
      );
    }
    return (
      <span
        className={[
          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[14px] font-normal leading-[1.43]',
          isDark
            ? 'border-white/12 bg-[#171717] text-[#9B9B9B]'
            : 'border-[#EADBD2] bg-[#FFF4DE]/70 text-[#806D70]',
        ].join(' ')}
      >
        Routine
      </span>
    );
  }

  return (
    <section
      aria-labelledby="assigned-mothers-heading"
      className={[
        'rounded-3xl border p-6 space-y-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3
            id="assigned-mothers-heading"
            className={[
              'font-theme-heading text-[19px] leading-[1.4] tracking-normal text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            My Patients ({mothers.length})
          </h3>
          <p className="mt-1 text-[15px] font-normal leading-[1.65] text-[var(--text-muted)]">
            Assigned exclusively to <span className="font-mono font-medium">{activeAshaId}</span> in IndexedDB — search by Patient ID (P001…), name, village, or mobile.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!compact && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={handleDatasetFileChange}
              />
              <LoadingButton
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                icon={<Upload className="h-4 w-4" aria-hidden="true" />}
              >
                Import CSV
              </LoadingButton>
            </>
          )}
          <LoadingButton
            variant="asha"
            onClick={() => navigate('/asha/mothers/register')}
            icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
          >
            Add New Mother
          </LoadingButton>
        </div>
      </div>

      {/* Dataset Inspection / Import Feedback */}
      {importError && (
        <div
          role="alert"
          className={`rounded-xl border px-4 py-3 text-[14px] ${
            isDark
              ? 'border-[#FFCED8]/40 bg-[#FFCED8]/12 text-[#ECECEC]'
              : 'border-[#e3a3ad] bg-[#FFDDDD]/55 text-[#49383D]'
          }`}
        >
          {importError}
        </div>
      )}

      {importSummary && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-[14px] ${
            isDark
              ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
              : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]'
          }`}
        >
          Imported {importSummary.importedCount} record(s) (batch{' '}
          <span className="font-mono">{importSummary.batchId}</span>). Skipped{' '}
          {importSummary.skippedDuplicateCount} duplicate(s), rejected{' '}
          {importSummary.rejectedCount} invalid row(s), generated{' '}
          {importSummary.generatedIdsCount} missing ID(s), and filled{' '}
          {importSummary.syntheticFieldsFilledCount} missing attribute(s) with
          synthetic provenance.
        </div>
      )}

      {importPreview && (
        <div
          className={[
            'rounded-2xl border p-4 space-y-3 animate-gentle-in',
            isDark
              ? 'border-[#FFE8C4]/35 bg-[#171717]'
              : 'border-[#e8c68f] bg-[#FFF4DE]/65',
          ].join(' ')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Dataset Preview: {importPreview.fileName}
            </h4>
            <span className="text-[13px] text-[var(--text-muted)]">
              {importPreview.report.rowCount} rows •{' '}
              {importPreview.report.columns.length} columns
            </span>
          </div>
          <p className="text-[14px] text-[var(--text-muted)]">
            Duplicate IDs in file:{' '}
            {importPreview.report.duplicatePatientIds.length || 'None'}. Extra
            unmapped columns ({importPreview.report.unmappedColumns.length}) will be
            preserved in metadata.
          </p>
          <div className="flex flex-wrap gap-2">
            <LoadingButton
              variant="asha"
              isLoading={isImporting}
              loadingText="Importing..."
              onClick={handleConfirmDatasetImport}
            >
              Confirm Import into IndexedDB
            </LoadingButton>
            <LoadingButton
              variant="outline"
              onClick={() => setImportPreview(null)}
            >
              Cancel
            </LoadingButton>
          </div>
        </div>
      )}

      {/* Search + Filters */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, village, mobile, or P001 ID..."
            aria-label="Search assigned mothers by name, village, mobile, or ID"
            className={[
              'h-11 w-full rounded-xl border pl-10 pr-4 text-[14px] leading-[1.43] focus-brand theme-transition',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC] placeholder:text-[#9B9B9B]/70'
                : 'border-[#EADBD2] bg-[#FFF4DE]/40 text-[#49383D] placeholder:text-[#806D70]/70',
            ].join(' ')}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by village"
            value={villageFilter}
            onChange={(e) => {
              setVillageFilter(e.target.value);
              setCurrentPage(1);
            }}
            className={[
              'h-10 rounded-xl border px-3 text-[14px] leading-[1.43] focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#49383D]',
            ].join(' ')}
          >
            <option value="all">All Villages</option>
            {uniqueVillages.map((village) => (
              <option key={village} value={village}>
                {village}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by trimester"
            value={trimesterFilter}
            onChange={(e) => {
              setTrimesterFilter(
                e.target.value as 'all' | 'First' | 'Second' | 'Third'
              );
              setCurrentPage(1);
            }}
            className={[
              'h-10 rounded-xl border px-3 text-[14px] leading-[1.43] focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                : 'border-[#EADBD2] bg-[#FFF4DE]/45 text-[#49383D]',
            ].join(' ')}
          >
            {TRIMESTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter by case status"
          >
            {FILTER_OPTIONS.map((option) => {
              const isActive = statusFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setStatusFilter(option.value)}
                  aria-pressed={isActive}
                  className={[
                    'min-h-[40px] rounded-xl px-3.5 py-1.5 text-[14px] leading-[1.43] transition-colors focus-brand cursor-pointer',
                    isActive
                      ? isDark
                        ? 'bg-[#FFE8C4]/20 border border-[#FFE8C4]/45 font-medium text-[#ECECEC]'
                        : 'bg-[#FFE8C4] border border-[#e8c68f] font-medium text-[#49383D]'
                      : isDark
                        ? 'bg-[#171717] border border-white/10 font-normal text-[#9B9B9B] hover:text-[#ECECEC]'
                        : 'bg-[#FFF4DE]/45 border border-[#EADBD2] font-normal text-[#806D70] hover:text-[#49383D]',
                  ].join(' ')}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Desktop Table (md+) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr
              className={`border-b text-[14px] font-medium leading-[1.43] text-[var(--text-muted)] ${
                isDark ? 'border-white/10' : 'border-[#EADBD2]'
              }`}
            >
              <th className="py-3 pr-4">Patient ID &amp; Name</th>
              <th className="py-3 px-3">Pregnancy &amp; EDD</th>
              <th className="py-3 px-3">Last Visit &amp; Next Apt</th>
              <th className="py-3 px-3">Status</th>
              <th className="py-3 pl-3 text-right">Profile</th>
            </tr>
          </thead>
          <tbody
            className={`divide-y ${isDark ? 'divide-white/10' : 'divide-[#EADBD2]/70'}`}
          >
            {displayedMothers.map((mother) => (
              <tr
                key={mother.motherId}
                className={[
                  'transition-colors',
                  isDark ? 'hover:bg-[#212121]/70' : 'hover:bg-[#FFF4DE]/40',
                ].join(' ')}
              >
                <td className="py-3.5 pr-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[16px] leading-[1.5] text-[var(--text-primary)]">
                      {mother.fullName}
                    </span>
                    <span className="font-mono text-[12px] font-semibold text-[var(--text-muted)]">
                      {mother.motherId}
                    </span>
                  </div>
                  <div className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                    {mother.village}
                    {mother.age !== null ? ` • Age ${mother.age}` : ''}
                  </div>
                </td>
                <td className="py-3.5 px-3 text-[14px] leading-[1.43] text-[var(--text-primary)]">
                  <div>
                    {mother.currentPregnancyWeek !== null
                      ? `Week ${mother.currentPregnancyWeek}`
                      : 'Week unavailable'}
                  </div>
                  <div className="text-[var(--text-muted)]">
                    {mother.currentTrimester
                      ? `${mother.currentTrimester} trimester`
                      : mother.lmpUnknown
                        ? 'LMP unknown'
                        : 'Stage not determined'}
                  </div>
                  {mother.estimatedDueDate && (
                    <div className="text-[12px] text-[var(--text-muted)]">
                      EDD: {formatDisplayDate(mother.estimatedDueDate) ?? mother.estimatedDueDate}
                    </div>
                  )}
                </td>
                <td className="py-3.5 px-3 text-[14px] leading-[1.43] text-[var(--text-primary)]">
                  <div>
                    Last:{' '}
                    {latestVisitByMother.has(mother.motherId)
                      ? formatDisplayDate(latestVisitByMother.get(mother.motherId)) ??
                        latestVisitByMother.get(mother.motherId)
                      : 'None recorded'}
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)]">
                    Next: {mother.nextVisitDateLabel}
                  </div>
                </td>
                <td className="py-3.5 px-3">{renderStatusBadge(mother.status)}</td>
                <td className="py-3.5 pl-3 text-right">
                  <button
                    type="button"
                    onClick={() => navigate(`/asha/mothers/${mother.motherId}`)}
                    className={[
                      'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                        : 'border-[#EADBD2] bg-[#FFF4DE]/70 text-[#49383D] hover:bg-[#FFE8C4]/70',
                    ].join(' ')}
                  >
                    <span>Open Profile</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards (< md) */}
      <div className="md:hidden space-y-3">
        {displayedMothers.map((mother) => (
          <div
            key={mother.motherId}
            className={[
              'rounded-2xl border p-4 space-y-3',
              isDark
                ? 'border-white/10 bg-[#171717]/85'
                : 'border-[#EADBD2] bg-[#FFF4DE]/40',
            ].join(' ')}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-[16px] font-semibold text-[var(--text-primary)]">
                    {mother.fullName}
                  </h4>
                </div>
                <p className="font-mono text-[12px] font-semibold text-[var(--text-muted)]">
                  {mother.motherId}
                </p>
                <p className="mt-1 text-[14px] leading-[1.43] text-[var(--text-muted)] flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {mother.village} •{' '}
                    {mother.currentPregnancyWeek !== null
                      ? `Week ${mother.currentPregnancyWeek}`
                      : 'Week unavailable'}
                  </span>
                </p>
              </div>
              {renderStatusBadge(mother.status)}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[14px] text-[var(--text-muted)]">
                Next: {mother.nextVisitDateLabel}
              </span>
              <button
                type="button"
                onClick={() => navigate(`/asha/mothers/${mother.motherId}`)}
                className={[
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[14px] font-medium leading-[1.43] focus-brand cursor-pointer',
                  isDark
                    ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC]'
                    : 'border-[#EADBD2] bg-white text-[#49383D]',
                ].join(' ')}
              >
                <span>Open Profile</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {displayedMothers.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-[16px] text-[var(--text-muted)]">
          {mothers.length === 0
            ? 'No mothers registered in IndexedDB yet. Click "Add New Mother" to register the first mother.'
            : 'No assigned mothers match your current search or filters.'}
        </div>
      )}

      {!compact && filteredMothers.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <p className="text-[14px] text-[var(--text-muted)]">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredMothers.length)} of{' '}
            {filteredMothers.length} records
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className={[
                'rounded-xl border px-3 py-1.5 text-[14px] font-medium transition-colors focus-brand disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed',
                isDark
                  ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                  : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFF4DE]',
              ].join(' ')}
            >
              Previous
            </button>
            <span className="text-[14px] text-[var(--text-muted)] px-1">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className={[
                'rounded-xl border px-3 py-1.5 text-[14px] font-medium transition-colors focus-brand disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed',
                isDark
                  ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                  : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFF4DE]',
              ].join(' ')}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
