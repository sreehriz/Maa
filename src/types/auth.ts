/**
 * Official platform user roles.
 * SUPERVISOR logs in via the ASHA Worker Portal using supervisor* IDs
 * (e.g., supervisor001, supervisor002) and gains cluster oversight views.
 */
export type UserRole = 'MOTHER' | 'ASHA_WORKER' | 'SUPERVISOR' | 'ADMIN';

export type ActivePortalRole = 'MOTHER' | 'ASHA_WORKER';

export type SupportedLanguage = 'en' | 'hi';

export interface AuthUser {
  id: string;
  role: UserRole;
  displayName: string;
  identifier: string;
  regionLabel?: string;
}

export interface MotherOtpRequest {
  countryCode: string;
  mobileNumber: string;
}

export interface MotherOtpResponse {
  success: boolean;
  /** Masked mobile number for UI confirmation */
  maskedPhone: string;
  /** Development-only hint shown inside mock banner — never used in production */
  devMockOtpHint: string;
  expiresInSeconds: number;
  message: string;
}

export interface MotherOtpVerifyPayload {
  countryCode: string;
  mobileNumber: string;
  otp: string;
}

export interface AshaLoginPayload {
  identifier: string;
  password: string;
}

export interface AuthResponse {
  success: boolean;
  user?: AuthUser;
  message: string;
  isMockSession: boolean;
}

export interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  loginAsMother: (user: AuthUser) => void;
  loginAsAsha: (user: AuthUser) => void;
  logout: () => Promise<void>;
}

/**
 * Contract for authentication providers.
 * MockAuthService implements this today; Phase 5 will swap in
 * FastApiAuthService + OfflineDexieSessionStore without changing UI components.
 */
export interface IAuthService {
  requestMotherOtp(payload: MotherOtpRequest): Promise<MotherOtpResponse>;
  verifyMotherOtp(payload: MotherOtpVerifyPayload): Promise<AuthResponse>;
  loginAshaWorker(payload: AshaLoginPayload): Promise<AuthResponse>;
  logout(): Promise<void>;
}
