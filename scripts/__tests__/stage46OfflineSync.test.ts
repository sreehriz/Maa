import assert from 'node:assert/strict';
import test from 'node:test';

import { MotherAssistantApiClient } from '../../src/services/assistantApiClient.ts';
import {
  OfflineSyncQueueManager,
  SYNC_CAPABILITIES,
  type StorageLike,
} from '../../src/services/offlineSyncService.ts';

function createMemStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('01. SYNC_CAPABILITIES honestly declares manual sync only (no fake auto/multi-device sync)', () => {
  assert.equal(SYNC_CAPABILITIES.localOfflineFunctionality, true);
  assert.equal(SYNC_CAPABILITIES.manuallyTriggeredSync, true);
  assert.equal(SYNC_CAPABILITIES.automaticBackgroundSync, false);
  assert.equal(SYNC_CAPABILITIES.liveMultiDeviceSync, false);
});

test('02. Queue preserves pending writes offline, enforces per-actor isolation, retries on failure, and settles cleanly', async () => {
  let online = false;
  let forceServerFailure = false;

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/api/ml/dev-auth/session')) {
      return new Response(
        JSON.stringify({
          access_token: 'tok-s46',
          expires_in_seconds: 300,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/api/assistant/sync')) {
      if (forceServerFailure) {
        return new Response(JSON.stringify({ detail: 'Simulated sync outage' }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          synced_count: 1,
          conflict_count: 0,
          failed_count: 0,
          outcomes: [
            {
              client_record_id: 'cli-r1',
              record_kind: 'reminder',
              sync_status: 'synced',
              outcome: 'synced',
              server_record_id: 'REM-001',
              detail: 'Saved',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const apiClient = new MotherAssistantApiClient({
    fetchFn: mockFetch,
    isOfflineFn: () => !online,
  });
  const mgr = new OfflineSyncQueueManager({
    storage: createMemStorage(),
    apiClient,
  });
  const mother1 = { role: 'MOTHER' as const, actorId: 'P001' };
  const mother2 = { role: 'MOTHER' as const, actorId: 'P002' };

  mgr.enqueueReminder(mother1, {
    client_record_id: 'cli-r1',
    patient_id: 'P001',
    title: 'ANC checkup',
    due_date: '2026-12-23',
    notes: '',
    client_updated_at_utc: '2026-12-17T10:00:00.000Z',
    idempotency_key: 'idem-cli-r1',
  });
  // Duplicate enqueue deduplicated
  mgr.enqueueReminder(mother1, {
    client_record_id: 'cli-r1',
    patient_id: 'P001',
    title: 'ANC checkup',
    due_date: '2026-12-23',
    notes: '',
    client_updated_at_utc: '2026-12-17T10:00:00.000Z',
    idempotency_key: 'idem-cli-r1',
  });

  assert.equal(mgr.listQueue(mother1).length, 1);
  assert.equal(mgr.listQueue(mother2).length, 0);

  // Offline sync attempt preserves queued write cleanly as failed-sync without silent drop
  const offRes = await mgr.syncPendingManually(mother1);
  assert.equal(offRes.failedCount, 1);
  assert.match(offRes.errorMessage ?? '', /offline/i);
  assert.equal(mgr.listQueue(mother1)[0].syncStatus, 'failed-sync');

  // Reconnect + transient 503 outage -> still preserved for retry
  online = true;
  forceServerFailure = true;
  const errRes = await mgr.syncPendingManually(mother1);
  assert.equal(errRes.failedCount, 1);
  assert.equal(mgr.listQueue(mother1)[0].syncStatus, 'failed-sync');

  // Server recovers -> retry succeeds cleanly
  forceServerFailure = false;
  const okRes = await mgr.syncPendingManually(mother1);
  assert.equal(okRes.syncedCount, 1);
  assert.equal(mgr.listQueue(mother1)[0].syncStatus, 'synced');
});
