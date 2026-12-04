import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  Lock,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { authService } from '@/services/authService';
import { COPY_BY_LANGUAGE } from '@/utils/i18n';
import { validateAshaIdentifier, validatePassword } from '@/utils/validation';

export function AshaLoginForm() {
  const navigate = useNavigate();
  const { language, loginAsAsha } = useAuth();
  const { isDark } = useTheme();
  const copy = COPY_BY_LANGUAGE[language];

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const idError = validateAshaIdentifier(identifier);
    if (idError) {
      setErrorMessage(idError);
      return;
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      setErrorMessage(passwordError);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authService.loginAshaWorker({
        identifier,
        password,
      });

      if (!result.success || !result.user) {
        setErrorMessage(result.message);
        return;
      }

      setSuccessMessage('Signed in! Opening your ASHA Worker workspace...');
      loginAsAsha(result.user);
      window.setTimeout(() => {
        navigate('/asha/dashboard');
      }, 450);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to sign in right now. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className={[
          'pointer-events-none absolute -inset-1 rounded-3xl blur-2xl',
          isDark
            ? 'bg-gradient-to-br from-[#FFE8C4]/20 via-[#FFF4DE]/10 to-transparent opacity-65'
            : 'bg-gradient-to-br from-[#FFE8C4]/55 via-[#FFF4DE]/45 to-[#FFDDDD]/25 opacity-75',
        ].join(' ')}
      />
      <div
        className={[
          'relative rounded-3xl border p-6 sm:p-8 backdrop-blur-xl space-y-6 theme-transition',
          isDark
            ? 'border-white/12 bg-[#2A2A2A]/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),0_16px_40px_rgba(0,0,0,0.4)]'
            : 'border-white/85 ring-1 ring-[#EADBD2]/75 bg-gradient-to-br from-[#FFF4DE]/88 via-[#FFE8C4]/32 to-white/75 shadow-[inset_0_1px_1px_rgba(255,255,255,0.92),0_12px_36px_rgba(73,56,61,0.07)]',
        ].join(' ')}
      >
        {/* Back Navigation */}
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 rounded-lg py-1 pr-2 text-[14px] font-medium leading-[1.43] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors focus-brand cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{copy.backToPortals}</span>
        </button>

        {/* Portal Header */}
        <div className="space-y-2">
          <div
            className={[
              'inline-flex items-center gap-2 rounded-full px-3 py-1 text-[14px] font-medium leading-[1.43]',
              isDark
                ? 'border border-[#FFE8C4]/35 bg-[#FFE8C4]/15 text-[#FFE8C4]'
                : 'bg-[#FFE8C4]/85 text-[#49383D]',
            ].join(' ')}
          >
            <span>ASHA Worker Portal</span>
          </div>
          <h2
            className={[
              'font-display-heading text-[19px] sm:text-3xl leading-[1.3] tracking-normal text-[var(--text-primary)] pt-1',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            {copy.ashaLoginHeading}
          </h2>
          <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            {copy.ashaLoginSubheading}
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className={[
              'flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[14px] leading-[1.43]',
              isDark
                ? 'border-[#FFCED8]/40 bg-[#FFCED8]/12 text-[#ECECEC]'
                : 'border-[#e3a3ad] bg-[#FFDDDD]/55 text-[#49383D]',
            ].join(' ')}
          >
            <ShieldAlert
              className={`h-4 w-4 shrink-0 mt-0.5 ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className={[
              'flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[14px] leading-[1.43]',
              isDark
                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]',
            ].join(' ')}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          {/* ASHA Worker ID or Mobile */}
          <div className="space-y-2">
            <label
              htmlFor="asha-identifier-input"
              className="block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]"
            >
              ASHA Worker ID or Registered Mobile
            </label>
            <div className="relative">
              <UserCheck
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id="asha-identifier-input"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="e.g., ASHA001 or supervisor001"
                className={[
                  'h-12 w-full rounded-xl border pl-10 pr-4 text-[16px] focus-brand theme-transition',
                  isDark
                    ? 'border-white/12 bg-[#171717] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
                    : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
                ].join(' ')}
                required
              />
            </div>
          </div>

          {/* Password + Show/Hide Toggle */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="asha-password-input"
                className="block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]"
              >
                Password
              </label>
              <button
                type="button"
                onClick={() => setShowForgotHelp((prev) => !prev)}
                className="text-[14px] font-medium leading-[1.43] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline underline-offset-4 focus-brand cursor-pointer"
              >
                Forgot password?
              </button>
            </div>

            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id="asha-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="Enter your password"
                className={[
                  'h-12 w-full rounded-xl border pl-10 pr-12 text-[16px] focus-brand theme-transition',
                  isDark
                    ? 'border-white/12 bg-[#171717] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
                    : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
                ].join(' ')}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className={[
                  'absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-brand cursor-pointer',
                  isDark ? 'hover:bg-[#2F2F2F]' : 'hover:bg-[#FFF4DE]',
                ].join(' ')}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {showForgotHelp && (
            <div
              className={[
                'flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[14px] leading-[1.43]',
                isDark
                  ? 'border-white/12 bg-[#171717] text-[#9B9B9B]'
                  : 'border-[#EADBD2] bg-white/85 text-[#49383D]',
              ].join(' ')}
            >
              <HelpCircle
                className="h-4 w-4 shrink-0 mt-0.5 text-[var(--text-primary)]"
                aria-hidden="true"
              />
              <div>
                In field operations, ASHA Worker password resets are verified by your Primary Health
                Centre (PHC) supervisor. Self-service offline reset flows will connect in Phase 5.
              </div>
            </div>
          )}

          <LoadingButton
            type="submit"
            variant="asha"
            fullWidth
            isLoading={isSubmitting}
            loadingText="Signing in..."
          >
            Sign In
          </LoadingButton>
        </form>
      </div>
    </div>
  );
}
