import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';

type ButtonVariant = 'mother' | 'asha' | 'primary' | 'outline';

interface LoadingButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean;
  loadingText?: string;
  variant?: ButtonVariant;
  fullWidth?: boolean;
  icon?: ReactNode;
}

const DARK_VARIANT_STYLES: Record<ButtonVariant, string> = {
  mother:
    'bg-[#FFCED8]/18 backdrop-blur-md text-[#ECECEC] border border-[#FFCED8]/45 hover:bg-[#FFCED8]/28 hover:border-[#FFCED8]/70 hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_8px_22px_rgba(255,206,216,0.28)] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_4px_14px_rgba(0,0,0,0.28)]',
  asha:
    'bg-[#FFE8C4]/18 backdrop-blur-md text-[#ECECEC] border border-[#FFE8C4]/45 hover:bg-[#FFE8C4]/28 hover:border-[#FFE8C4]/70 hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_8px_22px_rgba(255,232,196,0.28)] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_4px_14px_rgba(0,0,0,0.28)]',
  primary:
    'bg-[#ECECEC] text-[#171717] border border-[#ECECEC] hover:bg-white active:bg-[#d9d9d9] shadow-[0_4px_14px_rgba(0,0,0,0.25)]',
  outline:
    'bg-[#2A2A2A] text-[#ECECEC] border border-white/12 hover:bg-[#323232] hover:border-white/20',
};

const LIGHT_VARIANT_STYLES: Record<ButtonVariant, string> = {
  mother:
    'bg-[#FFCED8]/65 backdrop-blur-md text-[#49383D] border border-white/80 ring-1 ring-[#f0b4c1]/80 hover:bg-[#FFCED8]/90 hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.95),0_8px_22px_rgba(255,206,216,0.75)] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_4px_14px_rgba(255,206,216,0.4)]',
  asha:
    'bg-[#FFE8C4]/70 backdrop-blur-md text-[#49383D] border border-white/80 ring-1 ring-[#e9cca0]/85 hover:bg-[#FFE8C4]/95 hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.95),0_8px_22px_rgba(255,232,196,0.85)] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_4px_14px_rgba(255,232,196,0.48)]',
  primary:
    'bg-[#49383D] text-[#FFF4DE] border border-[#49383D] hover:bg-[#3b2c31] active:bg-[#2f2327] shadow-[0_4px_14px_rgba(73,56,61,0.16)]',
  outline:
    'bg-white/75 backdrop-blur-md text-[#49383D] border border-[#EADBD2] hover:bg-[#FFF4DE] active:bg-[#FFE8C4]/40',
};

export function LoadingButton({
  children,
  isLoading = false,
  loadingText,
  variant = 'primary',
  fullWidth = false,
  icon,
  disabled,
  className = '',
  type = 'button',
  ...props
}: LoadingButtonProps) {
  const { isDark } = useTheme();
  const isDisabled = disabled || isLoading;
  const styles = isDark ? DARK_VARIANT_STYLES[variant] : LIGHT_VARIANT_STYLES[variant];

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={isLoading}
      className={[
        'inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl px-5 py-3',
        'text-[14px] font-medium leading-[1.43] theme-transition',
        'focus-brand cursor-pointer disabled:cursor-not-allowed disabled:opacity-55',
        styles,
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {isLoading ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
          <span>{loadingText ?? 'Please wait...'}</span>
        </>
      ) : (
        <>
          <span>{children}</span>
          {icon && <span className="shrink-0 flex items-center">{icon}</span>}
        </>
      )}
    </button>
  );
}
