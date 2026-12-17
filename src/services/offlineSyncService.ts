/**
 * Stage 4.6 Explicitly Scoped Manual Offline-Sync Queue Manager.
 *
 * Truthfulness guarantees:
 * - Supports local offline persistence and manually triggered synchronization.
 * - Explicitly declares `automaticBackgroundSync = false` and `multiDeviceSync = false`.
 * - Enforces per-actor queue isolation; never silently drops conflicts or failed items.
 */

import type {
  OfflineReminderSyncPayload,
  OfflineVisitSyncPayload,
} from '@/services/agentDataAdapter';
import {
  AssistantNetworkError,
  assistantApiClient,
  type MotherAssistantApiClient,
} from '@/services/assistantApiClient';
import type { AssistantActorIdentity } from '@/types/assistant';

export interface QueuedSyncEntry {
  kind: 'visit' | 'reminder';
  payload: OfflineVisitSyncPayload | OfflineReminderSyncPayload;
  syncStatus: 'pending-sync' | 'synced' | 'failed-sync';
  lastOutcome?: string;
  lastError?: string;
  updatedAtIso: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  const mem = new Map<string, string>();
  return {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
  };
}

export const SYNC_CAPABILITIES = {
  localOfflineFunctionality: true,
  manuallyTriggeredSync: true,
  automaticBackgroundSync: false,
  liveMultiDeviceSync: false,
} as const;

export class OfflineSyncQueueManager {
  private readonly storage: StorageLike;
  private readonly apiClient: MotherAssistantApiClient;

  constructor(options?: { storage?: StorageLike; apiClient?: MotherAssistantApiClient }) {
    this.storage = options?.storage ?? getDefaultStorage();
    this.apiClient = options?.apiClient ?? assistantApiClient;
  }

  private queueKey(actor: AssistantActorIdentity): string {
    return `mother_sync_queue:${actor.role}:${actor.actorId.trim().toUpperCase()}`;
  }

  listQueue(actor: AssistantActorIdentity): QueuedSyncEntry[] {
    try {
      const raw = this.storage.getItem(this.queueKey(actor));
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as QueuedSyncEntry[]) : [];
    } catch {
      return [];
    }
  }

  private saveQueue(actor: AssistantActorIdentity, items: QueuedSyncEntry[]): void {
    this.storage.setItem(this.queueKey(actor), JSON.stringify(items));
  }

  enqueueVisit(actor: AssistantActorIdentity, payload: OfflineVisitSyncPayload): QueuedSyncEntry[] {
    const queue = this.listQueue(actor);
    const exists = queue.some(
      (q) =>
        q.kind === 'visit' &&
        (q.payload.idempotency_key === payload.idempotency_key ||
          q.payload.client_record_id === payload.client_record_id)
    );
    if (exists) return queue;
    const next: QueuedSyncEntry[] = [
      ...queue,
      {
        kind: 'visit',
        payload,
        syncStatus: 'pending-sync',
        updatedAtIso: new Date().toISOString(),
      },
    ];
    this.saveQueue(actor, next);
    return next;
  }

  enqueueReminder(
    actor: AssistantActorIdentity,
    payload: OfflineReminderSyncPayload
  ): QueuedSyncEntry[] {
    const queue = this.listQueue(actor);
    const exists = queue.some(
      (q) =>
        q.kind === 'reminder' &&
        (q.payload.idempotency_key === payload.idempotency_key ||
          q.payload.client_record_id === payload.client_record_id)
    );
    if (exists) return queue;
    const next: QueuedSyncEntry[] = [
      ...queue,
      {
        kind: 'reminder',
        payload,
        syncStatus: 'pending-sync',
        updatedAtIso: new Date().toISOString(),
      },
    ];
    this.saveQueue(actor, next);
    return next;
  }

  async syncPendingManually(actor: AssistantActorIdentity): Promise<{
    attemptedCount: number;
    syncedCount: number;
    conflictCount: number;
    failedCount: number;
    errorMessage?: string;
    queue: QueuedSyncEntry[];
  }> {
    const current = this.listQueue(actor);
    const pending = current.filter((item) => item.syncStatus !== 'synced');
    if (pending.length === 0) {
      return {
        attemptedCount: 0,
        syncedCount: 0,
        conflictCount: 0,
        failedCount: 0,
        queue: current,
      };
    }

    const visits = pending
      .filter((i) => i.kind === 'visit')
      .map((i) => i.payload as unknown as Record<string, unknown>);
    const reminders = pending
      .filter((i) => i.kind === 'reminder')
      .map((i) => i.payload as unknown as Record<string, unknown>);

    try {
      const batch = await this.apiClient.syncOfflineRecords({
        actor,
        visits,
        reminders,
      });

      const byClientId = new Map(
        batch.outcomes.map((o) => [`${o.record_kind}:${o.client_record_id}`, o])
      );
      const updated = current.map((entry): QueuedSyncEntry => {
        if (entry.syncStatus === 'synced') return entry;
        const outcome = byClientId.get(
          `${entry.kind}:${entry.payload.client_record_id}`
        );
        if (!outcome) return entry;
        return {
          ...entry,
          syncStatus: outcome.sync_status === 'synced' ? 'synced' : 'failed-sync',
          lastOutcome: outcome.outcome,
          lastError: outcome.outcome === 'synced' || outcome.outcome === 'idempotent_replay' ? undefined : outcome.detail,
          updatedAtIso: new Date().toISOString(),
        };
      });
      this.saveQueue(actor, updated);

      return {
        attemptedCount: pending.length,
        syncedCount: batch.synced_count,
        conflictCount: batch.conflict_count,
        failedCount: batch.failed_count,
        queue: updated,
      };
    } catch (err) {
      const message =
        err instanceof AssistantNetworkError
          ? err.message
          : 'Synchronization interrupted; pending changes remain saved locally for retry.';
      const marked = current.map((entry): QueuedSyncEntry =>
        entry.syncStatus === 'synced'
          ? entry
          : {
              ...entry,
              syncStatus: 'failed-sync',
              lastError: message,
              updatedAtIso: new Date().toISOString(),
            }
      );
      this.saveQueue(actor, marked);
      return {
        attemptedCount: pending.length,
        syncedCount: 0,
        conflictCount: 0,
        failedCount: pending.length,
        errorMessage: message,
        queue: marked,
      };
    }
  }
}

export const offlineSyncQueueManager = new OfflineSyncQueueManager();
