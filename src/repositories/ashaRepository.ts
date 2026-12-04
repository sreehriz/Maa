import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type { AshaWorkerDbRecord } from '@/database/schema';
import { sanitizeDigits } from '@/utils/validation';

export type NewAshaWorkerInput = Omit<
  AshaWorkerDbRecord,
  'id' | 'createdAt' | 'updatedAt' | 'assignedPatientsCount'
> & {
  assignedPatientsCount?: number;
};

export const ashaRepository = {
  async upsertAshaWorker(
    worker: NewAshaWorkerInput
  ): Promise<AshaWorkerDbRecord> {
    await ensureDatabaseOpen();
    const now = new Date().toISOString();

    return db.transaction('rw', db.ashaWorkers, async () => {
      const existing = await db.ashaWorkers
        .where('workerId')
        .equals(worker.workerId.trim().toUpperCase())
        .first();

      if (existing && existing.id !== undefined) {
        const updated: AshaWorkerDbRecord = {
          ...existing,
          ...worker,
          workerId: worker.workerId.trim().toUpperCase(),
          assignedPatientsCount:
            worker.assignedPatientsCount ?? existing.assignedPatientsCount ?? 0,
          updatedAt: now,
        };
        await db.ashaWorkers.put(updated);
        return updated;
      }

      const created: AshaWorkerDbRecord = {
        ...worker,
        workerId: worker.workerId.trim().toUpperCase(),
        assignedPatientsCount: worker.assignedPatientsCount ?? 0,
        createdAt: now,
        updatedAt: now,
      };
      const id = await db.ashaWorkers.add(created);
      return { ...created, id };
    });
  },

  async getAshaWorkerById(
    workerId: string
  ): Promise<AshaWorkerDbRecord | undefined> {
    await ensureDatabaseOpen();
    const cleanId = workerId.trim().toUpperCase();
    return db.ashaWorkers.where('workerId').equals(cleanId).first();
  },

  /** Backward-compatible alias */
  async getAshaByWorkerId(
    workerId: string
  ): Promise<AshaWorkerDbRecord | undefined> {
    return this.getAshaWorkerById(workerId);
  },

  async getAshaByMobileOrId(
    identifier: string
  ): Promise<AshaWorkerDbRecord | undefined> {
    await ensureDatabaseOpen();
    const trimmed = identifier.trim();
    const byId = await this.getAshaWorkerById(trimmed);
    if (byId) return byId;

    const digits = sanitizeDigits(trimmed);
    if (digits.length >= 10) {
      return db.ashaWorkers.where('mobileNumber').equals(digits).first();
    }
    return undefined;
  },

  async listAshaWorkers(activeOnly = false): Promise<AshaWorkerDbRecord[]> {
    await ensureDatabaseOpen();
    const all = await db.ashaWorkers.toArray();
    const filtered = activeOnly ? all.filter((w) => w.isActive) : all;
    return filtered.sort((a, b) => a.workerId.localeCompare(b.workerId));
  },

  async getAssignedPatientCount(workerId: string): Promise<number> {
    await ensureDatabaseOpen();
    const cleanId = workerId.trim().toUpperCase();
    return db.mothers
      .where('[assignedAshaId+recordStatus]')
      .equals([cleanId, 'active'])
      .count();
  },

  async recalculateAssignedCounts(): Promise<void> {
    await ensureDatabaseOpen();

    await db.transaction('rw', [db.ashaWorkers, db.mothers], async () => {
      const workers = await db.ashaWorkers.toArray();
      const activeMothers = await db.mothers
        .where('recordStatus')
        .equals('active')
        .toArray();

      const countsByWorker = new Map<string, number>();
      for (const mother of activeMothers) {
        if (mother.assignedAshaId) {
          countsByWorker.set(
            mother.assignedAshaId,
            (countsByWorker.get(mother.assignedAshaId) ?? 0) + 1
          );
        }
      }

      const now = new Date().toISOString();
      for (const worker of workers) {
        const nextCount = countsByWorker.get(worker.workerId) ?? 0;
        if (worker.assignedPatientsCount !== nextCount) {
          await db.ashaWorkers.put({
            ...worker,
            assignedPatientsCount: nextCount,
            updatedAt: now,
          });
        }
      }
    });
  },
};
