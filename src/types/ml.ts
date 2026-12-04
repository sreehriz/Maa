export type MlServiceName =
  | 'patient_high_risk_service'
  | 'maternal_risk_classification_service';

export type ExperimentalValidationStatus =
  'experimental_not_clinically_validated';

export type MlApiStatus =
  | 'experimental_prediction'
  | 'incomplete_input'
  | 'invalid_input'
  | 'access_denied'
  | 'offline_unavailable'
  | 'network_error'
  | 'service_unavailable';

export interface MlInputValidationResult {
  is_valid: boolean;
  status: 'valid' | 'incomplete_input' | 'invalid_input';
  normalized_features: Record<string, number>;
  missing_fields: string[];
  unverified_fields: string[];
  validation_errors: string[];
  unit_conversions: Record<string, Record<string, unknown>>;
}

export interface MlSafetyAssessment {
  protocol_override_applied: boolean;
  triggered_danger_signs: string[];
  clinical_guidance: string;
  experimental_disclaimer: string;
  diagnosis: null;
  treatment_recommendation: null;
  declares_patient_safe: false;
  requires_clinician_review: true;
}

export interface MlPredictionResponse {
  service_name: MlServiceName;
  patient_id: string;
  status: MlApiStatus;
  model_name: string;
  model_version: string;
  dataset_source: string;
  validation_status: ExperimentalValidationStatus;
  experimental_flag: true;
  predicted_label: string | null;
  class_probabilities: Record<string, number>;
  validation: MlInputValidationResult | null;
  safety: MlSafetyAssessment | null;
  limitations_notice: string;
  timestamp_utc: string;
  sync_status: 'local-only' | 'synced';
  error_detail?: string;
}

export interface MlModelMetadataCard {
  service_name: MlServiceName;
  model_name: string;
  model_version: string;
  dataset_source: string;
  selected_algorithm: string;
  training_date_utc: string;
  feature_names: string[];
  target_classes: string[];
  validation_status: ExperimentalValidationStatus;
  experimental_flag: true;
  clinically_validated: false;
  limitations_notice: string;
}

export interface MlHealthResponse {
  status: 'ok' | 'degraded';
  services: Record<MlServiceName, 'ready' | 'unavailable'>;
  experimental_flag: true;
  clinically_validated: false;
  validation_status: ExperimentalValidationStatus;
  auth_mode: string;
}

export interface MlModelsListResponse {
  experimental_flag: true;
  clinically_validated: false;
  validation_status: ExperimentalValidationStatus;
  models: MlModelMetadataCard[];
  unavailable_services: string[];
}

export interface MlDevSessionResponse {
  access_token: string;
  token_type: 'bearer';
  expires_in_seconds: number;
  role: string;
  actor_id: string;
  server_assigned_patient_count: number;
  dev_only_auth_adapter: boolean;
  security_notice: string;
}

export type ApprovedDangerSign =
  | 'bleeding'
  | 'convulsions'
  | 'severe_headache'
  | 'visual_disturbances'
  | 'difficulty_breathing'
  | 'high_fever'
  | 'reduced_fetal_movement';

export const APPROVED_DANGER_SIGN_LABELS: Record<ApprovedDangerSign, string> = {
  bleeding: 'Vaginal bleeding',
  convulsions: 'Convulsions / fits',
  severe_headache: 'Severe headache',
  visual_disturbances: 'Blurred vision / visual disturbances',
  difficulty_breathing: 'Difficulty breathing',
  high_fever: 'High fever',
  reduced_fetal_movement: 'Reduced fetal movement',
};
