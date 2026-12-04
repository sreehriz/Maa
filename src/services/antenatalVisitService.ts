import type { AccessActor } from '@/repositories/accessControl';
import { antenatalVisitRepository } from '@/repositories/antenatalVisitRepository';
import type {
  AntenatalVisit,
  AntenatalVisitFormValues,
  ChronologicalMeasurementEntry,
} from '@/types/antenatalVisit';
import type { RegisteredMotherProfile } from '@/types/mother';

export const antenatalVisitService = {
  listVisitsForMother(
    motherId: string,
    ashaId: string
  ): Promise<AntenatalVisit[]> {
    return antenatalVisitRepository.getVisitsByMother(motherId, ashaId);
  },

  listVisitsForAsha(ashaId: string): Promise<AntenatalVisit[]> {
    return antenatalVisitRepository.getVisitsByAsha(ashaId);
  },

  listAllForSupervisor(actor: AccessActor): Promise<AntenatalVisit[]> {
    return antenatalVisitRepository.getAllVisitsForSupervisor(actor);
  },

  getVisitById(
    motherId: string,
    visitId: string,
    ashaId: string
  ): Promise<AntenatalVisit | null> {
    return antenatalVisitRepository
      .getVisitById(visitId, ashaId)
      .then((visit) =>
        visit && visit.motherId === motherId ? visit : null
      );
  },

  async getNextVisitNumber(motherId: string, ashaId: string): Promise<number> {
    const visits = await antenatalVisitRepository.getVisitsByMother(
      motherId,
      ashaId
    );
    if (visits.length === 0) return 1;
    return visits.reduce((max, v) => Math.max(max, v.visitNumber), 0) + 1;
  },

  recordVisit(
    motherId: string,
    ashaId: string,
    values: AntenatalVisitFormValues,
    actor?: AccessActor
  ): Promise<AntenatalVisit> {
    return antenatalVisitRepository.createVisit(motherId, ashaId, values, actor);
  },

  buildChronologicalMeasurements(
    visits: AntenatalVisit[],
    mothers: RegisteredMotherProfile[]
  ): ChronologicalMeasurementEntry[] {
    const motherNameMap = new Map(
      mothers.map((m) => [m.motherId, m.fullName])
    );

    const entries: ChronologicalMeasurementEntry[] = [];

    for (const visit of visits) {
      // Never surface synthetic demo estimates as factual ASHA-recorded measurements
      if (visit.measurementStatus === 'estimated_demo') {
        continue;
      }
      const motherName =
        motherNameMap.get(visit.motherId) ?? visit.motherId;

      if (
        visit.bloodPressureSystolic !== null &&
        visit.bloodPressureDiastolic !== null
      ) {
        entries.push({
          id: `${visit.id}-bp`,
          visitId: visit.id,
          motherId: visit.motherId,
          motherName,
          visitDate: visit.visitDate,
          visitNumber: visit.visitNumber,
          visitLocation: visit.visitLocation,
          measurementType: 'Blood Pressure',
          formattedValue: `${visit.bloodPressureSystolic}/${visit.bloodPressureDiastolic} mmHg`,
        });
      }

      if (visit.weightKg !== null) {
        entries.push({
          id: `${visit.id}-wt`,
          visitId: visit.id,
          motherId: visit.motherId,
          motherName,
          visitDate: visit.visitDate,
          visitNumber: visit.visitNumber,
          visitLocation: visit.visitLocation,
          measurementType: 'Weight',
          formattedValue: `${visit.weightKg} kg`,
        });
      }

      if (visit.haemoglobin !== null) {
        entries.push({
          id: `${visit.id}-hb`,
          visitId: visit.id,
          motherId: visit.motherId,
          motherName,
          visitDate: visit.visitDate,
          visitNumber: visit.visitNumber,
          visitLocation: visit.visitLocation,
          measurementType: 'Haemoglobin',
          formattedValue: `${visit.haemoglobin} g/dL`,
        });
      }
    }

    return entries;
  },
};
