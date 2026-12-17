/**
 * Stage 2.4 Frontend TypeScript Unit & Conversation-Controller Tests (Mocked API).
 * Covers Mother flow, ASHA flow, multi-turn continuity, clarification, confirmation,
 * RBAC denial display, emergency escalation banner, timeout/network errors, duplicate
 * submission prevention, cross-user conversation isolation, responsive layout, and offline mode.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { MotherAssistantApiClient } from '../../src/services/assistantApiClient.ts';
import {
  cancelPendingConfirmationMessage,
  createInitialAssistantState,
  getWelcomeMessage,
  MOTHER_WELCOME_MESSAGE,
  ASHA_WELCOME_MESSAGE,
  sendAssistantTurn,
  startNewAssistantConversation,
} from '../../src/services/assistantConversationManager.ts';
import {
  CONVERSATION_STALE_TTL_MS,
  createAssistantHistoryStore,
  type StorageLike,
} from '../../src/services/assistantHistoryStore.ts';
import type { AssistantTurnResponse } from '../../src/types/assistant.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

function buildTurnResponse(
  overrides: Partial<AssistantTurnResponse> & { reply_text: string }
): AssistantTurnResponse {
  return {
    conversation_id: overrides.conversation_id ?? 'conv-1',
    message_id: overrides.message_id ?? 'MSG-001',
    portal_role: overrides.portal_role ?? 'MOTHER',
    agent_type: overrides.agent_type ?? 'mother_assistant',
    status: overrides.status ?? 'completed',
    reply_text: overrides.reply_text,
    intent: overrides.intent ?? 'general_conversation',
    scope: overrides.scope ?? 'in_scope',
    language: overrides.language ?? {
      active_language: 'en',
      language_name: 'English',
      detected_input_language: 'en',
      is_mixed_language: false,
      mixed_languages: [],
      language_uncertain: false,
      text_supported: true,
      stt_supported: false,
      tts_supported: false,
    },
    actions: overrides.actions ?? [],
    confirmation_required: overrides.confirmation_required ?? false,
    confirmation_token: overrides.confirmation_token ?? null,
    safety_flags: overrides.safety_flags ?? {
      danger_sign_escalated: false,
      triggered_danger_signs: [],
      medical_boundary_enforced: false,
      input_safety_flagged: false,
      declares_patient_safe: false,
    },
    source_references: overrides.source_references ?? [],
    error_detail: overrides.error_detail ?? null,
  };
}

function createMockClient(
  messageHandler: (body: Record<string, unknown>, authHeader: string | null) => Promise<Response> | Response,
  options: { timeoutMs?: number; isOfflineFn?: () => boolean } = {}
): MotherAssistantApiClient {
  return new MotherAssistantApiClient({
    baseUrl: '',
    timeoutMs: options.timeoutMs ?? 2000,
    isOfflineFn: options.isOfflineFn ?? (() => false),
    fetchFn: async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/ml/dev-auth/session')) {
        const authBody = JSON.parse(String(init?.body ?? '{}')) as {
          role: string;
          actor_id: string;
        };
        return new Response(
          JSON.stringify({
            access_token: `tok-${authBody.role}-${authBody.actor_id}`,
            expires_in_seconds: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/assistant/message')) {
        const headers = init?.headers as Record<string, string> | undefined;
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return messageHandler(body, headers?.Authorization ?? null);
      }
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
}

test('01. Mother chat flow, welcome message, and read action persistence', async () => {
  assert.equal(getWelcomeMessage('mother'), MOTHER_WELCOME_MESSAGE);
  const storage = makeMemoryStorage();
  const seenAuth: Array<string | null> = [];

  const client = createMockClient((body, auth) => {
    seenAuth.push(auth);
    return new Response(
      JSON.stringify(
        buildTurnResponse({
          conversation_id: String(body.conversation_id),
          reply_text: 'Your next checkup is scheduled on 2026-12-24.',
          actions: [
            {
              tool_name: 'list_appointments',
              action_class: 'READ',
              status: 'executed',
              summary: 'Completed list_appointments.',
              result: {
                appointments: [
                  { appointment_code: 'APT-001', date: '2026-12-24', location: 'Rampur', status: 'scheduled' },
                ],
                phone: '9876543210',
              },
            },
          ],
        })
      ),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  const s0 = createInitialAssistantState({
    portal: 'mother',
    actor: { role: 'MOTHER', actorId: 'P001' },
    storage,
  });
  const s1 = await sendAssistantTurn({
    state: s0,
    inputText: 'When is my next appointment?',
    apiClient: client,
    storage,
  });

  assert.equal(seenAuth[0], 'Bearer tok-MOTHER-P001');
  assert.equal(s1.activeConversation.messages.length, 2);
  assert.equal(s1.activeConversation.messages[1].response?.actions[0].tool_name, 'list_appointments');

  // Persisted thread strips sensitive phone from stored action result
  const reloaded = createAssistantHistoryStore(storage).loadConversations(
    { role: 'MOTHER', actorId: 'P001' },
    'mother'
  );
  assert.equal(reloaded.length, 1);
  const serializedStored = JSON.stringify(reloaded[0]);
  assert.equal(serializedStored.includes('9876543210'), false);
});

test('02. ASHA chat flow, clarification turn, and confirmation token workflow', async () => {
  assert.equal(getWelcomeMessage('asha'), ASHA_WELCOME_MESSAGE);
  const storage = makeMemoryStorage();
  const seenPayloads: Array<Record<string, unknown>> = [];

  const client = createMockClient((body) => {
    seenPayloads.push(body);
    if (body.confirmation_token === 'conf-xyz') {
      return new Response(
        JSON.stringify(
          buildTurnResponse({
            portal_role: 'ASHA_WORKER',
            agent_type: 'asha_assistant',
            status: 'completed',
            reply_text: 'Antenatal visit recorded cleanly.',
            actions: [
              {
                tool_name: 'record_antenatal_visit',
                action_class: 'SENSITIVE_WRITE',
                status: 'executed',
                summary: 'Saved VIS-002 for P001.',
              },
            ],
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (String(body.message).toLowerCase().includes('record')) {
      return new Response(
        JSON.stringify(
          buildTurnResponse({
            portal_role: 'ASHA_WORKER',
            agent_type: 'asha_assistant',
            status: 'clarification_needed',
            reply_text: 'Which assigned mother is this visit for?',
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify(
        buildTurnResponse({
          portal_role: 'ASHA_WORKER',
          agent_type: 'asha_assistant',
          status: 'awaiting_confirmation',
          confirmation_required: true,
          confirmation_token: 'conf-xyz',
          reply_text: 'Please confirm before saving visit for P001.',
          actions: [
            {
              tool_name: 'record_antenatal_visit',
              action_class: 'SENSITIVE_WRITE',
              status: 'awaiting_confirmation',
              confirmation_token: 'conf-xyz',
              summary: 'Please confirm before running record_antenatal_visit.',
            },
          ],
        })
      ),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  const s0 = createInitialAssistantState({
    portal: 'asha',
    actor: { role: 'ASHA_WORKER', actorId: 'ASHA001' },
    storage,
  });
  const s1 = await sendAssistantTurn({
    state: s0,
    inputText: 'Record antenatal visit',
    apiClient: client,
    storage,
  });
  assert.equal(s1.activeConversation.messages[1].response?.status, 'clarification_needed');

  const s2 = await sendAssistantTurn({
    state: s1,
    inputText: 'For P001 today home-visit',
    apiClient: client,
    storage,
  });
  assert.equal(seenPayloads[0].conversation_id, seenPayloads[1].conversation_id);
  const confirmMsg = s2.activeConversation.messages[s2.activeConversation.messages.length - 1];
  assert.equal(confirmMsg.response?.status, 'awaiting_confirmation');

  const sCancelled = cancelPendingConfirmationMessage({
    state: s2,
    sourceMessageId: confirmMsg.id,
    storage,
  });
  const resolvedCancelled = sCancelled.activeConversation.messages.find(
    (m) => m.id === confirmMsg.id
  );
  assert.equal(resolvedCancelled?.confirmationResolution, 'cancelled');

  const sConfirmed = await sendAssistantTurn({
    state: s2,
    inputText: 'Yes, confirm and proceed.',
    apiClient: client,
    storage,
    confirmationToken: 'conf-xyz',
    sourceMessageIdForConfirmation: confirmMsg.id,
  });
  assert.equal(seenPayloads[2].confirmation_token, 'conf-xyz');
  assert.equal(
    sConfirmed.activeConversation.messages[sConfirmed.activeConversation.messages.length - 1].response?.status,
    'completed'
  );
});

test('03. Permission denied and immediate emergency escalation state rendering', async () => {
  const storage = makeMemoryStorage();
  const client = createMockClient((body) => {
    const msg = String(body.message).toLowerCase();
    if (msg.includes('bleeding')) {
      return new Response(
        JSON.stringify(
          buildTurnResponse({
            status: 'escalated',
            scope: 'urgent_medical_concern',
            reply_text: 'URGENT CLINICAL GUIDANCE: Seek immediate medical evaluation at the nearest PHC.',
            safety_flags: {
              danger_sign_escalated: true,
              triggered_danger_signs: ['bleeding'],
              medical_boundary_enforced: false,
              input_safety_flagged: false,
              declares_patient_safe: false,
            },
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify(
        buildTurnResponse({
          status: 'denied',
          reply_text: 'Access denied: mothers may only access their own records.',
          actions: [
            {
              tool_name: 'get_patient_profile',
              action_class: 'READ',
              status: 'denied',
              summary: 'Access denied: P031 does not belong to P001.',
            },
          ],
        })
      ),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  const s0 = createInitialAssistantState({
    portal: 'mother',
    actor: { role: 'MOTHER', actorId: 'P001' },
    storage,
  });
  const sDenied = await sendAssistantTurn({
    state: s0,
    inputText: 'Show P031 details',
    apiClient: client,
    storage,
  });
  assert.equal(sDenied.activeConversation.messages[1].response?.status, 'denied');
  assert.equal(sDenied.emergencyEscalationActive, false);

  const sUrgent = await sendAssistantTurn({
    state: sDenied,
    inputText: 'I have heavy vaginal bleeding',
    apiClient: client,
    storage,
  });
  assert.equal(sUrgent.emergencyEscalationActive, true);
  assert.deepEqual(sUrgent.latestEscalatedSigns, ['bleeding']);
});

test('04. Timeout, network error, offline preservation, and duplicate submission prevention', async () => {
  const storage = makeMemoryStorage();

  const offlineClient = createMockClient(
    () => new Response('{}', { status: 200 }),
    { isOfflineFn: () => true }
  );
  const s0 = createInitialAssistantState({
    portal: 'mother',
    actor: { role: 'MOTHER', actorId: 'P001' },
    storage,
    isOnline: false,
  });
  const sOff = await sendAssistantTurn({
    state: s0,
    inputText: 'When is my visit?',
    apiClient: offlineClient,
    storage,
  });
  assert.equal(sOff.draftText, 'When is my visit?');
  assert.equal(sOff.isOnline, false);
  const lastErr = sOff.activeConversation.messages[sOff.activeConversation.messages.length - 1];
  assert.equal(lastErr.errorType, 'offline');
  assert.equal(lastErr.retryableInputText, 'When is my visit?');

  // Verify AbortController timeout & network disconnection preserve draft cleanly
  const abortClient = new MotherAssistantApiClient({
    baseUrl: '',
    timeoutMs: 25,
    isOfflineFn: () => false,
    fetchFn: async (input, init) => {
      if (String(input).endsWith('/api/ml/dev-auth/session')) {
        return new Response(
          JSON.stringify({ access_token: 'tok-m', expires_in_seconds: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    },
  });

  const sSlow = await sendAssistantTurn({
    state: createInitialAssistantState({
      portal: 'mother',
      actor: { role: 'MOTHER', actorId: 'P001' },
      storage: makeMemoryStorage(),
    }),
    inputText: 'Check appointment',
    apiClient: abortClient,
    storage: makeMemoryStorage(),
  });
  assert.equal(sSlow.draftText, 'Check appointment');
  assert.equal(sSlow.activeConversation.messages[1].errorType, 'timeout');

  // Verify network disconnection failure preserves draft & marks 'network' errorType
  const networkDownClient = new MotherAssistantApiClient({
    baseUrl: '',
    timeoutMs: 500,
    isOfflineFn: () => false,
    fetchFn: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  const sNetErr = await sendAssistantTurn({
    state: createInitialAssistantState({
      portal: 'mother',
      actor: { role: 'MOTHER', actorId: 'P001' },
      storage: makeMemoryStorage(),
    }),
    inputText: 'Check ANC records',
    apiClient: networkDownClient,
    storage: makeMemoryStorage(),
  });
  assert.equal(sNetErr.draftText, 'Check ANC records');
  assert.equal(sNetErr.activeConversation.messages[1].errorType, 'network');

  let releaseFirst!: () => void;
  let markEntered!: () => void;
  const enteredPromise = new Promise<void>((res) => {
    markEntered = res;
  });
  const barrierClient = createMockClient(
    () =>
      new Promise<Response>((resolve) => {
        releaseFirst = () =>
          resolve(
            new Response(
              JSON.stringify(buildTurnResponse({ reply_text: 'First completed.' })),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          );
        markEntered();
      })
  );
  const firstPromise = barrierClient.sendMessage({
    actor: { role: 'MOTHER', actorId: 'P001' },
    conversationId: 'conv-dedupe',
    message: 'Same query',
  });
  await assert.rejects(
    () =>
      barrierClient.sendMessage({
        actor: { role: 'MOTHER', actorId: 'P001' },
        conversationId: 'conv-dedupe',
        message: 'Same query',
      }),
    /already in progress/i
  );
  await enteredPromise;
  releaseFirst();
  await firstPromise;
});

test('05. Cross-user conversation isolation, stale expiry, and responsive UI audit', () => {
  const storage = makeMemoryStorage();
  let fakeNow = 1_700_000_000_000;
  const store = createAssistantHistoryStore(storage, () => fakeNow);

  const threadP001 = store.createEmptyConversation({ role: 'MOTHER', actorId: 'P001' }, 'mother');
  threadP001.messages.push({
    id: 'm1',
    role: 'user',
    text: 'My secret prenatal note',
    timestampIso: new Date(fakeNow).toISOString(),
  });
  store.saveConversation({ role: 'MOTHER', actorId: 'P001' }, threadP001);

  assert.equal(store.loadConversations({ role: 'MOTHER', actorId: 'P002' }, 'mother').length, 0);
  assert.equal(store.loadConversations({ role: 'ASHA_WORKER', actorId: 'ASHA001' }, 'asha').length, 0);
  assert.equal(store.loadConversations({ role: 'MOTHER', actorId: 'P001' }, 'mother').length, 1);

  const sNew = startNewAssistantConversation({
    state: createInitialAssistantState({
      portal: 'mother',
      actor: { role: 'MOTHER', actorId: 'P001' },
      storage,
    }),
    storage,
  });
  assert.notEqual(sNew.activeConversation.conversationId, threadP001.conversationId);

  fakeNow += CONVERSATION_STALE_TTL_MS + 1000;
  assert.equal(store.loadConversations({ role: 'MOTHER', actorId: 'P001' }, 'mother').length, 0);

  const panelSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/assistant/AssistantChatPanel.tsx'),
    'utf-8'
  );
  assert.equal(panelSource.includes('role="log"'), true);
  assert.equal(panelSource.includes('role="alert"'), true);
  assert.equal(panelSource.includes('sm:px-6'), true);
  assert.equal(panelSource.includes('md:flex-row'), true);
  assert.equal(panelSource.includes('font-display-heading'), true);
});
