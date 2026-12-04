import { BadgeCheck, Bell, Building2, Menu, ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import type { AshaNavSection } from '@/types/asha';

interface AshaHeaderProps {
  firstName: string;
  initials: string;
  workerId: string;
  healthCentre: string;
  unreadCount: number;
  isSupervisor?: boolean;
  onOpenMobileMenu: () => void;
  onSelectSection: (section: AshaNavSection) => void;
}

export function AshaHeader({
  firstName,
  initials,
  workerId,
  healthCentre,
  unreadCount,
  isSupervisor,
  onOpenMobileMenu,
  onSelectSection,
}: AshaHeaderProps) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const effectiveIsSupervisor =
    isSupervisor ?? (user?.role === 'SUPERVISOR' || user?.role === 'ADMIN');

  return (
    <header
      className={[
        'sticky top-0 z-30 border-b backdrop-blur-md theme-transition',
        isDark
          ? 'border-white/10 bg-[#212121]/92'
          : 'border-[#EADBD2] bg-[#FFF4DE]/90',
      ].join(' ')}
    >
      {/* Compact Mobile Brand Bar (< lg) */}
      <div
        className={[
          'flex lg:hidden items-center justify-between px-4 py-3 border-b theme-transition',
          isDark
            ? 'border-white/10 bg-[#171717]'
            : 'border-[#EADBD2]/70 bg-white/60',
        ].join(' ')}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className={[
              'flex h-10 w-10 items-center justify-center rounded-xl border focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#212121] text-[#ECECEC] hover:bg-[#2A2A2A]'
                : 'border-[#EADBD2] bg-[#FFF4DE] text-[#49383D] hover:bg-[#FFE8C4]/50',
            ].join(' ')}
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Logo size="sm" linkToHome={false} />
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle compact />

          <button
            type="button"
            onClick={() => onSelectSection('notifications')}
            aria-label={`Notifications (${unreadCount} unread)`}
            className={[
              'relative flex h-10 w-10 items-center justify-center rounded-xl border focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#212121] text-[#ECECEC] hover:bg-[#2A2A2A]'
                : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFE8C4]/45',
            ].join(' ')}
          >
            <Bell className="h-4.5 w-4.5" aria-hidden="true" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className={[
                  'absolute top-2 right-2 h-2.5 w-2.5 rounded-full ring-2',
                  isDark ? 'bg-[#FFE8C4] ring-[#212121]' : 'bg-[#49383D] ring-white',
                ].join(' ')}
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('profile')}
            aria-label={`Open profile for ${firstName}`}
            className={[
              'flex h-10 w-10 items-center justify-center rounded-full border text-[14px] font-medium focus-brand cursor-pointer',
              isDark
                ? 'bg-[#FFE8C4]/20 border-[#FFE8C4]/45 text-[#ECECEC]'
                : 'bg-[#FFE8C4] border-white ring-1 ring-[#EADBD2] text-[#49383D]',
            ].join(' ')}
          >
            {initials}
          </button>
        </div>
      </div>

      {/* Main Workspace Header */}
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-4 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div>
            <h1
              className={[
                'font-display-heading text-xl sm:text-2xl lg:text-[26px] text-[var(--text-primary)] leading-snug',
                isDark ? 'font-semibold' : 'font-bold',
              ].join(' ')}
            >
              Good morning, {firstName}!
            </h1>
            <p className="mt-0.5 text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
              Here&apos;s your maternal health overview for today.
            </p>
          </div>

          {/* Role + Worker ID + Health Centre Badges */}
          <div className="flex flex-wrap items-center gap-2 text-[14px] leading-[1.43]">
            {effectiveIsSupervisor && (
              <span
                className={[
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold',
                  isDark
                    ? 'border-[#FFCED8]/45 bg-[#FFCED8]/18 text-[#FFCED8]'
                    : 'border-[#c45b6b]/45 bg-[#FFCED8]/60 text-[#7c2937]',
                ].join(' ')}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Supervisor</span>
              </span>
            )}

            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium',
                isDark
                  ? 'border-[#FFE8C4]/35 bg-[#FFE8C4]/15 text-[#FFE8C4]'
                  : 'border-[#e8c68f] bg-[#FFE8C4]/75 text-[#49383D]',
              ].join(' ')}
            >
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {effectiveIsSupervisor ? 'Supervisor ID' : 'ASHA Worker ID'}:{' '}
                {effectiveIsSupervisor ? workerId.toLowerCase() : workerId}
              </span>
            </span>

            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-normal',
                isDark
                  ? 'border-white/12 bg-[#171717] text-[#9B9B9B]'
                  : 'border-[#EADBD2] bg-white/80 text-[#806D70]',
              ].join(' ')}
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{healthCentre}</span>
            </span>
          </div>
        </div>

        {/* Desktop Right Utility Controls */}
        <div className="hidden lg:flex items-center gap-3 shrink-0">
          <ThemeToggle />

          <button
            type="button"
            onClick={() => onSelectSection('notifications')}
            aria-label={`Notifications (${unreadCount} unread)`}
            className={[
              'relative flex h-11 w-11 items-center justify-center rounded-2xl border transition-colors focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                : 'border-[#EADBD2] bg-white/85 text-[#49383D] shadow-[0_2px_10px_rgba(73,56,61,0.04)] hover:bg-[#FFE8C4]/50',
            ].join(' ')}
          >
            <Bell className="h-5 w-5" aria-hidden="true" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className={[
                  'absolute top-2.5 right-2.5 h-2.5 w-2.5 rounded-full ring-2',
                  isDark ? 'bg-[#FFE8C4] ring-[#2A2A2A]' : 'bg-[#49383D] ring-white',
                ].join(' ')}
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('profile')}
            className={[
              'flex items-center gap-2.5 rounded-2xl border pl-2 pr-4 py-1.5 transition-colors focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#2A2A2A] hover:bg-[#323232]'
                : 'border-[#EADBD2] bg-white/85 shadow-[0_2px_10px_rgba(73,56,61,0.04)] hover:bg-[#FFE8C4]/45',
            ].join(' ')}
          >
            <span
              className={[
                'flex h-8 w-8 items-center justify-center rounded-full text-[14px] font-medium',
                isDark
                  ? 'bg-[#FFE8C4]/20 border border-[#FFE8C4]/40 text-[#ECECEC]'
                  : 'bg-[#FFE8C4] text-[#49383D]',
              ].join(' ')}
            >
              {initials}
            </span>
            <span className="text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]">
              {firstName}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
