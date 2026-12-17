import type { ComponentType } from 'react';
import {
  Bell,
  CalendarClock,
  FileText,
  FolderLock,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
  User,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import type { AshaNavSection } from '@/types/asha';

interface AshaSidebarProps {
  activeSection: AshaNavSection;
  onSelectSection: (section: AshaNavSection) => void;
  onLogout: () => void;
  isLoggingOut?: boolean;
  unreadCount?: number;
  unreadCommunityCount?: number;
  isSupervisor?: boolean;
  workerId?: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItemConfig {
  id: AshaNavSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
  supervisorOnly?: boolean;
}

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Assistant', icon: Sparkles },
  { id: 'mothers', label: 'My Patients', icon: Users },
  {
    id: 'workers',
    label: 'ASHA Workers Directory',
    icon: UserCog,
    supervisorOnly: true,
  },
  {
    id: 'all-patients',
    label: 'All Patients Directory',
    icon: FolderLock,
    supervisorOnly: true,
  },
  {
    id: 'clinical-governance',
    label: 'Clinical Review',
    icon: ShieldCheck,
    supervisorOnly: true,
  },
  { id: 'community', label: 'ASHA Community', icon: MessageCircle },
  { id: 'visits', label: 'Visits & Follow-ups', icon: CalendarClock },
  { id: 'records', label: 'Health Records', icon: FileText },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'profile', label: 'My Profile', icon: User },
];

export function AshaSidebar({
  activeSection,
  onSelectSection,
  onLogout,
  isLoggingOut = false,
  unreadCount = 0,
  unreadCommunityCount = 0,
  isSupervisor,
  workerId,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: AshaSidebarProps) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const effectiveIsSupervisor =
    isSupervisor ?? (user?.role === 'SUPERVISOR' || user?.role === 'ADMIN');
  const effectiveWorkerId = workerId || user?.identifier || '';
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.supervisorOnly || effectiveIsSupervisor
  );

  function handleNavClick(section: AshaNavSection) {
    onSelectSection(section);
    onCloseMobile();
  }

  function renderSidebarBody(isCollapsedDesktop: boolean) {
    return (
      <div
        className={[
          'flex h-full flex-col justify-between p-4 theme-transition',
          isCollapsedDesktop ? 'items-center px-3' : 'sm:p-5',
          isDark
            ? 'bg-[#171717]'
            : 'bg-gradient-to-b from-[#FFE8C4]/50 via-[#FFF4DE] to-[#FFDDDD]/35',
        ].join(' ')}
      >
        <div className={`space-y-6 ${isCollapsedDesktop ? 'w-full flex flex-col items-center' : 'w-full'}`}>
          {/* Brand + Collapse/Close Control */}
          <div
            className={[
              'flex items-center gap-2',
              isCollapsedDesktop ? 'flex-col justify-center w-full' : 'justify-between px-1',
            ].join(' ')}
          >
            {isCollapsedDesktop ? (
              <Logo size="sm" linkToHome={false} className="[&>div:last-child]:hidden" />
            ) : (
              <Logo size="sm" showTagline linkToHome={false} />
            )}

            {/* Desktop Collapse Button */}
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={isCollapsedDesktop ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isCollapsedDesktop ? 'Expand sidebar' : 'Collapse sidebar'}
              className={[
                'hidden lg:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors focus-brand cursor-pointer',
                isDark
                  ? 'border-white/12 bg-[#212121] text-[#9B9B9B] hover:bg-[#2A2A2A] hover:text-[#ECECEC]'
                  : 'border-[#EADBD2] bg-white/80 text-[#806D70] hover:bg-white hover:text-[#49383D]',
              ].join(' ')}
            >
              {isCollapsedDesktop ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {/* Mobile Close Button */}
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

          {/* Active Supervisor Role Badge in Sidebar */}
          {effectiveIsSupervisor && !isCollapsedDesktop && (
            <div
              className={[
                'rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2 text-[12px]',
                isDark
                  ? 'border-[#FFCED8]/35 bg-[#FFCED8]/12 text-[#ECECEC]'
                  : 'border-[#c45b6b]/40 bg-[#FFCED8]/45 text-[#49383D]',
              ].join(' ')}
            >
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${isDark ? 'text-[#FFCED8]' : 'text-[#7c2937]'}`}
                  aria-hidden="true"
                />
                <span>Supervisor</span>
              </span>
              <span className="font-mono text-[11px] opacity-85">
                {effectiveWorkerId.toLowerCase()}
              </span>
            </div>
          )}

          {/* Navigation Links */}
          <nav aria-label="ASHA worker portal navigation" className="w-full space-y-1">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={isCollapsedDesktop ? item.label : undefined}
                  title={isCollapsedDesktop ? item.label : undefined}
                  className={[
                    'w-full flex items-center rounded-xl text-[14px] leading-[1.43] transition-colors duration-150 focus-brand cursor-pointer',
                    isCollapsedDesktop
                      ? 'justify-center px-2 py-2.5 relative'
                      : 'justify-between gap-3 px-3 py-2.5 text-left',
                    isActive
                      ? isDark
                        ? 'bg-[#2A2A2A] font-medium text-[#ECECEC] ring-1 ring-white/10'
                        : 'bg-[#FFE8C4] font-medium text-[#49383D] shadow-[0_4px_14px_rgba(255,232,196,0.55)] ring-1 ring-[#e8c68f]'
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
                            ? 'text-[#FFE8C4]'
                            : 'bg-white/70 text-[#49383D]'
                          : isDark
                            ? 'text-[#9B9B9B]'
                            : 'bg-white/50 text-[#806D70]',
                      ].join(' ')}
                      aria-hidden="true"
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    {!isCollapsedDesktop && <span className="truncate">{item.label}</span>}
                  </span>

                  {((item.id === 'notifications' && unreadCount > 0) ||
                    (item.id === 'community' && unreadCommunityCount > 0)) && (
                    <span
                      className={[
                        'inline-flex items-center justify-center rounded-full font-medium',
                        isCollapsedDesktop
                          ? 'absolute top-1.5 right-1.5 h-2.5 w-2.5'
                          : 'h-5 min-w-[20px] px-1.5 text-[12px]',
                        isDark
                          ? isCollapsedDesktop
                            ? 'bg-[#FFE8C4]'
                            : 'bg-[#FFE8C4]/20 text-[#FFE8C4]'
                          : isCollapsedDesktop
                            ? 'bg-[#49383D]'
                            : 'bg-[#49383D] text-[#FFF4DE]',
                      ].join(' ')}
                    >
                      {!isCollapsedDesktop
                        ? item.id === 'community'
                          ? unreadCommunityCount
                          : unreadCount
                        : null}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Logout Action */}
        <div
          className={`w-full pt-4 border-t ${
            isDark ? 'border-white/10' : 'border-[#EADBD2]/80'
          }`}
        >
          <button
            type="button"
            onClick={onLogout}
            disabled={isLoggingOut}
            aria-label={isCollapsedDesktop ? 'Logout' : undefined}
            title={isCollapsedDesktop ? 'Logout' : undefined}
            className={[
              'w-full flex items-center rounded-xl border text-[14px] font-normal leading-[1.43] transition-colors focus-brand cursor-pointer disabled:opacity-60',
              isCollapsedDesktop ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5 text-left',
              isDark
                ? 'border-white/10 bg-[#212121] text-[#ECECEC] hover:bg-[#2A2A2A]'
                : 'border-[#EADBD2] bg-white/75 text-[#49383D] hover:bg-[#FFE8C4]/55 hover:border-[#e8c68f]',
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
            {!isCollapsedDesktop && (
              <span>{isLoggingOut ? 'Logging out...' : 'Logout'}</span>
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={[
          'hidden lg:block shrink-0 border-r transition-[width] duration-200 ease-out',
          collapsed ? 'lg:w-[78px]' : 'lg:w-[272px]',
          isDark ? 'border-white/10 bg-[#171717]' : 'border-[#EADBD2] bg-[#FFF4DE]',
        ].join(' ')}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">
          {renderSidebarBody(collapsed)}
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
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
            {renderSidebarBody(false)}
          </div>
        </div>
      )}
    </>
  );
}
