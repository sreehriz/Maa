import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type { AntenatalVisitDbRecord } from '@/database/schema';
import {
  assertSupervisorAccess,
  isSupervisorOrAdmin,
  type AccessActor,
} from '@/repositories/accessControl';
import type {
  AntenatalVisit,
  AntenatalVisitFormValues,
} from '@/types/antenatalVisit';
import { createPendingMeasurements } from '@/types/measurements';
import { applyMeasurementEdits } from '@/utils/measurementUtils';
import {
  calculatePregnancyFromLmp,
  formatDisplayDate,
} from '@/utils/pregnancyCalculations';

function sortNewestFirst(items: AntenatalVisitDbRecord[]): AntenatalVisit[] {
  return [...items]
    .sort((a, b) => {
      if (a.visitDate !== b.visitDate) {
        return b.visitDate.localeCompare(a.visitDate);
      }
      if (a.visitNumber !== b.visitNumber) {
        return b.visitNumber - a.visitNumber;
      }
      return b.createdAt.localeCompare(a.createdAt);
    })
    .map((item) => ({
      ...item,
      symptoms: [...item.symptoms],
    }));
}

export const antenatalVisitRepository = {
  async createVisit(
    motherId: string,
    assignedAshaId: string,
    values: AntenatalVisitFormValues,
    actor?: AccessActor
  ): Promise<AntenatalVisit> {
    await ensureDatabaseOpen();

    return db.transaction(
      'rw',
      [db.mothers, db.antenatalVisits, db.appointments],
      async () => {
        const mother = await db.mothers
          .where('motherId')
          .equals(motherId)
          .first();

        if (
          !mother ||
          mother.recordStatus === 'archived' ||
          (!isSupervisorOrAdmin(actor) &&
            mother.assignedAshaId !== assignedAshaId)
        ) {
          throw new Error(
            'Cannot record visit: active mother profile not found for this ASHA worker.'
          );
        }

        const existingVisits = await db.antenatalVisits
          .where('motherId')
          .equals(motherId)
          .toArray();
        const maxVisitNum = existingVisits.reduce(
          (max, item) => Math.max(max, item.visitNumber),
          0
        );
        const visitNumber = maxVisitNum + 1;

        const allVisitsCount = await db.antenatalVisits.count();
        let seq = allVisitsCount + 1;
        let visitId = `VIS-2026-${String(seq).padStart(4, '0')}`;
        while ((await db.antenatalVisits.where('id').equals(visitId).count()) > 0) {
          seq += 1;
          visitId = `VIS-2026-${String(seq).padStart(4, '0')}`;
        }

        const nowIso = new Date().toISOString();

        const parsedWeeks = values.gestationalAgeWeeks.trim()
          ? Number(values.gestationalAgeWeeks.trim())
          : null;
        const parsedDays = values.gestationalAgeDays.trim()
          ? Number(values.gestationalAgeDays.trim())
          : null;

        let gestationalAgeSource: AntenatalVisit['gestationalAgeSource'] =
          'unavailable';
        if (parsedWeeks !== null) {
          const lmpRef =
            !mother.lmpUnknown && mother.lmp
              ? calculatePregnancyFromLmp(mother.lmp)
              : null;
          gestationalAgeSource =
            lmpRef && lmpRef.weeks === parsedWeeks
              ? 'calculated-from-lmp'
              : 'entered-manually';
        }

        const sys = values.bloodPressureSystolic.trim()
          ? Number(values.bloodPressureSystolic.trim())
          : null;
        const dia = values.bloodPressureDiastolic.trim()
          ? Number(values.bloodPressureDiastolic.trim())
          : null;
        const weight = values.weightKg.trim()
          ? Number(values.weightKg.trim())
          : null;
        const hb = values.haemoglobin.trim()
          ? Number(values.haemoglobin.trim())
          : null;

        const currentMotherMeasurements =
          mother.latestMeasurements ?? createPendingMeasurements();
        const {
          nextMeasurements,
          anyChanged,
          anyUpdatedExistingActual,
        } = applyMeasurementEdits(
          currentMotherMeasurements,
          {
            measurementDate: values.visitDate,
            systolicBp: sys,
            diastolicBp: dia,
            weightKg: weight,
            bloodSugarMgDl: null,
            haemoglobinGdL: hb,
            heartRateBpm: null,
            bodyTempC: null,
            otherMeasurements: values.otherMeasurements,
          },
          assignedAshaId
        );

        const newVisit: AntenatalVisitDbRecord = {
          id: visitId,
          motherId,
          assignedAshaId,
          visitNumber,
          visitDate: values.visitDate,
          visitType: values.visitType,
          visitLocation: values.visitLocation.trim(),
          recordedBy: values.recordedBy.trim(),

          gestationalAgeWeeks: parsedWeeks,
          gestationalAgeDays: parsedDays,
          gestationalAgeSource,

          bloodPressureSystolic: sys,
          bloodPressureDiastolic: dia,
          weightKg: weight,
          haemoglobin: hb,
          otherMeasurements: values.otherMeasurements.trim() || undefined,
          measurementStatus: anyChanged
            ? anyUpdatedExistingActual
              ? 'updated'
              : 'recorded'
            : undefined,
          measurementSource: anyChanged
            ? anyUpdatedExistingActual
              ? 'asha_worker_update'
              : 'asha_worker_entry'
            : undefined,

          symptomAssessment: values.symptomAssessment,
          symptoms:
            values.symptomAssessment === 'symptoms-present'
              ? [...values.symptoms]
              : [],
          symptomNotes: values.symptomNotes.trim() || undefined,

          observations: values.observations.trim() || undefined,
          mothersConcerns: values.mothersConcerns.trim() || undefined,
          workerNotes: values.workerNotes.trim() || undefined,
          informationCommunicated:
            values.informationCommunicated.trim() || undefined,

          referralAdvised: values.referralAdvised,
          referralReason:
            values.referralAdvised === 'yes'
              ? values.referralReason.trim() || undefined
              : undefined,
          referralDestination:
            values.referralAdvised === 'yes'
              ? values.referralDestination.trim() || undefined
              : undefined,
          referralDate:
            values.referralAdvised === 'yes'
              ? values.referralDate.trim() || undefined
              : undefined,
          referralStatus:
            values.referralAdvised === 'yes'
              ? values.referralStatus === 'not-applicable'
                ? 'pending'
                : values.referralStatus
              : 'not-applicable',

          followUpRequired: values.followUpRequired,
          nextFollowUpDate: values.followUpRequired
            ? values.nextFollowUpDate.trim() || undefined
            : undefined,
          followUpPurpose: values.followUpRequired
            ? values.followUpPurpose.trim() || undefined
            : undefined,
          followUpNotes: values.followUpRequired
            ? values.followUpNotes.trim() || undefined
            : undefined,

          createdAt: nowIso,
          isSyntheticDemo: false,
        };

        await db.antenatalVisits.add(newVisit);

        // Keep mother's cached latestMeasurements and optional follow-up synced atomically
        const motherUpdates: Partial<typeof mother> = {};
        if (anyChanged) {
          motherUpdates.latestMeasurements = nextMeasurements;
          motherUpdates.updatedAt = nowIso;
        }

        if (newVisit.followUpRequired && newVisit.nextFollowUpDate) {
          const formattedNext =
            formatDisplayDate(newVisit.nextFollowUpDate) ??
            newVisit.nextFollowUpDate;
          motherUpdates.nextVisitDateLabel = formattedNext;
          motherUpdates.updatedAt = nowIso;

          const totalApts = await db.appointments.count();
          let aptSeq = totalApts + 1;
          let aptCode = `APT-2026-${String(aptSeq).padStart(4, '0')}`;
          while (
            (await db.appointments
              .where('appointmentCode')
              .equals(aptCode)
              .count()) > 0
          ) {
            aptSeq += 1;
            aptCode = `APT-2026-${String(aptSeq).padStart(4, '0')}`;
          }

          await db.appointments.add({
            appointmentCode: aptCode,
            motherId,
            appointmentDate: newVisit.nextFollowUpDate,
            appointmentType: newVisit.followUpPurpose || 'Antenatal Follow-up',
            location: mother.healthCentre,
            assignedAshaId,
            status: 'scheduled',
            notes: newVisit.followUpNotes,
            isSyntheticDemo: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        if (Object.keys(motherUpdates).length > 0) {
          await db.mothers.put({
            ...mother,
            ...motherUpdates,
          });
        }

        return { ...newVisit, symptoms: [...newVisit.symptoms] };
      }
    );
  },

  async getVisitById(
    visitId: string,
    assignedAshaId: string
  ): Promise<AntenatalVisit | null> {
    await ensureDatabaseOpen();
    const visit = await db.antenatalVisits.where('id').equals(visitId).first();
    if (!visit || visit.assignedAshaId !== assignedAshaId) {
      return null;
    }
    return { ...visit, symptoms: [...visit.symptoms] };
  },

  async getVisitsByMother(
    motherId: string,
    assignedAshaId: string
  ): Promise<AntenatalVisit[]> {
    await ensureDatabaseOpen();
    const list = await db.antenatalVisits
      .where('motherId')
      .equals(motherId)
      .toArray();
    const scoped = list.filter((item) => item.assignedAshaId === assignedAshaId);
    return sortNewestFirst(scoped);
  },

  async getVisitsByAsha(assignedAshaId: string): Promise<AntenatalVisit[]> {
    await ensureDatabaseOpen();
    const list = await db.antenatalVisits
      .where('assignedAshaId')
      .equals(assignedAshaId)
      .toArray();
    return sortNewestFirst(list);
  },

  async getAllVisitsForSupervisor(actor: AccessActor): Promise<AntenatalVisit[]> {
    assertSupervisorAccess(actor);
    await ensureDatabaseOpen();
    const list = await db.antenatalVisits.toArray();
    return sortNewestFirst(list);
  },

  async getLatestVisit(
    motherId: string,
    assignedAshaId: string
  ): Promise<AntenatalVisit | null> {
    const visits = await this.getVisitsByMother(motherId, assignedAshaId);
    return visits[0] ?? null;
  },

  async updateVisit(
    visitId: string,
    assignedAshaId: string,
    updates: Partial<
      Pick<
        AntenatalVisit,
        | 'observations'
        | 'workerNotes'
        | 'informationCommunicated'
        | 'referralStatus'
      >
    >
  ): Promise<AntenatalVisit> {
    await ensureDatabaseOpen();

    return db.transaction('rw', db.antenatalVisits, async () => {
      const existing = await db.antenatalVisits
        .where('id')
        .equals(visitId)
        .first();
      if (!existing || existing.assignedAshaId !== assignedAshaId) {
        throw new Error('Antenatal visit not found.');
      }

      const next: AntenatalVisitDbRecord = {
        ...existing,
        ...updates,
      };
      await db.antenatalVisits.put(next);
      return { ...next, symptoms: [...next.symptoms] };
    });
  },
};
