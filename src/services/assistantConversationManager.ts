/**
 * Pure TypeScript state controller driving MOTHER Stage 2.4 conversational UX.
 *
 * Used directly by `AssistantChatPanel.tsx` and verified deterministically in Node tests.
 */

import {
  AssistantNetworkError,
  DuplicateSubmissionGuardError,
  MotherAssistantApiClient,
} from '@/services/assistantApiClient';
import {
  createAssistantHistoryStore,
  type StorageLike,
} from '@/services/assistantHistoryStore';
import type {
  AssistantActorIdentity,
  AssistantChatMessage,
  AssistantHealthResponse,
  AssistantLanguagePreference,
  AssistantPortalType,
  StoredAssistantConversation,
} from '@/types/assistant';

export const MOTHER_WELCOME_MESSAGE =
  "Hello! I'm here to help you understand your pregnancy records, appointments and available health information. What would you like to know today?";

export const ASHA_WELCOME_MESSAGE =
  'Hello! I can help you review your assigned mothers, antenatal visits, appointments and follow-ups. What would you like to work on?';

export interface AssistantStarterPrompt {
  label: string;
  prompt: string;
}

export const MOTHER_STARTER_PROMPTS: AssistantStarterPrompt[] = [
  { label: 'Next appointment', prompt: 'When is my next appointment?' },
  { label: 'What does ANC mean?', prompt: 'I do not understand what ANC means.' },
  { label: 'Last checkup summary', prompt: 'Show me my previous checkups.' },
  { label: 'Set reminder', prompt: 'Remind me about my next visit tomorrow.' },
  { label: 'Contact my ASHA', prompt: 'I want to contact my ASHA worker.' },
];

export const ASHA_STARTER_PROMPTS: AssistantStarterPrompt[] = [
  { label: 'Mothers at risk today', prompt: 'Are any mothers at risk today?' },
  { label: 'Pending follow-ups', prompt: 'Which mothers need follow-up?' },
  { label: 'Assigned mothers', prompt: 'Show my assigned mothers.' },
  { label: 'Checkup summary', prompt: 'Summarize previous antenatal visits for P001.' },
  { label: 'Missing profile fields', prompt: 'What information is missing from P001 profile?' },
];

export interface AssistantControllerState {
  portal: AssistantPortalType;
  actor: AssistantActorIdentity;
  activeConversation: StoredAssistantConversation;
  recentConversations: StoredAssistantConversation[];
  draftText: string;
  isSending: boolean;
  isOnline: boolean;
  health: AssistantHealthResponse | null;
  transientError: string | null;
  emergencyEscalationActive: boolean;
  latestEscalatedSigns: string[];
}

export function createInitialAssistantState(params: {
  portal: AssistantPortalType;
  actor: AssistantActorIdentity;
  storage?: StorageLike | null;
  preferredLanguage?: AssistantLanguagePreference;
  isOnline?: boolean;
}): AssistantControllerState {
  const store = createAssistantHistoryStore(params.storage);
  const existing = store.loadConversations(params.actor, params.portal);
  const active =
    existing[0] ??
    store.createEmptyConversation(
      params.actor,
      params.portal,
      params.preferredLanguage ?? 'auto'
    );

  const lastEsc = [...active.messages]
    .reverse()
    .find((m) => m.response?.status === 'escalated' || m.response?.safety_flags.danger_sign_escalated);

  return {
    portal: params.portal,
    actor: params.actor,
    activeConversation: active,
    recentConversations: existing.length > 0 ? existing : [active],
    draftText: '',
    isSending: false,
    isOnline: params.isOnline ?? true,
    health: null,
    transientError: null,
    emergencyEscalationActive: Boolean(lastEsc),
    latestEscalatedSigns: lastEsc?.response?.safety_flags.triggered_danger_signs ?? [],
  };
}

export function getWelcomeMessage(portal: AssistantPortalType): string {
  return portal === 'mother' ? MOTHER_WELCOME_MESSAGE : ASHA_WELCOME_MESSAGE;
}

export function getStarterPrompts(portal: AssistantPortalType): AssistantStarterPrompt[] {
  return portal === 'mother' ? MOTHER_STARTER_PROMPTS : ASHA_STARTER_PROMPTS;
}

function makeMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function sendAssistantTurn(params: {
  state: AssistantControllerState;
  inputText: string;
  apiClient: MotherAssistantApiClient;
  storage?: StorageLike | null;
  confirmationToken?: string;
  sourceMessageIdForConfirmation?: string;
  onStreamDelta?: (delta: string, accumulatedText: string) => void;
  streamSignal?: AbortSignal;
}): Promise<AssistantControllerState> {
  const trimmed = params.inputText.trim();
  if (!trimmed) {
    return params.state;
  }

  if (params.state.isSending || params.apiClient.isRequestInFlight(params.state.activeConversation.conversationId)) {
    return {
      ...params.state,
      transientError: 'Please wait for the current reply to finish before sending again.',
    };
  }

  const store = createAssistantHistoryStore(params.storage);
  const nowIso = new Date().toISOString();

  const userMsg: AssistantChatMessage = {
    id: makeMessageId('usr'),
    role: 'user',
    text: trimmed,
    timestampIso: nowIso,
  };

  let workingMessages = params.state.activeConversation.messages;
  if (params.sourceMessageIdForConfirmation) {
    workingMessages = workingMessages.map((msg) =>
      msg.id === params.sourceMessageIdForConfirmation
        ? { ...msg, confirmationResolution: 'confirmed' as const }
        : msg
    );
  }

  const updatedTitle =
    workingMessages.length === 0
      ? trimmed.slice(0, 46) + (trimmed.length > 46 ? '…' : '')
      : params.state.activeConversation.title;

  const optimisticallyUpdatedThread: StoredAssistantConversation = {
    ...params.state.activeConversation,
    title: updatedTitle,
    updatedAtIso: nowIso,
    messages: [...workingMessages, userMsg],
  };

  try {
    const canStream =
      Boolean(params.onStreamDelta) && typeof params.apiClient.sendMessageStream === 'function';
    const response = canStream
      ? await params.apiClient.sendMessageStream(
          {
            actor: params.state.actor,
            conversationId: params.state.activeConversation.conversationId,
            message: trimmed,
            preferredLanguage: params.state.activeConversation.preferredLanguage,
            confirmationToken: params.confirmationToken,
          },
          {
            onTextDelta: params.onStreamDelta,
            signal: params.streamSignal,
          }
        )
      : await params.apiClient.sendMessage({
          actor: params.state.actor,
          conversationId: params.state.activeConversation.conversationId,
          message: trimmed,
          preferredLanguage: params.state.activeConversation.preferredLanguage,
          confirmationToken: params.confirmationToken,
        });

    const assistantMsg: AssistantChatMessage = {
      id: response.message_id || makeMessageId('ast'),
      role: 'assistant',
      text: response.reply_text,
      timestampIso: new Date().toISOString(),
      response,
      ...(response.status === 'provider_unavailable' || response.status === 'error'
        ? { retryableInputText: trimmed }
        : {}),
    };

    const completedThread: StoredAssistantConversation = {
      ...optimisticallyUpdatedThread,
      updatedAtIso: new Date().toISOString(),
      messages: [...optimisticallyUpdatedThread.messages, assistantMsg],
    };

    store.saveConversation(params.state.actor, completedThread);
    const refreshedList = store.loadConversations(params.state.actor, params.state.portal);

    const isEscalated =
      response.status === 'escalated' || response.safety_flags.danger_sign_escalated;

    return {
      ...params.state,
      activeConversation: completedThread,
      recentConversations: refreshedList.length > 0 ? refreshedList : [completedThread],
      draftText: '',
      isSending: false,
      transientError: null,
      emergencyEscalationActive:
        params.state.emergencyEscalationActive || isEscalated,
      latestEscalatedSigns: isEscalated
        ? response.safety_flags.triggered_danger_signs
        : params.state.latestEscalatedSigns,
    };
  } catch (err) {
    if (err instanceof DuplicateSubmissionGuardError) {
      return {
        ...params.state,
        transientError: err.message,
      };
    }

    const kind =
      err instanceof AssistantNetworkError ? err.kind : 'server';
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to reach the assistant service. Your message draft is preserved.';

    const errorAssistantMsg: AssistantChatMessage = {
      id: makeMessageId('err'),
      role: 'assistant',
      text: message,
      timestampIso: new Date().toISOString(),
      errorType: kind,
      retryableInputText: trimmed,
    };

    const erroredThread: StoredAssistantConversation = {
      ...optimisticallyUpdatedThread,
      updatedAtIso: new Date().toISOString(),
      messages: [...optimisticallyUpdatedThread.messages, errorAssistantMsg],
    };

    store.saveConversation(params.state.actor, erroredThread);
    const refreshedList = store.loadConversations(params.state.actor, params.state.portal);

    return {
      ...params.state,
      activeConversation: erroredThread,
      recentConversations: refreshedList.length > 0 ? refreshedList : [erroredThread],
      // Preserve unsent input in draftText when offline or network/timeout failure occurs!
      draftText: trimmed,
      isSending: false,
      isOnline: kind === 'offline' ? false : params.state.isOnline,
      transientError: message,
    };
  }
}

export function cancelPendingConfirmationMessage(params: {
  state: AssistantControllerState;
  sourceMessageId: string;
  storage?: StorageLike | null;
}): AssistantControllerState {
  const store = createAssistantHistoryStore(params.storage);
  const cancelNote: AssistantChatMessage = {
    id: makeMessageId('cnl'),
    role: 'assistant',
    text: 'Pending action cancelled. Nothing was saved or transmitted.',
    timestampIso: new Date().toISOString(),
  };

  const nextMessages = [
    ...params.state.activeConversation.messages.map((m) =>
      m.id === params.sourceMessageId
        ? { ...m, confirmationResolution: 'cancelled' as const }
        : m
    ),
    cancelNote,
  ];

  const updatedThread: StoredAssistantConversation = {
    ...params.state.activeConversation,
    updatedAtIso: new Date().toISOString(),
    messages: nextMessages,
  };
  store.saveConversation(params.state.actor, updatedThread);
  const refreshed = store.loadConversations(params.state.actor, params.state.portal);
  return {
    ...params.state,
    activeConversation: updatedThread,
    recentConversations: refreshed.length > 0 ? refreshed : [updatedThread],
  };
}

export function startNewAssistantConversation(params: {
  state: AssistantControllerState;
  storage?: StorageLike | null;
}): AssistantControllerState {
  const store = createAssistantHistoryStore(params.storage);
  const nextThread = store.createEmptyConversation(
    params.state.actor,
    params.state.portal,
    params.state.activeConversation.preferredLanguage
  );
  const existing = store.loadConversations(params.state.actor, params.state.portal);
  return {
    ...params.state,
    activeConversation: nextThread,
    recentConversations: [nextThread, ...existing],
    draftText: '',
    transientError: null,
    emergencyEscalationActive: false,
    latestEscalatedSigns: [],
  };
}
