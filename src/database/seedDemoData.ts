import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type { MotherDbRecord } from '@/database/schema';
import {
  buildMotherRecordsFromCsv,
  computeReferenceRiskDistributions,
} from '@/services/datasetImportService';
import { buildDemoAshaWorkers } from '@/utils/ashaAllocation';
import {
  generateEstimatedDemoMeasurements,
  SeededRandom,
} from '@/utils/syntheticGenerator';
import maternalDatasetCsv from '../../maternal_dataset.csv?raw';
import maternalRiskDatasetCsv from '../../Maternal Health Risk Data Set.csv?raw';

const SEED_FLAG_KEY = 'devSeedDatasetPhase2A4Completed';
const SEED_REFERENCE_ISO = '2026-12-05T09:00:00.000Z';

/**
 * Computes statistical reference distributions for Maternal Health Risk Data Set.csv
 * without assigning its rows or measurements to individual mothers.
 */
export function buildWorkspaceReferenceRiskSummary() {
  return computeReferenceRiskDistributions(maternalRiskDatasetCsv);
}

/**
 * Builds Phase 2A.4 IndexedDB seed records from maternal_dataset.csv (P001–P609)
 * with complete initial `estimated_demo` measurements and balanced allocation
 * across 61 fictional demo ASHA workers (ASHA001–ASHA061).
 */
export function buildWorkspaceDatasetSeed() {
  const demoWorkers = buildDemoAshaWorkers(61, SEED_REFERENCE_ISO);

  return buildMotherRecordsFromCsv(maternalDatasetCsv, {
    batchId: 'WORKSPACE-DATASET-MATERNAL-V2',
    assignedAshaId: 'ASHA001',
    assignedAshaName: demoWorkers[0].name,
    healthCentre: demoWorkers[0].healthCentre,
    activeWorkers: demoWorkers,
    distributeAcrossWorkers: true,
    dataOrigin: 'dev-seed',
    seed: 20261205,
    referenceDate: new Date(SEED_REFERENCE_ISO),
  });
}

function hasAnyActualMeasurement(m: MotherDbRecord): boolean {
  const lm = m.latestMeasurements;
  if (!lm) return false;
  return (
    lm.systolicBp.measurementStatus === 'recorded' ||
    lm.systolicBp.measurementStatus === 'updated' ||
    lm.weightKg.measurementStatus === 'recorded' ||
    lm.weightKg.measurementStatus === 'updated' ||
    lm.bloodSugarMgDl.measurementStatus === 'recorded' ||
    lm.bloodSugarMgDl.measurementStatus === 'updated' ||
    lm.haemoglobinGdL.measurementStatus === 'recorded' ||
    lm.haemoglobinGdL.measurementStatus === 'updated' ||
    lm.heartRateBpm.measurementStatus === 'recorded' ||
    lm.heartRateBpm.measurementStatus === 'updated' ||
    lm.bodyTempC.measurementStatus === 'recorded' ||
    lm.bodyTempC.measurementStatus === 'updated'
  );
}

/**
 * Seeds the persistent IndexedDB store ONCE with ASHA001–ASHA061 and P001–P609
 * including initial `estimated_demo` measurements on synthetic profiles.
 * Preserves all user-created mothers and actual ASHA measurements unconditionally.
 */
export async function seedDemoDatabaseOnce(): Promise<boolean> {
  await ensureDatabaseOpen();

  return db.transaction(
    'rw',
    [
      db.metadata,
      db.ashaWorkers,
      db.mothers,
      db.antenatalVisits,
      db.appointments,
      db.assignmentHistory,
      db.importBatches,
    ],
    async () => {
      const seedFlag = await db.metadata.get(SEED_FLAG_KEY);
      if (seedFlag?.value === 'true') {
        return false;
      }

      const referenceSummary = buildWorkspaceReferenceRiskSummary();
      await db.metadata.put({
        key: 'referenceRiskDatasetSummary',
        value: JSON.stringify(referenceSummary),
        updatedAt: new Date().toISOString(),
      });

      const existingMothers = await db.mothers.toArray();
      const hasUserCreatedOrActuals = existingMothers.some(
        (m) => m.dataOrigin === 'user-created' || hasAnyActualMeasurement(m)
      );

      if (hasUserCreatedOrActuals) {
        const rng = new SeededRandom(20261205);
        for (const existingMother of existingMothers) {
          if (
            existingMother.isSyntheticDemo &&
            (!existingMother.latestMeasurements ||
              existingMother.latestMeasurements.systolicBp.measurementStatus ===
                'pending')
          ) {
            await db.mothers.put({
              ...existingMother,
              latestMeasurements: generateEstimatedDemoMeasurements(rng, {
                gestationalWeek: existingMother.currentPregnancyWeek,
                careStatus: existingMother.careStatus,
              }),
            });
          }
        }
        await db.metadata.put({
          key: SEED_FLAG_KEY,
          value: 'true',
          updatedAt: new Date().toISOString(),
        });
        return false;
      }

      if (existingMothers.length > 0) {
        await db.mothers.clear();
        await db.antenatalVisits.clear();
        await db.appointments.clear();
        await db.assignmentHistory.clear();
        await db.ashaWorkers.clear();
      }

      const built = buildWorkspaceDatasetSeed();

      if (built.workers.length > 0) {
        await db.ashaWorkers.bulkAdd(built.workers);
      }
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
      await db.importBatches.put(built.importBatch);

      await db.metadata.put({
        key: SEED_FLAG_KEY,
        value: 'true',
        updatedAt: new Date().toISOString(),
      });

      return true;
    }
  );
}
