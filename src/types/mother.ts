export type MotherNavSection =
  | 'overview'
  | 'assistant'
  | 'pregnancy'
  | 'records'
  | 'appointments'
  | 'notifications'
  | 'asha'
  | 'profile';

export type MetricAccentTone = 'pink' | 'peach' | 'rose' | 'cream';

export interface PregnancyOverviewData {
  currentWeek: number;
  totalWeeks: number;
  trimesterLabel: string;
  trimesterIndex: 1 | 2 | 3;
  estimatedDueDate: string;
  encouragingMessage: string;
}

export interface HealthMetricItem {
  id: 'blood-pressure' | 'weight' | 'haemoglobin' | 'next-checkup';
  label: string;
  value: string;
  sublabel: string;
  recordedDate?: string;
  tone: MetricAccentTone;
}

export interface AppointmentItem {
  id: string;
  title: string;
  dateTime: string;
  location: string;
  ashaWorkerName: string;
  visitNote: string;
  statusLabel: string;
}

export interface TrimesterStage {
  id: 'first' | 'second' | 'third';
  trimesterNumber: 1 | 2 | 3;
  title: string;
  weekRange: string;
  description: string;
  milestones: string[];
}

export interface HealthUpdateItem {
  id: string;
  recordType: string;
  date: string;
  value: string;
  recordedBy: string;
}

export interface AshaContactData {
  name: string;
  initials: string;
  roleTitle: string;
  areaLabel: string;
  phonePlaceholder: string;
  availabilityNote: string;
}

export type ReminderCategory = 'info' | 'urgent';

export interface ReminderItem {
  id: string;
  title: string;
  description: string;
  dateLabel: string;
  category: ReminderCategory;
  unread?: boolean;
}

export interface MotherProfileData {
  fullName: string;
  initials: string;
  registeredMobile: string;
  villageCluster: string;
  preferredLanguage: string;
  mcpCardRef: string;
}

/* =========================================================
 * PHASE 1C.1 — ASHA Mother Registration & Profile Types
 * ========================================================= */

import type { PatientHealthMeasurements } from '@/types/measurements';

export type MotherProfileStatus = 'routine' | 'follow-up' | 'flagged';

export type PregnancyConfirmationType =
  | 'not-confirmed'
  | 'single'
  | 'multiple';

export type MotherPreferredLanguage =
  | 'Hindi'
  | 'English'
  | 'Kannada'
  | 'Marathi'
  | 'Tamil'
  | 'Telugu'
  | 'Bengali'
  | 'Other';

export interface RegisteredMotherProfile {
  /** Standard patient identifier: P001, P002, P003... */
  motherId: string;
  isPrototypeSample: boolean;
  dataOrigin: 'user-created' | 'dev-seed' | 'dataset-import';
  recordStatus: 'active' | 'archived';
  createdAtIso: string;
  updatedAtIso: string;
  importBatchId?: string;
  fieldProvenance?: Record<
    string,
    {
      originalValue: unknown;
      wasMissing: boolean;
      generatedValue?: unknown;
      generationMethod?: string;
      isSynthetic: boolean;
      importBatchId?: string;
    }
  >;

  // Section A: Personal Information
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

  // Section B: Pregnancy Information (missing/unknown preserved safely)
  lmpUnknown: boolean;
  lmpDate?: string;
  estimatedDueDate?: string;
  eddSource?: 'calculated-from-lmp' | 'entered-manually' | 'unavailable';
  pregnancyConfirmationDate?: string;
  currentPregnancyWeek: number | null;
  currentTrimester: 'First' | 'Second' | 'Third' | null;
  previousPregnancies?: number | null;
  pregnancyType: PregnancyConfirmationType;

  // Section C: Contact & Support Information
  emergencyContactName: string;
  emergencyRelationship: string;
  emergencyContactNumber: string;
  assignedAshaId: string;
  assignedAshaName: string;
  assignedAtIso?: string;
  assignmentStatus?: 'assigned' | 'reassigned' | 'unassigned';
  healthCentre: string;
  extraDatasetFields?: Record<string, unknown>;

  // Section D: Consent
  consentGiven: boolean;
  consentTimestampIso: string;

  // Dashboard display metadata
  status: MotherProfileStatus;
  nextVisitDateLabel: string;
  summaryNote: string;
  latestMeasurements?: PatientHealthMeasurements;
}

export interface MotherRegistrationInput {
  fullName: string;
  dateOfBirth: string;
  age: string;
  mobileNumber: string;
  alternateContactNumber: string;
  address: string;
  village: string;
  district: string;
  state: string;
  pinCode: string;
  preferredLanguage: MotherPreferredLanguage;

  lmpUnknown: boolean;
  lmpDate: string;
  estimatedDueDate: string;
  pregnancyConfirmationDate: string;
  currentPregnancyWeek: string;
  previousPregnancies: string;
  pregnancyType: PregnancyConfirmationType;

  emergencyContactName: string;
  emergencyRelationship: string;
  emergencyContactNumber: string;
  assignedAshaId: string;
  assignedAshaName: string;
  healthCentre: string;

  consentGiven: boolean;
}

export type MotherProfileUpdateInput = Pick<
  MotherRegistrationInput,
  | 'fullName'
  | 'dateOfBirth'
  | 'age'
  | 'mobileNumber'
  | 'alternateContactNumber'
  | 'address'
  | 'village'
  | 'district'
  | 'state'
  | 'pinCode'
  | 'preferredLanguage'
  | 'lmpUnknown'
  | 'lmpDate'
  | 'estimatedDueDate'
  | 'pregnancyConfirmationDate'
  | 'currentPregnancyWeek'
  | 'previousPregnancies'
  | 'pregnancyType'
  | 'emergencyContactName'
  | 'emergencyRelationship'
  | 'emergencyContactNumber'
  | 'healthCentre'
>;
