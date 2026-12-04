import type {
  MeasurementSource,
  MeasurementStatus,
} from '@/types/measurements';

export type VisitType =
  | 'home-visit'
  | 'health-centre-visit'
  | 'hospital-visit'
  | 'other';

export type ReportedSymptom =
  | 'headache'
  | 'visual-disturbances'
  | 'swelling'
  | 'fever'
  | 'vomiting'
  | 'abdominal-pain'
  | 'bleeding'
  | 'difficulty-breathing'
  | 'reduced-fetal-movement'
  | 'other';

export type SymptomAssessmentState =
  | 'not-assessed'
  | 'none-reported'
  | 'symptoms-present';

export type ReferralAdvisedStatus = 'yes' | 'no' | 'not-assessed';

export type ReferralStatus = 'pending' | 'completed' | 'not-applicable';

export interface AntenatalVisit {
  id: string;
  motherId: string;
  assignedAshaId: string;
  visitNumber: number;
  visitDate: string;
  visitType: VisitType;
  visitLocation: string;
  recordedBy: string;

  // Section B — Gestational reference at time of visit (does not overwrite mother profile)
  gestationalAgeWeeks: number | null;
  gestationalAgeDays: number | null;
  gestationalAgeSource: 'calculated-from-lmp' | 'entered-manually' | 'unavailable';

  // Section C — Health measurements (nullable when not measured)
  bloodPressureSystolic: number | null;
  bloodPressureDiastolic: number | null;
  weightKg: number | null;
  haemoglobin: number | null;
  bloodSugarMgDl?: number | null;
  heartRateBpm?: number | null;
  bodyTempC?: number | null;
  otherMeasurements?: string;
  measurementStatus?: MeasurementStatus;
  measurementSource?: MeasurementSource;

  // Section D — Reported symptoms (observations, not diagnoses)
  symptomAssessment: SymptomAssessmentState;
  symptoms: ReportedSymptom[];
  symptomNotes?: string;

  // Section E — Observations and notes
  observations?: string;
  mothersConcerns?: string;
  workerNotes?: string;
  informationCommunicated?: string;

  // Section F — Referral information
  referralAdvised: ReferralAdvisedStatus;
  referralReason?: string;
  referralDestination?: string;
  referralDate?: string;
  referralStatus: ReferralStatus;

  // Section G — Follow-up
  followUpRequired: boolean;
  nextFollowUpDate?: string;
  followUpPurpose?: string;
  followUpNotes?: string;

  createdAt: string;
}

export interface AntenatalVisitFormValues {
  visitDate: string;
  visitType: VisitType;
  visitLocation: string;
  recordedBy: string;

  gestationalAgeWeeks: string;
  gestationalAgeDays: string;

  bloodPressureSystolic: string;
  bloodPressureDiastolic: string;
  weightKg: string;
  haemoglobin: string;
  otherMeasurements: string;

  symptomAssessment: SymptomAssessmentState;
  symptoms: ReportedSymptom[];
  symptomNotes: string;

  observations: string;
  mothersConcerns: string;
  workerNotes: string;
  informationCommunicated: string;

  referralAdvised: ReferralAdvisedStatus;
  referralReason: string;
  referralDestination: string;
  referralDate: string;
  referralStatus: ReferralStatus;

  followUpRequired: boolean;
  nextFollowUpDate: string;
  followUpPurpose: string;
  followUpNotes: string;
}

export interface ChronologicalMeasurementEntry {
  id: string;
  visitId: string;
  motherId: string;
  motherName: string;
  visitDate: string;
  visitNumber: number;
  visitLocation: string;
  measurementType: 'Blood Pressure' | 'Weight' | 'Haemoglobin';
  formattedValue: string;
}
