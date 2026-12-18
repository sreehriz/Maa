/**
 * Authenticated HTTP client for MOTHER Stage 1–2.4 Assistant FastAPI routes.
 *
 * Security notes:
 * - Never embeds LLM API keys in frontend bundles.
 * - Caches development bearer token strictly in volatile class memory (cleared on logout).
 * - Prevents duplicate concurrent message submissions while awaiting a turn.
 */

import type {
  AssistantActorIdentity,
  AssistantHealthResponse,
  AssistantLanguageCode,
  AssistantLanguageOption,
  AssistantLanguagePreference,
  AssistantTurnResponse,
  VoiceCapabilitiesResponse,
  VoiceSynthesizeResponse,
  VoiceTranscribeResponse,
} from '@/types/assistant';

const DEFAULT_TIMEOUT_MS = 20000;

export class DuplicateSubmissionGuardError extends Error {
  constructor(message = 'A message request is already in progress. Please wait.') {
    super(message);
    this.name = 'DuplicateSubmissionGuardError';
  }
}

export class AssistantNetworkError extends Error {
  readonly kind: 'offline' | 'timeout' | 'network' | 'auth' | 'server';

  constructor(
    message: string,
    kind: 'offline' | 'timeout' | 'network' | 'auth' | 'server'
  ) {
    super(message);
    this.name = 'AssistantNetworkError';
    this.kind = kind;
  }
}

export interface SendAssistantMessageParams {
  actor: AssistantActorIdentity;
  conversationId: string;
  message: string;
  preferredLanguage?: AssistantLanguagePreference | null;
  confirmationToken?: string;
  reportedDangerSigns?: string[];
  submissionKey?: string;
}

function normalizeTurnResponsePayload(parsed: unknown): AssistantTurnResponse {
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as { status?: unknown }).status !== 'string' ||
    typeof (parsed as { reply_text?: unknown }).reply_text !== 'string'
  ) {
    throw new AssistantNetworkError(
      'Received an incomplete response from the assistant service. No changes were applied.',
      'server'
    );
  }
  const typed = parsed as AssistantTurnResponse;
  if (!typed.safety_flags || typeof typed.safety_flags !== 'object') {
    typed.safety_flags = {
      danger_sign_escalated: false,
      triggered_danger_signs: [],
      medical_boundary_enforced: false,
      input_safety_flagged: false,
      declares_patient_safe: false,
    };
  }
  if (!Array.isArray(typed.actions)) typed.actions = [];
  if (!Array.isArray(typed.source_references)) typed.source_references = [];
  return typed;
}

export interface AssistantApiClientOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  isOfflineFn?: () => boolean;
}

export interface StreamTurnCallbacks {
  onStatus?: (phase: string) => void;
  onTextDelta?: (delta: string, accumulated: string) => void;
  signal?: AbortSignal;
}

function resolveDefaultBaseUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const configured = env?.VITE_ML_API_BASE_URL;
  return typeof configured === 'string' && configured.trim()
    ? configured.trim().replace(/\/+$/, '')
    : '';
}

function defaultIsOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export class MotherAssistantApiClient {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly isOfflineFn: () => boolean;

  private cachedTokenKey: string | null = null;
  private cachedToken: string | null = null;
  private cachedRefreshToken: string | null = null;
  private tokenExpiresAtMs = 0;
  private readonly inFlightKeys = new Set<string>();

  constructor(options: AssistantApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? resolveDefaultBaseUrl();
    this.fetchFn =
      options.fetchFn ??
      ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.isOfflineFn = options.isOfflineFn ?? defaultIsOffline;
  }

  clearSession(): void {
    this.cachedTokenKey = null;
    this.cachedToken = null;
    this.cachedRefreshToken = null;
    this.tokenExpiresAtMs = 0;
    this.inFlightKeys.clear();
  }

  async logoutServerSession(): Promise<void> {
    const token = this.cachedToken;
    try {
      if (token && !this.isOfflineFn()) {
        await this.fetchWithTimeout('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {
      // Clear local volatile tokens unconditionally even if server unreachable
    } finally {
      this.clearSession();
    }
  }

  isRequestInFlight(conversationId?: string): boolean {
    if (!conversationId) return this.inFlightKeys.size > 0;
    for (const key of this.inFlightKeys) {
      if (key.startsWith(`${conversationId}:`)) return true;
    }
    return false;
  }

  private async fetchWithTimeout(path: string, init?: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchFn(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AssistantNetworkError(
          'The assistant service took too long to respond. Your message was kept so you can retry.',
          'timeout'
        );
      }
      throw new AssistantNetworkError(
        'Unable to reach the MOTHER assistant server. Check your connection and retry.',
        'network'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async getSessionToken(actor: AssistantActorIdentity): Promise<string> {
    return this.ensureBearerToken(actor);
  }

  private async ensureBearerToken(actor: AssistantActorIdentity): Promise<string> {
    const key = `${actor.role}:${actor.actorId}`;
    if (
      this.cachedToken &&
      this.cachedTokenKey === key &&
      Date.now() < this.tokenExpiresAtMs - 15000
    ) {
      return this.cachedToken;
    }

    // Attempt clean single-use refresh rotation if refresh token exists for the same actor
    if (this.cachedRefreshToken && this.cachedTokenKey === key) {
      try {
        const refreshResp = await this.fetchWithTimeout('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: this.cachedRefreshToken }),
        });
        if (refreshResp.ok) {
          const rotated = (await refreshResp.json()) as {
            access_token: string;
            refresh_token?: string | null;
            expires_in_seconds: number;
          };
          this.cachedToken = rotated.access_token;
          this.cachedRefreshToken = rotated.refresh_token ?? null;
          this.tokenExpiresAtMs = Date.now() + rotated.expires_in_seconds * 1000;
          return rotated.access_token;
        }
      } catch {
        // Fall through cleanly to fresh dev-auth handshake or rejection
      }
      this.cachedRefreshToken = null;
    }

    const resp = await this.fetchWithTimeout('/api/ml/dev-auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: actor.role,
        actor_id: actor.actorId,
      }),
    });

    if (!resp.ok) {
      let detail = `Session authentication failed (HTTP ${resp.status}).`;
      try {
        const body = (await resp.json()) as { detail?: string };
        if (body?.detail) detail = body.detail;
      } catch {
        // Keep sanitized message
      }
      throw new AssistantNetworkError(detail, 'auth');
    }

    const tokenPayload = (await resp.json()) as {
      access_token: string;
      refresh_token?: string | null;
      expires_in_seconds: number;
    };
    this.cachedTokenKey = key;
    this.cachedToken = tokenPayload.access_token;
    this.cachedRefreshToken = tokenPayload.refresh_token ?? null;
    this.tokenExpiresAtMs = Date.now() + tokenPayload.expires_in_seconds * 1000;
    return tokenPayload.access_token;
  }

  async fetchHealth(): Promise<AssistantHealthResponse | null> {
    if (this.isOfflineFn()) return null;
    try {
      const resp = await this.fetchWithTimeout('/api/assistant/health');
      if (!resp.ok) return null;
      return (await resp.json()) as AssistantHealthResponse;
    } catch {
      return null;
    }
  }

  async fetchLanguages(): Promise<AssistantLanguageOption[] | null> {
    if (this.isOfflineFn()) return null;
    try {
      const resp = await this.fetchWithTimeout('/api/assistant/languages');
      if (!resp.ok) return null;
      const data = (await resp.json()) as { languages?: AssistantLanguageOption[] };
      return Array.isArray(data.languages) ? data.languages : null;
    } catch {
      return null;
    }
  }

  async sendMessage(params: SendAssistantMessageParams): Promise<AssistantTurnResponse> {
    const dedupeKey =
      params.submissionKey ??
      `${params.conversationId}:${params.message.trim().toLowerCase()}:${params.confirmationToken ?? ''}`;

    if (this.inFlightKeys.has(dedupeKey)) {
      throw new DuplicateSubmissionGuardError();
    }

    if (this.isOfflineFn()) {
      throw new AssistantNetworkError(
        'You appear to be offline. Conversational AI requires connectivity unless a verified local LLM runtime is active. Your draft is preserved below.',
        'offline'
      );
    }

    this.inFlightKeys.add(dedupeKey);
    try {
      const token = await this.ensureBearerToken(params.actor);
      const resp = await this.fetchWithTimeout('/api/assistant/message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          conversation_id: params.conversationId,
          message: params.message,
          preferred_language:
            params.preferredLanguage && params.preferredLanguage !== 'auto'
              ? params.preferredLanguage
              : null,
          confirmation_token: params.confirmationToken ?? null,
          is_online: true,
          reported_danger_signs: params.reportedDangerSigns ?? [],
        }),
      });

      if (resp.status === 401 || resp.status === 403) {
        this.clearSession();
        throw new AssistantNetworkError(
          'Your session authorization expired or was denied by the server. Please retry.',
          'auth'
        );
      }

      if (resp.status === 429) {
        throw new AssistantNetworkError(
          'Rate limit reached (HTTP 429). Please wait a few seconds before retrying.',
          'server'
        );
      }

      if (!resp.ok) {
        throw new AssistantNetworkError(
          `Assistant service returned HTTP ${resp.status}. No changes were applied.`,
          'server'
        );
      }

      let parsed: unknown;
      try {
        parsed = await resp.json();
      } catch {
        throw new AssistantNetworkError(
          'Received an invalid response format from the assistant service. No changes were applied.',
          'server'
        );
      }
      return normalizeTurnResponsePayload(parsed);
    } finally {
      this.inFlightKeys.delete(dedupeKey);
    }
  }

  async sendMessageStream(
    params: SendAssistantMessageParams,
    callbacks: StreamTurnCallbacks = {}
  ): Promise<AssistantTurnResponse> {
    const dedupeKey =
      params.submissionKey ??
      `${params.conversationId}:${params.message.trim().toLowerCase()}:${params.confirmationToken ?? ''}`;

    if (this.inFlightKeys.has(dedupeKey)) {
      throw new DuplicateSubmissionGuardError();
    }

    if (this.isOfflineFn()) {
      throw new AssistantNetworkError(
        'You appear to be offline. Conversational AI requires connectivity unless a verified local LLM runtime is active. Your draft is preserved below.',
        'offline'
      );
    }

    this.inFlightKeys.add(dedupeKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 30000));
    const abortListener = () => controller.abort();
    callbacks.signal?.addEventListener('abort', abortListener);

    try {
      const token = await this.ensureBearerToken(params.actor);
      let resp: Response;
      try {
        resp = await this.fetchFn(`${this.baseUrl}/api/assistant/message/stream`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            conversation_id: params.conversationId,
            message: params.message,
            preferred_language:
              params.preferredLanguage && params.preferredLanguage !== 'auto'
                ? params.preferredLanguage
                : null,
            confirmation_token: params.confirmationToken ?? null,
            is_online: true,
            reported_danger_signs: params.reportedDangerSigns ?? [],
          }),
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new AssistantNetworkError(
            'The assistant service took too long to respond. Your message was kept so you can retry.',
            'timeout'
          );
        }
        throw new AssistantNetworkError(
          'Unable to reach the MOTHER assistant server. Check your connection and retry.',
          'network'
        );
      }

      if (resp.status === 404 || resp.status === 405) {
        this.inFlightKeys.delete(dedupeKey);
        return await this.sendMessage(params);
      }
      if (resp.status === 401 || resp.status === 403) {
        this.clearSession();
        throw new AssistantNetworkError(
          'Your session authorization expired or was denied by the server. Please retry.',
          'auth'
        );
      }
      if (resp.status === 429) {
        throw new AssistantNetworkError(
          'Rate limit reached (HTTP 429). Please wait a few seconds before retrying.',
          'server'
        );
      }
      if (!resp.ok) {
        throw new AssistantNetworkError(
          `Assistant service returned HTTP ${resp.status}. No changes were applied.`,
          'server'
        );
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/event-stream') || !resp.body) {
        const parsed = await resp.json();
        const turn = normalizeTurnResponsePayload(parsed);
        if (turn.reply_text) {
          callbacks.onTextDelta?.(turn.reply_text, turn.reply_text);
        }
        return turn;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let rawBuffer = '';
      let accumulatedText = '';
      let finalTurn: AssistantTurnResponse | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        rawBuffer += decoder.decode(value, { stream: true });
        const events = rawBuffer.split(/\r?\n\r?\n/);
        rawBuffer = events.pop() ?? '';

        for (const rawEvt of events) {
          const lines = rawEvt.split(/\r?\n/);
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('data:')) {
              dataLine += line.slice(5).trim();
            }
          }
          if (!dataLine) continue;
          let evtPayload: Record<string, unknown>;
          try {
            evtPayload = JSON.parse(dataLine) as Record<string, unknown>;
          } catch {
            continue;
          }
          const evtKind = String(evtPayload.event ?? '');
          if (evtKind === 'status' && typeof evtPayload.phase === 'string') {
            callbacks.onStatus?.(evtPayload.phase);
          } else if (evtKind === 'text_delta' && typeof evtPayload.delta === 'string') {
            accumulatedText += evtPayload.delta;
            callbacks.onTextDelta?.(evtPayload.delta, accumulatedText);
          } else if (evtKind === 'final' && evtPayload.response) {
            finalTurn = normalizeTurnResponsePayload(evtPayload.response);
          } else if (evtKind === 'error') {
            throw new AssistantNetworkError(
              String(evtPayload.detail ?? 'The assistant stream was interrupted.'),
              'server'
            );
          }
        }
      }

      if (!finalTurn) {
        throw new AssistantNetworkError(
          'Received an incomplete stream from the assistant service.',
          'server'
        );
      }
      return finalTurn;
    } finally {
      clearTimeout(timer);
      callbacks.signal?.removeEventListener('abort', abortListener);
      this.inFlightKeys.delete(dedupeKey);
    }
  }

  async fetchVoiceCapabilities(): Promise<VoiceCapabilitiesResponse | null> {
    if (this.isOfflineFn()) return null;
    try {
      const resp = await this.fetchWithTimeout('/api/assistant/voice/capabilities');
      if (!resp.ok) return null;
      return (await resp.json()) as VoiceCapabilitiesResponse;
    } catch {
      return null;
    }
  }

  async transcribeAudio(params: {
    actor: AssistantActorIdentity;
    audioBase64: string;
    languageHint: AssistantLanguagePreference;
  }): Promise<VoiceTranscribeResponse> {
    if (this.isOfflineFn()) {
      return {
        status: 'unavailable',
        transcript: '',
        language_code: params.languageHint,
        requires_transcript_confirmation: true,
        urgent_danger_signs_detected: [],
        error_detail: 'Cloud speech recognition is unavailable while offline.',
      };
    }
    const token = await this.ensureBearerToken(params.actor);
    const resp = await this.fetchWithTimeout('/api/assistant/voice/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        audio_base64: params.audioBase64,
        language_hint: params.languageHint,
        is_online: true,
      }),
    });
    if (!resp.ok) {
      throw new AssistantNetworkError(
        `Voice transcription failed (HTTP ${resp.status}).`,
        'server'
      );
    }
    return (await resp.json()) as VoiceTranscribeResponse;
  }

  async synthesizeSpeech(params: {
    actor: AssistantActorIdentity;
    text: string;
    languageCode: AssistantLanguageCode;
    voiceId?: string;
  }): Promise<VoiceSynthesizeResponse> {
    if (this.isOfflineFn()) {
      return {
        status: 'unavailable',
        mime_type: 'audio/mpeg',
        language_code: params.languageCode,
        error_detail: 'Cloud voice playback is unavailable while offline.',
      };
    }
    const token = await this.ensureBearerToken(params.actor);
    const resp = await this.fetchWithTimeout('/api/assistant/voice/synthesize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        text: params.text,
        language_code: params.languageCode,
        ...(params.voiceId ? { voice_id: params.voiceId } : {}),
        is_online: true,
      }),
    });
    if (!resp.ok) {
      throw new AssistantNetworkError(
        `Voice synthesis failed (HTTP ${resp.status}).`,
        'server'
      );
    }
    return (await resp.json()) as VoiceSynthesizeResponse;
  }

  async syncOfflineRecords(params: {
    actor: AssistantActorIdentity;
    visits?: Array<Record<string, unknown>>;
    reminders?: Array<Record<string, unknown>>;
    patients?: Array<Record<string, unknown>>;
  }): Promise<{
    synced_count: number;
    conflict_count: number;
    failed_count: number;
    outcomes: Array<{
      client_record_id: string;
      record_kind: 'visit' | 'reminder' | 'patient';
      sync_status: 'local-only' | 'synced' | 'pending-sync' | 'failed-sync';
      outcome: 'synced' | 'idempotent_replay' | 'conflict_rejected' | 'failed_sync';
      server_record_id?: string | null;
      detail: string;
    }>;
  }> {
    if (this.isOfflineFn()) {
      throw new AssistantNetworkError(
        'Offline sync cannot run until internet connectivity is restored. Queued items remain safely preserved locally.',
        'offline'
      );
    }
    const token = await this.ensureBearerToken(params.actor);
    const resp = await this.fetchWithTimeout('/api/assistant/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        visits: params.visits ?? [],
        reminders: params.reminders ?? [],
        patients: params.patients ?? [],
      }),
    });
    if (resp.status === 401 || resp.status === 403) {
      throw new AssistantNetworkError(
        'Synchronization authorization was denied or revoked by the server.',
        'auth'
      );
    }
    if (!resp.ok) {
      throw new AssistantNetworkError(
        `Offline synchronization failed (HTTP ${resp.status}). Queued items remain intact for retry.`,
        'server'
      );
    }
    return (await resp.json()) as {
      synced_count: number;
      conflict_count: number;
      failed_count: number;
      outcomes: Array<{
        client_record_id: string;
        record_kind: 'visit' | 'reminder' | 'patient';
        sync_status: 'local-only' | 'synced' | 'pending-sync' | 'failed-sync';
        outcome: 'synced' | 'idempotent_replay' | 'conflict_rejected' | 'failed_sync';
        server_record_id?: string | null;
        detail: string;
      }>;
    };
  }
}

export const assistantApiClient = new MotherAssistantApiClient();
