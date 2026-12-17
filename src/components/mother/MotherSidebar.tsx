import type { ComponentType } from 'react';
import {
  Bell,
  Calendar,
  FileText,
  Heart,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { useTheme } from '@/hooks/useTheme';
import type { MotherNavSection } from '@/types/mother';

interface MotherSidebarProps {
  activeSection: MotherNavSection;
  onSelectSection: (section: MotherNavSection) => void;
  onLogout: () => void;
  isLoggingOut?: boolean;
  unreadCount?: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItemConfig {
  id: MotherNavSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Assistant', icon: Sparkles },
  { id: 'pregnancy', label: 'My Pregnancy', icon: Heart },
  { id: 'records', label: 'Health Records', icon: FileText },
  { id: 'appointments', label: 'Appointments', icon: Calendar },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'asha', label: 'My ASHA Worker', icon: HeartHandshake },
  { id: 'profile', label: 'Profile', icon: User },
];

export function MotherSidebar({
  activeSection,
  onSelectSection,
  onLogout,
  isLoggingOut = false,
  unreadCount = 0,
  mobileOpen,
  onCloseMobile,
}: MotherSidebarProps) {
  const { isDark } = useTheme();

  function handleNavClick(section: MotherNavSection) {
    onSelectSection(section);
    onCloseMobile();
  }

  const sidebarContent = (
    <div
      className={[
        'flex h-full flex-col justify-between p-4 sm:p-5 theme-transition',
        isDark
          ? 'bg-[#171717]'
          : 'bg-gradient-to-b from-[#FFDDDD]/55 via-[#FFF4DE] to-[#FFE8C4]/35',
      ].join(' ')}
    >
      <div className="space-y-7">
        {/* Brand Header */}
        <div className="flex items-center justify-between px-1">
          <Logo size="sm" showTagline linkToHome={false} />
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className={[
              'lg:hidden flex h-10 w-10 items-center justify-center rounded-xl border focus-brand cursor-pointer',
              isDark
                ? 'border-white/12 bg-[#212121] text-[#ECECEC] hover:bg-[#2A2A2A]'
                : 'border-[#EADBD2] bg-white/80 text-[#49383D] hover:bg-white',
            ].join(' ')}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Mother portal navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={[
                  'w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] leading-[1.43] transition-colors duration-150 focus-brand cursor-pointer',
                  isActive
                    ? isDark
                      ? 'bg-[#2A2A2A] font-medium text-[#ECECEC] ring-1 ring-white/10'
                      : 'bg-[#FFCED8] font-medium text-[#49383D] shadow-[0_4px_14px_rgba(255,206,216,0.45)] ring-1 ring-[#f2b5c2]/80'
                    : isDark
                      ? 'font-normal text-[#9B9B9B] hover:bg-[#212121] hover:text-[#ECECEC]'
                      : 'font-normal text-[#49383D]/80 hover:bg-white/75 hover:text-[#49383D]',
                ].join(' ')}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className={[
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors',
                      isActive
                        ? isDark
                          ? 'text-[#FFCED8]'
                          : 'bg-white/65 text-[#49383D]'
                        : isDark
                          ? 'text-[#9B9B9B]'
                          : 'bg-white/50 text-[#806D70]',
                    ].join(' ')}
                    aria-hidden="true"
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>

                {item.id === 'notifications' && unreadCount > 0 && (
                  <span
                    className={[
                      'inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[12px] font-medium',
                      isDark
                        ? 'bg-[#FFCED8]/20 text-[#FFCED8]'
                        : 'bg-[#49383D] text-[#FFF4DE]',
                    ].join(' ')}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Logout Action */}
      <div
        className={`pt-4 border-t ${isDark ? 'border-white/10' : 'border-[#EADBD2]/80'}`}
      >
        <button
          type="button"
          onClick={onLogout}
          disabled={isLoggingOut}
          className={[
            'w-full flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-[14px] font-normal leading-[1.43] transition-colors focus-brand cursor-pointer disabled:opacity-60',
            isDark
              ? 'border-white/10 bg-[#212121] text-[#ECECEC] hover:bg-[#2A2A2A]'
              : 'border-[#EADBD2] bg-white/75 text-[#49383D] hover:bg-[#FFDDDD]/55 hover:border-[#FFCED8]',
          ].join(' ')}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              isDark ? 'text-[#9B9B9B]' : 'bg-[#FFF4DE] text-[#49383D]'
            }`}
            aria-hidden="true"
          >
            <LogOut className="h-4 w-4" />
          </span>
          <span>{isLoggingOut ? 'Logging out...' : 'Logout'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={[
          'hidden lg:block lg:w-[272px] shrink-0 border-r theme-transition',
          isDark ? 'border-white/10 bg-[#171717]' : 'border-[#EADBD2] bg-[#FFF4DE]',
        ].join(' ')}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className={`fixed inset-0 backdrop-blur-xs ${
              isDark ? 'bg-black/65' : 'bg-[#49383D]/30'
            }`}
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div
            className={[
              'fixed inset-y-0 left-0 w-[285px] max-w-[85vw] border-r shadow-2xl',
              isDark ? 'border-white/10 bg-[#171717]' : 'border-[#EADBD2] bg-[#FFF4DE]',
            ].join(' ')}
          >
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
