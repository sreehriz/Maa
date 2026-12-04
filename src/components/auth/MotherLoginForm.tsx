import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, CheckCircle2, Phone, RefreshCw, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { authService } from '@/services/authService';
import { COPY_BY_LANGUAGE } from '@/utils/i18n';
import { sanitizeDigits, validateMobileNumber, validateOtpCode } from '@/utils/validation';

const COUNTRY_CODES = [
  { code: '+91', label: '+91 (IN)' },
  { code: '+977', label: '+977 (NP)' },
  { code: '+880', label: '+880 (BD)' },
  { code: '+44', label: '+44 (UK)' },
  { code: '+1', label: '+1 (US)' },
];

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 30;

export function MotherLoginForm() {
  const navigate = useNavigate();
  const { language, loginAsMother } = useAuth();
  const { isDark } = useTheme();
  const copy = COPY_BY_LANGUAGE[language];

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [countryCode, setCountryCode] = useState('+91');
  const [mobileNumber, setMobileNumber] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [maskedPhone, setMaskedPhone] = useState('');
  const [devMockOtpHint, setDevMockOtpHint] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  useEffect(() => {
    if (step === 'otp') {
      otpInputRefs.current[0]?.focus();
    }
  }, [step]);

  async function handleSendOtp(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const validationError = validateMobileNumber(mobileNumber, countryCode);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await authService.requestMotherOtp({
        countryCode,
        mobileNumber,
      });
      setMaskedPhone(response.maskedPhone);
      setDevMockOtpHint(response.devMockOtpHint);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      setStep('otp');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to send verification code. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResendOtp() {
    if (resendSeconds > 0 || isSubmitting) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    try {
      const response = await authService.requestMotherOtp({
        countryCode,
        mobileNumber,
      });
      setMaskedPhone(response.maskedPhone);
      setDevMockOtpHint(response.devMockOtpHint);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      setSuccessMessage('A new mock verification code has been generated.');
      otpInputRefs.current[0]?.focus();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not resend verification code.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleOtpChange(index: number, rawValue: string) {
    const clean = sanitizeDigits(rawValue);
    if (!clean) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    if (clean.length > 1) {
      const chars = clean.slice(0, OTP_LENGTH).split('');
      const next = Array(OTP_LENGTH).fill('');
      chars.forEach((char, idx) => {
        next[idx] = char;
      });
      setOtpDigits(next);
      const focusTarget = Math.min(chars.length, OTP_LENGTH - 1);
      otpInputRefs.current[focusTarget]?.focus();
      setErrorMessage(null);
      return;
    }

    const next = [...otpDigits];
    next[index] = clean;
    setOtpDigits(next);
    setErrorMessage(null);

    if (index < OTP_LENGTH - 1) {
      otpInputRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
    if (event.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      otpInputRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = sanitizeDigits(event.clipboardData.getData('text')).slice(0, OTP_LENGTH);
    if (!pasted) return;
    const next = Array(OTP_LENGTH).fill('');
    pasted.split('').forEach((char, idx) => {
      next[idx] = char;
    });
    setOtpDigits(next);
    const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
    otpInputRefs.current[focusIdx]?.focus();
    setErrorMessage(null);
  }

  function handleFillDevOtp() {
    if (!devMockOtpHint) return;
    setOtpDigits(devMockOtpHint.split('').slice(0, OTP_LENGTH));
    setErrorMessage(null);
  }

  async function handleVerifyOtp(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const code = otpDigits.join('');
    const otpError = validateOtpCode(code);
    if (otpError) {
      setErrorMessage(otpError);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authService.verifyMotherOtp({
        countryCode,
        mobileNumber,
        otp: code,
      });

      if (!result.success || !result.user) {
        setErrorMessage(result.message);
        return;
      }

      setSuccessMessage('Verified! Opening your Mother space...');
      loginAsMother(result.user);
      window.setTimeout(() => {
        navigate('/mother/dashboard');
      }, 450);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Verification failed. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleChangeNumber() {
    setStep('phone');
    setOtpDigits(Array(OTP_LENGTH).fill(''));
    setDevMockOtpHint('');
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className={[
          'pointer-events-none absolute -inset-1 rounded-3xl blur-2xl',
          isDark
            ? 'bg-gradient-to-br from-[#FFCED8]/20 via-[#FFDDDD]/10 to-transparent opacity-65'
            : 'bg-gradient-to-br from-[#FFCED8]/45 via-[#FFDDDD]/35 to-[#FFF4DE]/45 opacity-70',
        ].join(' ')}
      />
      <div
        className={[
          'relative rounded-3xl border p-6 sm:p-8 backdrop-blur-xl space-y-6 theme-transition',
          isDark
            ? 'border-white/12 bg-[#2A2A2A]/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),0_16px_40px_rgba(0,0,0,0.4)]'
            : 'border-white/85 ring-1 ring-[#EADBD2]/75 bg-gradient-to-br from-[#FFF4DE]/85 via-[#FFDDDD]/30 to-white/75 shadow-[inset_0_1px_1px_rgba(255,255,255,0.92),0_12px_36px_rgba(73,56,61,0.07)]',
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
                ? 'border border-[#FFCED8]/35 bg-[#FFCED8]/15 text-[#FFCED8]'
                : 'bg-[#FFDDDD]/75 text-[#49383D]',
            ].join(' ')}
          >
            <span>Mother Portal</span>
          </div>
          <h2
            className={[
              'font-display-heading text-[19px] sm:text-3xl leading-[1.3] tracking-normal text-[var(--text-primary)] pt-1',
              isDark ? 'font-semibold' : 'font-bold',
            ].join(' ')}
          >
            {copy.motherLoginHeading}
          </h2>
          <p className="text-[16px] font-normal leading-[1.75] text-[var(--text-muted)]">
            {copy.motherLoginSubheading}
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

        {step === 'phone' ? (
          <form onSubmit={handleSendOtp} noValidate className="space-y-5">
            <div className="space-y-2">
              <label
                htmlFor="mother-mobile-input"
                className="block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]"
              >
                Registered Mobile Number
              </label>

              <div className="flex gap-2.5">
                <div className="w-[116px] shrink-0">
                  <label htmlFor="mother-country-code" className="sr-only">
                    Country Code
                  </label>
                  <select
                    id="mother-country-code"
                    value={countryCode}
                    onChange={(e) => {
                      setCountryCode(e.target.value);
                      setErrorMessage(null);
                    }}
                    className={[
                      'h-12 w-full rounded-xl border px-3 text-[14px] font-medium leading-[1.43] focus-brand cursor-pointer theme-transition',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                        : 'border-[#EADBD2] bg-white text-[#49383D]',
                    ].join(' ')}
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative flex-1">
                  <Phone
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id="mother-mobile-input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={countryCode === '+91' ? 10 : 15}
                    value={mobileNumber}
                    onChange={(e) => {
                      setMobileNumber(sanitizeDigits(e.target.value));
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder={countryCode === '+91' ? '98765 43210' : 'Mobile number'}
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

              <p className="text-[14px] leading-[1.43] text-[var(--text-muted)]">
                Only the mobile number recorded for your profile by your ASHA worker
                can sign in to this account.
              </p>
            </div>

            <LoadingButton
              type="submit"
              variant="mother"
              fullWidth
              isLoading={isSubmitting}
              loadingText="Sending OTP..."
            >
              Send OTP
            </LoadingButton>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} noValidate className="space-y-5">
            <div className="space-y-1">
              <p className="text-[16px] leading-[1.75] text-[var(--text-primary)]">
                Enter the 6-digit code sent to{' '}
                <span className="font-semibold">{maskedPhone}</span>
              </p>
              <button
                type="button"
                onClick={handleChangeNumber}
                className="text-[14px] font-medium leading-[1.43] text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--text-primary)] focus-brand cursor-pointer"
              >
                Change mobile number
              </button>
            </div>

            {devMockOtpHint && (
              <div
                className={[
                  'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2.5 text-[14px] leading-[1.43]',
                  isDark
                    ? 'border-[#FFCED8]/40 bg-[#171717] text-[#ECECEC]'
                    : 'border-[#d9b6bf] bg-white/85 text-[#49383D]',
                ].join(' ')}
              >
                <span>
                  Mock OTP for testing:{' '}
                  <strong
                    className={`font-mono tracking-widest ${isDark ? 'text-[#FFCED8]' : 'text-[#49383D]'}`}
                  >
                    {devMockOtpHint}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={handleFillDevOtp}
                  className={[
                    'rounded-lg px-2.5 py-1 text-[14px] font-medium leading-[1.43] focus-brand cursor-pointer',
                    isDark
                      ? 'border border-[#FFCED8]/40 bg-[#FFCED8]/18 text-[#ECECEC] hover:bg-[#FFCED8]/30'
                      : 'bg-[#FFCED8] text-[#49383D] hover:bg-[#f6bcc8]',
                  ].join(' ')}
                >
                  Auto-fill
                </button>
              </div>
            )}

            <div className="space-y-2">
              <span
                id="otp-group-label"
                className="block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]"
              >
                Verification Code
              </span>
              <div
                role="group"
                aria-labelledby="otp-group-label"
                className="grid grid-cols-6 gap-2 sm:gap-2.5"
              >
                {otpDigits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      otpInputRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    maxLength={1}
                    aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                    value={digit}
                    onChange={(e) => handleOtpChange(index, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(index, e)}
                    onPaste={handleOtpPaste}
                    className={[
                      'h-12 sm:h-13 w-full rounded-xl border text-center font-mono text-lg font-semibold focus-brand theme-transition',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC]'
                        : 'border-[#EADBD2] bg-white text-[#49383D]',
                    ].join(' ')}
                  />
                ))}
              </div>
            </div>

            <LoadingButton
              type="submit"
              variant="mother"
              fullWidth
              isLoading={isSubmitting}
              loadingText="Verifying..."
            >
              Verify &amp; Continue
            </LoadingButton>

            <div className="flex items-center justify-between pt-1 text-[14px] leading-[1.43] text-[var(--text-muted)]">
              <span>Didn&apos;t receive the code?</span>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resendSeconds > 0 || isSubmitting}
                className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] disabled:opacity-55 hover:underline underline-offset-4 focus-brand cursor-pointer disabled:cursor-not-allowed"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {resendSeconds > 0 ? `Resend OTP in ${resendSeconds}s` : 'Resend OTP'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
