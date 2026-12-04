import { Globe } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import type { SupportedLanguage } from '@/types/auth';

const OPTIONS: Array<{ code: SupportedLanguage; label: string; nativeName: string }> = [
  { code: 'en', label: 'EN', nativeName: 'English' },
  { code: 'hi', label: 'हिंदी', nativeName: 'Hindi' },
];

export function LanguageSwitcher() {
  const { language, setLanguage } = useAuth();

  return (
    <div
      className="inline-flex items-center gap-1 rounded-full border border-white/80 ring-1 ring-[#EADBD2]/75 bg-[#FFF4DE]/75 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_2px_10px_rgba(73,56,61,0.05)] backdrop-blur-md"
      role="group"
      aria-label="Language selection"
    >
      <span className="pl-2 pr-1 text-[#806D70]" aria-hidden="true">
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
              'rounded-full px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-brand cursor-pointer',
              isActive
                ? 'bg-[#FFCED8] text-[#49383D]'
                : 'text-[#806D70] hover:text-[#49383D]',
            ].join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
