export function sanitizeDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function validateMobileNumber(mobileNumber: string, countryCode: string): string | null {
  const digits = sanitizeDigits(mobileNumber);

  if (!digits) {
    return 'Please enter your registered mobile number.';
  }

  if (countryCode === '+91') {
    if (digits.length !== 10) {
      return 'Please enter a valid 10-digit Indian mobile number.';
    }
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return 'Indian mobile numbers must begin with 6, 7, 8, or 9.';
    }
    return null;
  }

  if (digits.length < 7 || digits.length > 15) {
    return 'Please enter a valid mobile number (7–15 digits).';
  }

  return null;
}

export function validateOtpCode(otp: string): string | null {
  const digits = sanitizeDigits(otp);
  if (!digits) {
    return 'Please enter the 6-digit verification code.';
  }
  if (digits.length !== 6) {
    return 'Verification code must be 6 digits.';
  }
  return null;
}

export function validateAshaIdentifier(identifier: string): string | null {
  const trimmed = identifier.trim();
  if (!trimmed) {
    return 'Please enter your ASHA Worker ID or registered mobile number.';
  }

  const onlyDigits = /^\d+$/.test(trimmed);
  if (onlyDigits) {
    if (trimmed.length !== 10 || !/^[6-9]\d{9}$/.test(trimmed)) {
      return 'Enter a valid 10-digit mobile number or an ASHA Worker ID (e.g., ASHA-1042).';
    }
    return null;
  }

  if (trimmed.length < 4) {
    return 'ASHA Worker ID must be at least 4 characters (e.g., ASHA-1042).';
  }

  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return 'ASHA Worker ID may only contain letters, numbers, hyphens, or underscores.';
  }

  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) {
    return 'Please enter your password.';
  }
  if (password.length < 6) {
    return 'Password must be at least 6 characters long.';
  }
  return null;
}

export function maskPhoneNumber(countryCode: string, mobileNumber: string): string {
  const digits = sanitizeDigits(mobileNumber);
  if (digits.length < 4) {
    return `${countryCode} ${digits}`;
  }
  const visible = digits.slice(-4);
  const masked = '•'.repeat(Math.max(0, digits.length - 4));
  return `${countryCode} ${masked}${visible}`;
}
