import type { ReactNode } from 'react';
import { Heart, ShieldCheck, WifiOff } from 'lucide-react';
import motherBgImg from '@/assets/images/Mother_bg.png';
import { Logo } from '@/components/common/Logo';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { useAuth } from '@/hooks/useAuth';
import { COPY_BY_LANGUAGE } from '@/utils/i18n';

interface AuthLayoutProps {
  children: ReactNode;
}

export function AuthLayout({ children }: AuthLayoutProps) {
  const { language } = useAuth();
  const copy = COPY_BY_LANGUAGE[language];

  return (
    <div className="min-h-screen w-full bg-[#FFF4DE] text-[#49383D] flex flex-col lg:flex-row">
      {/* LEFT SECTION — BRAND EXPERIENCE (Desktop & Large Laptop) */}
      <aside
        aria-label="Maa platform introduction"
        className="hidden lg:flex lg:w-[36%] xl:w-[32%] shrink-0 flex-col justify-between bg-gradient-to-b from-[#FFDDDD]/75 via-[#FFF4DE] to-[#FFE8C4]/50 border-r border-[#EADBD2] p-8 xl:p-11"
      >
        {/* Top Persistent Brand Identity */}
        <div>
          <Logo size="md" showTagline />
        </div>

        {/* Center Editorial Story */}
        <div className="my-auto py-8 max-w-md space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#EADBD2] bg-white/75 px-3.5 py-1.5 text-xs font-medium text-[#806D70] shadow-[0_1px_4px_rgba(73,56,61,0.04)]">
            <WifiOff className="h-3.5 w-3.5 text-[#49383D]" aria-hidden="true" />
            <span>{copy.offlineReadyNote}</span>
          </div>

          <div className="space-y-4">
            <h1 className="font-serif text-3xl xl:text-[38px] font-bold leading-[1.2] tracking-tight text-[#49383D]">
              {copy.brandName}
              <span className="block mt-1.5 text-xl xl:text-2xl font-normal italic text-[#806D70]">
                {copy.tagline}
              </span>
            </h1>

            <p className="text-[15px] xl:text-base leading-relaxed text-[#49383D]/85">
              {copy.brandIntro}
            </p>
          </div>

          {/* Understated Maternal Care Values */}
          <div className="pt-4 border-t border-[#EADBD2]/80 space-y-3 text-sm text-[#806D70]">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFCED8]/60 text-[#49383D]">
                <Heart className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>Continuous, reassuring maternal health tracking</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFE8C4]/80 text-[#49383D]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>Trusted connection between mothers and ASHA workers</span>
            </div>
          </div>
        </div>

        {/* Bottom Footnote */}
        <div className="text-xs text-[#806D70] flex items-center justify-between gap-4 border-t border-[#EADBD2]/60 pt-5">
          <span>Offline-First Maternal Care</span>
          <span className="font-medium text-[#49383D]/70">Phase 1 Foundation</span>
        </div>
      </aside>

      {/* MOBILE & TABLET COMPACT BRAND HERO (< 1024px) */}
      <header className="lg:hidden relative overflow-hidden border-b border-[#EADBD2] bg-gradient-to-r from-[#FFDDDD]/70 via-[#FFF4DE] to-[#FFE8C4]/45">
        <div className="relative z-10 flex items-center justify-between px-4 sm:px-6 pt-4 pb-3">
          <Logo size="sm" />
          <LanguageSwitcher />
        </div>

        <div className="relative px-4 sm:px-6 pb-5 pt-2 flex items-end justify-between gap-3">
          <div className="relative z-10 max-w-[65%] sm:max-w-[62%] space-y-1.5">
            <p className="font-serif italic text-sm sm:text-base font-normal text-[#49383D]">
              {copy.tagline}
            </p>
            <p className="text-xs sm:text-[13px] leading-relaxed text-[#806D70]">
              {copy.brandIntro}
            </p>
          </div>

          {/* Mother_bg.png anchored cleanly on the right side matching Warm Cream background */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none shrink-0 w-28 sm:w-36 -mb-5 flex justify-end"
          >
            <img
              src={motherBgImg}
              alt=""
              className="h-32 sm:h-40 w-auto object-contain object-right-bottom mix-blend-multiply opacity-90"
            />
          </div>
        </div>
      </header>

      {/* RIGHT SECTION — WHITE BACKGROUND WITH WARM CREAM OPTIONS + MOTHER_BG.PNG */}
      <main className="relative flex-1 bg-white flex flex-col overflow-hidden">
        {/* Desktop Top Utility Bar */}
        <div className="hidden lg:flex relative z-20 items-center justify-end px-8 xl:px-12 pt-6">
          <LanguageSwitcher />
        </div>

        {/* Right-Side Editorial Portrait Background (Seamless on #FFFFFF) */}
        <div
          aria-hidden="true"
          className="hidden lg:flex pointer-events-none select-none absolute inset-y-0 right-0 z-0 items-end justify-end overflow-hidden"
        >
          <div className="relative w-[340px] xl:w-[395px] 2xl:w-[460px] max-h-[86vh] flex items-end justify-end">
            <img
              src={motherBgImg}
              alt=""
              className="w-full h-auto max-h-[86vh] object-contain object-right-bottom opacity-20 xl:opacity-100 transition-opacity duration-300"
            />
            <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-white to-transparent" />
          </div>
        </div>

        {/* Main Interactive Content Container */}
        <div className="relative z-10 flex-1 flex items-center justify-center xl:justify-start px-4 py-7 sm:px-8 lg:px-10 xl:pl-11 xl:pr-6 lg:pb-10">
          <div className="w-full max-w-[445px] animate-gentle-in">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
