import type { AccessActor } from '@/repositories/accessControl';
import { motherRepository } from '@/repositories/motherRepository';
import type { AssignmentHistoryDbRecord } from '@/database/schema';
import type { HealthMeasurementsEditInput } from '@/types/measurements';
import type {
  MotherProfileStatus,
  MotherProfileUpdateInput,
  MotherRegistrationInput,
  RegisteredMotherProfile,
} from '@/types/mother';

export const motherService = {
  listByAshaWorker(
    ashaId: string,
    includeArchived = false,
    actor?: AccessActor
  ): Promise<RegisteredMotherProfile[]> {
    return motherRepository.getPatientsByAshaWorker(
      ashaId,
      actor,
      includeArchived
    );
  },

  getAllPatients(
    actor: AccessActor,
    includeArchived = false
  ): Promise<RegisteredMotherProfile[]> {
    return motherRepository.getAllPatients(actor, includeArchived);
  },

  getPatientByIdAuthorized(
    patientId: string,
    actor: AccessActor
  ): Promise<RegisteredMotherProfile | null> {
    return motherRepository.getPatientById(patientId, actor);
  },

  getByIdForAsha(
    motherId: string,
    ashaId: string
  ): Promise<RegisteredMotherProfile | null> {
    return motherRepository.getMotherByMotherId(motherId, ashaId);
  },

  searchMothers(
    ashaId: string,
    query: string,
    filters?: {
      status?: 'all' | MotherProfileStatus;
      trimester?: 'all' | 'First' | 'Second' | 'Third';
    }
  ): Promise<RegisteredMotherProfile[]> {
    return motherRepository.searchMothers(ashaId, query, filters);
  },

  registerMother(
    input: MotherRegistrationInput,
    actor?: AccessActor | null
  ): Promise<RegisteredMotherProfile> {
    return motherRepository.createMother(input, actor);
  },

  updateMother(
    motherId: string,
    ashaId: string,
    updates: MotherProfileUpdateInput,
    actor?: AccessActor
  ): Promise<RegisteredMotherProfile> {
    return motherRepository.updateMother(motherId, ashaId, updates, actor);
  },

  archiveMother(
    motherId: string,
    ashaId: string,
    actor?: AccessActor
  ): Promise<RegisteredMotherProfile> {
    return motherRepository.archiveMother(motherId, ashaId, actor);
  },

  assignPatientToAsha(
    patientId: string,
    toAshaWorkerId: string,
    actor: AccessActor,
    reason?: string
  ): Promise<RegisteredMotherProfile> {
    return motherRepository.assignPatientToAsha(
      patientId,
      toAshaWorkerId,
      actor,
      reason
    );
  },

  getAssignmentHistory(
    patientId: string,
    actor: AccessActor
  ): Promise<AssignmentHistoryDbRecord[]> {
    return motherRepository.getAssignmentHistoryForPatient(patientId, actor);
  },

  updatePatientMeasurements(
    motherId: string,
    input: HealthMeasurementsEditInput,
    actor: AccessActor
  ): Promise<RegisteredMotherProfile> {
    return motherRepository.updatePatientMeasurements(motherId, input, actor);
  },
};
