/**
 * Phase 5A Blueprint Contract ONLY (NOT wired into src/ yet).
 *
 * Defines the planned IndexedDB / Dexie store (`mlPredictions`) and local/API
 * boundary so experimental ML screening metadata stays strictly separated from
 * clinical `patients`, `healthMeasurements`, and `ancVisits` tables.
 */

export type ExperimentalValidationStatus = 'experimental_not_clinically_validated';

export type MlSyncStatus = 'local-only' | 'queued-for-sync' | 'synced';

export interface CachedMlScreeningRecord {
  id?: number;
  predictionId: string;
  patientId: string;
  serviceName: 'patient_high_risk_service' | 'maternal_risk_classification_service';
  modelName: string;
  modelVersion: string;
  datasetSource: 'maternal_dataset.csv' | 'Maternal Health Risk Data Set.csv';
  validationStatus: ExperimentalValidationStatus;
  experimentalFlag: true;
  predictedLabel: string | null;
  classProbabilities: Record<string, number>;
  protocolOverrideApplied: boolean;
  requiresClinicianReview: true;
  declaresPatientSafe: false;
  createdAtUtc: string;
  syncStatus: MlSyncStatus;
}

/**
 * Planned Dexie schema migration extension for a future post-validation phase:
 *
 * mlPredictions:
 *   '++id, &predictionId, patientId, serviceName, modelVersion, createdAtUtc, syncStatus'
 *
 * Planned separated backend endpoints (e.g., offline-capable local/FastAPI worker):
 * - POST /api/ml/v1/patient-high-risk
 * - POST /api/ml/v1/maternal-risk
 */
export const DEXIE_ML_PREDICTIONS_INDEX_SPEC =
  '++id, &predictionId, patientId, serviceName, modelVersion, createdAtUtc, syncStatus';
