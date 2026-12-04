import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, CheckCircle2, Phone, RefreshCw, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LoadingButton } from '@/components/common/LoadingButton';
import { useAuth } from '@/hooks/useAuth';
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

    // Handle multi-digit paste/autofill into a single input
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
        className="pointer-events-none absolute -inset-1 rounded-3xl bg-gradient-to-br from-[#FFCED8]/45 via-[#FFDDDD]/35 to-[#FFF4DE]/45 blur-xl opacity-70"
      />
      <div className="relative rounded-3xl border border-white/85 ring-1 ring-[#EADBD2]/75 bg-gradient-to-br from-[#FFF4DE]/85 via-[#FFDDDD]/30 to-white/75 p-6 sm:p-8 shadow-[inset_0_1px_1px_rgba(255,255,255,0.92),0_12px_36px_rgba(73,56,61,0.07)] backdrop-blur-xl space-y-6">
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
        <div className="inline-flex items-center gap-2 rounded-full bg-[#FFDDDD]/75 px-3 py-1 text-xs font-medium text-[#49383D]">
          <span>Mother Portal</span>
        </div>
        <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#49383D] pt-1">
          {copy.motherLoginHeading}
        </h2>
        <p className="text-sm sm:text-[15px] text-[#806D70]">
          {copy.motherLoginSubheading}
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

      {step === 'phone' ? (
        <form onSubmit={handleSendOtp} noValidate className="space-y-5">
          <div className="space-y-2">
            <label
              htmlFor="mother-mobile-input"
              className="block text-sm font-medium text-[#49383D]"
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
                  className="h-12 w-full rounded-xl border border-[#EADBD2] bg-white px-3 text-sm font-medium text-[#49383D] focus-brand cursor-pointer"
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
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#806D70]"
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
                  className="h-12 w-full rounded-xl border border-[#EADBD2] bg-white pl-10 pr-4 text-base text-[#49383D] placeholder:text-[#806D70]/65 focus-brand transition-colors"
                  required
                />
              </div>
            </div>

            <p className="text-xs text-[#806D70]">
              Enter the 10-digit mobile number registered with your ASHA worker.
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
            <p className="text-sm text-[#49383D]">
              Enter the 6-digit code sent to{' '}
              <span className="font-semibold">{maskedPhone}</span>
            </p>
            <button
              type="button"
              onClick={handleChangeNumber}
              className="text-xs font-medium text-[#806D70] underline underline-offset-4 hover:text-[#49383D] focus-brand cursor-pointer"
            >
              Change mobile number
            </button>
          </div>

          {/* Development Mock OTP Display */}
          {devMockOtpHint && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#d9b6bf] bg-white/85 px-3.5 py-2.5 text-xs text-[#49383D]">
              <span>
                Mock OTP for testing:{' '}
                <strong className="font-mono text-sm tracking-widest">{devMockOtpHint}</strong>
              </span>
              <button
                type="button"
                onClick={handleFillDevOtp}
                className="rounded-lg bg-[#FFCED8] px-2.5 py-1 font-medium text-[#49383D] hover:bg-[#f6bcc8] focus-brand cursor-pointer"
              >
                Auto-fill
              </button>
            </div>
          )}

          {/* 6-Digit Touch-Friendly OTP Boxes */}
          <div className="space-y-2">
            <span id="otp-group-label" className="block text-sm font-medium text-[#49383D]">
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
                  className="h-12 sm:h-13 w-full rounded-xl border border-[#EADBD2] bg-white text-center font-mono text-lg font-semibold text-[#49383D] focus-brand transition-colors"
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

          <div className="flex items-center justify-between pt-1 text-xs text-[#806D70]">
            <span>Didn&apos;t receive the code?</span>
            <button
              type="button"
              onClick={handleResendOtp}
              disabled={resendSeconds > 0 || isSubmitting}
              className="inline-flex items-center gap-1.5 font-medium text-[#49383D] disabled:text-[#806D70]/60 hover:underline underline-offset-4 focus-brand cursor-pointer disabled:cursor-not-allowed"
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
