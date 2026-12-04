import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';

interface ThemeToggleProps {
  compact?: boolean;
}

export function ThemeToggle({ compact = false }: ThemeToggleProps) {
  const { theme, isDark, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={[
        'inline-flex items-center gap-2 rounded-full border transition-all duration-200 focus-brand cursor-pointer backdrop-blur-md',
        compact ? 'h-10 w-10 justify-center p-0' : 'px-3.5 py-1.5',
        theme === 'dark'
          ? 'border-white/12 bg-[#171717]/90 text-[#ECECEC] hover:bg-[#2A2A2A] shadow-[0_2px_10px_rgba(0,0,0,0.28)]'
          : 'border-white/80 ring-1 ring-[#EADBD2]/75 bg-[#FFF4DE]/85 text-[#49383D] hover:bg-[#FFDDDD]/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_2px_10px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      <span className="relative flex h-4 w-4 items-center justify-center" aria-hidden="true">
        {isDark ? (
          <Moon className="h-4 w-4 text-[#FFCED8]" />
        ) : (
          <Sun className="h-4 w-4 text-[#49383D]" />
        )}
      </span>
      {!compact && (
        <span className="text-[14px] font-medium leading-[1.43]">
          {isDark ? 'Dark' : 'Light'}
        </span>
      )}
    </button>
  );
}
