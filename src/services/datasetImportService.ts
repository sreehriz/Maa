import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type {
  AntenatalVisitDbRecord,
  AppointmentDbRecord,
  AshaWorkerDbRecord,
  AssignmentHistoryDbRecord,
  FieldProvenance,
  ImportBatchDbRecord,
  MotherDbRecord,
} from '@/database/schema';
import type { ReportedSymptom } from '@/types/antenatalVisit';
import type {
  MotherPreferredLanguage,
  MotherProfileStatus,
} from '@/types/mother';
import {
  buildDemoAshaWorkers,
  distributePatientsBalanced,
} from '@/utils/ashaAllocation';
import { computeNextAvailablePatientId } from '@/utils/patientIdGenerator';
import {
  calculateAgeFromDob,
  calculatePregnancyFromLmp,
  deriveTrimesterFromWeek,
  formatDisplayDate,
} from '@/utils/pregnancyCalculations';
import {
  generateConsistentDobFromAge,
  generateEstimatedDemoMeasurements,
  generateSyntheticMobile,
  generateSyntheticVillage,
  generateVariedIndianName,
  SeededRandom,
} from '@/utils/syntheticGenerator';
import { sanitizeDigits } from '@/utils/validation';

export interface RejectedDatasetRow {
  rowNumber: number;
  patientId: string;
  reason: string;
}

export interface DatasetInspectionReport {
  rowCount: number;
  columns: string[];
  missingCounts: Record<string, number>;
  duplicatePatientIds: string[];
  unmappedColumns: string[];
  rejectedPreviewCount: number;
}

export interface DatasetImportSummary {
  batchId: string;
  importedCount: number;
  skippedDuplicateCount: number;
  rejectedCount: number;
  rejectedRecords: RejectedDatasetRow[];
  generatedIdsCount: number;
  syntheticFieldsFilledCount: number;
  createdVisitsCount: number;
}

export interface RiskVitalSample {
  age: number;
  systolicBp: number;
  diastolicBp: number;
  bloodSugarMmol: number;
  bodyTempF: number;
  heartRateBpm: number;
  riskLevel: 'high risk' | 'mid risk' | 'low risk';
}

const MISSING_TOKENS = new Set([
  '',
  'null',
  'na',
  'n/a',
  'nan',
  'none',
  'undefined',
  '-',
]);

const ADMISSION_REASON_LABELS: Record<string, string> = {
  LP: 'Labour Pain (LP)',
  PE: 'Pre-eclampsia (PE)',
  Eclampsia: 'Eclampsia',
  APH: 'Antepartum Hemorrhage (APH)',
  Other: 'Other clinical reason',
  Unknown: 'Not documented',
};

const DELIVERY_MODE_LABELS: Record<string, string> = {
  NVD: 'Normal Vaginal Delivery (NVD)',
  'C/S': 'Cesarean Section (C/S)',
  Unknown: 'Unknown',
};

function isMissingValue(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  return MISSING_TOKENS.has(String(raw).trim().toLowerCase());
}

/**
 * Simple RFC-4180-compatible CSV parser for browser File/text inputs.
 */
export function parseCsvRows(csvText: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const lines: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    if (ch === '"') {
      if (inQuotes && csvText[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      if (current.trim().length > 0) lines.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) lines.push(current);

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const splitRow = (line: string): string[] => {
    const cols: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = !quoted;
        }
      } else if (ch === ',' && !quoted) {
        cols.push(cell.trim());
        cell = '';
      } else {
        cell += ch;
      }
    }
    cols.push(cell.trim());
    return cols;
  };

  const headers = splitRow(lines[0]);
  const rows = lines.slice(1).map((line) => {
    const cells = splitRow(line);
    const rowObj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rowObj[h] = cells[idx] ?? '';
    });
    return rowObj;
  });

  return { headers, rows };
}

/**
 * Parses Maternal Health Risk Data Set.csv into indexed vitals buckets for cohort pairing.
 */
export function parseRiskVitalsPool(riskCsvText: string): RiskVitalSample[] {
  const { rows } = parseCsvRows(riskCsvText);
  const samples: RiskVitalSample[] = [];
  for (const row of rows) {
    const age = Number(row.Age ?? row.age);
    const systolicBp = Number(row.SystolicBP ?? row.systolicbp);
    const diastolicBp = Number(row.DiastolicBP ?? row.diastolicbp);
    const bloodSugarMmol = Number(row.BS ?? row.bs);
    const bodyTempF = Number(row.BodyTemp ?? row.bodytemp);
    const heartRateBpm = Number(row.HeartRate ?? row.heartrate);
    const rawLevel = String(row.RiskLevel ?? row.risklevel ?? '')
      .trim()
      .toLowerCase();
    const riskLevel: RiskVitalSample['riskLevel'] =
      rawLevel === 'high risk'
        ? 'high risk'
        : rawLevel === 'mid risk'
          ? 'mid risk'
          : 'low risk';

    if (
      Number.isFinite(age) &&
      Number.isFinite(systolicBp) &&
      Number.isFinite(diastolicBp) &&
      Number.isFinite(heartRateBpm)
    ) {
      samples.push({
        age,
        systolicBp,
        diastolicBp,
        bloodSugarMmol: Number.isFinite(bloodSugarMmol) ? bloodSugarMmol : 7.0,
        bodyTempF: Number.isFinite(bodyTempF) ? bodyTempF : 98,
        heartRateBpm,
        riskLevel,
      });
    }
  }
  return samples;
}

const KNOWN_COLUMN_ALIASES = new Set([
  'patient_id',
  'motherid',
  'mother_id',
  'id',
  'full_name',
  'fullname',
  'name',
  'age',
  'mother_age_years',
  'dob',
  'date_of_birth',
  'mobile',
  'mobile_number',
  'phone',
  'village',
  'district',
  'state',
  'pin_code',
  'pincode',
  'address',
  'preferred_language',
  'language',
  'lmp',
  'edd',
  'pregnancy_week',
  'gestational_week',
  'gestational_age_weeks',
  'previous_pregnancies',
  'parity',
  'gravida',
  'anc_visits',
  'admission_reason',
  'delivery_mode',
  'baby_condition',
  'baby_sex',
  'birth_weight_grams',
  'apgar_score',
  'high_risk',
  'systolicbp',
  'diastolicbp',
  'bs',
  'bodytemp',
  'heartrate',
  'risklevel',
  'asha_worker_id',
  'asha_id',
  'assignedashaid',
  'asha_worker_name',
  'asha_name',
]);

export function inspectCsvDataset(csvText: string): DatasetInspectionReport {
  const { headers, rows } = parseCsvRows(csvText);
  const missingCounts: Record<string, number> = {};
  headers.forEach((h) => {
    missingCounts[h] = 0;
  });

  const seenIds = new Set<string>();
  const duplicateIds = new Set<string>();
  let rejectedPreviewCount = 0;

  for (const row of rows) {
    for (const h of headers) {
      if (isMissingValue(row[h])) {
        missingCounts[h] += 1;
      }
    }
    const rawId =
      row.patient_id || row.mother_id || row.motherId || row.id || '';
    const cleanId = rawId.trim().toUpperCase();
    if (cleanId) {
      if (seenIds.has(cleanId)) {
        duplicateIds.add(cleanId);
      }
      seenIds.add(cleanId);
    }

    const rawAge = row.mother_age_years || row.age || row.Age || '';
    if (rawAge.trim() && !Number.isFinite(Number(rawAge))) {
      rejectedPreviewCount += 1;
    }
  }

  const unmappedColumns = headers.filter(
    (h) => !KNOWN_COLUMN_ALIASES.has(h.trim().toLowerCase())
  );

  return {
    rowCount: rows.length,
    columns: headers,
    missingCounts,
    duplicatePatientIds: Array.from(duplicateIds),
    unmappedColumns,
    rejectedPreviewCount,
  };
}

function addDaysIso(baseDate: Date, deltaDays: number): string {
  const copy = new Date(baseDate.getTime());
  copy.setDate(copy.getDate() + deltaDays);
  return copy.toISOString().slice(0, 10);
}

export interface ReferenceRiskDistributionSummary {
  datasetName: string;
  rowCount: number;
  hasPatientIdentifier: boolean;
  riskLevelCounts: Record<string, number>;
  numericStats: Record<
    string,
    { min: number; median: number; max: number; count: number }
  >;
}

/**
 * Computes statistical summaries for the standalone Maternal Health Risk Data Set.csv
 * without attaching its anonymized rows to individual mothers.
 */
export function computeReferenceRiskDistributions(
  riskCsvText: string
): ReferenceRiskDistributionSummary {
  const { headers, rows } = parseCsvRows(riskCsvText);
  const riskLevelCounts: Record<string, number> = {};
  const fields = [
    'Age',
    'SystolicBP',
    'DiastolicBP',
    'BS',
    'BodyTemp',
    'HeartRate',
  ] as const;

  const collected: Record<string, number[]> = {};
  for (const f of fields) collected[f] = [];

  for (const row of rows) {
    const level = (row.RiskLevel ?? '').trim().toLowerCase() || 'unknown';
    riskLevelCounts[level] = (riskLevelCounts[level] ?? 0) + 1;
    for (const f of fields) {
      const val = Number(row[f]);
      if (Number.isFinite(val)) collected[f].push(val);
    }
  }

  const numericStats: ReferenceRiskDistributionSummary['numericStats'] = {};
  for (const f of fields) {
    const sorted = [...collected[f]].sort((a, b) => a - b);
    if (sorted.length === 0) continue;
    const mid = Math.floor(sorted.length / 2);
    const median =
      sorted.length % 2 === 0
        ? Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2))
        : sorted[mid];
    numericStats[f] = {
      min: sorted[0],
      median,
      max: sorted[sorted.length - 1],
      count: sorted.length,
    };
  }

  return {
    datasetName: 'Maternal Health Risk Data Set.csv',
    rowCount: rows.length,
    hasPatientIdentifier: headers.some((h) =>
      ['patient_id', 'mother_id', 'id'].includes(h.trim().toLowerCase())
    ),
    riskLevelCounts,
    numericStats,
  };
}

export interface BuiltDatasetBundle {
  mothers: MotherDbRecord[];
  visits: AntenatalVisitDbRecord[];
  appointments: AppointmentDbRecord[];
  workers: AshaWorkerDbRecord[];
  assignmentHistory: AssignmentHistoryDbRecord[];
  importBatch: ImportBatchDbRecord;
  skippedDuplicateCount: number;
  rejectedRecords: RejectedDatasetRow[];
  generatedIdsCount: number;
  syntheticFieldsFilledCount: number;
  unknownValuesPreservedCount: number;
}

/**
 * Pure mapper converting parsed CSV rows (maternal_dataset.csv and/or Maternal Health Risk Data Set.csv)
 * into schema-compliant IndexedDB records with field-level provenance, logical consistency,
 * and balanced ~10-per-ASHA allocation when workers are supplied or distributed.
 */
export function buildMotherRecordsFromCsv(
  csvText: string,
  options: {
    batchId: string;
    assignedAshaId: string;
    assignedAshaName: string;
    healthCentre: string;
    activeWorkers?: AshaWorkerDbRecord[];
    distributeAcrossWorkers?: boolean;
    existingIds?: Set<string>;
    existingAllocatedIds?: string[];
    startingVisitSequence?: number;
    startingAppointmentSequence?: number;
    riskVitalsPool?: RiskVitalSample[];
    dataOrigin?: MotherDbRecord['dataOrigin'];
    seed?: number;
    referenceDate?: Date;
  }
): BuiltDatasetBundle {
  const { headers, rows } = parseCsvRows(csvText);
  if (rows.length === 0) {
    throw new Error('The selected dataset contains no data rows.');
  }

  const rng = new SeededRandom(options.seed ?? 20261205);
  const referenceDate = options.referenceDate ?? new Date('2026-12-05T09:00:00.000Z');
  const existingIds = new Set(options.existingIds ?? []);
  const allocatedIdsList = [...(options.existingAllocatedIds ?? [])];

  const mothers: MotherDbRecord[] = [];
  const visits: AntenatalVisitDbRecord[] = [];
  const appointments: AppointmentDbRecord[] = [];
  const rejectedRecords: RejectedDatasetRow[] = [];

  let skippedDuplicateCount = 0;
  let generatedIdsCount = 0;
  let syntheticFieldsFilledCount = 0;
  let unknownValuesPreservedCount = 0;
  let visitSeq = options.startingVisitSequence ?? 1;

  const missingValuesDetected: Record<string, number> = {};
  headers.forEach((h) => {
    missingValuesDetected[h] = 0;
  });
  let aptSeq = options.startingAppointmentSequence ?? 1;

  const nowIso = referenceDate.toISOString();

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const normalized = new Map<string, string>();
    headers.forEach((h) => {
      normalized.set(h.trim().toLowerCase(), row[h] ?? '');
    });

    const getVal = (...keys: string[]): string => {
      for (const k of keys) {
        const val = normalized.get(k);
        if (val !== undefined && !isMissingValue(val)) return val.trim();
      }
      return '';
    };

    for (const h of headers) {
      if (isMissingValue(row[h])) {
        missingValuesDetected[h] += 1;
      }
    }

    const rawPatientId = getVal('patient_id', 'mother_id', 'motherid', 'id');
    let finalPatientId = rawPatientId.toUpperCase();

    // Validate row values before allocating ID
    const rawAgeCheck = getVal('mother_age_years', 'age');
    if (rawAgeCheck && (!Number.isFinite(Number(rawAgeCheck)) || Number(rawAgeCheck) < 10 || Number(rawAgeCheck) > 65)) {
      rejectedRecords.push({
        rowNumber: rowIndex + 2,
        patientId: finalPatientId || '(blank)',
        reason: `Invalid maternal age "${rawAgeCheck}"`,
      });
      continue;
    }

    const rawWeekCheck = getVal('gestational_age_weeks', 'pregnancy_week', 'gestational_week');
    if (rawWeekCheck && (!Number.isFinite(Number(rawWeekCheck)) || Number(rawWeekCheck) < 1 || Number(rawWeekCheck) > 45)) {
      rejectedRecords.push({
        rowNumber: rowIndex + 2,
        patientId: finalPatientId || '(blank)',
        reason: `Invalid gestational weeks "${rawWeekCheck}"`,
      });
      continue;
    }

    if (finalPatientId) {
      if (existingIds.has(finalPatientId)) {
        skippedDuplicateCount += 1;
        continue;
      }
    } else {
      finalPatientId = computeNextAvailablePatientId(allocatedIdsList);
      generatedIdsCount += 1;
    }

    existingIds.add(finalPatientId);
    allocatedIdsList.push(finalPatientId);

    const rowExplicitAshaId = getVal(
      'asha_worker_id',
      'asha_id',
      'assignedashaid'
    ).toUpperCase();
    const rowExplicitAshaName = getVal('asha_worker_name', 'asha_name');

    const fieldProvenance: Record<string, FieldProvenance> = {};

    // 1. Name (synthetic pool when dataset is anonymized as P001-P609)
    const rawName = getVal('full_name', 'fullname', 'name');
    let fullName = rawName;
    if (!fullName) {
      fullName = generateVariedIndianName(rng);
      syntheticFieldsFilledCount += 1;
      fieldProvenance.fullName = {
        originalValue: null,
        wasMissing: true,
        generatedValue: fullName,
        generationMethod: 'seeded-indian-name-pool',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
    } else {
      fieldProvenance.fullName = {
        originalValue: rawName,
        wasMissing: false,
        isSynthetic: false,
        importBatchId: options.batchId,
      };
    }

    // 2. Age & DOB consistency (supports mother_age_years from maternal_dataset.csv & Age from Risk Data Set)
    const rawAge = getVal('mother_age_years', 'age');
    const rawDob = getVal('date_of_birth', 'dob');
    let age: number | null =
      rawAge && Number.isFinite(Number(rawAge)) ? Math.round(Number(rawAge)) : null;
    let dateOfBirth = rawDob;

    if (!dateOfBirth && age !== null && age >= 10 && age <= 60) {
      dateOfBirth = generateConsistentDobFromAge(age, rng, referenceDate);
      syntheticFieldsFilledCount += 1;
      fieldProvenance.dateOfBirth = {
        originalValue: null,
        wasMissing: true,
        generatedValue: dateOfBirth,
        generationMethod: 'derived-consistent-with-age',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
    } else if (dateOfBirth && age === null) {
      age = calculateAgeFromDob(dateOfBirth, referenceDate);
    } else if (!dateOfBirth && age === null) {
      age = rng.intBetween(20, 34);
      dateOfBirth = generateConsistentDobFromAge(age, rng, referenceDate);
      syntheticFieldsFilledCount += 2;
      fieldProvenance.age = {
        originalValue: null,
        wasMissing: true,
        generatedValue: age,
        generationMethod: 'seeded-maternal-age-range',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
      fieldProvenance.dateOfBirth = {
        originalValue: null,
        wasMissing: true,
        generatedValue: dateOfBirth,
        generationMethod: 'derived-consistent-with-age',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
    }

    // 3. Mobile & location
    const rawMobile = sanitizeDigits(getVal('mobile_number', 'mobile', 'phone'));
    const mobileNumber =
      rawMobile.length === 10 ? rawMobile : generateSyntheticMobile(rng);
    if (rawMobile.length !== 10) {
      syntheticFieldsFilledCount += 1;
      fieldProvenance.mobileNumber = {
        originalValue: rawMobile || null,
        wasMissing: true,
        generatedValue: mobileNumber,
        generationMethod: 'seeded-indian-mobile',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
    }

    const rawVillage = getVal('village');
    const village = rawVillage || generateSyntheticVillage(rng);
    if (!rawVillage) {
      syntheticFieldsFilledCount += 1;
      fieldProvenance.village = {
        originalValue: null,
        wasMissing: true,
        generatedValue: village,
        generationMethod: 'seeded-cluster-village',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
    }

    // 4. Gestational age & Data Dictionary fields
    const rawLmp = getVal('lmp');
    const rawEdd = getVal('edd');
    const rawWeek = getVal(
      'gestational_age_weeks',
      'pregnancy_week',
      'gestational_week'
    );
    const parsedWeek =
      rawWeek && Number.isFinite(Number(rawWeek))
        ? Math.min(42, Math.max(4, Math.round(Number(rawWeek))))
        : null;

    let lmpIso = rawLmp;
    let eddIso = rawEdd;
    let eddSource: MotherDbRecord['eddSource'] = 'unavailable';

    if (lmpIso) {
      const calc = calculatePregnancyFromLmp(lmpIso, referenceDate);
      if (calc) {
        eddIso = rawEdd || calc.estimatedDueDateIso;
        eddSource = rawEdd ? 'entered-manually' : 'calculated-from-lmp';
      }
    } else if (parsedWeek !== null) {
      lmpIso = addDaysIso(referenceDate, -(parsedWeek * 7));
      const calc = calculatePregnancyFromLmp(lmpIso, referenceDate);
      eddIso = rawEdd || calc?.estimatedDueDateIso || addDaysIso(referenceDate, (40 - parsedWeek) * 7);
      eddSource = 'calculated-from-lmp';
      syntheticFieldsFilledCount += 2;
      fieldProvenance.lmp = {
        originalValue: null,
        wasMissing: true,
        generatedValue: lmpIso,
        generationMethod: 'derived-consistent-with-gestational-age',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
      fieldProvenance.edd = {
        originalValue: null,
        wasMissing: true,
        generatedValue: eddIso,
        generationMethod: 'derived-consistent-with-gestational-age',
        isSynthetic: true,
        importBatchId: options.batchId,
      };
    }

    const weekNum =
      parsedWeek ??
      (lmpIso ? calculatePregnancyFromLmp(lmpIso, referenceDate)?.weeks ?? null : null);

    const rawParity = getVal('parity', 'previous_pregnancies');
    const previousPregnancies =
      rawParity && Number.isFinite(Number(rawParity)) ? Math.round(Number(rawParity)) : null;

    const rawGravida = getVal('gravida');
    const gravida =
      rawGravida && Number.isFinite(Number(rawGravida)) ? Math.round(Number(rawGravida)) : null;

    const rawAncVisits = getVal('anc_visits');
    const ancVisitsCount =
      rawAncVisits && Number.isFinite(Number(rawAncVisits))
        ? Math.round(Number(rawAncVisits))
        : null;

    const admissionReason = getVal('admission_reason');
    const deliveryMode = getVal('delivery_mode');
    const babyCondition = getVal('baby_condition');
    const babySex = getVal('baby_sex');
    const rawBirthWeight = getVal('birth_weight_grams');
    const rawApgar = getVal('apgar_score');
    const rawHighRisk = getVal('high_risk');
    const rawRiskLevel = getVal('risklevel');

    const isMultiple =
      babySex === 'Multiple_Mixed' || babySex === 'Multiple_Unspecified';

    // Determine status strictly from recorded dataset attributes (no ML prediction)
    const highRiskFlag =
      rawHighRisk.toLowerCase() === 'yes' ||
      rawRiskLevel.toLowerCase() === 'high risk';
    let careStatus: MotherProfileStatus = 'routine';
    if (highRiskFlag) {
      careStatus = 'flagged';
    } else if (
      rawRiskLevel.toLowerCase() === 'mid risk' ||
      (ancVisitsCount !== null && ancVisitsCount <= 2)
    ) {
      careStatus = 'follow-up';
    }

    const noteParts: string[] = [];
    if (admissionReason) {
      noteParts.push(
        `Register admission: ${ADMISSION_REASON_LABELS[admissionReason] ?? admissionReason}`
      );
    }
    if (gravida !== null || previousPregnancies !== null) {
      noteParts.push(
        `Gravida ${gravida ?? '—'} · Parity ${previousPregnancies ?? '—'} · ANC ${ancVisitsCount ?? '—'}`
      );
    }
    if (deliveryMode) {
      noteParts.push(
        `Delivery: ${DELIVERY_MODE_LABELS[deliveryMode] ?? deliveryMode}${babyCondition ? ` (${babyCondition})` : ''}`
      );
    }
    if (rawBirthWeight) {
      noteParts.push(`Birth wt: ${rawBirthWeight} g`);
    }
    if (rawApgar) {
      noteParts.push(`APGAR: ${rawApgar}/10`);
    }
    if (rawHighRisk) {
      noteParts.push(`Hospital register high_risk: ${rawHighRisk}`);
    } else if (rawRiskLevel) {
      noteParts.push(`Dataset risk label: ${rawRiskLevel}`);
    }

    const extraDatasetFields: Record<string, unknown> = {
      sourceDataset: rawRiskLevel && !rawHighRisk ? 'Maternal Health Risk Data Set.csv' : 'maternal_dataset.csv',
    };
    if (gravida !== null) extraDatasetFields.gravida = gravida;
    if (ancVisitsCount !== null) extraDatasetFields.anc_visits = ancVisitsCount;
    if (admissionReason) extraDatasetFields.admission_reason = admissionReason;
    if (deliveryMode) extraDatasetFields.delivery_mode = deliveryMode;
    if (babyCondition) extraDatasetFields.baby_condition = babyCondition;
    if (babySex) extraDatasetFields.baby_sex = babySex;
    extraDatasetFields.birth_weight_grams = rawBirthWeight ? Number(rawBirthWeight) : null;
    extraDatasetFields.apgar_score = rawApgar ? Number(rawApgar) : null;
    if (rawHighRisk) extraDatasetFields.high_risk = rawHighRisk;
    if (rawRiskLevel) extraDatasetFields.RiskLevel = rawRiskLevel;

    headers.forEach((h) => {
      if (!KNOWN_COLUMN_ALIASES.has(h.trim().toLowerCase())) {
        extraDatasetFields[h] = row[h] ?? null;
      }
    });

    if (extraDatasetFields.birth_weight_grams === null) {
      unknownValuesPreservedCount += 1;
    }
    if (extraDatasetFields.apgar_score === null) {
      unknownValuesPreservedCount += 1;
    }

    // Only use measurements explicitly present on the same verified CSV row.
    // Never cross-merge Maternal Health Risk Data Set rows onto maternal_dataset.csv patients.
    const directSystolic = getVal('systolicbp');
    const directDiastolic = getVal('diastolicbp');
    const directBs = getVal('bs');
    const directTemp = getVal('bodytemp');
    const directHr = getVal('heartrate');

    const systolicBp: number | null = directSystolic ? Number(directSystolic) : null;
    const diastolicBp: number | null = directDiastolic ? Number(directDiastolic) : null;
    const bsVal: number | null = directBs ? Number(directBs) : null;
    const tempFVal: number | null = directTemp ? Number(directTemp) : null;
    const hrVal: number | null = directHr ? Number(directHr) : null;

    const shouldCreateVisit =
      systolicBp !== null || (ancVisitsCount !== null && ancVisitsCount > 0);
    const visitDateIso = addDaysIso(referenceDate, -(rng.intBetween(3, 24)));
    let nextFollowUpDateIso = '';

    // Schedule active upcoming follow-up appointments for flagged/follow-up cases (capped neatly on seed)
    const shouldScheduleApt =
      careStatus !== 'routine' || rowIndex < 15;
    if (shouldScheduleApt && appointments.length < 36) {
      const offsetDays = careStatus === 'flagged' ? rng.intBetween(0, 4) : rng.intBetween(3, 14);
      nextFollowUpDateIso = addDaysIso(referenceDate, offsetDays);
      const aptCode = `APT-2026-${String(aptSeq).padStart(4, '0')}`;
      aptSeq += 1;

      appointments.push({
        appointmentCode: aptCode,
        motherId: finalPatientId,
        appointmentDate: nextFollowUpDateIso,
        appointmentTime: rng.pick(['09:30 AM', '10:30 AM', '11:30 AM', '03:00 PM']),
        appointmentType:
          careStatus === 'flagged'
            ? 'Priority Antenatal Follow-up'
            : 'Routine Antenatal Check-up',
        location:
          careStatus === 'flagged' ? options.healthCentre : `${village} Anganwadi`,
        assignedAshaId: options.assignedAshaId,
        status: 'scheduled',
        notes:
          admissionReason && admissionReason !== 'Unknown'
            ? `Follow-up aligned with register note (${ADMISSION_REASON_LABELS[admissionReason] ?? admissionReason}).`
            : undefined,
        isSyntheticDemo: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const nextVisitDateLabel = nextFollowUpDateIso
      ? (formatDisplayDate(nextFollowUpDateIso) ?? nextFollowUpDateIso)
      : 'Not scheduled yet';

    const otherDemoNote =
      admissionReason && admissionReason !== 'Unknown'
        ? `Register note: ${ADMISSION_REASON_LABELS[admissionReason] ?? admissionReason}`
        : undefined;

    const demoMeasurements = generateEstimatedDemoMeasurements(rng, {
      gestationalWeek: weekNum,
      careStatus,
      otherNote: otherDemoNote,
    });

    const motherRecord: MotherDbRecord = {
      motherId: finalPatientId,
      fullName,
      dateOfBirth: dateOfBirth || '2000-01-01',
      age,
      mobileNumber,
      address: getVal('address') || `${village} Cluster, ${options.healthCentre}`,
      village,
      district: getVal('district') || 'Mandya',
      state: getVal('state') || 'Karnataka',
      pinCode: sanitizeDigits(getVal('pin_code', 'pincode')) || '571401',
      preferredLanguage:
        (getVal('preferred_language', 'language') as MotherPreferredLanguage) ||
        'Hindi',
      lmpUnknown: !lmpIso,
      lmp: lmpIso || undefined,
      edd: eddIso || undefined,
      eddSource,
      currentPregnancyWeek: weekNum,
      currentTrimester:
        lmpIso && calculatePregnancyFromLmp(lmpIso, referenceDate)
          ? calculatePregnancyFromLmp(lmpIso, referenceDate)!.trimester
          : weekNum !== null
            ? deriveTrimesterFromWeek(weekNum)
            : null,
      previousPregnancies,
      pregnancyType: isMultiple ? 'multiple' : 'single',
      emergencyContactName: 'Family Contact (Dataset Import)',
      emergencyContactRelationship: 'Family Member',
      emergencyContactNumber: generateSyntheticMobile(rng),
      assignedAshaId:
        rowExplicitAshaId ||
        (options.distributeAcrossWorkers ? '' : options.assignedAshaId),
      assignedAshaName: rowExplicitAshaName || options.assignedAshaName,
      assignedAt: nowIso,
      assignmentStatus:
        rowExplicitAshaId || !options.distributeAcrossWorkers
          ? 'assigned'
          : 'unassigned',
      healthCentre: options.healthCentre,
      // Never fabricate legal patient consent
      consentGiven: false,
      consentTimestamp: '',
      recordStatus: 'active',
      careStatus,
      nextVisitDateLabel,
      summaryNote:
        noteParts.length > 0
          ? `${noteParts.join(' • ')}.`
          : `Imported from dataset batch ${options.batchId}.`,
      latestMeasurements: demoMeasurements,
      dataOrigin: options.dataOrigin ?? 'dataset-import',
      isSyntheticDemo: true,
      importBatchId: options.batchId,
      fieldProvenance,
      extraDatasetFields,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    mothers.push(motherRecord);

    if (shouldCreateVisit) {
      const visitId = `VIS-2026-${String(visitSeq).padStart(4, '0')}`;
      visitSeq += 1;

      const symptoms: ReportedSymptom[] = [];
      if (
        admissionReason === 'PE' ||
        admissionReason === 'Eclampsia' ||
        (systolicBp !== null && systolicBp >= 140)
      ) {
        symptoms.push('headache');
      }

      const vitalNotes: string[] = [];
      if (bsVal !== null) vitalNotes.push(`Blood Sugar: ${bsVal} mmol/L`);
      if (tempFVal !== null) vitalNotes.push(`Body Temp: ${tempFVal}°F`);
      if (hrVal !== null) vitalNotes.push(`Heart Rate: ${hrVal} bpm`);
      if (rawRiskLevel) {
        vitalNotes.push(`Recorded RiskLevel: ${rawRiskLevel}`);
      }

      visits.push({
        id: visitId,
        motherId: finalPatientId,
        assignedAshaId: options.assignedAshaId,
        visitNumber: ancVisitsCount && ancVisitsCount > 0 ? ancVisitsCount : 1,
        visitDate: visitDateIso,
        visitType:
          admissionReason && admissionReason !== 'Unknown'
            ? 'hospital-visit'
            : 'health-centre-visit',
        visitLocation: options.healthCentre,
        recordedBy: options.assignedAshaName,
        gestationalAgeWeeks: weekNum,
        gestationalAgeDays: weekNum !== null ? 0 : null,
        gestationalAgeSource: lmpIso ? 'calculated-from-lmp' : 'entered-manually',
        bloodPressureSystolic:
          systolicBp ?? demoMeasurements.systolicBp.value,
        bloodPressureDiastolic:
          diastolicBp ?? demoMeasurements.diastolicBp.value,
        weightKg: demoMeasurements.weightKg.value,
        haemoglobin: demoMeasurements.haemoglobinGdL.value,
        bloodSugarMgDl: demoMeasurements.bloodSugarMgDl.value,
        heartRateBpm: demoMeasurements.heartRateBpm.value,
        bodyTempC: demoMeasurements.bodyTempC.value,
        measurementStatus: 'estimated_demo',
        measurementSource: 'synthetic_demo_distribution',
        otherMeasurements:
          vitalNotes.length > 0
            ? vitalNotes.slice(0, 3).join(' • ')
            : demoMeasurements.otherMeasurements.textValue ?? undefined,
        symptomAssessment:
          symptoms.length > 0 ? 'symptoms-present' : 'none-reported',
        symptoms,
        symptomNotes:
          symptoms.length > 0
            ? 'Hospital register indicator documented (clinical review advised).'
            : undefined,
        observations:
          admissionReason && admissionReason !== 'Unknown'
            ? `Demo baseline record paired with hospital register summary (${ancVisitsCount ?? 1} prior ANC visit(s), admission ${ADMISSION_REASON_LABELS[admissionReason] ?? admissionReason}). Estimated measurements labelled as Demo estimate.`
            : `Demo baseline record paired with hospital register summary (${ancVisitsCount ?? 1} prior ANC visit(s)).`,
        workerNotes:
          vitalNotes.join(' · ') ||
          'Initial demonstration estimates generated from valid maternal domain ranges — update with actual ASHA measurements.',
        referralAdvised: careStatus === 'flagged' ? 'yes' : 'not-assessed',
        referralReason:
          careStatus === 'flagged'
            ? `Dataset register indicator (${rawHighRisk ? 'high_risk=Yes' : rawRiskLevel || 'flagged'}).`
            : undefined,
        referralDestination:
          careStatus === 'flagged' ? options.healthCentre : undefined,
        referralStatus: careStatus === 'flagged' ? 'pending' : 'not-applicable',
        followUpRequired: Boolean(nextFollowUpDateIso),
        nextFollowUpDate: nextFollowUpDateIso || undefined,
        followUpPurpose: nextFollowUpDateIso
          ? 'Antenatal follow-up & measurement check'
          : undefined,
        isSyntheticDemo: true,
        importBatchId: options.batchId,
        createdAt: nowIso,
      });
    }
  }

  const activePoolWorkers =
    options.activeWorkers && options.activeWorkers.length > 0
      ? options.activeWorkers
      : options.distributeAcrossWorkers
        ? buildDemoAshaWorkers(
            Math.max(1, Math.round(mothers.length / 10)),
            nowIso
          )
        : [
            {
              workerId: options.assignedAshaId,
              name: options.assignedAshaName,
              mobileNumber: '',
              village: 'Cluster Central',
              district: 'Mandya',
              healthCentre: options.healthCentre,
              assignedPatientsCount: 0,
              isActive: true,
              isFictionalDemo: true,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ];

  const allocation = distributePatientsBalanced(mothers, activePoolWorkers, {
    batchLabel: options.batchId,
    assignedAtIso: nowIso,
  });

  const motherNameMap = new Map(
    allocation.mothers.map((m) => [m.motherId, m.assignedAshaName])
  );

  // Align every child visit and appointment to the patient's assigned ASHA worker
  const alignedVisits = visits.map((v) => {
    const assignedId =
      allocation.motherToWorkerMap.get(v.motherId) || v.assignedAshaId;
    const assignedName = motherNameMap.get(v.motherId) || v.recordedBy;
    return {
      ...v,
      assignedAshaId: assignedId,
      recordedBy: assignedName,
    };
  });

  const alignedAppointments = appointments.map((apt) => ({
    ...apt,
    assignedAshaId:
      allocation.motherToWorkerMap.get(apt.motherId) || apt.assignedAshaId,
  }));

  const importBatch: ImportBatchDbRecord = {
    batchId: options.batchId,
    sourceDataset: 'maternal_dataset.csv',
    originalRowCount: rows.length,
    processedRowCount: allocation.mothers.length,
    missingValuesDetected,
    syntheticFieldsGeneratedCount: syntheticFieldsFilledCount,
    unknownValuesPreservedCount,
    duplicateRecordsCount: skippedDuplicateCount,
    invalidRecordsCount: rejectedRecords.length,
    rejectedRecordsCount: rejectedRecords.length,
    unmappedColumns: headers.filter(
      (h) => !KNOWN_COLUMN_ALIASES.has(h.trim().toLowerCase())
    ),
    importedAt: nowIso,
  };

  return {
    mothers: allocation.mothers,
    visits: alignedVisits,
    appointments: alignedAppointments,
    workers: allocation.workers,
    assignmentHistory: allocation.assignmentHistory,
    importBatch,
    skippedDuplicateCount,
    rejectedRecords,
    generatedIdsCount,
    syntheticFieldsFilledCount,
    unknownValuesPreservedCount,
  };
}

export async function getImportBatchSummary(
  batchId: string
): Promise<ImportBatchDbRecord | undefined> {
  await ensureDatabaseOpen();
  return db.importBatches.where('batchId').equals(batchId).first();
}

/**
 * Development-only CSV dataset importer writing inside a single atomic Dexie transaction.
 */
export async function importCsvDatasetToIndexedDb(
  csvText: string,
  options: {
    assignedAshaId: string;
    assignedAshaName: string;
    healthCentre: string;
    distributeAcrossWorkers?: boolean;
    seed?: number;
  }
): Promise<DatasetImportSummary> {
  await ensureDatabaseOpen();

  const batchId = `BATCH-${new Date().toISOString().slice(0, 10)}-${options.seed ?? 20261205}`;

  return db.transaction(
    'rw',
    [
      db.mothers,
      db.ashaWorkers,
      db.antenatalVisits,
      db.appointments,
      db.assignmentHistory,
      db.importBatches,
      db.metadata,
    ],
    async () => {
      const existingMothers = await db.mothers.toArray();
      const existingWorkers = await db.ashaWorkers.toArray();
      const existingVisitsCount = await db.antenatalVisits.count();
      const existingAptsCount = await db.appointments.count();

      const existingIds = new Set(
        existingMothers.map((m) => m.motherId.trim().toUpperCase())
      );
      const allocatedIdsList = existingMothers.map((m) => m.motherId);

      const built = buildMotherRecordsFromCsv(csvText, {
        batchId,
        assignedAshaId: options.assignedAshaId,
        assignedAshaName: options.assignedAshaName,
        healthCentre: options.healthCentre,
        activeWorkers: existingWorkers.filter((w) => w.isActive),
        distributeAcrossWorkers: options.distributeAcrossWorkers ?? true,
        existingIds,
        existingAllocatedIds: allocatedIdsList,
        startingVisitSequence: existingVisitsCount + 1,
        startingAppointmentSequence: existingAptsCount + 1,
        dataOrigin: 'dataset-import',
        seed: options.seed ?? 20261205,
      });

      if (built.mothers.length > 0) {
        await db.mothers.bulkAdd(built.mothers);
      }
      if (built.visits.length > 0) {
        await db.antenatalVisits.bulkAdd(built.visits);
      }
      if (built.appointments.length > 0) {
        await db.appointments.bulkAdd(built.appointments);
      }
      if (built.assignmentHistory.length > 0) {
        await db.assignmentHistory.bulkAdd(built.assignmentHistory);
      }
      for (const updatedWorker of built.workers) {
        await db.ashaWorkers.put(updatedWorker);
      }

      await db.importBatches.put(built.importBatch);

      const nowIso = new Date().toISOString();
      await db.metadata.put({
        key: `datasetImport:${batchId}`,
        value: JSON.stringify({
          importedCount: built.mothers.length,
          skippedDuplicateCount: built.skippedDuplicateCount,
          rejectedCount: built.rejectedRecords.length,
          generatedIdsCount: built.generatedIdsCount,
          syntheticFieldsFilledCount: built.syntheticFieldsFilledCount,
          unknownValuesPreservedCount: built.unknownValuesPreservedCount,
          createdVisitsCount: built.visits.length,
          importedAt: nowIso,
        }),
        updatedAt: nowIso,
      });

      return {
        batchId,
        importedCount: built.mothers.length,
        skippedDuplicateCount: built.skippedDuplicateCount,
        rejectedCount: built.rejectedRecords.length,
        rejectedRecords: built.rejectedRecords,
        generatedIdsCount: built.generatedIdsCount,
        syntheticFieldsFilledCount: built.syntheticFieldsFilledCount,
        createdVisitsCount: built.visits.length,
      };
    }
  );
}
