/**
 * Frontend Offline-First Dexie Data Adapter for MOTHER Agent Tool Connectivity (Stage 2.3).
 *
 * Bridges browser IndexedDB (`MotherHealthcareDB`) cleanly behind RBAC checks while
 * preserving strict runtime separation: Python FastAPI never reads browser IndexedDB directly;
 * authenticated clients synchronize explicitly via PII-minimized sync envelopes.
 */

import { db, ensureDatabaseOpen } from '@/database/MotherDatabase';
import type { AntenatalVisitDbRecord, AppointmentDbRecord, NotificationDbRecord } from '@/database/schema';
import {
  assertCanMutatePatient,
  assertCanReadPatient,
  assertSupervisorAccess,
  isSupervisorOrAdmin,
  type AccessActor,
} from '@/repositories/accessControl';
import { antenatalVisitRepository } from '@/repositories/antenatalVisitRepository';
import { appointmentRepository } from '@/repositories/appointmentRepository';
import { motherRepository } from '@/repositories/motherRepository';
import { notificationRepository } from '@/repositories/notificationRepository';
import type { VisitType } from '@/types/antenatalVisit';

export type AgentSyncStatus = 'local-only' | 'synced' | 'pending-sync' | 'failed-sync';

export interface RedactedAgentPatientSummary {
  patientId: string;
  gestationalWeek: number | null;
  trimester: 'First' | 'Second' | 'Third' | null;
  edd?: string;
  assignedAshaId: string;
  careStatus: string;
  nextVisit: string;
  updatedAtUtc: string;
  syncStatus: AgentSyncStatus;
  missingFields: string[];
}

export interface AgentReminderWriteInput {
  patientId: string;
  title: string;
  dueDate: string;
  notes?: string;
}

export interface AgentAntenatalVisitWriteInput {
  patientId: string;
  visitDate: string;
  visitType: VisitType;
  systolicBp: number | null;
  diastolicBp: number | null;
  weightKg: number | null;
  observations?: string;
}

export interface OfflineVisitSyncPayload {
  client_record_id: string;
  patient_id: string;
  visit_date: string;
  visit_type: VisitType;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  weight_kg: number | null;
  observations: string;
  client_updated_at_utc: string;
  idempotency_key: string;
}

export interface OfflineReminderSyncPayload {
  client_record_id: string;
  patient_id: string;
  title: string;
  due_date: string;
  notes: string;
  client_updated_at_utc: string;
  idempotency_key: string;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export const dexieAgentDataAdapter = {
  async getRedactedPatientSummary(
    actor: AccessActor,
    patientId: string
  ): Promise<RedactedAgentPatientSummary | null> {
    const profile = await motherRepository.getPatientById(patientId, actor);
    if (!profile) return null;

    const visits = await antenatalVisitRepository.getVisitsByMother(
      profile.motherId,
      profile.assignedAshaId
    );
    const missingFields: string[] = [];
    if (!profile.village.trim()) missingFields.push('village');
    if (profile.currentPregnancyWeek === null) missingFields.push('gestational_week');
    if (!profile.currentTrimester) missingFields.push('trimester');
    if (!profile.estimatedDueDate) missingFields.push('edd');
    if (!profile.nextVisitDateLabel || profile.nextVisitDateLabel === 'Not scheduled yet') {
      missingFields.push('next_visit');
    }
    if (visits.length === 0) {
      missingFields.push('antenatal_visit_records');
    } else {
      const latest = visits[0];
      if (latest.bloodPressureSystolic === null || latest.bloodPressureDiastolic === null) {
        missingFields.push('latest_visit_bp');
      }
      if (latest.weightKg === null) {
        missingFields.push('latest_visit_weight_kg');
      }
    }

    return {
      patientId: profile.motherId,
      gestationalWeek: profile.currentPregnancyWeek,
      trimester: profile.currentTrimester,
      edd: profile.estimatedDueDate,
      assignedAshaId: profile.assignedAshaId,
      careStatus: profile.status,
      nextVisit: profile.nextVisitDateLabel,
      updatedAtUtc: profile.updatedAtIso,
      syncStatus: 'local-only',
      missingFields,
    };
  },

  async searchAssignedMothers(
    actor: AccessActor,
    query = ''
  ): Promise<RedactedAgentPatientSummary[]> {
    const cleanQuery = query.trim().toLowerCase();
    let list;
    if (actor.role === 'MOTHER') {
      const own = await motherRepository.getPatientById(actor.actorId, actor);
      list = own ? [own] : [];
    } else if (actor.role === 'ASHA_WORKER') {
      list = await motherRepository.getPatientsByAshaWorker(actor.actorId, actor, false);
    } else {
      assertSupervisorAccess(actor);
      list = await motherRepository.getAllPatients(actor, false);
    }

    return list
      .filter(
        (m) =>
          !cleanQuery ||
          m.motherId.toLowerCase().includes(cleanQuery) ||
          m.status.toLowerCase().includes(cleanQuery)
      )
      .slice(0, 20)
      .map((profile) => ({
        patientId: profile.motherId,
        gestationalWeek: profile.currentPregnancyWeek,
        trimester: profile.currentTrimester,
        edd: profile.estimatedDueDate,
        assignedAshaId: profile.assignedAshaId,
        careStatus: profile.status,
        nextVisit: profile.nextVisitDateLabel,
        updatedAtUtc: profile.updatedAtIso,
        syncStatus: 'local-only' as AgentSyncStatus,
        missingFields: [],
      }));
  },

  async listAntenatalVisits(
    actor: AccessActor,
    patientId: string,
    limit = 5
  ): Promise<AntenatalVisitDbRecord[]> {
    const profile = await motherRepository.getPatientById(patientId, actor);
    if (!profile) return [];
    const visits = await antenatalVisitRepository.getVisitsByMother(
      profile.motherId,
      profile.assignedAshaId
    );
    return visits.slice(0, limit);
  },

  async listAppointments(
    actor: AccessActor,
    patientId: string
  ): Promise<AppointmentDbRecord[]> {
    const profile = await motherRepository.getPatientById(patientId, actor);
    if (!profile) return [];
    return appointmentRepository.getAppointmentsByMother(
      profile.motherId,
      profile.assignedAshaId
    );
  },

  async createReminderNotification(
    actor: AccessActor,
    input: AgentReminderWriteInput
  ): Promise<{
    notification: NotificationDbRecord;
    syncStatus: AgentSyncStatus;
    syncPayload: OfflineReminderSyncPayload;
  }> {
    const profile = await motherRepository.getPatientById(input.patientId, actor);
    if (!profile) {
      throw new Error('Cannot save reminder: authorized patient record was not found.');
    }
    assertCanReadPatient(actor, {
      motherId: profile.motherId,
      assignedAshaId: profile.assignedAshaId,
      mobileNumber: profile.mobileNumber,
    });

    const userRole: NotificationDbRecord['userRole'] =
      actor.role === 'MOTHER' ? 'MOTHER' : 'ASHA_WORKER';
    const existing = await notificationRepository.listByUser(actor.actorId, userRole);
    const normTitle = input.title.trim().toLowerCase();
    const isDup = existing.some(
      (n) =>
        n.type === 'reminder' &&
        n.motherId === profile.motherId &&
        n.title.trim().toLowerCase() === normTitle &&
        n.message.includes(input.dueDate)
    );
    if (isDup) {
      throw new Error(
        `Duplicate reminder prevented: "${input.title.trim()}" for ${input.dueDate} already exists.`
      );
    }

    const messageText = input.notes?.trim()
      ? `Due ${input.dueDate}: ${input.notes.trim()}`
      : `Due ${input.dueDate}`;

    const created = await notificationRepository.createNotification({
      userId: actor.actorId,
      userRole,
      motherId: profile.motherId,
      title: input.title.trim(),
      message: messageText,
      type: 'reminder',
      isRead: false,
    });

    const syncStatus: AgentSyncStatus = isBrowserOffline() ? 'pending-sync' : 'local-only';
    const syncPayload: OfflineReminderSyncPayload = {
      client_record_id: `dexie-rem-${created.id ?? Date.now()}`,
      patient_id: profile.motherId,
      title: created.title,
      due_date: input.dueDate,
      notes: input.notes?.trim() ?? '',
      client_updated_at_utc: created.createdAt,
      idempotency_key: `rem-${profile.motherId}-${normTitle}-${input.dueDate}`,
    };
    return { notification: created, syncStatus, syncPayload };
  },

  async recordAntenatalVisitLocal(
    actor: AccessActor,
    input: AgentAntenatalVisitWriteInput
  ): Promise<{
    visitId: string;
    patientId: string;
    visitDate: string;
    syncStatus: AgentSyncStatus;
    syncPayload: OfflineVisitSyncPayload;
  }> {
    if (isSupervisorOrAdmin(actor)) {
      assertSupervisorAccess(actor);
    }
    const profile = await motherRepository.getPatientById(input.patientId, actor);
    if (!profile) {
      throw new Error('Cannot record visit: authorized mother profile not found.');
    }
    assertCanMutatePatient(actor, {
      motherId: profile.motherId,
      assignedAshaId: profile.assignedAshaId,
      mobileNumber: profile.mobileNumber,
    });

    if (
      input.systolicBp !== null &&
      input.diastolicBp !== null &&
      input.diastolicBp >= input.systolicBp
    ) {
      throw new Error('Invalid BP: diastolic pressure must be lower than systolic pressure.');
    }

    const existingVisits = await antenatalVisitRepository.getVisitsByMother(
      profile.motherId,
      profile.assignedAshaId
    );
    const duplicate = existingVisits.some(
      (v) =>
        v.visitDate === input.visitDate &&
        v.visitType === input.visitType &&
        v.bloodPressureSystolic === input.systolicBp &&
        v.bloodPressureDiastolic === input.diastolicBp &&
        v.weightKg === input.weightKg
    );
    if (duplicate) {
      throw new Error(
        `Duplicate ANC visit prevented for ${profile.motherId} on ${input.visitDate}.`
      );
    }

    const saved = await antenatalVisitRepository.createVisit(
      profile.motherId,
      profile.assignedAshaId,
      {
        visitDate: input.visitDate,
        visitType: input.visitType,
        visitLocation: profile.healthCentre || 'Sub-Centre',
        recordedBy: actor.actorId,
        gestationalAgeWeeks:
          profile.currentPregnancyWeek !== null ? String(profile.currentPregnancyWeek) : '',
        gestationalAgeDays: '',
        bloodPressureSystolic: input.systolicBp !== null ? String(input.systolicBp) : '',
        bloodPressureDiastolic: input.diastolicBp !== null ? String(input.diastolicBp) : '',
        weightKg: input.weightKg !== null ? String(input.weightKg) : '',
        haemoglobin: '',
        otherMeasurements: '',
        symptomAssessment: 'not-assessed',
        symptoms: [],
        symptomNotes: '',
        observations: input.observations?.trim() ?? '',
        mothersConcerns: '',
        workerNotes: '',
        informationCommunicated: '',
        referralAdvised: 'not-assessed',
        referralReason: '',
        referralDestination: '',
        referralDate: '',
        referralStatus: 'not-applicable',
        followUpRequired: false,
        nextFollowUpDate: '',
        followUpPurpose: '',
        followUpNotes: '',
      },
      actor
    );

    const syncStatus: AgentSyncStatus = isBrowserOffline() ? 'pending-sync' : 'local-only';
    const syncPayload: OfflineVisitSyncPayload = {
      client_record_id: saved.id,
      patient_id: profile.motherId,
      visit_date: saved.visitDate,
      visit_type: saved.visitType,
      systolic_bp: saved.bloodPressureSystolic,
      diastolic_bp: saved.bloodPressureDiastolic,
      weight_kg: saved.weightKg,
      observations: saved.observations ?? '',
      client_updated_at_utc: saved.createdAt,
      idempotency_key: `vis-${profile.motherId}-${saved.visitDate}-${saved.visitType}`,
    };

    return {
      visitId: saved.id,
      patientId: profile.motherId,
      visitDate: saved.visitDate,
      syncStatus,
      syncPayload,
    };
  },

  async buildRedactedCohortSyncPayload(
    actor: AccessActor
  ): Promise<Array<Record<string, unknown>>> {
    if (actor.role === 'MOTHER') {
      return [];
    }
    const records =
      actor.role === 'ASHA_WORKER'
        ? await motherRepository.getPatientsByAshaWorker(actor.actorId, actor, false)
        : isSupervisorOrAdmin(actor)
          ? await motherRepository.getAllPatients(actor, false)
          : [];

    const prioritized = [...records].sort((a, b) => {
      const aUser = a.dataOrigin === 'user-created' ? 0 : 1;
      const bUser = b.dataOrigin === 'user-created' ? 0 : 1;
      if (aUser !== bUser) return aUser - bUser;
      return b.updatedAtIso.localeCompare(a.updatedAtIso);
    });

    return prioritized.slice(0, 100).map((m) => ({
      patient_id: m.motherId,
      full_name: m.fullName,
      village: m.village,
      gestational_week: m.currentPregnancyWeek,
      trimester: m.currentTrimester ? `${m.currentTrimester} Trimester` : null,
      edd: m.estimatedDueDate ?? null,
      assigned_asha_id: m.assignedAshaId,
      care_status: m.status,
      next_visit: m.nextVisitDateLabel || 'Pending',
      record_status: 'active',
      client_updated_at_utc: m.updatedAtIso || new Date().toISOString(),
      version: 1,
    }));
  },

  /**
   * Mirrors verified backend assistant writes back into browser IndexedDB cleanly
   * so Mother/ASHA Appointments, Reminders, and Overview stay consistent.
   */
  async applyVerifiedServerActionResult(
    actor: AccessActor,
    action: {
      tool_name: string;
      status: string;
      result?: Record<string, unknown> | null;
    }
  ): Promise<void> {
    if (action.status !== 'executed' || !action.result) return;
    if (typeof indexedDB === 'undefined') return;

    try {
      await ensureDatabaseOpen();
      const res = action.result;
      const nowIso = new Date().toISOString();

      if (
        action.tool_name === 'schedule_appointment' ||
        action.tool_name === 'reschedule_appointment' ||
        action.tool_name === 'cancel_appointment'
      ) {
        const code = String(res.appointment_code || '').trim().toUpperCase();
        const pid = String(res.patient_id || '').trim().toUpperCase();
        if (!code || !pid) return;
        const mother = await motherRepository.getPatientById(pid, actor).catch(() => null);
        const existingApt = await db.appointments.where('appointmentCode').equals(code).first();
        const nextDate = String(res.date || existingApt?.appointmentDate || '');
        const nextStatus = (String(res.status || 'scheduled') as AppointmentDbRecord['status']);
        const record: AppointmentDbRecord = {
          ...(existingApt ?? {}),
          appointmentCode: code,
          motherId: pid,
          appointmentDate: nextDate,
          appointmentTime:
            typeof res.appointment_time === 'string'
              ? res.appointment_time
              : existingApt?.appointmentTime,
          appointmentType: existingApt?.appointmentType || 'antenatal-checkup',
          location: String(
            res.location || existingApt?.location || mother?.healthCentre || 'Sub-Centre'
          ),
          assignedAshaId:
            existingApt?.assignedAshaId || mother?.assignedAshaId || actor.actorId,
          status: nextStatus,
          notes: existingApt?.notes || 'Synced from MOTHER assistant',
          isSyntheticDemo: existingApt?.isSyntheticDemo ?? false,
          createdAt: existingApt?.createdAt || nowIso,
          updatedAt: nowIso,
        };
        await db.appointments.put(record);
        if (mother) {
          await db.mothers
            .where('motherId')
            .equals(pid)
            .modify({
              nextVisitDateLabel: nextStatus === 'cancelled' ? 'Pending' : nextDate,
              updatedAt: nowIso,
            });
        }
      } else if (action.tool_name === 'create_reminder') {
        const pid = String(res.patient_id || actor.actorId).trim().toUpperCase();
        const title = String(res.title || '').trim();
        const dueDate = String(res.due_date || '').trim();
        if (!title) return;
        await notificationRepository.createNotification({
          userId: actor.role === 'MOTHER' ? pid : actor.actorId,
          userRole: actor.role === 'MOTHER' ? 'MOTHER' : 'ASHA_WORKER',
          motherId: pid,
          title,
          message: `Reminder due on ${dueDate} (Mother ${pid}).`,
          type: 'reminder',
          isRead: false,
        });
      } else if (action.tool_name === 'update_patient_record_notes') {
        const pid = String(res.patient_id || '').trim().toUpperCase();
        if (!pid) return;
        const mother = await motherRepository.getPatientById(pid, actor).catch(() => null);
        if (mother) {
          await db.mothers
            .where('motherId')
            .equals(pid)
            .modify({
              nextVisitDateLabel: String(res.next_visit || mother.nextVisitDateLabel),
              careStatus: (String(res.care_status || mother.status) as 'routine' | 'follow-up' | 'flagged'),
              updatedAt: nowIso,
            });
        }
      }
    } catch {
      // Never break conversational UI if local Dexie mirror fails
    }
  },
};
