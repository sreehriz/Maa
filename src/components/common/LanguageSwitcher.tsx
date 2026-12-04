import { Globe } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import type { SupportedLanguage } from '@/types/auth';

const OPTIONS: Array<{ code: SupportedLanguage; label: string; nativeName: string }> = [
  { code: 'en', label: 'EN', nativeName: 'English' },
  { code: 'hi', label: 'हिंदी', nativeName: 'Hindi' },
];

export function LanguageSwitcher() {
  const { language, setLanguage } = useAuth();
  const { isDark } = useTheme();

  return (
    <div
      className={[
        'inline-flex items-center gap-1 rounded-full border p-1 backdrop-blur-md theme-transition',
        isDark
          ? 'border-white/12 bg-[#171717]/90 shadow-[0_2px_10px_rgba(0,0,0,0.28)]'
          : 'border-white/80 ring-1 ring-[#EADBD2]/75 bg-[#FFF4DE]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_2px_10px_rgba(73,56,61,0.05)]',
      ].join(' ')}
      role="group"
      aria-label="Language selection"
    >
      <span className="pl-2 pr-1 text-[var(--text-muted)]" aria-hidden="true">
        <Globe className="h-3.5 w-3.5" />
      </span>
      {OPTIONS.map((option) => {
        const isActive = language === option.code;
        return (
          <button
            key={option.code}
            type="button"
            onClick={() => setLanguage(option.code)}
            aria-pressed={isActive}
            aria-label={`Switch language to ${option.nativeName}`}
            className={[
              'rounded-full px-3 py-1 text-[14px] leading-[1.43] transition-colors duration-150 focus-brand cursor-pointer',
              isActive
                ? isDark
                  ? 'bg-[#2F2F2F] text-[#ECECEC] font-medium'
                  : 'bg-[#FFCED8] text-[#49383D] font-medium'
                : 'text-[var(--text-muted)] font-normal hover:text-[var(--text-primary)]',
            ].join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
