import { isIndexedDbSupported } from '@/database/MotherDatabase';
import { seedDemoDatabaseOnce } from '@/database/seedDemoData';
import { ashaRepository } from '@/repositories/ashaRepository';
import { motherRepository } from '@/repositories/motherRepository';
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
  motherId: string;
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

    if (!isIndexedDbSupported()) {
      throw new Error(
        'Local storage is unavailable in this browser. Unable to verify recorded mobile numbers.'
      );
    }

    await seedDemoDatabaseOnce();
    const matchedMother =
      await motherRepository.getMotherByRegisteredMobile(mobileNumber);

    if (!matchedMother) {
      throw new Error(
        'No active mother account matches this phone number. Please enter the exact number recorded by your ASHA worker.'
      );
    }

    const normalizedKey = `${countryCode}:${sanitizeDigits(mobileNumber)}`;
    const ephemeralCode = generateEphemeralOtp();

    this.pendingOtps.set(normalizedKey, {
      code: ephemeralCode,
      expiresAt: Date.now() + OTP_TTL_SECONDS * 1000,
      motherId: matchedMother.motherId,
    });

    return {
      success: true,
      maskedPhone: maskPhoneNumber(countryCode, mobileNumber),
      devMockOtpHint: ephemeralCode,
      expiresInSeconds: OTP_TTL_SECONDS,
      message: 'Verification code generated for registered mother profile.',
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

    const matchedMother = isIndexedDbSupported()
      ? await motherRepository.getMotherByRegisteredMobile(mobileNumber)
      : null;

    if (!matchedMother) {
      this.pendingOtps.delete(normalizedKey);
      return {
        success: false,
        message:
          'This phone number is not currently linked to an active mother record. Please contact your ASHA worker.',
        isMockSession: true,
      };
    }

    this.pendingOtps.delete(normalizedKey);

    const authenticatedMother: AuthUser = {
      id: matchedMother.motherId,
      role: 'MOTHER',
      displayName: matchedMother.fullName,
      identifier: matchedMother.mobileNumber,
      regionLabel: `${matchedMother.village}, ${matchedMother.healthCentre}`,
    };

    return {
      success: true,
      user: authenticatedMother,
      message: 'Signed in to Mother portal.',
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

    const cleanIdentifier = identifier.trim().toUpperCase();
    const isSupervisorLogin = cleanIdentifier.startsWith('SUPERVISOR');

    if (isIndexedDbSupported()) {
      try {
        await seedDemoDatabaseOnce();
      } catch {
        // Proceed with session creation cleanly
      }
    }

    if (isSupervisorLogin) {
      const displayHandle = identifier.trim().toLowerCase();
      const supervisorUser: AuthUser = {
        id: cleanIdentifier,
        role: 'SUPERVISOR',
        displayName: `Supervisor (${displayHandle})`,
        identifier: displayHandle,
        regionLabel: 'Mandya District Supervision Cluster',
      };

      return {
        success: true,
        user: supervisorUser,
        message: 'Signed in as ASHA Supervisor (Development Session).',
        isMockSession: true,
      };
    }

    let matchedWorker = null;
    if (isIndexedDbSupported()) {
      try {
        matchedWorker = await ashaRepository.getAshaByMobileOrId(cleanIdentifier);
      } catch {
        matchedWorker = null;
      }
    }

    const resolvedWorkerId = matchedWorker?.workerId ?? cleanIdentifier;
    const mockWorker: AuthUser = {
      id: resolvedWorkerId,
      role: 'ASHA_WORKER',
      displayName: matchedWorker?.name ?? `ASHA Worker (${resolvedWorkerId})`,
      identifier: resolvedWorkerId,
      regionLabel:
        matchedWorker?.healthCentre ?? 'Example Rural Health Centre',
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
