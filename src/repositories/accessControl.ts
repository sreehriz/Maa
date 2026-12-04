import type { MotherDbRecord } from '@/database/schema';
import type { UserRole } from '@/types/auth';
import { sanitizeDigits } from '@/utils/validation';

export type AccessActorRole = UserRole | 'SUPERVISOR';

export interface AccessActor {
  role: AccessActorRole;
  actorId: string;
  actorPhone?: string;
}

export class AuthorizationError extends Error {
  readonly code: 'UNAUTHORIZED' | 'FORBIDDEN';

  constructor(
    message: string,
    code: 'UNAUTHORIZED' | 'FORBIDDEN' = 'FORBIDDEN'
  ) {
    super(message);
    this.name = 'AuthorizationError';
    this.code = code;
  }
}

export function isSupervisorOrAdmin(actor?: AccessActor | null): boolean {
  return actor?.role === 'SUPERVISOR' || actor?.role === 'ADMIN';
}

/**
 * Enforces supervisor/admin authorization in the data-access layer.
 * Regular ASHA workers and mothers are always denied.
 */
export function assertSupervisorAccess(actor?: AccessActor | null): void {
  if (!actor || !actor.actorId) {
    throw new AuthorizationError(
      'Authentication required to access directory records.',
      'UNAUTHORIZED'
    );
  }
  if (!isSupervisorOrAdmin(actor)) {
    throw new AuthorizationError(
      `Access denied: role "${actor.role}" is not permitted to access cross-ASHA directory or supervisor operations.`,
      'FORBIDDEN'
    );
  }
}

/**
 * Enforces ASHA-worker / Mother / Supervisor record-level authorization before
 * returning or exposing a patient record.
 */
export function assertCanReadPatient(
  actor: AccessActor | null | undefined,
  mother: Pick<MotherDbRecord, 'motherId' | 'assignedAshaId' | 'mobileNumber'>
): void {
  if (!actor || !actor.actorId) {
    throw new AuthorizationError(
      'Authentication required to view patient records.',
      'UNAUTHORIZED'
    );
  }

  if (isSupervisorOrAdmin(actor)) {
    return;
  }

  if (actor.role === 'ASHA_WORKER') {
    if (mother.assignedAshaId !== actor.actorId) {
      throw new AuthorizationError(
        `Access denied: Patient ${mother.motherId} is assigned to another ASHA worker (${mother.assignedAshaId || 'unassigned'}).`,
        'FORBIDDEN'
      );
    }
    return;
  }

  if (actor.role === 'MOTHER') {
    const actorDigits = sanitizeDigits(actor.actorPhone ?? '');
    const motherDigits = sanitizeDigits(mother.mobileNumber);
    const matchesId = mother.motherId === actor.actorId;
    const matchesPhone = Boolean(actorDigits && actorDigits === motherDigits);

    if (!matchesId && !matchesPhone) {
      throw new AuthorizationError(
        'Access denied: Mother accounts can only access their own maternal record.',
        'FORBIDDEN'
      );
    }
    return;
  }

  throw new AuthorizationError('Access denied for this role.', 'FORBIDDEN');
}

/**
 * Enforces write/mutation permission for creating visits or editing patient profiles.
 */
export function assertCanMutatePatient(
  actor: AccessActor | null | undefined,
  mother: Pick<MotherDbRecord, 'motherId' | 'assignedAshaId' | 'mobileNumber'>
): void {
  if (!actor || !actor.actorId) {
    throw new AuthorizationError(
      'Authentication required to modify patient records.',
      'UNAUTHORIZED'
    );
  }
  if (isSupervisorOrAdmin(actor)) {
    return;
  }
  if (actor.role === 'ASHA_WORKER' && mother.assignedAshaId === actor.actorId) {
    return;
  }
  throw new AuthorizationError(
    `Access denied: ${actor.actorId} is not authorized to modify Patient ${mother.motherId}.`,
    'FORBIDDEN'
  );
}
