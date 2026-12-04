import type { AntenatalVisit } from '@/types/antenatalVisit';
import type { PatientHealthMeasurements } from '@/types/measurements';
import type {
  MotherPreferredLanguage,
  MotherProfileStatus,
  PregnancyConfirmationType,
} from '@/types/mother';

export type RecordStatus = 'active' | 'archived';

export type DataOrigin = 'user-created' | 'dev-seed' | 'dataset-import';

export type AssignmentStatus = 'assigned' | 'reassigned' | 'unassigned';

export interface FieldProvenance {
  originalValue: unknown;
  wasMissing: boolean;
  generatedValue?: unknown;
  generationMethod?: string;
  isSynthetic: boolean;
  importBatchId?: string;
}

export interface MotherDbRecord {
  id?: number;
  /** Standard patient identifier: P001, P002, P003... */
  motherId: string;
  fullName: string;
  dateOfBirth: string;
  age: number | null;
  mobileNumber: string;
  alternateContactNumber?: string;
  address: string;
  village: string;
  district: string;
  state: string;
  pinCode: string;
  preferredLanguage: MotherPreferredLanguage;

  // Pregnancy fields
  lmpUnknown: boolean;
  lmp?: string;
  edd?: string;
  eddSource?: 'calculated-from-lmp' | 'entered-manually' | 'unavailable';
  pregnancyConfirmationDate?: string;
  currentPregnancyWeek: number | null;
  currentTrimester: 'First' | 'Second' | 'Third' | null;
  previousPregnancies?: number | null;
  pregnancyType: PregnancyConfirmationType;

  // Support & ASHA assignment
  emergencyContactName: string;
  emergencyContactRelationship: string;
  emergencyContactNumber: string;
  /** Foreign key referencing AshaWorkerDbRecord.workerId */
  assignedAshaId: string;
  /** Display reference copy of ASHA worker name */
  assignedAshaName: string;
  /** Timestamp when mother was assigned to this ASHA worker */
  assignedAt: string;
  assignmentStatus: AssignmentStatus;
  healthCentre: string;

  // Consent
  consentGiven: boolean;
  consentTimestamp: string;

  // Status & lifecycle
  recordStatus: RecordStatus;
  careStatus: MotherProfileStatus;
  nextVisitDateLabel: string;
  summaryNote: string;
  latestMeasurements?: PatientHealthMeasurements;

  // Provenance & timestamps
  dataOrigin: DataOrigin;
  isSyntheticDemo: boolean;
  importBatchId?: string;
  fieldProvenance?: Record<string, FieldProvenance>;
  extraDatasetFields?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AshaWorkerDbRecord {
  id?: number;
  /** Unique ASHA worker identifier: ASHA001, ASHA002... */
  workerId: string;
  name: string;
  mobileNumber: string;
  village: string;
  district: string;
  healthCentre: string;
  assignedPatientsCount: number;
  isActive: boolean;
  /** Marks clearly labelled fictional demonstration accounts */
  isFictionalDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AssignmentHistoryDbRecord {
  id?: number;
  motherId: string;
  fromAshaId: string | null;
  toAshaId: string;
  toAshaName: string;
  changedByRole: 'SYSTEM_IMPORT' | 'ASHA_WORKER' | 'SUPERVISOR' | 'ADMIN';
  changedById: string;
  reason: string;
  changedAt: string;
}

export interface AntenatalVisitDbRecord extends AntenatalVisit {
  dbId?: number;
  isSyntheticDemo?: boolean;
  importBatchId?: string;
}

export type AppointmentStatus =
  | 'scheduled'
  | 'completed'
  | 'missed'
  | 'cancelled';

export interface AppointmentDbRecord {
  id?: number;
  appointmentCode: string;
  motherId: string;
  appointmentDate: string;
  appointmentTime?: string;
  appointmentType: string;
  location: string;
  assignedAshaId: string;
  status: AppointmentStatus;
  notes?: string;
  isSyntheticDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDbRecord {
  id?: number;
  userId: string;
  userRole: 'MOTHER' | 'ASHA_WORKER';
  motherId?: string;
  title: string;
  message: string;
  type: 'info' | 'flagged' | 'reminder';
  isRead: boolean;
  createdAt: string;
}

export type CommunityDeliveryStatus = 'sending' | 'sent-local' | 'failed';

export interface CommunityMessageDbRecord {
  id?: number;
  messageId: string;
  conversationId: string;
  senderAshaWorkerId: string;
  senderName: string;
  messageText: string;
  createdAt: string;
  deliveryStatus: CommunityDeliveryStatus;
  isSynthetic: boolean;
}

export interface ImportBatchDbRecord {
  id?: number;
  batchId: string;
  sourceDataset: string;
  originalRowCount: number;
  processedRowCount: number;
  missingValuesDetected: Record<string, number>;
  syntheticFieldsGeneratedCount: number;
  unknownValuesPreservedCount: number;
  duplicateRecordsCount: number;
  invalidRecordsCount: number;
  rejectedRecordsCount: number;
  unmappedColumns: string[];
  importedAt: string;
}

export interface DbMetadataRecord {
  key: string;
  value: string;
  updatedAt: string;
}

export type MlPredictionInputCompleteness = 'complete' | 'incomplete' | 'invalid';

export type MlPredictionReviewStatus =
  | 'pending-clinician-review'
  | 'protocol-override-active';

export interface MlPredictionDbRecord {
  id?: number;
  predictionId: string;
  patientId: string;
  modelIdentifier:
    | 'patient_high_risk_service'
    | 'maternal_risk_classification_service';
  modelName: string;
  modelVersion: string;
  datasetSource: string;
  predictedCategory: string | null;
  classProbabilities: Record<string, number>;
  predictionTimestamp: string;
  inputCompleteness: MlPredictionInputCompleteness;
  missingFields: string[];
  unverifiedFields: string[];
  validationErrors: string[];
  reviewStatus: MlPredictionReviewStatus;
  origin: 'server-api' | 'local-offline';
  syncStatus: 'local-only' | 'synced';
  experimentalFlag: true;
  validationStatus: 'experimental_not_clinically_validated';
  limitationsNotice: string;
  clinicalGuidance: string;
  experimentalDisclaimer: string;
  protocolOverrideApplied: boolean;
  triggeredDangerSigns: string[];
  declaresPatientSafe: false;
  recordedByActorId: string;
  recordedByRole: string;
}
