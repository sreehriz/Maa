import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type {
  AppointmentDbRecord,
  AppointmentStatus,
} from '@/database/schema';
import {
  assertSupervisorAccess,
  isSupervisorOrAdmin,
  type AccessActor,
} from '@/repositories/accessControl';

export interface CreateAppointmentInput {
  motherId: string;
  appointmentDate: string;
  appointmentTime?: string;
  appointmentType: string;
  location: string;
  assignedAshaId: string;
  notes?: string;
}

export const appointmentRepository = {
  async createAppointment(
    input: CreateAppointmentInput
  ): Promise<AppointmentDbRecord> {
    await ensureDatabaseOpen();

    return db.transaction('rw', [db.mothers, db.appointments], async () => {
      const mother = await db.mothers
        .where('motherId')
        .equals(input.motherId)
        .first();
      if (!mother || mother.assignedAshaId !== input.assignedAshaId) {
        throw new Error(
          'Cannot create appointment: mother profile not found for this ASHA worker.'
        );
      }

      const count = await db.appointments.count();
      let seq = count + 1;
      let code = `APT-2026-${String(seq).padStart(4, '0')}`;
      while (
        (await db.appointments.where('appointmentCode').equals(code).count()) >
        0
      ) {
        seq += 1;
        code = `APT-2026-${String(seq).padStart(4, '0')}`;
      }

      const nowIso = new Date().toISOString();
      const record: AppointmentDbRecord = {
        appointmentCode: code,
        motherId: input.motherId,
        appointmentDate: input.appointmentDate,
        appointmentTime: input.appointmentTime,
        appointmentType: input.appointmentType.trim(),
        location: input.location.trim(),
        assignedAshaId: input.assignedAshaId,
        status: 'scheduled',
        notes: input.notes?.trim() || undefined,
        isSyntheticDemo: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const id = await db.appointments.add(record);
      return { ...record, id };
    });
  },

  async getAppointmentsByMother(
    motherId: string,
    assignedAshaId: string
  ): Promise<AppointmentDbRecord[]> {
    await ensureDatabaseOpen();
    const list = await db.appointments
      .where('motherId')
      .equals(motherId)
      .toArray();
    return list
      .filter((item) => item.assignedAshaId === assignedAshaId)
      .sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate));
  },

  async getAppointmentsByAsha(
    assignedAshaId: string
  ): Promise<AppointmentDbRecord[]> {
    await ensureDatabaseOpen();
    const list = await db.appointments
      .where('assignedAshaId')
      .equals(assignedAshaId)
      .toArray();
    return list.sort((a, b) =>
      a.appointmentDate.localeCompare(b.appointmentDate)
    );
  },

  async getAllAppointmentsForSupervisor(
    actor: AccessActor
  ): Promise<AppointmentDbRecord[]> {
    assertSupervisorAccess(actor);
    await ensureDatabaseOpen();
    const list = await db.appointments.toArray();
    return list.sort((a, b) =>
      a.appointmentDate.localeCompare(b.appointmentDate)
    );
  },

  async updateAppointmentStatus(
    appointmentCode: string,
    assignedAshaId: string,
    status: AppointmentStatus,
    actor?: AccessActor
  ): Promise<AppointmentDbRecord> {
    await ensureDatabaseOpen();

    return db.transaction('rw', db.appointments, async () => {
      const existing = await db.appointments
        .where('appointmentCode')
        .equals(appointmentCode)
        .first();
      if (
        !existing ||
        (!isSupervisorOrAdmin(actor) &&
          existing.assignedAshaId !== assignedAshaId)
      ) {
        throw new Error('Appointment record not found.');
      }

      const updated: AppointmentDbRecord = {
        ...existing,
        status,
        updatedAt: new Date().toISOString(),
      };
      await db.appointments.put(updated);
      return updated;
    });
  },
};
