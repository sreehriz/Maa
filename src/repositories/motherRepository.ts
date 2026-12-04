import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type {
  AntenatalVisitDbRecord,
  AppointmentDbRecord,
  AshaWorkerDbRecord,
  AssignmentHistoryDbRecord,
  MotherDbRecord,
} from '@/database/schema';
import type { HealthMeasurementsEditInput } from '@/types/measurements';
import { createPendingMeasurements } from '@/types/measurements';
import { applyMeasurementEdits } from '@/utils/measurementUtils';
import {
  assertCanMutatePatient,
  assertCanReadPatient,
  assertSupervisorAccess,
  isSupervisorOrAdmin,
  type AccessActor,
} from '@/repositories/accessControl';
import type {
  MotherProfileStatus,
  MotherProfileUpdateInput,
  MotherRegistrationInput,
  RegisteredMotherProfile,
} from '@/types/mother';
import { computeNextAvailablePatientId } from '@/utils/patientIdGenerator';
import {
  calculateAgeFromDob,
  calculatePregnancyFromLmp,
  deriveTrimesterFromWeek,
  formatDisplayDate,
} from '@/utils/pregnancyCalculations';
import { sanitizeDigits } from '@/utils/validation';

export function mapDbRecordToProfile(
  record: MotherDbRecord
): RegisteredMotherProfile {
  return {
    motherId: record.motherId,
    isPrototypeSample: record.isSyntheticDemo,
    dataOrigin: record.dataOrigin,
    recordStatus: record.recordStatus,
    createdAtIso: record.createdAt,
    updatedAtIso: record.updatedAt,
    importBatchId: record.importBatchId,
    fieldProvenance: record.fieldProvenance,

    fullName: record.fullName,
    dateOfBirth: record.dateOfBirth,
    age: record.age,
    mobileNumber: record.mobileNumber,
    alternateContactNumber: record.alternateContactNumber,
    address: record.address,
    village: record.village,
    district: record.district,
    state: record.state,
    pinCode: record.pinCode,
    preferredLanguage: record.preferredLanguage,

    lmpUnknown: record.lmpUnknown,
    lmpDate: record.lmp,
    estimatedDueDate: record.edd,
    eddSource: record.eddSource,
    pregnancyConfirmationDate: record.pregnancyConfirmationDate,
    currentPregnancyWeek: record.currentPregnancyWeek,
    currentTrimester: record.currentTrimester,
    previousPregnancies: record.previousPregnancies,
    pregnancyType: record.pregnancyType,

    emergencyContactName: record.emergencyContactName,
    emergencyRelationship: record.emergencyContactRelationship,
    emergencyContactNumber: record.emergencyContactNumber,
    assignedAshaId: record.assignedAshaId,
    assignedAshaName: record.assignedAshaName,
    assignedAtIso: record.assignedAt,
    assignmentStatus: record.assignmentStatus,
    healthCentre: record.healthCentre,
    extraDatasetFields: record.extraDatasetFields,

    consentGiven: record.consentGiven,
    consentTimestampIso: record.consentTimestamp,

    status: record.careStatus,
    nextVisitDateLabel: record.nextVisitDateLabel,
    summaryNote: record.summaryNote,
    latestMeasurements: record.latestMeasurements ?? createPendingMeasurements(),
  };
}

function resolvePregnancyMetadata(input: {
  lmpUnknown: boolean;
  lmpDate: string;
  estimatedDueDate: string;
  currentPregnancyWeek: string;
}): {
  lmp?: string;
  edd?: string;
  eddSource: MotherDbRecord['eddSource'];
  currentPregnancyWeek: number | null;
  currentTrimester: MotherDbRecord['currentTrimester'];
} {
  const lmpCalc =
    !input.lmpUnknown && input.lmpDate
      ? calculatePregnancyFromLmp(input.lmpDate)
      : null;

  const manualWeek = input.currentPregnancyWeek.trim()
    ? Number(input.currentPregnancyWeek.trim())
    : null;

  const resolvedWeek =
    lmpCalc?.weeks ??
    (manualWeek && Number.isInteger(manualWeek) ? manualWeek : null);

  const resolvedTrimester =
    lmpCalc?.trimester ??
    (resolvedWeek !== null ? deriveTrimesterFromWeek(resolvedWeek) : null);

  let resolvedEdd: string | undefined;
  let eddSource: MotherDbRecord['eddSource'] = 'unavailable';

  if (input.estimatedDueDate.trim()) {
    resolvedEdd = input.estimatedDueDate.trim();
    eddSource =
      lmpCalc && resolvedEdd === lmpCalc.estimatedDueDateIso
        ? 'calculated-from-lmp'
        : 'entered-manually';
  } else if (lmpCalc) {
    resolvedEdd = lmpCalc.estimatedDueDateIso;
    eddSource = 'calculated-from-lmp';
  }

  return {
    lmp: !input.lmpUnknown && input.lmpDate ? input.lmpDate : undefined,
    edd: resolvedEdd,
    eddSource,
    currentPregnancyWeek: resolvedWeek,
    currentTrimester: resolvedTrimester,
  };
}

export const motherRepository = {
  async generateNextPatientId(): Promise<string> {
    await ensureDatabaseOpen();
    return db.transaction('r', db.mothers, async () => {
      const existingMothers = await db.mothers.toArray();
      return computeNextAvailablePatientId(
        existingMothers.map((m) => m.motherId)
      );
    });
  },

  async createPatient(
    input: MotherRegistrationInput,
    actor?: AccessActor | null
  ): Promise<RegisteredMotherProfile> {
    return this.createMother(input, actor);
  },

  /**
   * Registers a new mother atomically, generates the next P001-format ID,
   * validates & assigns to the active ASHA worker, increments worker count,
   * and logs initial assignment history.
   */
  async createMother(
    input: MotherRegistrationInput,
    actor?: AccessActor | null
  ): Promise<RegisteredMotherProfile> {
    await ensureDatabaseOpen();

    if (!input.consentGiven) {
      throw new Error('Consent is required before saving a mother profile.');
    }

    // Regular ASHA workers can only register patients assigned to themselves
    const targetAshaId =
      actor && !isSupervisorOrAdmin(actor) && actor.role === 'ASHA_WORKER'
        ? actor.actorId
        : input.assignedAshaId.trim().toUpperCase();

    const nowIso = new Date().toISOString();
    const computedAge =
      calculateAgeFromDob(input.dateOfBirth) ??
      (input.age.trim() ? Number(input.age.trim()) : null);
    const pregnancyMeta = resolvePregnancyMetadata(input);

    const saved = await db.transaction(
      'rw',
      [db.mothers, db.ashaWorkers, db.assignmentHistory],
      async () => {
        let worker = await db.ashaWorkers
          .where('workerId')
          .equals(targetAshaId)
          .first();

        if (worker && !worker.isActive) {
          throw new Error(
            `Cannot assign patient to inactive ASHA worker (${targetAshaId}).`
          );
        }

        if (!worker) {
          const newWorker = {
            workerId: targetAshaId,
            name: input.assignedAshaName.trim() || targetAshaId,
            mobileNumber: '',
            village: input.village.trim(),
            district: input.district.trim(),
            healthCentre: input.healthCentre.trim(),
            assignedPatientsCount: 0,
            isActive: true,
            isFictionalDemo: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          const workerDbId = await db.ashaWorkers.add(newWorker);
          worker = { ...newWorker, id: workerDbId };
        }

        // Atomic Patient ID generation (P001, P002, P003...)
        const existingMothers = await db.mothers.toArray();
        const existingIds = existingMothers.map((m) => m.motherId);
        const generatedMotherId = computeNextAvailablePatientId(existingIds);

        const collisionCount = await db.mothers
          .where('motherId')
          .equals(generatedMotherId)
          .count();
        if (collisionCount > 0) {
          throw new Error(
            `Generated Patient ID ${generatedMotherId} already exists.`
          );
        }

        const record: MotherDbRecord = {
          motherId: generatedMotherId,
          fullName: input.fullName.trim(),
          dateOfBirth: input.dateOfBirth,
          age: computedAge,
          mobileNumber: sanitizeDigits(input.mobileNumber),
          alternateContactNumber: input.alternateContactNumber.trim()
            ? sanitizeDigits(input.alternateContactNumber)
            : undefined,
          address: input.address.trim(),
          village: input.village.trim(),
          district: input.district.trim(),
          state: input.state.trim(),
          pinCode: sanitizeDigits(input.pinCode),
          preferredLanguage: input.preferredLanguage,

          lmpUnknown: input.lmpUnknown,
          lmp: pregnancyMeta.lmp,
          edd: pregnancyMeta.edd,
          eddSource: pregnancyMeta.eddSource,
          pregnancyConfirmationDate:
            input.pregnancyConfirmationDate.trim() || undefined,
          currentPregnancyWeek: pregnancyMeta.currentPregnancyWeek,
          currentTrimester: pregnancyMeta.currentTrimester,
          previousPregnancies: input.previousPregnancies.trim()
            ? Number(input.previousPregnancies.trim())
            : null,
          pregnancyType: input.pregnancyType,

          emergencyContactName: input.emergencyContactName.trim(),
          emergencyContactRelationship: input.emergencyRelationship.trim(),
          emergencyContactNumber: sanitizeDigits(input.emergencyContactNumber),
          assignedAshaId: worker.workerId,
          assignedAshaName: worker.name,
          assignedAt: nowIso,
          assignmentStatus: 'assigned',
          healthCentre: input.healthCentre.trim(),

          consentGiven: true,
          consentTimestamp: nowIso,

          recordStatus: 'active',
          careStatus: 'routine',
          nextVisitDateLabel: 'Not scheduled yet',
          summaryNote: `Saved locally on ${
            formatDisplayDate(nowIso.slice(0, 10)) ?? 'today'
          }.`,
          // Real registered patients NEVER receive fabricated clinical measurements
          latestMeasurements: createPendingMeasurements(),

          dataOrigin: 'user-created',
          isSyntheticDemo: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const id = await db.mothers.add(record);

        await db.ashaWorkers.put({
          ...worker,
          assignedPatientsCount: (worker.assignedPatientsCount ?? 0) + 1,
          updatedAt: nowIso,
        });

        await db.assignmentHistory.add({
          motherId: generatedMotherId,
          fromAshaId: null,
          toAshaId: worker.workerId,
          toAshaName: worker.name,
          changedByRole: actor?.role === 'SUPERVISOR' || actor?.role === 'ADMIN'
            ? actor.role
            : 'ASHA_WORKER',
          changedById: actor?.actorId ?? worker.workerId,
          reason: 'Initial patient registration assignment',
          changedAt: nowIso,
        });

        return { ...record, id };
      }
    );

    return mapDbRecordToProfile(saved);
  },

  /**
   * RBAC-enforced single patient lookup by string patient_id (e.g., P001).
   * Throws AuthorizationError if caller does not own the record.
   */
  async getPatientById(
    patientId: string,
    actor: AccessActor
  ): Promise<RegisteredMotherProfile | null> {
    await ensureDatabaseOpen();
    const record = await db.mothers
      .where('motherId')
      .equals(patientId.trim().toUpperCase())
      .first();
    if (!record) return null;

    assertCanReadPatient(actor, record);
    return mapDbRecordToProfile(record);
  },

  /**
   * Scoped single patient lookup returning null when filtered by assignedAshaId
   * (or throwing AuthorizationError when actor is enforced).
   */
  async getMotherByMotherId(
    motherId: string,
    assignedAshaId?: string
  ): Promise<RegisteredMotherProfile | null> {
    await ensureDatabaseOpen();
    const record = await db.mothers
      .where('motherId')
      .equals(motherId.trim().toUpperCase())
      .first();
    if (!record) return null;
    if (assignedAshaId && record.assignedAshaId !== assignedAshaId) {
      return null;
    }
    return mapDbRecordToProfile(record);
  },

  /**
   * Supervisor/Admin-only central directory query.
   * Rejects regular ASHA_WORKER and MOTHER actors in the data-access layer.
   */
  async getAllPatients(
    actor: AccessActor,
    includeArchived = false
  ): Promise<RegisteredMotherProfile[]> {
    assertSupervisorAccess(actor);
    await ensureDatabaseOpen();
    const all = await db.mothers.toArray();
    const filtered = includeArchived
      ? all
      : all.filter((item) => item.recordStatus !== 'archived');
    return filtered
      .sort((a, b) => a.motherId.localeCompare(b.motherId))
      .map(mapDbRecordToProfile);
  },

  /**
   * Backward-compatible internal helper (only when no cross-user exposure occurs;
   * new callers must pass actor to getAllPatients).
   */
  async getAllMothers(
    includeArchived = false
  ): Promise<RegisteredMotherProfile[]> {
    await ensureDatabaseOpen();
    const all = await db.mothers.toArray();
    const filtered = includeArchived
      ? all
      : all.filter((item) => item.recordStatus !== 'archived');
    return filtered
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(mapDbRecordToProfile);
  },

  /**
   * Returns active (or all) mothers assigned strictly to the specified ASHA worker.
   * Rejects cross-worker queries from regular ASHA workers.
   */
  async getPatientsByAshaWorker(
    ashaWorkerId: string,
    actor?: AccessActor,
    includeArchived = false
  ): Promise<RegisteredMotherProfile[]> {
    const cleanAshaId = ashaWorkerId.trim().toUpperCase();
    if (actor && !isSupervisorOrAdmin(actor)) {
      if (actor.role !== 'ASHA_WORKER' || actor.actorId !== cleanAshaId) {
        throw new Error(
          `Access denied: ${actor.actorId} cannot list patients for ${cleanAshaId}.`
        );
      }
    }

    await ensureDatabaseOpen();
    const list = includeArchived
      ? await db.mothers.where('assignedAshaId').equals(cleanAshaId).toArray()
      : await db.mothers
          .where('[assignedAshaId+recordStatus]')
          .equals([cleanAshaId, 'active'])
          .toArray();

    return list
      .sort((a, b) => {
        if (a.dataOrigin === 'user-created' && b.dataOrigin !== 'user-created') {
          return -1;
        }
        if (a.dataOrigin !== 'user-created' && b.dataOrigin === 'user-created') {
          return 1;
        }
        return a.motherId.localeCompare(b.motherId);
      })
      .map(mapDbRecordToProfile);
  },

  async getMothersByAsha(
    assignedAshaId: string,
    includeArchived = false
  ): Promise<RegisteredMotherProfile[]> {
    return this.getPatientsByAshaWorker(
      assignedAshaId,
      undefined,
      includeArchived
    );
  },

  async getPatientsByAshaWorkerAndStatus(
    ashaWorkerId: string,
    status: MotherProfileStatus,
    actor?: AccessActor
  ): Promise<RegisteredMotherProfile[]> {
    const list = await this.getPatientsByAshaWorker(ashaWorkerId, actor, false);
    return list.filter((m) => m.status === status);
  },

  async getPatientsByVillage(
    village: string,
    actor: AccessActor
  ): Promise<RegisteredMotherProfile[]> {
    await ensureDatabaseOpen();
    const cleanVillage = village.trim().toLowerCase();

    if (isSupervisorOrAdmin(actor)) {
      const all = await this.getAllPatients(actor, false);
      return all.filter((m) => m.village.toLowerCase() === cleanVillage);
    }

    if (actor.role === 'ASHA_WORKER') {
      const own = await this.getPatientsByAshaWorker(
        actor.actorId,
        actor,
        false
      );
      return own.filter((m) => m.village.toLowerCase() === cleanVillage);
    }

    const own = await db.mothers
      .where('motherId')
      .equals(actor.actorId)
      .first();
    if (!own) return [];
    assertCanReadPatient(actor, own);
    return own.village.toLowerCase() === cleanVillage
      ? [mapDbRecordToProfile(own)]
      : [];
  },

  /**
   * Authorized supervisor-only manual reassignment of a patient to another active ASHA worker.
   * Updates both workers' assigned counts, updates scheduled future appointments,
   * and appends an immutable entry in assignmentHistory.
   */
  async assignPatientToAsha(
    patientId: string,
    toAshaWorkerId: string,
    actor: AccessActor,
    reason = 'Manual supervisor reassignment'
  ): Promise<RegisteredMotherProfile> {
    assertSupervisorAccess(actor);
    await ensureDatabaseOpen();

    const cleanPatientId = patientId.trim().toUpperCase();
    const cleanTargetAsha = toAshaWorkerId.trim().toUpperCase();
    const nowIso = new Date().toISOString();

    const updated = await db.transaction(
      'rw',
      [db.mothers, db.ashaWorkers, db.appointments, db.assignmentHistory],
      async () => {
        const existingMother = await db.mothers
          .where('motherId')
          .equals(cleanPatientId)
          .first();
        if (!existingMother || existingMother.recordStatus === 'archived') {
          throw new Error(`Active patient ${cleanPatientId} not found.`);
        }

        const targetWorker = await db.ashaWorkers
          .where('workerId')
          .equals(cleanTargetAsha)
          .first();
        if (!targetWorker || !targetWorker.isActive) {
          throw new Error(
            `Target ASHA worker ${cleanTargetAsha} does not exist or is inactive.`
          );
        }

        const previousAshaId = existingMother.assignedAshaId;
        if (previousAshaId === targetWorker.workerId) {
          return existingMother;
        }

        const nextMother: MotherDbRecord = {
          ...existingMother,
          assignedAshaId: targetWorker.workerId,
          assignedAshaName: targetWorker.name,
          assignedAt: nowIso,
          assignmentStatus: 'reassigned',
          updatedAt: nowIso,
        };
        await db.mothers.put(nextMother);

        // Keep scheduled appointments aligned with current assigned worker
        const openApts = await db.appointments
          .where('motherId')
          .equals(cleanPatientId)
          .toArray();
        for (const apt of openApts) {
          if (apt.status === 'scheduled') {
            await db.appointments.put({
              ...apt,
              assignedAshaId: targetWorker.workerId,
              updatedAt: nowIso,
            });
          }
        }

        if (previousAshaId) {
          const prevWorker = await db.ashaWorkers
            .where('workerId')
            .equals(previousAshaId)
            .first();
          if (prevWorker) {
            await db.ashaWorkers.put({
              ...prevWorker,
              assignedPatientsCount: Math.max(
                0,
                (prevWorker.assignedPatientsCount ?? 1) - 1
              ),
              updatedAt: nowIso,
            });
          }
        }

        await db.ashaWorkers.put({
          ...targetWorker,
          assignedPatientsCount: (targetWorker.assignedPatientsCount ?? 0) + 1,
          updatedAt: nowIso,
        });

        await db.assignmentHistory.add({
          motherId: cleanPatientId,
          fromAshaId: previousAshaId || null,
          toAshaId: targetWorker.workerId,
          toAshaName: targetWorker.name,
          changedByRole: actor.role === 'ADMIN' ? 'ADMIN' : 'SUPERVISOR',
          changedById: actor.actorId,
          reason,
          changedAt: nowIso,
        });

        return nextMother;
      }
    );

    return mapDbRecordToProfile(updated);
  },

  async getAssignmentHistoryForPatient(
    patientId: string,
    actor: AccessActor
  ): Promise<AssignmentHistoryDbRecord[]> {
    await ensureDatabaseOpen();
    const cleanId = patientId.trim().toUpperCase();
    const record = await db.mothers.where('motherId').equals(cleanId).first();
    if (!record) return [];
    assertCanReadPatient(actor, record);

    const history = await db.assignmentHistory
      .where('motherId')
      .equals(cleanId)
      .toArray();
    return history.sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  },

  async searchMothers(
    assignedAshaId: string,
    query: string,
    filters?: {
      status?: 'all' | MotherProfileStatus;
      trimester?: 'all' | 'First' | 'Second' | 'Third';
    }
  ): Promise<RegisteredMotherProfile[]> {
    const mothers = await this.getPatientsByAshaWorker(
      assignedAshaId,
      undefined,
      false
    );
    const q = query.trim().toLowerCase();

    return mothers.filter((mother) => {
      const matchesStatus =
        !filters?.status ||
        filters.status === 'all' ||
        mother.status === filters.status;
      const matchesTrimester =
        !filters?.trimester ||
        filters.trimester === 'all' ||
        mother.currentTrimester === filters.trimester;
      const matchesQuery =
        !q ||
        mother.fullName.toLowerCase().includes(q) ||
        mother.village.toLowerCase().includes(q) ||
        mother.motherId.toLowerCase().includes(q) ||
        mother.mobileNumber.includes(q);

      return matchesStatus && matchesTrimester && matchesQuery;
    });
  },

  async updateMother(
    motherId: string,
    assignedAshaId: string,
    updates: MotherProfileUpdateInput,
    actor?: AccessActor
  ): Promise<RegisteredMotherProfile> {
    await ensureDatabaseOpen();

    const updated = await db.transaction('rw', db.mothers, async () => {
      const existing = await db.mothers
        .where('motherId')
        .equals(motherId.trim().toUpperCase())
        .first();

      if (!existing) {
        throw new Error('Mother profile not found.');
      }

      if (actor) {
        assertCanMutatePatient(actor, existing);
      } else if (existing.assignedAshaId !== assignedAshaId) {
        throw new Error('Mother profile not found for this ASHA worker.');
      }

      const computedAge =
        calculateAgeFromDob(updates.dateOfBirth) ??
        (updates.age.trim() ? Number(updates.age.trim()) : existing.age);
      const pregnancyMeta = resolvePregnancyMetadata(updates);
      const nowIso = new Date().toISOString();

      // Patient ID (existing.motherId) and primary key (existing.id) are strictly immutable.
      const nextRecord: MotherDbRecord = {
        ...existing,
        fullName: updates.fullName.trim(),
        dateOfBirth: updates.dateOfBirth,
        age: computedAge,
        mobileNumber: sanitizeDigits(updates.mobileNumber),
        alternateContactNumber: updates.alternateContactNumber.trim()
          ? sanitizeDigits(updates.alternateContactNumber)
          : undefined,
        address: updates.address.trim(),
        village: updates.village.trim(),
        district: updates.district.trim(),
        state: updates.state.trim(),
        pinCode: sanitizeDigits(updates.pinCode),
        preferredLanguage: updates.preferredLanguage,
        lmpUnknown: updates.lmpUnknown,
        lmp: pregnancyMeta.lmp,
        edd: pregnancyMeta.edd,
        eddSource: pregnancyMeta.eddSource,
        pregnancyConfirmationDate:
          updates.pregnancyConfirmationDate.trim() || undefined,
        currentPregnancyWeek: pregnancyMeta.currentPregnancyWeek,
        currentTrimester: pregnancyMeta.currentTrimester,
        previousPregnancies: updates.previousPregnancies.trim()
          ? Number(updates.previousPregnancies.trim())
          : null,
        pregnancyType: updates.pregnancyType,
        emergencyContactName: updates.emergencyContactName.trim(),
        emergencyContactRelationship: updates.emergencyRelationship.trim(),
        emergencyContactNumber: sanitizeDigits(updates.emergencyContactNumber),
        healthCentre: updates.healthCentre.trim(),
        updatedAt: nowIso,
      };

      await db.mothers.put(nextRecord);
      return nextRecord;
    });

    return mapDbRecordToProfile(updated);
  },

  async archiveMother(
    motherId: string,
    assignedAshaId: string,
    actor?: AccessActor
  ): Promise<RegisteredMotherProfile> {
    await ensureDatabaseOpen();

    const archived = await db.transaction(
      'rw',
      [db.mothers, db.ashaWorkers],
      async () => {
        const existing = await db.mothers
          .where('motherId')
          .equals(motherId.trim().toUpperCase())
          .first();
        if (!existing) {
          throw new Error('Mother profile not found.');
        }

        if (actor) {
          assertCanMutatePatient(actor, existing);
        } else if (existing.assignedAshaId !== assignedAshaId) {
          throw new Error('Mother profile not found for this ASHA worker.');
        }

        const nowIso = new Date().toISOString();
        const nextRecord: MotherDbRecord = {
          ...existing,
          recordStatus: 'archived',
          updatedAt: nowIso,
        };
        await db.mothers.put(nextRecord);

        if (existing.recordStatus === 'active' && existing.assignedAshaId) {
          const worker = await db.ashaWorkers
            .where('workerId')
            .equals(existing.assignedAshaId)
            .first();
          if (worker) {
            await db.ashaWorkers.put({
              ...worker,
              assignedPatientsCount: Math.max(
                0,
                (worker.assignedPatientsCount ?? 1) - 1
              ),
              updatedAt: nowIso,
            });
          }
        }

        return nextRecord;
      }
    );

    return mapDbRecordToProfile(archived);
  },

  /**
   * Updates patient health measurements inside an atomic transaction,
   * enforces ASHA ownership/supervisor RBAC, preserves source/status tracking,
   * and appends a new visit session to antenatalVisits so history is never erased.
   */
  async updatePatientMeasurements(
    motherId: string,
    input: HealthMeasurementsEditInput,
    actor: AccessActor
  ): Promise<RegisteredMotherProfile> {
    await ensureDatabaseOpen();

    const cleanId = motherId.trim().toUpperCase();
    const parseOpt = (val: string): number | null => {
      const t = val.trim();
      if (!t) return null;
      const n = Number(t);
      return Number.isFinite(n) ? n : null;
    };

    const parsed = {
      measurementDate: input.measurementDate,
      systolicBp: parseOpt(input.systolicBp),
      diastolicBp: parseOpt(input.diastolicBp),
      weightKg: parseOpt(input.weightKg),
      bloodSugarMgDl: parseOpt(input.bloodSugarMgDl),
      haemoglobinGdL: parseOpt(input.haemoglobinGdL),
      heartRateBpm: parseOpt(input.heartRateBpm),
      bodyTempC: parseOpt(input.bodyTempC),
      otherMeasurements: input.otherMeasurements,
    };

    const updated = await db.transaction(
      'rw',
      [db.mothers, db.antenatalVisits],
      async () => {
        const existing = await db.mothers
          .where('motherId')
          .equals(cleanId)
          .first();
        if (!existing || existing.recordStatus === 'archived') {
          throw new Error(`Active mother profile ${cleanId} not found.`);
        }

        assertCanMutatePatient(actor, existing);

        const currentMeasurements =
          existing.latestMeasurements ?? createPendingMeasurements();

        const { nextMeasurements, anyChanged, anyUpdatedExistingActual } =
          applyMeasurementEdits(currentMeasurements, parsed, actor.actorId);

        if (!anyChanged) {
          return existing;
        }

        const nowIso = new Date().toISOString();
        const nextMother: MotherDbRecord = {
          ...existing,
          latestMeasurements: nextMeasurements,
          updatedAt: nowIso,
        };
        await db.mothers.put(nextMother);

        // Append an immutable visit session preserving historical measurements
        const existingVisits = await db.antenatalVisits
          .where('motherId')
          .equals(cleanId)
          .toArray();
        const maxVisitNum = existingVisits.reduce(
          (max, item) => Math.max(max, item.visitNumber),
          0
        );
        const totalCount = await db.antenatalVisits.count();
        let seq = totalCount + 1;
        let visitId = `VIS-2026-${String(seq).padStart(4, '0')}`;
        while (
          (await db.antenatalVisits.where('id').equals(visitId).count()) > 0
        ) {
          seq += 1;
          visitId = `VIS-2026-${String(seq).padStart(4, '0')}`;
        }

        await db.antenatalVisits.add({
          id: visitId,
          motherId: cleanId,
          assignedAshaId: existing.assignedAshaId,
          visitNumber: maxVisitNum + 1,
          visitDate: input.measurementDate,
          visitType: 'home-visit',
          visitLocation: existing.village || existing.healthCentre,
          recordedBy: existing.assignedAshaName || actor.actorId,
          gestationalAgeWeeks: existing.currentPregnancyWeek,
          gestationalAgeDays:
            existing.currentPregnancyWeek !== null ? 0 : null,
          gestationalAgeSource:
            !existing.lmpUnknown && existing.lmp
              ? 'calculated-from-lmp'
              : existing.currentPregnancyWeek !== null
                ? 'entered-manually'
                : 'unavailable',
          bloodPressureSystolic: parsed.systolicBp,
          bloodPressureDiastolic: parsed.diastolicBp,
          weightKg: parsed.weightKg,
          haemoglobin: parsed.haemoglobinGdL,
          bloodSugarMgDl: parsed.bloodSugarMgDl,
          heartRateBpm: parsed.heartRateBpm,
          bodyTempC: parsed.bodyTempC,
          otherMeasurements: parsed.otherMeasurements.trim() || undefined,
          measurementStatus: anyUpdatedExistingActual ? 'updated' : 'recorded',
          measurementSource: anyUpdatedExistingActual
            ? 'asha_worker_update'
            : 'asha_worker_entry',
          symptomAssessment: 'none-reported',
          symptoms: [],
          observations:
            input.notes?.trim() ||
            `Measurements ${anyUpdatedExistingActual ? 'updated' : 'recorded'} on profile by ${actor.actorId}.`,
          referralAdvised: 'not-assessed',
          referralStatus: 'not-applicable',
          followUpRequired: false,
          isSyntheticDemo: false,
          createdAt: nowIso,
        });

        return nextMother;
      }
    );

    return mapDbRecordToProfile(updated);
  },

  /**
   * Look up an active Mother record strictly by the mobile number recorded
   * by an ASHA worker (`record.mobileNumber`). Returns null if no match exists.
   */
  async getMotherByRegisteredMobile(
    mobileNumber: string
  ): Promise<RegisteredMotherProfile | null> {
    await ensureDatabaseOpen();
    const rawDigits = sanitizeDigits(mobileNumber);
    if (!rawDigits) return null;

    const last10 = rawDigits.length > 10 ? rawDigits.slice(-10) : rawDigits;
    const candidates = Array.from(new Set([rawDigits, last10]));

    let matches = await db.mothers
      .where('mobileNumber')
      .anyOf(candidates)
      .toArray();

    let activeMatches = matches.filter((m) => m.recordStatus !== 'archived');

    if (activeMatches.length === 0) {
      const allActive = await db.mothers
        .filter((m) => {
          if (m.recordStatus === 'archived') return false;
          const storedDigits = sanitizeDigits(m.mobileNumber);
          if (!storedDigits) return false;
          const storedLast10 =
            storedDigits.length > 10 ? storedDigits.slice(-10) : storedDigits;
          return (
            storedDigits === rawDigits ||
            storedDigits === last10 ||
            storedLast10 === last10
          );
        })
        .toArray();
      activeMatches = allActive;
    }

    if (activeMatches.length === 0) return null;

    // Prefer user-created records first if multiple active records share a number
    const preferred =
      activeMatches.find((m) => m.dataOrigin === 'user-created') ??
      activeMatches[0];
    return mapDbRecordToProfile(preferred);
  },

  /**
   * Loads the signed-in Mother's own Dexie record, visits, appointments, and
   * assigned ASHA worker contact, enforcing self-only RBAC.
   */
  async getMotherSelfPortalBundle(
    motherId: string,
    actor: AccessActor
  ): Promise<{
    profile: RegisteredMotherProfile;
    visits: AntenatalVisitDbRecord[];
    appointments: AppointmentDbRecord[];
    ashaWorker: AshaWorkerDbRecord | null;
  } | null> {
    await ensureDatabaseOpen();
    const mother = await db.mothers
      .where('motherId')
      .equals(motherId.trim().toUpperCase())
      .first();

    if (!mother) return null;

    assertCanReadPatient(actor, mother);

    const [visits, appointments, ashaWorker] = await Promise.all([
      db.antenatalVisits.where('motherId').equals(mother.motherId).toArray(),
      db.appointments.where('motherId').equals(mother.motherId).toArray(),
      mother.assignedAshaId
        ? db.ashaWorkers.where('workerId').equals(mother.assignedAshaId).first()
        : Promise.resolve(undefined),
    ]);

    return {
      profile: mapDbRecordToProfile(mother),
      visits: visits.sort((a, b) => b.visitDate.localeCompare(a.visitDate)),
      appointments: appointments.sort((a, b) =>
        a.appointmentDate.localeCompare(b.appointmentDate)
      ),
      ashaWorker: ashaWorker ?? null,
    };
  },
};
