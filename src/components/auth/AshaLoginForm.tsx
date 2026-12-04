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
import { authService } from '@/services/authService';
import { COPY_BY_LANGUAGE } from '@/utils/i18n';
import { validateAshaIdentifier, validatePassword } from '@/utils/validation';

export function AshaLoginForm() {
  const navigate = useNavigate();
  const { language, loginAsAsha } = useAuth();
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
        className="pointer-events-none absolute -inset-1 rounded-3xl bg-gradient-to-br from-[#FFE8C4]/55 via-[#FFF4DE]/45 to-[#FFDDDD]/25 blur-xl opacity-75"
      />
      <div className="relative rounded-3xl border border-white/85 ring-1 ring-[#EADBD2]/75 bg-gradient-to-br from-[#FFF4DE]/88 via-[#FFE8C4]/32 to-white/75 p-6 sm:p-8 shadow-[inset_0_1px_1px_rgba(255,255,255,0.92),0_12px_36px_rgba(73,56,61,0.07)] backdrop-blur-xl space-y-6">
      {/* Back Navigation */}
      <button
        type="button"
        onClick={() => navigate('/')}
        className="inline-flex items-center gap-2 rounded-lg py-1 pr-2 text-sm font-medium text-[#806D70] hover:text-[#49383D] transition-colors focus-brand cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>{copy.backToPortals}</span>
      </button>

      {/* Portal Header */}
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-2 rounded-full bg-[#FFE8C4]/85 px-3 py-1 text-xs font-medium text-[#49383D]">
          <span>ASHA Worker Portal</span>
        </div>
        <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#49383D] pt-1">
          {copy.ashaLoginHeading}
        </h2>
        <p className="text-sm sm:text-[15px] text-[#806D70]">
          {copy.ashaLoginSubheading}
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#e3a3ad] bg-[#FFDDDD]/55 px-3.5 py-3 text-sm text-[#49383D]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-[#9c3f4d]" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[#c9dfc5] bg-[#eef7ec] px-3.5 py-3 text-sm text-[#31542d]"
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
            className="block text-sm font-medium text-[#49383D]"
          >
            ASHA Worker ID or Registered Mobile
          </label>
          <div className="relative">
            <UserCheck
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#806D70]"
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
              placeholder="e.g., ASHA-1042 or 9876543210"
              className="h-12 w-full rounded-xl border border-[#EADBD2] bg-white pl-10 pr-4 text-base text-[#49383D] placeholder:text-[#806D70]/65 focus-brand transition-colors"
              required
            />
          </div>
        </div>

        {/* Password + Show/Hide Toggle */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="asha-password-input"
              className="block text-sm font-medium text-[#49383D]"
            >
              Password
            </label>
            <button
              type="button"
              onClick={() => setShowForgotHelp((prev) => !prev)}
              className="text-xs font-medium text-[#806D70] hover:text-[#49383D] underline underline-offset-4 focus-brand cursor-pointer"
            >
              Forgot password?
            </button>
          </div>

          <div className="relative">
            <Lock
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#806D70]"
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
              className="h-12 w-full rounded-xl border border-[#EADBD2] bg-white pl-10 pr-12 text-base text-[#49383D] placeholder:text-[#806D70]/65 focus-brand transition-colors"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-lg text-[#806D70] hover:bg-[#FFF4DE] hover:text-[#49383D] focus-brand cursor-pointer"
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
          <div className="flex items-start gap-2.5 rounded-xl border border-[#EADBD2] bg-white/85 px-3.5 py-3 text-xs leading-relaxed text-[#49383D]">
            <HelpCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#806D70]" aria-hidden="true" />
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
