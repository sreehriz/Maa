import { Check } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';

export interface RegistrationStep {
  id: number;
  label: string;
}

interface RegistrationStepIndicatorProps {
  steps: RegistrationStep[];
  currentStep: number;
}

export function RegistrationStepIndicator({
  steps,
  currentStep,
}: RegistrationStepIndicatorProps) {
  const { isDark } = useTheme();

  return (
    <nav aria-label="Registration progress" className="w-full">
      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {steps.map((step) => {
          const isCompleted = step.id < currentStep;
          const isCurrent = step.id === currentStep;

          return (
            <li
              key={step.id}
              aria-current={isCurrent ? 'step' : undefined}
              className={[
                'flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-[14px] leading-[1.43] theme-transition',
                isCurrent
                  ? isDark
                    ? 'border-[#FFE8C4]/50 bg-[#2A2A2A] text-[#ECECEC] font-medium'
                    : 'border-[#e8c68f] bg-[#FFE8C4]/55 text-[#49383D] font-medium'
                  : isCompleted
                    ? isDark
                      ? 'border-[#FFCED8]/35 bg-[#171717] text-[#ECECEC]'
                      : 'border-[#FFCED8] bg-[#FFDDDD]/35 text-[#49383D]'
                    : isDark
                      ? 'border-white/10 bg-[#171717]/70 text-[#9B9B9B]'
                      : 'border-[#EADBD2] bg-white/75 text-[#806D70]',
              ].join(' ')}
            >
              <span
                className={[
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold',
                  isCurrent
                    ? isDark
                      ? 'bg-[#FFE8C4] text-[#171717]'
                      : 'bg-[#49383D] text-[#FFF4DE]'
                    : isCompleted
                      ? isDark
                        ? 'bg-[#FFCED8]/25 text-[#FFCED8]'
                        : 'bg-[#FFCED8] text-[#49383D]'
                      : isDark
                        ? 'bg-[#2A2A2A] text-[#9B9B9B]'
                        : 'bg-[#FFF4DE] text-[#806D70]',
                ].join(' ')}
              >
                {isCompleted ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  step.id
                )}
              </span>
              <span className="truncate">{step.label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
