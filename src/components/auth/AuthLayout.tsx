import type { ReactNode } from 'react';
import { Heart, ShieldCheck, WifiOff } from 'lucide-react';
import darkModeImg from '@/assets/images/dark_mode.jpeg';
import motherBgImg from '@/assets/images/Mother_bg.png';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { COPY_BY_LANGUAGE } from '@/utils/i18n';

interface AuthLayoutProps {
  children: ReactNode;
}

export function AuthLayout({ children }: AuthLayoutProps) {
  const { language } = useAuth();
  const { isDark } = useTheme();
  const copy = COPY_BY_LANGUAGE[language];

  return (
    <div className="min-h-screen w-full bg-[var(--bg-auth-canvas)] text-[var(--text-primary)] flex flex-col lg:flex-row theme-transition">
      {/* LEFT SECTION — SIDEBAR BRAND EXPERIENCE */}
      <aside
        aria-label="Maa platform introduction"
        className={[
          'hidden lg:flex lg:w-[36%] xl:w-[32%] shrink-0 flex-col justify-between border-r p-8 xl:p-11 theme-transition',
          isDark
            ? 'bg-[#171717] border-white/10'
            : 'bg-gradient-to-b from-[#FFDDDD]/75 via-[#FFF4DE] to-[#FFE8C4]/50 border-[#EADBD2]',
        ].join(' ')}
      >
        {/* Top Persistent Brand Identity */}
        <div>
          <Logo size="md" showTagline />
        </div>

        {/* Center Editorial Story */}
        <div className="my-auto py-8 max-w-md space-y-6">
          <div
            className={[
              'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[14px] font-medium leading-[1.43] theme-transition',
              isDark
                ? 'border-white/10 bg-[#212121] text-[#9B9B9B]'
                : 'border-[#EADBD2] bg-white/75 text-[#806D70] shadow-[0_1px_4px_rgba(73,56,61,0.04)]',
            ].join(' ')}
          >
            <WifiOff className="h-3.5 w-3.5 text-[var(--text-primary)]" aria-hidden="true" />
            <span>{copy.offlineReadyNote}</span>
          </div>

          <div className="space-y-4">
            <h1
              className={[
                'font-display-heading text-3xl xl:text-[36px] leading-[1.2] text-[var(--text-primary)]',
                isDark ? 'font-semibold tracking-tight' : 'font-bold tracking-tight',
              ].join(' ')}
            >
              {copy.brandName}
              <span className="font-theme-heading block mt-1.5 text-[19px] font-normal leading-[1.4] text-[var(--text-muted)]">
                {copy.tagline}
              </span>
            </h1>

            <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-primary)]/85">
              {copy.brandIntro}
            </p>
          </div>

          {/* Care Values List */}
          <ul
            className={[
              'bullet-list pt-4 border-t text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]',
              isDark ? 'border-white/10' : 'border-[#EADBD2]/80',
            ].join(' ')}
          >
            <li className="flex items-center gap-3">
              <span
                className={[
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                  isDark ? 'bg-[#FFCED8]/15 text-[#FFCED8]' : 'bg-[#FFCED8]/60 text-[#49383D]',
                ].join(' ')}
              >
                <Heart className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>Continuous, reassuring maternal health tracking</span>
            </li>
            <li className="flex items-center gap-3">
              <span
                className={[
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                  isDark ? 'bg-[#FFE8C4]/15 text-[#FFE8C4]' : 'bg-[#FFE8C4]/80 text-[#49383D]',
                ].join(' ')}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>Trusted connection between mothers and ASHA workers</span>
            </li>
          </ul>
        </div>

        {/* Bottom Footnote */}
        <div
          className={[
            'text-[14px] leading-[1.43] text-[var(--text-muted)] flex items-center justify-between gap-4 border-t pt-5',
            isDark ? 'border-white/10' : 'border-[#EADBD2]/60',
          ].join(' ')}
        >
          <span>Offline-First Maternal Care</span>
          <span className="font-medium text-[var(--text-primary)]/80">Maa Platform</span>
        </div>
      </aside>

      {/* MOBILE & TABLET COMPACT BRAND HEADER (< 1024px) */}
      <header
        className={[
          'lg:hidden relative overflow-hidden border-b theme-transition',
          isDark
            ? 'bg-[#171717] border-white/10'
            : 'bg-gradient-to-r from-[#FFDDDD]/70 via-[#FFF4DE] to-[#FFE8C4]/45 border-[#EADBD2]',
        ].join(' ')}
      >
        <div className="relative z-10 flex items-center justify-between gap-2 px-4 sm:px-6 pt-4 pb-3">
          <Logo size="sm" />
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <LanguageSwitcher />
          </div>
        </div>

        <div className="relative px-4 sm:px-6 pb-5 pt-2 flex items-end justify-between gap-4">
          <div className="relative z-10 max-w-[65%] sm:max-w-[64%] space-y-2">
            <p className="text-[16px] font-medium leading-[1.5] text-[var(--text-primary)]">
              {copy.tagline}
            </p>
            <p className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
              {copy.brandIntro}
            </p>
          </div>

          {isDark ? (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none shrink-0 w-28 sm:w-36 -mb-5 relative flex justify-end rounded-tl-3xl overflow-hidden"
            >
              <img
                src={darkModeImg}
                alt=""
                className="dark-portrait-vignette h-32 sm:h-40 w-auto object-contain object-right-bottom brightness-[0.95] contrast-[1.05]"
              />
              <div className="pointer-events-none absolute inset-0 rounded-tl-3xl shadow-[inset_10px_10px_22px_10px_#171717]" />
            </div>
          ) : (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none shrink-0 w-28 sm:w-36 -mb-5 flex justify-end rounded-tl-3xl overflow-hidden"
            >
              <img
                src={motherBgImg}
                alt=""
                className="h-32 sm:h-40 w-auto object-contain object-right-bottom mix-blend-multiply opacity-90"
              />
            </div>
          )}
        </div>
      </header>

      {/* RIGHT SECTION — MAIN CANVAS + MOTHER_BG.PNG ON RIGHT */}
      <main className="relative flex-1 bg-[var(--bg-auth-canvas)] flex flex-col overflow-hidden theme-transition">
        {/* Desktop Top Utility Bar */}
        <div className="hidden lg:flex relative z-20 items-center justify-end gap-2.5 px-8 xl:px-12 pt-6">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>

        {/* Right-Side Editorial Portrait */}
        {isDark ? (
          <div
            aria-hidden="true"
            className="hidden lg:flex pointer-events-none select-none absolute inset-y-0 right-0 z-0 items-end justify-end overflow-hidden"
          >
            <div className="relative w-[340px] xl:w-[395px] 2xl:w-[460px] max-h-[86vh] flex items-end justify-end rounded-tl-[44px] overflow-hidden opacity-20 xl:opacity-100 transition-opacity duration-300">
              <img
                src={darkModeImg}
                alt=""
                className="dark-portrait-vignette w-full h-auto max-h-[86vh] object-contain object-right-bottom brightness-[0.95] contrast-[1.06]"
              />
              {/* Blurred edge & corner transition into #212121 background */}
              <div className="pointer-events-none absolute inset-0 rounded-tl-[44px] shadow-[inset_0_0_52px_24px_#212121]" />
              <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-[#212121] to-transparent blur-[2px]" />
              <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#212121] to-transparent blur-[2px]" />
              <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-[#212121] to-transparent blur-[2px]" />
            </div>
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="hidden lg:flex pointer-events-none select-none absolute inset-y-0 right-0 z-0 items-end justify-end overflow-hidden"
          >
            <div className="relative w-[340px] xl:w-[395px] 2xl:w-[460px] max-h-[86vh] flex items-end justify-end rounded-tl-[44px] overflow-hidden">
              <img
                src={motherBgImg}
                alt=""
                className="w-full h-auto max-h-[86vh] object-contain object-right-bottom opacity-20 xl:opacity-100 transition-opacity duration-300"
              />
              <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-white to-transparent" />
            </div>
          </div>
        )}

        {/* Main Interactive Content Container */}
        <div className="relative z-10 flex-1 flex items-center justify-center xl:justify-start px-4 py-7 sm:px-8 lg:px-10 xl:pl-11 xl:pr-6 lg:pb-10">
          <div className="w-full max-w-[460px] animate-gentle-in">{children}</div>
        </div>
      </main>
    </div>
  );
}
