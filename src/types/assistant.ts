/**
 * TypeScript contracts mirroring MOTHER Stage 1–2.4 FastAPI assistant endpoints.
 * Keeps frontend completely decoupled from vendor LLM SDKs or credentials.
 */

export type AssistantPortalType = 'mother' | 'asha';

export type AssistantLanguageCode = 'en' | 'kn' | 'ml' | 'hi' | 'tcy';

export type AssistantLanguagePreference = 'auto' | AssistantLanguageCode;

export type AssistantTurnStatus =
  | 'completed'
  | 'awaiting_confirmation'
  | 'clarification_needed'
  | 'escalated'
  | 'out_of_scope'
  | 'denied'
  | 'offline_unavailable'
  | 'provider_unavailable'
  | 'error';

export type AssistantActionClass =
  | 'READ'
  | 'LOW_RISK_WRITE'
  | 'SENSITIVE_WRITE'
  | 'EXTERNAL_ACTION'
  | 'PROHIBITED';

export interface AssistantActionRecord {
  tool_name: string;
  action_class: AssistantActionClass;
  status:
    | 'executed'
    | 'awaiting_confirmation'
    | 'blocked'
    | 'denied'
    | 'validation_failed';
  confirmation_token?: string | null;
  lifecycle_state?:
    | 'planned'
    | 'awaiting_confirmation'
    | 'executing'
    | 'completed'
    | 'failed'
    | 'pending_external_delivery';
  summary: string;
  result?: Record<string, unknown> | null;
}

export interface AssistantLanguageMetadata {
  active_language: string;
  language_name: string;
  detected_input_language: string;
  is_mixed_language: boolean;
  mixed_languages: string[];
  language_uncertain: boolean;
  text_supported: boolean;
  stt_supported: boolean;
  tts_supported: boolean;
}

export interface AssistantSafetyFlags {
  danger_sign_escalated: boolean;
  triggered_danger_signs: string[];
  medical_boundary_enforced: boolean;
  input_safety_flagged: boolean;
  declares_patient_safe: false;
}

export interface AssistantSourceReference {
  source_id: string;
  title: string;
  approved_by: string;
  version: string;
  language: string;
  publishing_organisation?: string | null;
  section_or_page?: string | null;
  source_url?: string | null;
  review_status?: string | null;
}

export interface VoiceLanguageCapability {
  code: AssistantLanguageCode;
  english_name: string;
  stt_supported: boolean;
  stt_note: string;
  tts_supported: boolean;
  tts_note: string;
  available_voices?: string[];
  default_voice_id?: string | null;
}

export interface VoiceCapabilitiesResponse {
  backend_stt_configured: boolean;
  backend_tts_configured: boolean;
  tts_provider?: string;
  tts_streaming_supported?: boolean;
  offline_voice_supported: boolean;
  languages: VoiceLanguageCapability[];
}

export interface VoiceTranscribeResponse {
  status: 'transcribed' | 'unavailable';
  transcript: string;
  language_code: string;
  confidence?: number | null;
  is_code_switched?: boolean;
  requires_transcript_confirmation: boolean;
  uncertainty_reason?: string | null;
  urgent_danger_signs_detected: string[];
  error_detail?: string | null;
}

export interface VoiceSynthesizeResponse {
  status: 'synthesized' | 'unavailable';
  audio_base64?: string | null;
  mime_type: string;
  language_code: string;
  voice_id?: string | null;
  provider_name?: string;
  cache_hit?: boolean;
  latency_ms?: number;
  error_detail?: string | null;
}

export interface VoiceSettingsPreferences {
  voicePlaybackEnabled: boolean;
  autoDetectLanguage: boolean;
  defaultVoiceId: string;
  malayalamVoiceId: string;
  kannadaVoiceId: string;
  speechRate: 0.85 | 1.0 | 1.15;
}

export type VoiceInteractionState =
  | 'idle'
  | 'recording'
  | 'transcribing'
  | 'review'
  | 'speaking'
  | 'paused'
  | 'error';

export interface AssistantTurnResponse {
  conversation_id: string;
  message_id: string;
  portal_role: string;
  agent_type: string;
  status: AssistantTurnStatus;
  reply_text: string;
  speech_text?: string | null;
  intent?: string | null;
  scope?: 'in_scope' | 'out_of_scope' | 'urgent_medical_concern' | null;
  language: AssistantLanguageMetadata;
  actions: AssistantActionRecord[];
  confirmation_required: boolean;
  confirmation_token?: string | null;
  safety_flags: AssistantSafetyFlags;
  source_references: AssistantSourceReference[];
  error_detail?: string | null;
}

export interface AssistantHealthResponse {
  status: string;
  stage: string;
  llm_provider: string;
  llm_model?: string | null;
  llm_configured: boolean;
  offline_llm_supported: boolean;
  stt_configured: boolean;
  tts_configured: boolean;
  auth_mode: string;
  persistence_adapter?: string;
  recommended_provider?: {
    recommended_provider: string;
    recommended_model: string;
    why_recommended: string;
  };
}

export interface AssistantLanguageOption {
  code: AssistantLanguageCode;
  english_name: string;
  native_name: string;
  text_supported: boolean;
  mixed_language_supported: boolean;
  stt_supported: boolean;
  tts_supported: boolean;
  speech_notes: string;
}

export interface AssistantActorIdentity {
  role: 'MOTHER' | 'ASHA_WORKER' | 'SUPERVISOR' | 'ADMIN';
  actorId: string;
}

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestampIso: string;
  response?: AssistantTurnResponse;
  errorType?: 'offline' | 'timeout' | 'network' | 'auth' | 'server';
  retryableInputText?: string;
  confirmationResolution?: 'confirmed' | 'cancelled';
}

export interface StoredAssistantConversation {
  conversationId: string;
  ownerKey: string;
  portal: AssistantPortalType;
  title: string;
  preferredLanguage: AssistantLanguagePreference;
  createdAtIso: string;
  updatedAtIso: string;
  messages: AssistantChatMessage[];
}
