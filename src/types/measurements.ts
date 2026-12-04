export type MeasurementStatus =
  | 'estimated_demo'
  | 'pending'
  | 'recorded'
  | 'updated';

export type MeasurementSource =
  | 'synthetic_demo_distribution'
  | 'dataset_source'
  | 'asha_worker_entry'
  | 'asha_worker_update'
  | 'not_recorded';

export interface HealthMeasurementEntry {
  value: number | null;
  unit: string;
  measurementSource: MeasurementSource;
  measurementStatus: MeasurementStatus;
  recordedAt: string | null;
  recordedByAshaId: string | null;
  isSynthetic: boolean;
}

export interface OtherMeasurementEntry extends HealthMeasurementEntry {
  textValue: string | null;
}

export interface PatientHealthMeasurements {
  systolicBp: HealthMeasurementEntry;
  diastolicBp: HealthMeasurementEntry;
  weightKg: HealthMeasurementEntry;
  bloodSugarMgDl: HealthMeasurementEntry;
  haemoglobinGdL: HealthMeasurementEntry;
  heartRateBpm: HealthMeasurementEntry;
  bodyTempC: HealthMeasurementEntry;
  otherMeasurements: OtherMeasurementEntry;
}

export interface HealthMeasurementsEditInput {
  measurementDate: string;
  systolicBp: string;
  diastolicBp: string;
  weightKg: string;
  bloodSugarMgDl: string;
  haemoglobinGdL: string;
  heartRateBpm: string;
  bodyTempC: string;
  otherMeasurements: string;
  notes?: string;
}

export const MEASUREMENT_STATUS_LABELS: Record<MeasurementStatus, string> = {
  estimated_demo: 'Baseline estimate',
  pending: 'Awaiting measurement',
  recorded: 'Recorded by ASHA',
  updated: 'Updated',
};

function emptyEntry(unit: string): HealthMeasurementEntry {
  return {
    value: null,
    unit,
    measurementSource: 'not_recorded',
    measurementStatus: 'pending',
    recordedAt: null,
    recordedByAshaId: null,
    isSynthetic: false,
  };
}

/**
 * Default initial measurement structure for newly registered real mothers.
 * Never fabricates clinical readings.
 */
export function createPendingMeasurements(): PatientHealthMeasurements {
  return {
    systolicBp: emptyEntry('mmHg'),
    diastolicBp: emptyEntry('mmHg'),
    weightKg: emptyEntry('kg'),
    bloodSugarMgDl: emptyEntry('mg/dL'),
    haemoglobinGdL: emptyEntry('g/dL'),
    heartRateBpm: emptyEntry('bpm'),
    bodyTempC: emptyEntry('°C'),
    otherMeasurements: {
      ...emptyEntry('text'),
      textValue: null,
    },
  };
}
