import type { AntenatalVisitFormValues } from '@/types/antenatalVisit';
import { parseIsoDate } from '@/utils/pregnancyCalculations';

export type VisitFieldErrors = Partial<
  Record<keyof AntenatalVisitFormValues, string>
>;

export function validateVisitInfoAndPregnancy(
  values: AntenatalVisitFormValues
): VisitFieldErrors {
  const errors: VisitFieldErrors = {};
  const today = new Date();
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (!values.visitDate) {
    errors.visitDate = 'Please select the visit date.';
  } else {
    const parsed = parseIsoDate(values.visitDate);
    if (!parsed) {
      errors.visitDate = 'Please enter a valid visit date.';
    } else if (parsed > todayDay) {
      errors.visitDate = 'Visit date cannot be in the future.';
    }
  }

  if (!values.visitType) {
    errors.visitType = 'Please select a visit type.';
  }

  if (!values.visitLocation.trim() || values.visitLocation.trim().length < 2) {
    errors.visitLocation = 'Please enter the visit location.';
  }

  if (values.gestationalAgeWeeks.trim()) {
    const weeks = Number(values.gestationalAgeWeeks);
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 44) {
      errors.gestationalAgeWeeks = 'Weeks must be a whole number between 1 and 44.';
    }
  }

  if (values.gestationalAgeDays.trim()) {
    const days = Number(values.gestationalAgeDays);
    if (!Number.isInteger(days) || days < 0 || days > 6) {
      errors.gestationalAgeDays = 'Days must be a whole number between 0 and 6.';
    }
  }

  return errors;
}

export function validateMeasurementsAndSymptoms(
  values: AntenatalVisitFormValues
): VisitFieldErrors {
  const errors: VisitFieldErrors = {};

  const sysRaw = values.bloodPressureSystolic.trim();
  const diaRaw = values.bloodPressureDiastolic.trim();

  if ((sysRaw && !diaRaw) || (!sysRaw && diaRaw)) {
    if (!sysRaw) {
      errors.bloodPressureSystolic =
        'Enter both systolic and diastolic values, or leave both blank.';
    }
    if (!diaRaw) {
      errors.bloodPressureDiastolic =
        'Enter both systolic and diastolic values, or leave both blank.';
    }
  } else if (sysRaw && diaRaw) {
    const sys = Number(sysRaw);
    const dia = Number(diaRaw);
    if (!Number.isInteger(sys) || sys < 40 || sys > 300) {
      errors.bloodPressureSystolic =
        'Enter a valid systolic reading (whole number 40–300 mmHg).';
    }
    if (!Number.isInteger(dia) || dia < 20 || dia > 200) {
      errors.bloodPressureDiastolic =
        'Enter a valid diastolic reading (whole number 20–200 mmHg).';
    }
    if (
      !errors.bloodPressureSystolic &&
      !errors.bloodPressureDiastolic &&
      sys <= dia
    ) {
      errors.bloodPressureSystolic =
        'Systolic reading must be greater than diastolic reading.';
    }
  }

  if (values.weightKg.trim()) {
    const weight = Number(values.weightKg);
    if (!Number.isFinite(weight) || weight < 20 || weight > 250) {
      errors.weightKg = 'Enter a valid weight between 20 and 250 kg.';
    }
  }

  if (values.haemoglobin.trim()) {
    const hb = Number(values.haemoglobin);
    if (!Number.isFinite(hb) || hb < 1 || hb > 25) {
      errors.haemoglobin = 'Enter a valid haemoglobin value between 1 and 25 g/dL.';
    }
  }

  if (values.symptomAssessment === 'symptoms-present') {
    if (values.symptoms.length === 0) {
      errors.symptoms =
        'Select at least one reported symptom, or choose "No symptoms reported" / "Unknown / Not assessed".';
    } else if (
      values.symptoms.includes('other') &&
      !values.symptomNotes.trim()
    ) {
      errors.symptomNotes =
        'Please describe the other reported symptom in additional description.';
    }
  }

  return errors;
}

export function validateNotesReferralAndFollowUp(
  values: AntenatalVisitFormValues
): VisitFieldErrors {
  const errors: VisitFieldErrors = {};

  if (values.referralAdvised === 'yes') {
    if (!values.referralReason.trim()) {
      errors.referralReason = 'Please enter the reason for referral.';
    }
    if (!values.referralDestination.trim()) {
      errors.referralDestination = 'Please enter the referral destination.';
    }
    if (values.referralDate) {
      const parsedRefDate = parseIsoDate(values.referralDate);
      if (!parsedRefDate) {
        errors.referralDate = 'Please enter a valid referral date.';
      }
    }
  }

  if (values.followUpRequired) {
    if (!values.nextFollowUpDate) {
      errors.nextFollowUpDate = 'Please enter the next follow-up date.';
    } else {
      const followUpParsed = parseIsoDate(values.nextFollowUpDate);
      const visitParsed = parseIsoDate(values.visitDate);
      if (!followUpParsed) {
        errors.nextFollowUpDate = 'Please enter a valid follow-up date.';
      } else if (visitParsed && followUpParsed < visitParsed) {
        errors.nextFollowUpDate =
          'Next follow-up date cannot be earlier than the visit date.';
      }
    }

    if (!values.followUpPurpose.trim()) {
      errors.followUpPurpose = 'Please enter the purpose for the follow-up.';
    }
  }

  return errors;
}

export function validateAllVisitFields(
  values: AntenatalVisitFormValues
): VisitFieldErrors {
  return {
    ...validateVisitInfoAndPregnancy(values),
    ...validateMeasurementsAndSymptoms(values),
    ...validateNotesReferralAndFollowUp(values),
  };
}
