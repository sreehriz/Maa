import {
  Archive,
  ArrowLeft,
  BadgeCheck,
  ClipboardPlus,
  Edit3,
  FileText,
  UserCheck,
} from 'lucide-react';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useTheme } from '@/hooks/useTheme';
import type { RegisteredMotherProfile } from '@/types/mother';

interface MotherProfileHeaderProps {
  mother: RegisteredMotherProfile;
  isEditing: boolean;
  isArchiving?: boolean;
  onToggleEdit: () => void;
  onRecordVisit: () => void;
  onArchiveMother: () => void;
  onBackToMothers: () => void;
  onViewHealthRecords: () => void;
}

export function MotherProfileHeader({
  mother,
  isEditing,
  isArchiving = false,
  onToggleEdit,
  onRecordVisit,
  onArchiveMother,
  onBackToMothers,
  onViewHealthRecords,
}: MotherProfileHeaderProps) {
  const { isDark } = useTheme();

  function getStatusLabel(status: RegisteredMotherProfile['status']) {
    if (status === 'flagged') return 'Flagged for Follow-up';
    if (status === 'follow-up') return 'Follow-up Due';
    return 'Active Profile';
  }

  return (
    <section
      aria-labelledby="mother-profile-title"
      className={[
        'rounded-3xl border p-6 sm:p-8 space-y-6 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_12px_34px_rgba(0,0,0,0.3)]'
          : 'border-[#EADBD2] bg-gradient-to-br from-[#FFDDDD]/45 via-white to-[#FFF4DE]/70 shadow-[0_10px_30px_rgba(73,56,61,0.06)]',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToMothers}
          className={[
            'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[14px] font-medium leading-[1.43] transition-colors focus-brand cursor-pointer',
            isDark
              ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
              : 'border-[#EADBD2] bg-white/85 text-[#49383D] hover:bg-[#FFF4DE]',
          ].join(' ')}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Return to My Mothers</span>
        </button>

        <span
          className={[
            'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[14px] font-medium leading-[1.43]',
            mother.status === 'flagged'
              ? isDark
                ? 'bg-[#FFCED8]/20 text-[#FFCED8] border border-[#FFCED8]/40'
                : 'bg-[#FFCED8] text-[#7c2937]'
              : isDark
                ? 'bg-[#FFE8C4]/15 text-[#FFE8C4] border border-[#FFE8C4]/35'
                : 'bg-[#FFE8C4] text-[#49383D]',
          ].join(' ')}
        >
          <span>{getStatusLabel(mother.status)}</span>
        </span>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[13px] font-semibold',
                isDark
                  ? 'border-white/15 bg-[#171717] text-[#ECECEC]'
                  : 'border-[#EADBD2] bg-white text-[#49383D]',
              ].join(' ')}
            >
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{mother.motherId}</span>
            </span>
          </div>

          <h1
            id="mother-profile-title"
            className={[
              'font-display-heading text-2xl sm:text-3xl text-[var(--text-primary)]',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            {mother.fullName}
          </h1>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-[var(--text-muted)]">
            <span>
              Age:{' '}
              <strong className="font-medium text-[var(--text-primary)]">
                {mother.age !== null ? `${mother.age} years` : 'Not available'}
              </strong>
            </span>
            <span>•</span>
            <span>
              Pregnancy Week:{' '}
              <strong className="font-medium text-[var(--text-primary)]">
                {mother.currentPregnancyWeek !== null
                  ? `Week ${mother.currentPregnancyWeek} (Estimated)`
                  : 'Not available'}
              </strong>
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1.5">
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                ASHA: <strong className="font-medium text-[var(--text-primary)]">{mother.assignedAshaName}</strong>
              </span>
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <LoadingButton
            variant="mother"
            onClick={onRecordVisit}
            icon={<ClipboardPlus className="h-4 w-4" aria-hidden="true" />}
          >
            Record Antenatal Visit
          </LoadingButton>
          <LoadingButton
            variant="asha"
            onClick={onToggleEdit}
            icon={<Edit3 className="h-4 w-4" aria-hidden="true" />}
          >
            {isEditing ? 'Cancel Edit' : 'Edit Profile'}
          </LoadingButton>
          <LoadingButton
            variant="outline"
            onClick={onViewHealthRecords}
            icon={<FileText className="h-4 w-4" aria-hidden="true" />}
          >
            View Health Records
          </LoadingButton>
          <LoadingButton
            variant="outline"
            isLoading={isArchiving}
            loadingText="Archiving..."
            onClick={onArchiveMother}
            icon={<Archive className="h-4 w-4" aria-hidden="true" />}
          >
            Archive
          </LoadingButton>
        </div>
      </div>
    </section>
  );
}
