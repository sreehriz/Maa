import { Link } from 'react-router-dom';
import logoImg from '@/assets/images/logo.jpg';
import { useAuth } from '@/hooks/useAuth';
import { COPY_BY_LANGUAGE } from '@/utils/i18n';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  linkToHome?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  sm: {
    img: 'h-9 w-10',
    title: 'text-xl',
    tagline: 'text-xs',
    gap: 'gap-2.5',
  },
  md: {
    img: 'h-11 w-[50px]',
    title: 'text-2xl',
    tagline: 'text-xs',
    gap: 'gap-3',
  },
  lg: {
    img: 'h-14 w-16 sm:h-16 sm:w-[74px]',
    title: 'text-3xl sm:text-4xl',
    tagline: 'text-sm',
    gap: 'gap-3.5',
  },
} as const;

export function Logo({
  size = 'md',
  showTagline = false,
  linkToHome = true,
  className = '',
}: LogoProps) {
  const { language } = useAuth();
  const copy = COPY_BY_LANGUAGE[language];
  const styles = SIZE_CLASSES[size];

  const content = (
    <div className={`inline-flex items-center ${styles.gap} ${className}`}>
      <div className="relative shrink-0 overflow-hidden rounded-2xl bg-white/75 p-1 ring-1 ring-[#EADBD2]/80 shadow-[0_2px_10px_rgba(73,56,61,0.05)]">
        <img
          src={logoImg}
          alt="Maa — line art emblem of a mother cradling her child"
          className={`${styles.img} object-contain mix-blend-multiply brightness-[1.03] contrast-[1.05] select-none`}
        />
      </div>
      <div className="flex flex-col">
        <span
          className={`font-serif font-bold tracking-tight text-[#49383D] leading-none ${styles.title}`}
        >
          {copy.brandName}
        </span>
        {showTagline && (
          <span className={`mt-1 font-serif italic text-[#806D70] ${styles.tagline}`}>
            {copy.tagline}
          </span>
        )}
      </div>
    </div>
  );

  if (!linkToHome) {
    return content;
  }

  return (
    <Link
      to="/"
      className="inline-flex rounded-2xl focus-brand transition-opacity hover:opacity-90"
      aria-label="Maa — Return to portal selection"
    >
      {content}
    </Link>
  );
}
