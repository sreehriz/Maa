import type { AccessActor } from '@/repositories/accessControl';
import {
  appointmentRepository,
  type CreateAppointmentInput,
} from '@/repositories/appointmentRepository';
import type {
  AppointmentDbRecord,
  AppointmentStatus,
} from '@/database/schema';

export const appointmentService = {
  createAppointment(
    input: CreateAppointmentInput
  ): Promise<AppointmentDbRecord> {
    return appointmentRepository.createAppointment(input);
  },

  listByMother(
    motherId: string,
    ashaId: string
  ): Promise<AppointmentDbRecord[]> {
    return appointmentRepository.getAppointmentsByMother(motherId, ashaId);
  },

  listByAsha(ashaId: string): Promise<AppointmentDbRecord[]> {
    return appointmentRepository.getAppointmentsByAsha(ashaId);
  },

  listAllForSupervisor(actor: AccessActor): Promise<AppointmentDbRecord[]> {
    return appointmentRepository.getAllAppointmentsForSupervisor(actor);
  },

  updateStatus(
    appointmentCode: string,
    ashaId: string,
    status: AppointmentStatus,
    actor?: AccessActor
  ): Promise<AppointmentDbRecord> {
    return appointmentRepository.updateAppointmentStatus(
      appointmentCode,
      ashaId,
      status,
      actor
    );
  },
};
