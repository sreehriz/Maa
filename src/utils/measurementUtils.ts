import type {
  HealthMeasurementEntry,
  HealthMeasurementsEditInput,
  OtherMeasurementEntry,
  PatientHealthMeasurements,
} from '@/types/measurements';

export type MeasurementFieldErrors = Partial<
  Record<keyof HealthMeasurementsEditInput, string>
>;

function parseOptionalNumber(raw: string): {
  provided: boolean;
  value: number | null;
  invalid: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { provided: false, value: null, invalid: false };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { provided: true, value: null, invalid: true };
  }
  return { provided: true, value: num, invalid: false };
}

export function validateHealthMeasurementsInput(
  input: HealthMeasurementsEditInput
): MeasurementFieldErrors {
  const errors: MeasurementFieldErrors = {};

  if (!input.measurementDate.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(input.measurementDate)) {
    errors.measurementDate = 'Please select a valid measurement date.';
  }

  const sys = parseOptionalNumber(input.systolicBp);
  if (sys.invalid || (sys.value !== null && (sys.value < 60 || sys.value > 240))) {
    errors.systolicBp = 'Enter systolic BP between 60 and 240 mmHg.';
  }

  const dia = parseOptionalNumber(input.diastolicBp);
  if (dia.invalid || (dia.value !== null && (dia.value < 40 || dia.value > 150))) {
    errors.diastolicBp = 'Enter diastolic BP between 40 and 150 mmHg.';
  }

  if (
    sys.value !== null &&
    dia.value !== null &&
    !errors.systolicBp &&
    !errors.diastolicBp &&
    dia.value >= sys.value
  ) {
    errors.diastolicBp = 'Diastolic BP must be lower than systolic BP.';
  }

  if ((sys.provided && !dia.provided) || (!sys.provided && dia.provided)) {
    errors.systolicBp =
      errors.systolicBp || 'Enter both systolic and diastolic BP together.';
  }

  const weight = parseOptionalNumber(input.weightKg);
  if (weight.invalid || (weight.value !== null && (weight.value < 25 || weight.value > 180))) {
    errors.weightKg = 'Enter weight between 25 and 180 kg.';
  }

  const bs = parseOptionalNumber(input.bloodSugarMgDl);
  if (bs.invalid || (bs.value !== null && (bs.value < 40 || bs.value > 450))) {
    errors.bloodSugarMgDl = 'Enter blood sugar between 40 and 450 mg/dL.';
  }

  const hb = parseOptionalNumber(input.haemoglobinGdL);
  if (hb.invalid || (hb.value !== null && (hb.value < 4 || hb.value > 20))) {
    errors.haemoglobinGdL = 'Enter haemoglobin between 4.0 and 20.0 g/dL.';
  }

  const hr = parseOptionalNumber(input.heartRateBpm);
  if (hr.invalid || (hr.value !== null && (hr.value < 40 || hr.value > 180))) {
    errors.heartRateBpm = 'Enter heart rate between 40 and 180 bpm.';
  }

  const temp = parseOptionalNumber(input.bodyTempC);
  if (temp.invalid || (temp.value !== null && (temp.value < 34 || temp.value > 42))) {
    errors.bodyTempC = 'Enter body temperature between 34.0 and 42.0 °C.';
  }

  return errors;
}

function mergeNumericField(
  existing: HealthMeasurementEntry,
  nextRawNumber: number | null,
  unit: string,
  recordedAtIso: string,
  ashaWorkerId: string
): { entry: HealthMeasurementEntry; changedActual: boolean; wasUpdate: boolean } {
  if (nextRawNumber === null) {
    return { entry: { ...existing }, changedActual: false, wasUpdate: false };
  }

  const normalized = Number(nextRawNumber.toFixed(1));
  const hadPreviousActual =
    !existing.isSynthetic &&
    existing.value !== null &&
    (existing.measurementStatus === 'recorded' ||
      existing.measurementStatus === 'updated');

  // If existing actual value is unchanged and status is already recorded/updated, keep its metadata
  if (hadPreviousActual && existing.value === normalized) {
    return { entry: { ...existing }, changedActual: false, wasUpdate: false };
  }

  if (hadPreviousActual) {
    return {
      entry: {
        value: normalized,
        unit,
        measurementSource: 'asha_worker_update',
        measurementStatus: 'updated',
        recordedAt: recordedAtIso,
        recordedByAshaId: ashaWorkerId,
        isSynthetic: false,
      },
      changedActual: true,
      wasUpdate: true,
    };
  }

  // Replacing estimated_demo or pending with genuine ASHA worker recording
  return {
    entry: {
      value: normalized,
      unit,
      measurementSource: 'asha_worker_entry',
      measurementStatus: 'recorded',
      recordedAt: recordedAtIso,
      recordedByAshaId: ashaWorkerId,
      isSynthetic: false,
    },
    changedActual: true,
    wasUpdate: false,
  };
}

function mergeOtherField(
  existing: OtherMeasurementEntry,
  nextRawText: string,
  recordedAtIso: string,
  ashaWorkerId: string
): { entry: OtherMeasurementEntry; changedActual: boolean; wasUpdate: boolean } {
  const cleaned = nextRawText.trim();
  if (!cleaned) {
    return { entry: { ...existing }, changedActual: false, wasUpdate: false };
  }

  const hadPreviousActual =
    !existing.isSynthetic &&
    Boolean(existing.textValue) &&
    (existing.measurementStatus === 'recorded' ||
      existing.measurementStatus === 'updated');

  if (hadPreviousActual && existing.textValue === cleaned) {
    return { entry: { ...existing }, changedActual: false, wasUpdate: false };
  }

  return {
    entry: {
      value: null,
      textValue: cleaned,
      unit: 'text',
      measurementSource: hadPreviousActual
        ? 'asha_worker_update'
        : 'asha_worker_entry',
      measurementStatus: hadPreviousActual ? 'updated' : 'recorded',
      recordedAt: recordedAtIso,
      recordedByAshaId: ashaWorkerId,
      isSynthetic: false,
    },
    changedActual: true,
    wasUpdate: hadPreviousActual,
  };
}

export function applyMeasurementEdits(
  current: PatientHealthMeasurements,
  input: {
    measurementDate: string;
    systolicBp: number | null;
    diastolicBp: number | null;
    weightKg: number | null;
    bloodSugarMgDl: number | null;
    haemoglobinGdL: number | null;
    heartRateBpm: number | null;
    bodyTempC: number | null;
    otherMeasurements: string;
  },
  ashaWorkerId: string
): {
  nextMeasurements: PatientHealthMeasurements;
  anyChanged: boolean;
  anyUpdatedExistingActual: boolean;
} {
  const recordedAtIso = `${input.measurementDate}T${new Date().toISOString().slice(11)}`;

  const sys = mergeNumericField(
    current.systolicBp,
    input.systolicBp,
    'mmHg',
    recordedAtIso,
    ashaWorkerId
  );
  const dia = mergeNumericField(
    current.diastolicBp,
    input.diastolicBp,
    'mmHg',
    recordedAtIso,
    ashaWorkerId
  );
  const wt = mergeNumericField(
    current.weightKg,
    input.weightKg,
    'kg',
    recordedAtIso,
    ashaWorkerId
  );
  const bs = mergeNumericField(
    current.bloodSugarMgDl,
    input.bloodSugarMgDl,
    'mg/dL',
    recordedAtIso,
    ashaWorkerId
  );
  const hb = mergeNumericField(
    current.haemoglobinGdL,
    input.haemoglobinGdL,
    'g/dL',
    recordedAtIso,
    ashaWorkerId
  );
  const hr = mergeNumericField(
    current.heartRateBpm,
    input.heartRateBpm,
    'bpm',
    recordedAtIso,
    ashaWorkerId
  );
  const temp = mergeNumericField(
    current.bodyTempC,
    input.bodyTempC,
    '°C',
    recordedAtIso,
    ashaWorkerId
  );
  const other = mergeOtherField(
    current.otherMeasurements,
    input.otherMeasurements,
    recordedAtIso,
    ashaWorkerId
  );

  const anyChanged =
    sys.changedActual ||
    dia.changedActual ||
    wt.changedActual ||
    bs.changedActual ||
    hb.changedActual ||
    hr.changedActual ||
    temp.changedActual ||
    other.changedActual;

  const anyUpdatedExistingActual =
    sys.wasUpdate ||
    dia.wasUpdate ||
    wt.wasUpdate ||
    bs.wasUpdate ||
    hb.wasUpdate ||
    hr.wasUpdate ||
    temp.wasUpdate ||
    other.wasUpdate;

  return {
    nextMeasurements: {
      systolicBp: sys.entry,
      diastolicBp: dia.entry,
      weightKg: wt.entry,
      bloodSugarMgDl: bs.entry,
      haemoglobinGdL: hb.entry,
      heartRateBpm: hr.entry,
      bodyTempC: temp.entry,
      otherMeasurements: other.entry,
    },
    anyChanged,
    anyUpdatedExistingActual,
  };
}
