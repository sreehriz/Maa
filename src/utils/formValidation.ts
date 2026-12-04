import type { MotherRegistrationInput } from '@/types/mother';
import {
  calculateAgeFromDob,
  calculatePregnancyFromLmp,
  parseIsoDate,
} from '@/utils/pregnancyCalculations';
import { sanitizeDigits } from '@/utils/validation';

export type RegistrationFieldErrors = Partial<
  Record<keyof MotherRegistrationInput, string>
>;

function isValidIndianMobile(value: string): boolean {
  const digits = sanitizeDigits(value);
  return /^[6-9]\d{9}$/.test(digits);
}

function isValidIndianPin(value: string): boolean {
  const digits = sanitizeDigits(value);
  return /^[1-9]\d{5}$/.test(digits);
}

export function validatePersonalStep(
  values: MotherRegistrationInput
): RegistrationFieldErrors {
  const errors: RegistrationFieldErrors = {};

  if (!values.fullName.trim() || values.fullName.trim().length < 2) {
    errors.fullName = 'Please enter the mother’s full name (at least 2 characters).';
  }

  if (!values.dateOfBirth) {
    errors.dateOfBirth = 'Please select a date of birth.';
  } else {
    const dob = parseIsoDate(values.dateOfBirth);
    const calculatedAge = calculateAgeFromDob(values.dateOfBirth);
    if (!dob || calculatedAge === null) {
      errors.dateOfBirth = 'Please enter a valid past date of birth.';
    } else if (calculatedAge < 12 || calculatedAge > 65) {
      errors.dateOfBirth = 'Please verify the date of birth (expected age 12–65 years).';
    }
  }

  if (!values.mobileNumber.trim()) {
    errors.mobileNumber = 'Please enter a 10-digit mobile number.';
  } else if (!isValidIndianMobile(values.mobileNumber)) {
    errors.mobileNumber = 'Enter a valid 10-digit Indian mobile number starting with 6–9.';
  }

  if (values.alternateContactNumber.trim() && !isValidIndianMobile(values.alternateContactNumber)) {
    errors.alternateContactNumber =
      'Alternate contact must be a valid 10-digit Indian mobile number starting with 6–9.';
  }

  if (!values.address.trim() || values.address.trim().length < 4) {
    errors.address = 'Please enter house/street/landmark address.';
  }

  if (!values.village.trim()) {
    errors.village = 'Please enter village or ward name.';
  }

  if (!values.district.trim()) {
    errors.district = 'Please enter district name.';
  }

  if (!values.state.trim()) {
    errors.state = 'Please enter state name.';
  }

  if (!values.pinCode.trim()) {
    errors.pinCode = 'Please enter a 6-digit PIN code.';
  } else if (!isValidIndianPin(values.pinCode)) {
    errors.pinCode = 'Enter a valid 6-digit Indian PIN code.';
  }

  if (!values.preferredLanguage) {
    errors.preferredLanguage = 'Please select a preferred language.';
  }

  return errors;
}

export function validatePregnancyStep(
  values: MotherRegistrationInput
): RegistrationFieldErrors {
  const errors: RegistrationFieldErrors = {};
  const today = new Date();
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (!values.lmpUnknown && values.lmpDate) {
    const lmp = parseIsoDate(values.lmpDate);
    if (!lmp) {
      errors.lmpDate = 'Please enter a valid Last Menstrual Period date.';
    } else if (lmp > todayDay) {
      errors.lmpDate = 'LMP date cannot be in the future.';
    } else if (!calculatePregnancyFromLmp(values.lmpDate, todayDay)) {
      errors.lmpDate = 'LMP date should be within the past 44 weeks, or mark LMP as unknown.';
    }
  }

  if (!values.lmpUnknown && !values.lmpDate) {
    errors.lmpDate = 'Enter the LMP date, or check "LMP is unknown".';
  }

  if (values.estimatedDueDate) {
    const edd = parseIsoDate(values.estimatedDueDate);
    if (!edd) {
      errors.estimatedDueDate = 'Please enter a valid estimated due date.';
    }
  }

  if (values.pregnancyConfirmationDate) {
    const confirmDate = parseIsoDate(values.pregnancyConfirmationDate);
    if (!confirmDate) {
      errors.pregnancyConfirmationDate = 'Please enter a valid confirmation date.';
    } else if (confirmDate > todayDay) {
      errors.pregnancyConfirmationDate = 'Confirmation date cannot be in the future.';
    }
  }

  if (values.currentPregnancyWeek.trim()) {
    const weekNum = Number(values.currentPregnancyWeek);
    if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 42) {
      errors.currentPregnancyWeek = 'Pregnancy week must be a whole number between 1 and 42.';
    }
  }

  if (values.previousPregnancies.trim()) {
    const count = Number(values.previousPregnancies);
    if (!Number.isInteger(count) || count < 0 || count > 15) {
      errors.previousPregnancies = 'Previous pregnancies must be a whole number between 0 and 15.';
    }
  }

  return errors;
}

export function validateSupportAndConsentStep(
  values: MotherRegistrationInput
): RegistrationFieldErrors {
  const errors: RegistrationFieldErrors = {};

  if (!values.emergencyContactName.trim() || values.emergencyContactName.trim().length < 2) {
    errors.emergencyContactName = 'Please enter an emergency contact name.';
  }

  if (!values.emergencyRelationship.trim()) {
    errors.emergencyRelationship = 'Please specify the relationship to the mother.';
  }

  if (!values.emergencyContactNumber.trim()) {
    errors.emergencyContactNumber = 'Please enter the emergency contact mobile number.';
  } else if (!isValidIndianMobile(values.emergencyContactNumber)) {
    errors.emergencyContactNumber =
      'Enter a valid 10-digit Indian mobile number starting with 6–9.';
  }

  if (!values.healthCentre.trim()) {
    errors.healthCentre = 'Please enter the linked health centre.';
  }

  if (!values.consentGiven) {
    errors.consentGiven =
      'Consent confirmation is required before saving this prototype registration.';
  }

  return errors;
}

export function validateAllRegistrationFields(
  values: MotherRegistrationInput
): RegistrationFieldErrors {
  return {
    ...validatePersonalStep(values),
    ...validatePregnancyStep(values),
    ...validateSupportAndConsentStep(values),
  };
}
