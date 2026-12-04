import Dexie, { type Table } from 'dexie';
import {
  DATABASE_NAME,
  DATABASE_STORES_V1,
  DATABASE_STORES_V2,
  DATABASE_STORES_V3,
  DATABASE_STORES_V5,
  DATABASE_VERSION,
} from '@/database/databaseConfig';
import { createPendingMeasurements } from '@/types/measurements';
import type {
  AntenatalVisitDbRecord,
  AppointmentDbRecord,
  AshaWorkerDbRecord,
  AssignmentHistoryDbRecord,
  CommunityMessageDbRecord,
  DbMetadataRecord,
  ImportBatchDbRecord,
  MotherDbRecord,
  NotificationDbRecord,
  MlPredictionDbRecord,
} from '@/database/schema';

export class MotherDatabase extends Dexie {
  mothers!: Table<MotherDbRecord, number>;
  ashaWorkers!: Table<AshaWorkerDbRecord, number>;
  antenatalVisits!: Table<AntenatalVisitDbRecord, number>;
  appointments!: Table<AppointmentDbRecord, number>;
  notifications!: Table<NotificationDbRecord, number>;
  assignmentHistory!: Table<AssignmentHistoryDbRecord, number>;
  communityMessages!: Table<CommunityMessageDbRecord, number>;
  importBatches!: Table<ImportBatchDbRecord, number>;
  metadata!: Table<DbMetadataRecord, string>;
  mlPredictions!: Table<MlPredictionDbRecord, number>;

  constructor() {
    super(DATABASE_NAME);

    this.version(1).stores({ ...DATABASE_STORES_V1 });

    this.version(2)
      .stores({ ...DATABASE_STORES_V2 })
      .upgrade(async (tx) => {
        await tx
          .table<AshaWorkerDbRecord, number>('ashaWorkers')
          .toCollection()
          .modify((worker) => {
            if (typeof worker.isActive !== 'boolean') {
              worker.isActive = true;
            }
            if (typeof worker.isFictionalDemo !== 'boolean') {
              worker.isFictionalDemo = true;
            }
            if (typeof worker.assignedPatientsCount !== 'number') {
              worker.assignedPatientsCount = 0;
            }
          });

        await tx
          .table<MotherDbRecord, number>('mothers')
          .toCollection()
          .modify((mother) => {
            if (!mother.assignedAt) {
              mother.assignedAt = mother.createdAt || new Date().toISOString();
            }
            if (!mother.assignmentStatus) {
              mother.assignmentStatus = mother.assignedAshaId
                ? 'assigned'
                : 'unassigned';
            }
          });
      });

    this.version(3).stores({ ...DATABASE_STORES_V3 });

    this.version(4)
      .stores({ ...DATABASE_STORES_V3 })
      .upgrade(async (tx) => {
        await tx
          .table<MotherDbRecord, number>('mothers')
          .toCollection()
          .modify((mother) => {
            if (!mother.latestMeasurements) {
              mother.latestMeasurements = createPendingMeasurements();
            }
          });
      });

    this.version(5).stores({ ...DATABASE_STORES_V5 });

    this.version(DATABASE_VERSION)
      .stores({ ...DATABASE_STORES_V5 })
      .upgrade(async (tx) => {
        const cleanDemoLabel = (text: string): string =>
          text
            .replace(/\(Demo ASHA (\d+)\)/g, '(ASHA $1)')
            .replace(/\bDemo ASHA (\d+)\b/g, 'ASHA $1');

        await tx
          .table<AshaWorkerDbRecord, number>('ashaWorkers')
          .toCollection()
          .modify((worker) => {
            if (typeof worker.name === 'string' && worker.name.includes('Demo')) {
              worker.name = cleanDemoLabel(worker.name);
            }
          });

        await tx
          .table<MotherDbRecord, number>('mothers')
          .toCollection()
          .modify((mother) => {
            if (
              typeof mother.assignedAshaName === 'string' &&
              mother.assignedAshaName.includes('Demo')
            ) {
              mother.assignedAshaName = cleanDemoLabel(mother.assignedAshaName);
            }
          });

        await tx
          .table<AntenatalVisitDbRecord, number>('antenatalVisits')
          .toCollection()
          .modify((visit) => {
            if (
              typeof visit.recordedBy === 'string' &&
              visit.recordedBy.includes('Demo')
            ) {
              visit.recordedBy = cleanDemoLabel(visit.recordedBy);
            }
            if (
              typeof visit.observations === 'string' &&
              visit.observations.includes('Demo')
            ) {
              visit.observations = visit.observations
                .replace(/Demo baseline record/g, 'Baseline record')
                .replace(/labelled as Demo estimate/g, 'labelled as Baseline estimate');
            }
            if (
              typeof visit.workerNotes === 'string' &&
              visit.workerNotes.includes('demonstration')
            ) {
              visit.workerNotes = visit.workerNotes.replace(
                /Initial demonstration estimates/g,
                'Initial baseline estimates'
              );
            }
          });
      });
  }
}

export const db = new MotherDatabase();

export function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

export async function ensureDatabaseOpen(): Promise<void> {
  if (!isIndexedDbSupported()) {
    throw new Error(
      'IndexedDB is not available in this browser environment. Local persistence is disabled.'
    );
  }
  if (!db.isOpen()) {
    await db.open();
  }
}

/**
 * Development-only manual reset helper.
 * NEVER called during normal startup, login, or logout.
 */
export async function devOnlyResetDatabase(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.mothers,
      db.ashaWorkers,
      db.antenatalVisits,
      db.appointments,
      db.notifications,
      db.assignmentHistory,
      db.communityMessages,
      db.importBatches,
      db.metadata,
      db.mlPredictions,
    ],
    async () => {
      await db.mothers.clear();
      await db.ashaWorkers.clear();
      await db.antenatalVisits.clear();
      await db.appointments.clear();
      await db.notifications.clear();
      await db.assignmentHistory.clear();
      await db.communityMessages.clear();
      await db.importBatches.clear();
      await db.metadata.clear();
      await db.mlPredictions.clear();
    }
  );
}
