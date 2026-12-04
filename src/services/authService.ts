import type {
  AshaLoginPayload,
  AuthResponse,
  AuthUser,
  IAuthService,
  MotherOtpRequest,
  MotherOtpResponse,
  MotherOtpVerifyPayload,
} from '@/types/auth';
import {
  maskPhoneNumber,
  sanitizeDigits,
  validateAshaIdentifier,
  validateMobileNumber,
  validateOtpCode,
  validatePassword,
} from '@/utils/validation';

interface PendingOtpEntry {
  code: string;
  expiresAt: number;
}

const MOCK_LATENCY_MS = 550;
const OTP_TTL_SECONDS = 180;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function generateEphemeralOtp(): string {
  const randomBuffer = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randomBuffer);
    return String(100000 + (randomBuffer[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * Development-only Mock Authentication Service.
 *
 * Security notes:
 * - OTPs and credentials are NEVER stored in localStorage or sessionStorage.
 * - Pending mock OTPs live strictly in volatile in-memory Map state.
 * - Designed behind IAuthService so Phase 5 can swap in FastAPI + Dexie.js
 *   without refactoring UI components.
 */
class MockAuthService implements IAuthService {
  private pendingOtps = new Map<string, PendingOtpEntry>();

  async requestMotherOtp({
    countryCode,
    mobileNumber,
  }: MotherOtpRequest): Promise<MotherOtpResponse> {
    await delay(MOCK_LATENCY_MS);

    const validationError = validateMobileNumber(mobileNumber, countryCode);
    if (validationError) {
      throw new Error(validationError);
    }

    const normalizedKey = `${countryCode}:${sanitizeDigits(mobileNumber)}`;
    const ephemeralCode = generateEphemeralOtp();

    this.pendingOtps.set(normalizedKey, {
      code: ephemeralCode,
      expiresAt: Date.now() + OTP_TTL_SECONDS * 1000,
    });

    return {
      success: true,
      maskedPhone: maskPhoneNumber(countryCode, mobileNumber),
      devMockOtpHint: ephemeralCode,
      expiresInSeconds: OTP_TTL_SECONDS,
      message: 'Development mock verification code generated.',
    };
  }

  async verifyMotherOtp({
    countryCode,
    mobileNumber,
    otp,
  }: MotherOtpVerifyPayload): Promise<AuthResponse> {
    await delay(MOCK_LATENCY_MS);

    const otpError = validateOtpCode(otp);
    if (otpError) {
      return {
        success: false,
        message: otpError,
        isMockSession: true,
      };
    }

    const normalizedKey = `${countryCode}:${sanitizeDigits(mobileNumber)}`;
    const record = this.pendingOtps.get(normalizedKey);

    if (!record) {
      return {
        success: false,
        message: 'No active verification code found. Please request a new OTP.',
        isMockSession: true,
      };
    }

    if (Date.now() > record.expiresAt) {
      this.pendingOtps.delete(normalizedKey);
      return {
        success: false,
        message: 'This verification code has expired. Please request a new OTP.',
        isMockSession: true,
      };
    }

    if (sanitizeDigits(otp) !== record.code) {
      return {
        success: false,
        message: 'The verification code does not match. Please check and try again.',
        isMockSession: true,
      };
    }

    this.pendingOtps.delete(normalizedKey);

    const digits = sanitizeDigits(mobileNumber);
    const mockUser: AuthUser = {
      id: `mother-mock-${digits.slice(-4)}`,
      role: 'MOTHER',
      displayName: 'Ananya Devi',
      identifier: maskPhoneNumber(countryCode, digits),
      regionLabel: 'Primary Care Cluster (Mock)',
    };

    return {
      success: true,
      user: mockUser,
      message: 'Signed in to Mother portal (Development Mock Session).',
      isMockSession: true,
    };
  }

  async loginAshaWorker({
    identifier,
    password,
  }: AshaLoginPayload): Promise<AuthResponse> {
    await delay(MOCK_LATENCY_MS);

    const idError = validateAshaIdentifier(identifier);
    if (idError) {
      return {
        success: false,
        message: idError,
        isMockSession: true,
      };
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      return {
        success: false,
        message: passwordError,
        isMockSession: true,
      };
    }

    const cleanIdentifier = identifier.trim();
    const mockWorker: AuthUser = {
      id: `asha-mock-${cleanIdentifier.toLowerCase()}`,
      role: 'ASHA_WORKER',
      displayName: 'Sunita Kumari',
      identifier: cleanIdentifier.toUpperCase(),
      regionLabel: 'Sub-Centre Health Unit (Mock)',
    };

    return {
      success: true,
      user: mockWorker,
      message: 'Signed in to ASHA Worker portal (Development Mock Session).',
      isMockSession: true,
    };
  }

  async logout(): Promise<void> {
    this.pendingOtps.clear();
    await delay(150);
  }
}

export const authService: IAuthService = new MockAuthService();
