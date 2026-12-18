/**
 * Scoped conversation history store separating Mother and ASHA sessions cleanly.
 *
 * Persistence note: History is stored locally inside browser storage scoped strictly
 * by `role:actorId`. It is NOT server-synchronised across devices unless backend
 * conversation storage is introduced in a future stage.
 */

import type {
  AssistantActionRecord,
  AssistantActorIdentity,
  AssistantChatMessage,
  AssistantLanguagePreference,
  AssistantPortalType,
  AssistantTurnResponse,
  StoredAssistantConversation,
} from '@/types/assistant';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_PREFIX = 'mother_assistant_threads_v1:';
const MAX_THREADS_PER_ACTOR = 12;
const MAX_MESSAGES_PER_THREAD = 60;
export const CONVERSATION_STALE_TTL_MS = 24 * 60 * 60 * 1000;

const SENSITIVE_RESULT_KEYS = new Set([
  'phone',
  'mobile',
  'mobileNumber',
  'email',
  'address',
  'pinCode',
  'aadhaar',
  'confirmation_token',
]);

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function redactObject(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_RESULT_KEYS.has(k)) continue;
      out[k] = redactObject(v);
    }
    return out;
  }
  return value;
}

function sanitizeResponseForStorage(
  response?: AssistantTurnResponse
): AssistantTurnResponse | undefined {
  if (!response) return undefined;
  return {
    ...response,
    // Do not persist one-time confirmation tokens across browser restarts
    confirmation_token: null,
    actions: (response.actions ?? []).map<AssistantActionRecord>((act) => ({
      ...act,
      confirmation_token: null,
      result: act.result
        ? (redactObject(act.result) as Record<string, unknown>)
        : null,
    })),
  };
}

function sanitizeMessagesForStorage(
  messages: AssistantChatMessage[]
): AssistantChatMessage[] {
  return messages.slice(-MAX_MESSAGES_PER_THREAD).map((msg) => ({
    ...msg,
    response: sanitizeResponseForStorage(msg.response),
  }));
}

export function buildActorOwnerKey(actor: AssistantActorIdentity): string {
  return `${actor.role}:${actor.actorId.trim().toUpperCase()}`;
}

export function createAssistantHistoryStore(
  storage: StorageLike | null = getDefaultStorage(),
  nowFn: () => number = () => Date.now()
) {
  function storageKey(actor: AssistantActorIdentity): string {
    return `${STORAGE_PREFIX}${buildActorOwnerKey(actor)}`;
  }

  function loadConversations(
    actor: AssistantActorIdentity,
    portal: AssistantPortalType
  ): StoredAssistantConversation[] {
    if (!storage) return [];
    try {
      const raw = storage.getItem(storageKey(actor));
      if (!raw) return [];
      const parsed = JSON.parse(raw) as StoredAssistantConversation[];
      if (!Array.isArray(parsed)) return [];
      const expectedOwner = buildActorOwnerKey(actor);
      const now = nowFn();

      return parsed
        .filter((thread) => {
          if (!thread || thread.ownerKey !== expectedOwner || thread.portal !== portal) {
            return false;
          }
          const updatedMs = Date.parse(thread.updatedAtIso);
          if (Number.isFinite(updatedMs) && now - updatedMs > CONVERSATION_STALE_TTL_MS) {
            return false;
          }
          return true;
        })
        .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
    } catch {
      return [];
    }
  }

  function createEmptyConversation(
    actor: AssistantActorIdentity,
    portal: AssistantPortalType,
    preferredLanguage: AssistantLanguagePreference = 'auto'
  ): StoredAssistantConversation {
    const nowIso = new Date(nowFn()).toISOString();
    const randomPart = Math.random().toString(36).slice(2, 8);
    return {
      conversationId: `conv-${portal}-${Date.now()}-${randomPart}`,
      ownerKey: buildActorOwnerKey(actor),
      portal,
      title: portal === 'mother' ? 'Mother Assistant Chat' : 'ASHA Assistant Chat',
      preferredLanguage,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      messages: [],
    };
  }

  function saveConversation(
    actor: AssistantActorIdentity,
    thread: StoredAssistantConversation
  ): void {
    if (!storage) return;
    const expectedOwner = buildActorOwnerKey(actor);
    if (thread.ownerKey !== expectedOwner) {
      throw new Error('Cannot save conversation belonging to a different actor.');
    }
    const existing = loadConversations(actor, thread.portal).filter(
      (item) => item.conversationId !== thread.conversationId
    );
    const cleaned: StoredAssistantConversation = {
      ...thread,
      updatedAtIso: new Date(nowFn()).toISOString(),
      messages: sanitizeMessagesForStorage(thread.messages),
    };
    const nextList = [cleaned, ...existing].slice(0, MAX_THREADS_PER_ACTOR);
    try {
      storage.setItem(storageKey(actor), JSON.stringify(nextList));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  function deleteConversation(
    actor: AssistantActorIdentity,
    portal: AssistantPortalType,
    conversationId: string
  ): StoredAssistantConversation[] {
    if (!storage) return [];
    const remaining = loadConversations(actor, portal).filter(
      (item) => item.conversationId !== conversationId
    );
    try {
      storage.setItem(storageKey(actor), JSON.stringify(remaining));
    } catch {
      // Ignore storage quota errors
    }
    return remaining;
  }

  return {
    loadConversations,
    createEmptyConversation,
    saveConversation,
    deleteConversation,
  };
}

export const assistantHistoryStore = createAssistantHistoryStore();
