import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type { MlPredictionDbRecord } from '@/database/schema';
import {
  assertCanMutatePatient,
  assertCanReadPatient,
  AuthorizationError,
  type AccessActor,
} from '@/repositories/accessControl';

export const mlPredictionRepository = {
  /**
   * Read saved experimental ML screening records for a patient.
   * Stored in `mlPredictions`, isolated from `mothers` and `antenatalVisits`.
   */
  async listByPatient(
    patientId: string,
    actor: AccessActor
  ): Promise<MlPredictionDbRecord[]> {
    await ensureDatabaseOpen();
    const mother = await db.mothers
      .where('motherId')
      .equals(patientId.trim().toUpperCase())
      .first();

    if (!mother) {
      throw new AuthorizationError(
        `Patient ${patientId} not found in local registry.`,
        'FORBIDDEN'
      );
    }

    assertCanReadPatient(actor, mother);

    const rows = await db.mlPredictions
      .where('patientId')
      .equals(mother.motherId)
      .toArray();

    return rows.sort((a, b) =>
      b.predictionTimestamp.localeCompare(a.predictionTimestamp)
    );
  },

  /**
   * Save an experimental ML screening record in `mlPredictions` without altering
   * any confirmed maternal profile or clinical antenatal visit record.
   */
  async savePrediction(
    record: MlPredictionDbRecord,
    actor: AccessActor
  ): Promise<MlPredictionDbRecord> {
    await ensureDatabaseOpen();
    const mother = await db.mothers
      .where('motherId')
      .equals(record.patientId.trim().toUpperCase())
      .first();

    if (!mother) {
      throw new AuthorizationError(
        `Cannot save prediction: patient ${record.patientId} not found.`,
        'FORBIDDEN'
      );
    }

    assertCanMutatePatient(actor, mother);

    const safeRecord: MlPredictionDbRecord = {
      ...record,
      patientId: mother.motherId,
      experimentalFlag: true,
      validationStatus: 'experimental_not_clinically_validated',
      declaresPatientSafe: false,
      syncStatus: record.syncStatus ?? 'local-only',
    };

    const id = await db.mlPredictions.add(safeRecord);
    return { ...safeRecord, id };
  },
};
