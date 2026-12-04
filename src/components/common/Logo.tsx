import { Link } from 'react-router-dom';
import logoImg from '@/assets/images/logo.jpg';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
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
    title: 'text-[19px] leading-[1.4]',
    tagline: 'text-[14px] leading-[1.43]',
    gap: 'gap-2.5',
  },
  md: {
    img: 'h-11 w-[50px]',
    title: 'text-2xl leading-tight',
    tagline: 'text-[14px] leading-[1.43]',
    gap: 'gap-3',
  },
  lg: {
    img: 'h-14 w-16 sm:h-16 sm:w-[74px]',
    title: 'text-3xl sm:text-4xl leading-tight',
    tagline: 'text-[14px] leading-[1.43]',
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
  const { isDark } = useTheme();
  const copy = COPY_BY_LANGUAGE[language];
  const styles = SIZE_CLASSES[size];

  const content = (
    <div className={`inline-flex items-center ${styles.gap} ${className}`}>
      <div
        className={[
          'relative shrink-0 overflow-hidden rounded-2xl p-1 theme-transition',
          isDark
            ? 'bg-[#2A2A2A] ring-1 ring-white/10'
            : 'bg-white/80 ring-1 ring-[#EADBD2]/80 shadow-[0_2px_10px_rgba(73,56,61,0.05)]',
        ].join(' ')}
      >
        <img
          src={logoImg}
          alt="Maa — line art emblem of a mother cradling her child"
          className={[
            styles.img,
            'object-contain select-none transition-all duration-200',
            isDark
              ? 'invert mix-blend-screen contrast-[1.08]'
              : 'mix-blend-multiply brightness-[1.03] contrast-[1.05]',
          ].join(' ')}
        />
      </div>
      <div className="flex flex-col">
        <span
          className={`font-display-heading tracking-normal text-[var(--text-primary)] ${
            isDark ? 'font-semibold' : 'font-bold'
          } ${styles.title}`}
        >
          {copy.brandName}
        </span>
        {showTagline && (
          <span className={`mt-0.5 font-normal text-[var(--text-muted)] ${styles.tagline}`}>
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
