import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  AlertOctagon,
  Globe,
  Info,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { buildContextualQuickReplies } from '@/components/assistant/AssistantInteractiveCards';
import { AssistantMessageCard } from '@/components/assistant/AssistantMessageCard';
import { SafeMarkdownText } from '@/components/assistant/SafeMarkdownText';
import { useTheme } from '@/hooks/useTheme';
import { startAudioVadMonitor, type AudioVadHandle } from '@/utils/audioVadRecorder';
import { StreamingSpeechQueue } from '@/utils/streamingSpeechQueue';
import { dexieAgentDataAdapter } from '@/services/agentDataAdapter';
import { assistantApiClient } from '@/services/assistantApiClient';
import {
  cancelPendingConfirmationMessage,
  createInitialAssistantState,
  getStarterPrompts,
  getWelcomeMessage,
  sendAssistantTurn,
  startNewAssistantConversation,
  type AssistantControllerState,
} from '@/services/assistantConversationManager';
import { assistantHistoryStore } from '@/services/assistantHistoryStore';
import {
  base64ToAudioObjectUrl,
  blobToBase64,
  DEFAULT_FEMALE_VOICE_OPTIONS,
  evaluateVoiceAvailability,
  INTER_SENTENCE_PAUSE_MS,
  KANNADA_FEMALE_VOICE_OPTIONS,
  loadVoiceSettings,
  MALAYALAM_FEMALE_VOICE_OPTIONS,
  PREFERRED_CONVERSATIONAL_RATE_DEFAULT,
  PREFERRED_FEMALE_PITCH,
  resolveConfiguredVoiceForLanguage,
  resolveSpeechLocale,
  saveVoiceSettings,
  selectPreferredFemaleVoice,
  transcriptContainsClinicalValues,
  type SpeechPlaybackRate,
} from '@/services/voiceSessionService';
import {
  normalizeTextForSpeech,
  splitIntoSpeechChunks,
} from '@/utils/speechNormalizer';
import type {
  AssistantActorIdentity,
  AssistantLanguageCode,
  AssistantLanguagePreference,
  AssistantPortalType,
  VoiceCapabilitiesResponse,
  VoiceInteractionState,
  VoiceSettingsPreferences,
} from '@/types/assistant';

interface AssistantChatPanelProps {
  portal: AssistantPortalType;
  actor: AssistantActorIdentity;
}

const LANGUAGE_CHOICES: Array<{ code: AssistantLanguagePreference; label: string }> = [
  { code: 'auto', label: 'Auto-detect language' },
  { code: 'en', label: 'English' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'ml', label: 'മലയാളം (Malayalam)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'tcy', label: 'ತುಳು (Tulu text)' },
];

export function AssistantChatPanel({ portal, actor }: AssistantChatPanelProps) {
  const { isDark } = useTheme();
  const [controllerState, setControllerState] = useState<AssistantControllerState>(() =>
    createInitialAssistantState({
      portal,
      actor,
      isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    })
  );

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Stage 3.5 & 4.4 Ephemeral Voice State (explicit privacy consent & click-to-record)
  const [voiceCaps, setVoiceCaps] = useState<VoiceCapabilitiesResponse | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceInteractionState>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceConsentAccepted, setVoiceConsentAccepted] = useState(false);
  const [showVoiceConsentPrompt, setShowVoiceConsentPrompt] = useState(false);
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettingsPreferences>(() =>
    loadVoiceSettings()
  );
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [speechRate, setSpeechRate] = useState<SpeechPlaybackRate>(
    () => loadVoiceSettings().speechRate
  );
  const [transcriptPreview, setTranscriptPreview] = useState<string>('');
  const [transcriptWarning, setTranscriptWarning] = useState<string | null>(null);
  const [transcriptConfidence, setTranscriptConfidence] = useState<number | null>(null);
  const [transcriptDetectedLang, setTranscriptDetectedLang] = useState<string | null>(null);
  const [transcriptCodeSwitched, setTranscriptCodeSwitched] = useState(false);
  const [transcriptUrgentSigns, setTranscriptUrgentSigns] = useState<string[]>([]);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string | null>(null);
  const [pendingUserMessageText, setPendingUserMessageText] = useState<string | null>(null);
  const [streamingReplyText, setStreamingReplyText] = useState<string>('');
  const [micAudioLevel, setMicAudioLevel] = useState<number>(0);
  const [micSpeechDetected, setMicSpeechDetected] = useState<boolean>(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const vadHandleRef = useRef<AudioVadHandle | null>(null);
  const speechRecRef = useRef<{ stop: () => void; abort?: () => void } | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const streamingQueueRef = useRef<StreamingSpeechQueue | null>(null);
  const audioCacheRef = useRef<
    Map<string, { audioBase64: string; mimeType: string; voiceId: string }>
  >(new Map());
  const speechCancelledIntentionallyRef = useRef(false);
  const speechRecCancelledIntentionallyRef = useRef(false);
  const speechPlaybackSessionRef = useRef(0);
  const speechPauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechPausedRef = useRef(false);
  const resumePendingChunkFnRef = useRef<(() => void) | null>(null);
  const syncedCohortActorKeyRef = useRef<string | null>(null);
  const cohortSyncPromiseRef = useRef<Promise<void> | null>(null);
  const preferredLangRef = useRef<AssistantLanguagePreference>(
    controllerState.activeConversation.preferredLanguage
  );
  preferredLangRef.current = controllerState.activeConversation.preferredLanguage;

  // Synchronize local IndexedDB assigned cohort metadata (no phone/Aadhaar/address) for ASHA/Supervisor turns
  const ensureCohortSyncedToBackend = useCallback(async () => {
    if (
      portal !== 'asha' ||
      actor.role === 'MOTHER' ||
      !actor.actorId.trim() ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return;
    }
    const actorKey = `${actor.role}:${actor.actorId.trim().toUpperCase()}`;
    if (syncedCohortActorKeyRef.current === actorKey) {
      return;
    }
    if (cohortSyncPromiseRef.current) {
      await cohortSyncPromiseRef.current;
      return;
    }
    const task = (async () => {
      try {
        const patients = await dexieAgentDataAdapter.buildRedactedCohortSyncPayload({
          role: actor.role,
          actorId: actor.actorId,
        });
        if (patients.length > 0) {
          await assistantApiClient.syncOfflineRecords({
            actor,
            patients,
          });
        }
        syncedCohortActorKeyRef.current = actorKey;
      } catch {
        // Offline or auth unavailable: leave local storage unaffected without interrupting chat
      } finally {
        cohortSyncPromiseRef.current = null;
      }
    })();
    cohortSyncPromiseRef.current = task;
    await task;
  }, [portal, actor]);

  // Re-initialize strictly scoped state if actor or portal switches
  useEffect(() => {
    syncedCohortActorKeyRef.current = null;
    audioCacheRef.current.clear();
    setControllerState(
      createInitialAssistantState({
        portal,
        actor,
        isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
      })
    );
  }, [portal, actor.role, actor.actorId]);

  // Monitor browser online/offline transitions cleanly
  useEffect(() => {
    function handleOnline() {
      setControllerState((prev) => ({ ...prev, isOnline: true }));
    }
    function handleOffline() {
      setControllerState((prev) => ({ ...prev, isOnline: false }));
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Poll non-secret assistant & voice readiness health on mount / reconnect
  const refreshHealth = useCallback(async () => {
    const [health, vCaps] = await Promise.all([
      assistantApiClient.fetchHealth(),
      assistantApiClient.fetchVoiceCapabilities(),
    ]);
    setControllerState((prev) => ({ ...prev, health }));
    setVoiceCaps(vCaps);
  }, []);

  useEffect(() => {
    if (controllerState.isOnline) {
      void refreshHealth();
      if (portal === 'asha') {
        void ensureCohortSyncedToBackend();
      }
    }
  }, [controllerState.isOnline, refreshHealth, portal, ensureCohortSyncedToBackend]);

  // Clean up any active microphone streams / playback on unmount or portal switch
  const stopSpeaking = useCallback(() => {
    speechPlaybackSessionRef.current += 1;
    speechPausedRef.current = false;
    resumePendingChunkFnRef.current = null;
    if (streamingQueueRef.current) {
      streamingQueueRef.current.cancel();
      streamingQueueRef.current = null;
    }
    if (speechPauseTimerRef.current) {
      clearTimeout(speechPauseTimerRef.current);
      speechPauseTimerRef.current = null;
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      speechCancelledIntentionallyRef.current = true;
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
    setActiveVoiceLabel(null);
    setVoiceState((prev) => (prev === 'speaking' || prev === 'paused' ? 'idle' : prev));
  }, []);

  const pauseSpeaking = useCallback(() => {
    speechPausedRef.current = true;
    if (streamingQueueRef.current) {
      streamingQueueRef.current.pause();
    } else if (activeAudioRef.current) {
      activeAudioRef.current.pause();
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (typeof window.speechSynthesis.pause === 'function') {
        window.speechSynthesis.pause();
      }
    }
    setVoiceState('paused');
  }, []);

  const resumeSpeaking = useCallback(() => {
    speechPausedRef.current = false;
    if (streamingQueueRef.current) {
      streamingQueueRef.current.resume();
    } else if (activeAudioRef.current) {
      void activeAudioRef.current.play();
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (typeof window.speechSynthesis.resume === 'function') {
        window.speechSynthesis.resume();
      }
      if (resumePendingChunkFnRef.current) {
        const nextFn = resumePendingChunkFnRef.current;
        resumePendingChunkFnRef.current = null;
        nextFn();
      }
    }
    setVoiceState('speaking');
  }, []);

  const stopRecordingTracks = useCallback(() => {
    if (vadHandleRef.current) {
      vadHandleRef.current.stop();
      vadHandleRef.current = null;
    }
    setMicAudioLevel(0);
    setMicSpeechDetected(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore stop failure during teardown
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (speechRecRef.current) {
      speechRecCancelledIntentionallyRef.current = true;
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
  }, []);

  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      stopSpeaking();
      stopRecordingTracks();
      cache.clear();
    };
  }, [stopSpeaking, stopRecordingTracks]);

  // Smooth auto-scroll when new messages or live streamed text arrive
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [
    controllerState.activeConversation.messages.length,
    controllerState.isSending,
    streamingReplyText,
    pendingUserMessageText,
  ]);

  const welcomeMessage = useMemo(() => getWelcomeMessage(portal), [portal]);
  const starterPrompts = useMemo(() => getStarterPrompts(portal), [portal]);

  async function submitMessageText(
    rawText: string,
    options?: { confirmationToken?: string; sourceMessageId?: string }
  ) {
    const trimmed = rawText.trim();
    if (!trimmed || controllerState.isSending) return;

    // Cancel any ongoing speech playback cleanly when the user sends a new message
    stopSpeaking();
    setVoiceError(null);
    setPendingUserMessageText(trimmed);
    setStreamingReplyText('');

    const currentSnapshot: AssistantControllerState = {
      ...controllerState,
      activeConversation: {
        ...controllerState.activeConversation,
        preferredLanguage: preferredLangRef.current,
      },
      isSending: true,
      transientError: null,
    };
    setControllerState(currentSnapshot);

    if (portal === 'asha') {
      await ensureCohortSyncedToBackend();
    }

    const expectedLang =
      preferredLangRef.current !== 'auto'
        ? preferredLangRef.current
        : effectiveVoiceLanguage;
    const expectedBackendTts =
      voiceCaps?.languages.find((l) => l.code === expectedLang)?.tts_supported ?? false;
    const shouldAutoStreamTts =
      voiceSettings.voicePlaybackEnabled &&
      controllerState.isOnline &&
      expectedLang !== 'tcy' &&
      expectedBackendTts;

    let activeStreamQueue: StreamingSpeechQueue | null = null;
    let streamQueueStartedAudio = false;
    const playbackSession = speechPlaybackSessionRef.current;

    if (shouldAutoStreamTts) {
      const streamVoiceId = resolveConfiguredVoiceForLanguage(
        expectedLang,
        voiceSettings,
        voiceCaps
      );
      const effectiveRate =
        speechRate === 1.0 ? PREFERRED_CONVERSATIONAL_RATE_DEFAULT : speechRate;
      activeStreamQueue = new StreamingSpeechQueue({
        playbackRate: effectiveRate,
        maxAutoSpokenChunks: 5,
        synthesizeFn: async (spokenChunk) => {
          const res = await assistantApiClient.synthesizeSpeech({
            actor,
            text: spokenChunk,
            languageCode: expectedLang,
            voiceId: streamVoiceId,
          });
          if (res.status !== 'synthesized' || !res.audio_base64) return null;
          return {
            audioBase64: res.audio_base64,
            mimeType: res.mime_type,
            voiceId: res.voice_id,
          };
        },
        onFirstAudioStart: (vid) => {
          if (playbackSession !== speechPlaybackSessionRef.current) return;
          streamQueueStartedAudio = true;
          setSpeakingMessageId('streaming-turn');
          setActiveVoiceLabel(`${vid || streamVoiceId || 'Female Neural'} (${expectedLang.toUpperCase()})`);
          setVoiceState('speaking');
        },
        onAudioFinished: () => {
          if (playbackSession !== speechPlaybackSessionRef.current) return;
          setSpeakingMessageId(null);
          setActiveVoiceLabel(null);
          setVoiceState((prev) => (prev === 'speaking' || prev === 'paused' ? 'idle' : prev));
          if (streamingQueueRef.current === activeStreamQueue) {
            streamingQueueRef.current = null;
          }
        },
      });
      activeStreamQueue.setLanguageCode(expectedLang);
      streamingQueueRef.current = activeStreamQueue;
    }

    const nextState = await sendAssistantTurn({
      state: { ...currentSnapshot, isSending: false },
      inputText: trimmed,
      apiClient: assistantApiClient,
      confirmationToken: options?.confirmationToken,
      sourceMessageIdForConfirmation: options?.sourceMessageId,
      onStreamDelta: (delta, accumulated) => {
        setStreamingReplyText(accumulated);
        activeStreamQueue?.pushDelta(delta);
      },
    });

    setPendingUserMessageText(null);
    setStreamingReplyText('');

    const lastMsg =
      nextState.activeConversation.messages[nextState.activeConversation.messages.length - 1];
    if (lastMsg?.role === 'assistant' && lastMsg.response?.actions?.length) {
      for (const act of lastMsg.response.actions) {
        if (act.status === 'executed') {
          void dexieAgentDataAdapter.applyVerifiedServerActionResult(
            { role: actor.role, actorId: actor.actorId },
            act
          );
        }
      }
    }
    setControllerState((prev) => ({
      ...nextState,
      draftText:
        nextState.draftText === '' &&
        prev.draftText.trim().length > 0 &&
        prev.draftText.trim() !== trimmed
          ? prev.draftText
          : nextState.draftText,
    }));

    // Automatic speech finalization / language-switch verification on final response
    const finalResp = lastMsg?.response;
    const finalLang =
      (finalResp?.language?.active_language as AssistantLanguageCode | undefined) ?? expectedLang;
    const boundaryOverrode = Boolean(finalResp?.safety_flags?.medical_boundary_enforced);
    const languageChangedMidTurn = finalLang !== expectedLang;

    if (activeStreamQueue) {
      if (boundaryOverrode || languageChangedMidTurn) {
        activeStreamQueue.cancel();
        if (streamingQueueRef.current === activeStreamQueue) {
          streamingQueueRef.current = null;
        }
      } else {
        activeStreamQueue.finalize();
      }
    }

    const shouldSpeakFallback =
      voiceSettings.voicePlaybackEnabled &&
      controllerState.isOnline &&
      lastMsg?.role === 'assistant' &&
      !lastMsg.errorType &&
      finalResp?.status !== 'provider_unavailable' &&
      finalResp?.status !== 'offline_unavailable' &&
      finalLang !== 'tcy' &&
      (!activeStreamQueue || boundaryOverrode || languageChangedMidTurn);

    if (shouldSpeakFallback && lastMsg) {
      void handleSpeakMessage(
        lastMsg.id,
        finalResp?.speech_text ?? lastMsg.text,
        finalLang,
        { suppressUnavailableBanner: true }
      );
    } else if (activeStreamQueue && streamQueueStartedAudio && lastMsg && !boundaryOverrode && !languageChangedMidTurn) {
      setSpeakingMessageId(lastMsg.id);
    }
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitMessageText(controllerState.draftText);
    }
  }

  function updateVoiceSettings(patch: Partial<VoiceSettingsPreferences>) {
    setVoiceSettings((prev) => {
      const next: VoiceSettingsPreferences = { ...prev, ...patch };
      saveVoiceSettings(next);
      return next;
    });
    if (typeof patch.speechRate === 'number') {
      setSpeechRate(patch.speechRate);
    }
    if (patch.voicePlaybackEnabled === false) {
      stopSpeaking();
    }
    if (patch.autoDetectLanguage === true) {
      handleLanguageChange('auto');
    } else if (patch.autoDetectLanguage === false && activeLanguage === 'auto') {
      handleLanguageChange(effectiveVoiceLanguage);
    }
  }

  function handleLanguageChange(nextLang: AssistantLanguagePreference) {
    stopSpeaking();
    preferredLangRef.current = nextLang;
    setVoiceSettings((prev) => {
      const nextAuto = nextLang === 'auto';
      if (prev.autoDetectLanguage === nextAuto) return prev;
      const updated = { ...prev, autoDetectLanguage: nextAuto };
      saveVoiceSettings(updated);
      return updated;
    });
    setControllerState((prev) => {
      const updated = {
        ...prev.activeConversation,
        preferredLanguage: nextLang,
      };
      assistantHistoryStore.saveConversation(prev.actor, updated);
      return {
        ...prev,
        activeConversation: updated,
      };
    });
  }

  function handleStartNewChat() {
    stopSpeaking();
    audioCacheRef.current.clear();
    setControllerState((prev) => startNewAssistantConversation({ state: prev }));
    inputRef.current?.focus();
  }

  function handleSelectConversation(conversationId: string) {
    const match = controllerState.recentConversations.find(
      (c) => c.conversationId === conversationId
    );
    if (!match) return;
    setControllerState((prev) => ({
      ...prev,
      activeConversation: match,
      transientError: null,
    }));
  }

  const portalAccentBg =
    portal === 'mother'
      ? isDark
        ? 'bg-[#FFCED8]/15 border-[#FFCED8]/35 text-[#FFCED8]'
        : 'bg-[#FFDDDD] border-[#f2c3c3] text-[#49383D]'
      : isDark
        ? 'bg-[#FFE8C4]/15 border-[#FFE8C4]/35 text-[#FFE8C4]'
        : 'bg-[#FFE8C4] border-[#e8c68f] text-[#49383D]';

  const providerConfigured = controllerState.health?.llm_configured ?? false;
  const activeLanguage = controllerState.activeConversation.preferredLanguage;

  const lastAssistantMessage = useMemo(() => {
    const msgs = controllerState.activeConversation.messages;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'assistant' && msgs[i].text.trim()) {
        return msgs[i];
      }
    }
    return null;
  }, [controllerState.activeConversation.messages]);

  const effectiveVoiceLanguage: AssistantLanguageCode =
    activeLanguage !== 'auto'
      ? activeLanguage
      : ((lastAssistantMessage?.response?.language?.active_language as
          | AssistantLanguageCode
          | undefined) ?? 'en');

  const hasBrowserMediaRecorder =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';
  const speechRecCtor =
    typeof window !== 'undefined'
      ? ((
          window as unknown as {
            SpeechRecognition?: new () => {
              lang: string;
              interimResults: boolean;
              maxAlternatives: number;
              onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }>> }) => void) | null;
              onerror: ((ev: { error?: string }) => void) | null;
              onend: (() => void) | null;
              start: () => void;
              stop: () => void;
            };
            webkitSpeechRecognition?: new () => {
              lang: string;
              interimResults: boolean;
              maxAlternatives: number;
              onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }>> }) => void) | null;
              onerror: ((ev: { error?: string }) => void) | null;
              onend: (() => void) | null;
              start: () => void;
              stop: () => void;
            };
          }
        ).SpeechRecognition ??
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => {
              lang: string;
              interimResults: boolean;
              maxAlternatives: number;
              onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }>> }) => void) | null;
              onerror: ((ev: { error?: string }) => void) | null;
              onend: (() => void) | null;
              start: () => void;
              stop: () => void;
            };
          }
        ).webkitSpeechRecognition ??
        null)
      : null;
  const hasBrowserSpeechSynthesis =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const voiceAvailability = evaluateVoiceAvailability({
    language: effectiveVoiceLanguage,
    isOnline: controllerState.isOnline,
    backendCaps: voiceCaps,
    hasBrowserMediaRecorder,
    hasBrowserSpeechRecognition: Boolean(speechRecCtor),
    hasBrowserSpeechSynthesis,
  });

  async function handleToggleRecording(bypassConsentCheck = false) {
    setVoiceError(null);
    stopSpeaking();
    if (voiceState === 'recording') {
      stopRecordingTracks();
      return;
    }
    if (!controllerState.isOnline) {
      setVoiceError(
        'Voice input requires an active internet connection. Your text draft and local health records stay accessible.'
      );
      setVoiceState('error');
      return;
    }
    if (effectiveVoiceLanguage === 'tcy' && !voiceAvailability.canRecord) {
      setVoiceError(
        voiceAvailability.reason ??
          'Tulu speech recognition is unverified and unavailable; please type your question instead.'
      );
      setVoiceState('error');
      return;
    }
    if (!bypassConsentCheck && !voiceConsentAccepted) {
      setShowVoiceConsentPrompt(true);
      return;
    }

    const backendLangStt =
      voiceCaps?.languages.find((l) => l.code === effectiveVoiceLanguage)?.stt_supported ?? false;

    if (backendLangStt && hasBrowserMediaRecorder) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        const chunks: Blob[] = [];
        recorder.ondataavailable = (evt) => {
          if (evt.data.size > 0) chunks.push(evt.data);
        };
        vadHandleRef.current = startAudioVadMonitor(stream, {
          minRecordingMsBeforeAutoStop: 1100,
          silenceHangoverMs: 1500,
          onLevel: (level, speaking) => {
            setMicAudioLevel(level);
            setMicSpeechDetected(speaking);
          },
          onEndOfSpeech: () => {
            if (recorder.state !== 'inactive') {
              try {
                recorder.stop();
              } catch {
                // ignore stop races
              }
            }
          },
        });
        recorder.onstop = () => {
          if (vadHandleRef.current) {
            vadHandleRef.current.stop();
            vadHandleRef.current = null;
          }
          setMicAudioLevel(0);
          setMicSpeechDetected(false);
          for (const track of stream.getTracks()) track.stop();
          mediaStreamRef.current = null;
          mediaRecorderRef.current = null;
          void (async () => {
            if (chunks.length === 0) {
              setVoiceState('error');
              setVoiceError('No audio was captured. Please try speaking again.');
              return;
            }
            setVoiceState('transcribing');
            try {
              const audioBlob = new Blob(chunks, { type: 'audio/webm' });
              const audioBase64 = await blobToBase64(audioBlob);
              const res = await assistantApiClient.transcribeAudio({
                actor,
                audioBase64,
                languageHint: activeLanguage === 'auto' ? 'auto' : effectiveVoiceLanguage,
              });
              if (res.status !== 'transcribed' || !res.transcript.trim()) {
                setVoiceState('error');
                setVoiceError(
                  res.error_detail ??
                    'Speech could not be transcribed clearly. Please retry or type.'
                );
                return;
              }
              setTranscriptPreview(res.transcript);
              setTranscriptWarning(res.uncertainty_reason ?? null);
              setTranscriptConfidence(
                typeof res.confidence === 'number' ? res.confidence : null
              );
              setTranscriptDetectedLang(res.language_code || null);
              setTranscriptCodeSwitched(Boolean(res.is_code_switched));
              setTranscriptUrgentSigns(res.urgent_danger_signs_detected ?? []);
              if (
                activeLanguage !== 'auto' &&
                res.language_code &&
                res.language_code !== activeLanguage &&
                ['en', 'kn', 'ml', 'hi'].includes(res.language_code)
              ) {
                handleLanguageChange(res.language_code as AssistantLanguageCode);
              }
              setVoiceState('review');
            } catch (err) {
              setVoiceState('error');
              setVoiceError(
                err instanceof Error
                  ? err.message
                  : 'Voice transcription failed. Please try again.'
              );
            }
          })();
        };
        setVoiceState('recording');
        recorder.start();
        return;
      } catch {
        setVoiceState('error');
        setVoiceError('Microphone permission was denied or unavailable on this device.');
        return;
      }
    }

    if (speechRecCtor) {
      const locale = resolveSpeechLocale(effectiveVoiceLanguage);
      if (!locale) {
        setVoiceState('error');
        setVoiceError(
          'Speech recognition is not supported for this language yet. Please type instead.'
        );
        return;
      }
      try {
        const rec = new speechRecCtor();
        speechRecRef.current = rec;
        rec.lang = locale;
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onresult = (event) => {
          const item = event.results?.[0]?.[0];
          const spoken = item?.transcript?.trim() ?? '';
          if (!spoken) {
            setVoiceState('error');
            setVoiceError('No speech was detected. Please retry speaking.');
            return;
          }
          const lowConf = typeof item?.confidence === 'number' && item.confidence < 0.78;
          const clinicalNums = transcriptContainsClinicalValues(spoken);
          setTranscriptPreview(spoken);
          setTranscriptConfidence(
            typeof item?.confidence === 'number' ? item.confidence : null
          );
          setTranscriptDetectedLang(activeLanguage);
          setTranscriptCodeSwitched(false);
          setTranscriptUrgentSigns([]);
          setTranscriptWarning(
            lowConf || clinicalNums
              ? 'Please double-check spoken clinical numbers, dates, or names before sending.'
              : null
          );
          setVoiceState('review');
        };
        rec.onerror = (ev) => {
          if (speechRecCancelledIntentionallyRef.current || ev.error === 'aborted') {
            speechRecCancelledIntentionallyRef.current = false;
            setVoiceState((prev) => (prev === 'recording' ? 'idle' : prev));
            return;
          }
          setVoiceState('error');
          setVoiceError(
            ev.error === 'not-allowed'
              ? 'Microphone permission was declined.'
              : 'Could not hear speech clearly. You can retry or type below.'
          );
        };
        rec.onend = () => {
          speechRecRef.current = null;
          setVoiceState((prev) => (prev === 'recording' ? 'idle' : prev));
        };
        setVoiceState('recording');
        rec.start();
        return;
      } catch {
        setVoiceState('error');
        setVoiceError('Unable to initialize browser speech recognition.');
        return;
      }
    }

    setVoiceState('error');
    setVoiceError(
      voiceAvailability.reason ??
        'No microphone/speech recognition provider is configured or available here.'
    );
  }

  function clearTranscriptReviewState() {
    setTranscriptPreview('');
    setTranscriptWarning(null);
    setTranscriptConfidence(null);
    setTranscriptDetectedLang(null);
    setTranscriptCodeSwitched(false);
    setTranscriptUrgentSigns([]);
  }

  function handleConfirmTranscript() {
    const clean = transcriptPreview.trim();
    if (!clean) return;
    clearTranscriptReviewState();
    setVoiceState('idle');
    void submitMessageText(clean);
  }

  function handleDiscardTranscript() {
    clearTranscriptReviewState();
    setVoiceState('idle');
  }

  async function handleSpeakMessage(
    messageId: string,
    rawText: string,
    langCode: AssistantLanguageCode,
    speakOptions?: { suppressUnavailableBanner?: boolean }
  ) {
    stopSpeaking();
    setVoiceError(null);
    if (!voiceSettings.voicePlaybackEnabled) {
      setVoiceState('idle');
      setVoiceError('Voice playback is turned off in Voice Settings.');
      return;
    }
    if (!controllerState.isOnline) {
      setVoiceState('error');
      setVoiceError('Speech playback requires an internet connection when offline.');
      return;
    }

    if (langCode === 'tcy' && !(voiceCaps?.languages.find((l) => l.code === 'tcy')?.tts_supported)) {
      setVoiceState('error');
      setVoiceError(
        'Tulu voice output is unverified and unavailable. Text response remains shown on screen.'
      );
      return;
    }

    // Never feed raw Markdown, JSON, or UI metadata into TTS
    const spokenText = normalizeTextForSpeech(rawText, {
      languageCode: langCode,
      speakCodeBlocks: false,
      maxSpokenSentences: 5,
    });
    if (!spokenText) {
      setVoiceState('error');
      setVoiceError('This response has no plain prose to read aloud.');
      return;
    }

    const playbackSession = speechPlaybackSessionRef.current;
    const effectiveRate =
      speechRate === 1.0 ? PREFERRED_CONVERSATIONAL_RATE_DEFAULT : speechRate;

    const playBase64Audio = async (
      audioBase64: string,
      mimeType: string,
      resolvedVoiceId: string | null | undefined
    ) => {
      const audioUrl = base64ToAudioObjectUrl(audioBase64, mimeType);
      const audio = new Audio(audioUrl);
      audio.playbackRate = effectiveRate;
      activeAudioRef.current = audio;
      setActiveVoiceLabel(
        `${resolvedVoiceId || 'Female Neural'} (${langCode.toUpperCase()})`
      );
      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        activeAudioRef.current = null;
        setSpeakingMessageId(null);
        setActiveVoiceLabel(null);
        setVoiceState('idle');
      };
      audio.onerror = () => {
        URL.revokeObjectURL(audioUrl);
        activeAudioRef.current = null;
        setSpeakingMessageId(null);
        setActiveVoiceLabel(null);
        setVoiceState('error');
        setVoiceError('Audio playback failed.');
      };
      await audio.play();
    };

    let activeCaps = voiceCaps;
    let backendLangTts =
      activeCaps?.languages.find((l) => l.code === langCode)?.tts_supported ?? false;
    if (!backendLangTts && controllerState.isOnline) {
      try {
        const freshCaps = await assistantApiClient.fetchVoiceCapabilities();
        if (playbackSession !== speechPlaybackSessionRef.current) return;
        if (freshCaps) {
          activeCaps = freshCaps;
          setVoiceCaps(freshCaps);
          backendLangTts =
            freshCaps.languages.find((l) => l.code === langCode)?.tts_supported ?? false;
        }
      } catch {
        // Ignore transient capabilities probe failure cleanly
      }
    }
    const resolvedVoiceId = resolveConfiguredVoiceForLanguage(
      langCode,
      voiceSettings,
      activeCaps
    );
    let backendTtsErrorDetail: string | null = null;
    if (backendLangTts) {
      const cacheKey = `${langCode}|${resolvedVoiceId || 'default'}|${spokenText}`;
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        try {
          setSpeakingMessageId(messageId);
          setVoiceState('speaking');
          await playBase64Audio(cached.audioBase64, cached.mimeType, cached.voiceId);
          return;
        } catch {
          audioCacheRef.current.delete(cacheKey);
        }
      }
      try {
        setSpeakingMessageId(messageId);
        setActiveVoiceLabel(
          `${resolvedVoiceId || 'Neural Female'} (${langCode.toUpperCase()})`
        );
        setVoiceState('speaking');
        const synth = await assistantApiClient.synthesizeSpeech({
          actor,
          text: spokenText,
          languageCode: langCode,
          voiceId: resolvedVoiceId,
        });
        if (playbackSession !== speechPlaybackSessionRef.current) return;
        if (synth.status === 'synthesized' && synth.audio_base64) {
          audioCacheRef.current.set(cacheKey, {
            audioBase64: synth.audio_base64,
            mimeType: synth.mime_type,
            voiceId: synth.voice_id || resolvedVoiceId || 'Female Neural',
          });
          if (audioCacheRef.current.size > 12) {
            const firstKey = audioCacheRef.current.keys().next().value;
            if (firstKey) audioCacheRef.current.delete(firstKey);
          }
          await playBase64Audio(synth.audio_base64, synth.mime_type, synth.voice_id);
          return;
        }
        backendTtsErrorDetail = synth.error_detail ?? null;
        setSpeakingMessageId(null);
        setActiveVoiceLabel(null);
        setVoiceState('idle');
      } catch (err) {
        backendTtsErrorDetail =
          err instanceof Error ? err.message : 'Backend voice synthesis failed.';
        setSpeakingMessageId(null);
        setActiveVoiceLabel(null);
        setVoiceState('idle');
      }
    }

    const locale = resolveSpeechLocale(langCode);
    if (hasBrowserSpeechSynthesis && locale) {
      const voices = window.speechSynthesis.getVoices();
      const matchedVoice = selectPreferredFemaleVoice(voices, locale);
      // Never substitute an English or mismatched voice to read Malayalam or Kannada text.
      if (!matchedVoice && langCode !== 'en') {
        if (!speakOptions?.suppressUnavailableBanner) {
          setVoiceState('error');
          setVoiceError(
            backendTtsErrorDetail ??
              `No native ${langCode === 'ml' ? 'Malayalam' : langCode === 'kn' ? 'Kannada' : langCode.toUpperCase()} female voice is available here. Connect backend neural TTS or install a ${locale} voice pack.`
          );
        }
        return;
      }

      const chunks = splitIntoSpeechChunks(spokenText, 220);
      if (chunks.length === 0) return;

      speechCancelledIntentionallyRef.current = false;
      speechPausedRef.current = false;
      setSpeakingMessageId(messageId);
      setActiveVoiceLabel(
        matchedVoice ? matchedVoice.name : `Natural Voice (${locale})`
      );
      setVoiceState('speaking');

      const speakChunkAt = (index: number) => {
        if (playbackSession !== speechPlaybackSessionRef.current) return;
        if (index >= chunks.length) {
          speechCancelledIntentionallyRef.current = false;
          setSpeakingMessageId(null);
          setActiveVoiceLabel(null);
          setVoiceState('idle');
          return;
        }

        const utter = new SpeechSynthesisUtterance(chunks[index]);
        utter.lang = matchedVoice?.lang || locale;
        utter.rate = effectiveRate;
        utter.pitch = PREFERRED_FEMALE_PITCH;
        if (matchedVoice) {
          utter.voice = matchedVoice;
        }
        utter.onend = () => {
          if (playbackSession !== speechPlaybackSessionRef.current) return;
          if (index + 1 >= chunks.length) {
            speechCancelledIntentionallyRef.current = false;
            setSpeakingMessageId(null);
            setActiveVoiceLabel(null);
            setVoiceState('idle');
            return;
          }
          const proceedNext = () => {
            speechPauseTimerRef.current = setTimeout(() => {
              speechPauseTimerRef.current = null;
              speakChunkAt(index + 1);
            }, INTER_SENTENCE_PAUSE_MS);
          };
          if (speechPausedRef.current) {
            resumePendingChunkFnRef.current = proceedNext;
          } else {
            proceedNext();
          }
        };
        utter.onerror = (ev: SpeechSynthesisErrorEvent) => {
          const errCode = ev?.error ?? '';
          if (
            speechCancelledIntentionallyRef.current ||
            errCode === 'interrupted' ||
            errCode === 'canceled'
          ) {
            speechCancelledIntentionallyRef.current = false;
            setSpeakingMessageId(null);
            setActiveVoiceLabel(null);
            setVoiceState((prev) => (prev === 'speaking' || prev === 'paused' ? 'idle' : prev));
            return;
          }
          setSpeakingMessageId(null);
          setActiveVoiceLabel(null);
          setVoiceState('error');
          setVoiceError(
            'Speech playback could not start in this browser. The text response remains available above.'
          );
        };
        window.speechSynthesis.speak(utter);
      };

      speakChunkAt(0);
      return;
    }

    setVoiceState('error');
    setVoiceError(
      langCode === 'tcy'
        ? 'Tulu speech output is unverified and unavailable.'
        : 'Text-to-speech is not configured for this language.'
    );
  }

  return (
    <section
      aria-labelledby="mother-assistant-heading"
      className={[
        'rounded-3xl border overflow-hidden shadow-md backdrop-blur-md theme-transition',
        isDark
          ? 'border-white/12 bg-[#2A2A2A]/95 text-[#ECECEC]'
          : 'border-[#EADBD2] bg-white/90 text-[#49383D]',
      ].join(' ')}
    >
      {/* Top Status & Controls Header */}
      <header
        className={[
          'border-b px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3',
          isDark
            ? 'border-white/10 bg-[#171717]'
            : portal === 'mother'
              ? 'border-[#EADBD2] bg-[#FFDDDD]/35'
              : 'border-[#EADBD2] bg-[#FFE8C4]/45',
        ].join(' ')}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border ${portalAccentBg}`}
              aria-hidden="true"
            >
              <Sparkles className="h-4 w-4" />
            </span>
            <h2
              id="mother-assistant-heading"
              className="font-display-heading text-[19px] sm:text-[21px] font-bold leading-snug"
            >
              {portal === 'mother'
                ? 'MOTHER Pregnancy Assistant'
                : 'ASHA Workflow Assistant'}
            </h2>
          </div>
          <p className="text-[13px] text-[var(--text-muted)] flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Non-diagnostic · Role-protected</span>
            </span>
            <span>·</span>
            <span>Saved locally in browser (not server-synced)</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Connection & LLM Provider Status Badge */}
          <span
            role="status"
            className={[
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium',
              !controllerState.isOnline
                ? isDark
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : providerConfigured
                  ? isDark
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : isDark
                    ? 'border-white/15 bg-[#2A2A2A] text-[#9B9B9B]'
                    : 'border-[#EADBD2] bg-[#FFF4DE] text-[#806D70]',
            ].join(' ')}
          >
            {controllerState.isOnline ? (
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {!controllerState.isOnline
                ? 'Offline'
                : controllerState.health === null
                  ? 'Assistant API unreachable'
                  : providerConfigured
                    ? `Connected (${controllerState.health.llm_provider})`
                    : 'Connected (AI provider unconfigured)'}
            </span>
          </span>

          {/* Language Selector */}
          <label className="inline-flex items-center gap-1.5 text-[12px]">
            <Globe className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="sr-only">Conversation language</span>
            <select
              aria-label="Conversation language"
              value={controllerState.activeConversation.preferredLanguage}
              onChange={(e) =>
                handleLanguageChange(e.target.value as AssistantLanguagePreference)
              }
              className={[
                'rounded-xl border px-2.5 py-1.5 text-[12px] focus-brand cursor-pointer',
                isDark
                  ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC]'
                  : 'border-[#EADBD2] bg-white text-[#49383D]',
              ].join(' ')}
            >
              {LANGUAGE_CHOICES.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Voice Settings Button */}
          <button
            type="button"
            aria-expanded={showVoiceSettings}
            onClick={() => setShowVoiceSettings((v) => !v)}
            className={[
              'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-colors focus-brand cursor-pointer',
              showVoiceSettings
                ? portalAccentBg
                : isDark
                  ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                  : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFF4DE]',
            ].join(' ')}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Voice settings</span>
          </button>

          {/* New Conversation Button */}
          <button
            type="button"
            onClick={handleStartNewChat}
            className={[
              'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-colors focus-brand cursor-pointer',
              isDark
                ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFF4DE]',
            ].join(' ')}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New chat</span>
          </button>
        </div>
      </header>

      {/* Collapsible Glassmorphism Voice Settings Panel */}
      {showVoiceSettings && (
        <section
          aria-label="Voice settings"
          className={[
            'mx-4 sm:mx-6 mt-4 rounded-2xl border p-4 backdrop-blur-md space-y-3 text-[12.5px]',
            isDark
              ? 'border-white/12 bg-[#1D1D1D]/90 text-[#ECECEC]'
              : portal === 'mother'
                ? 'border-[#f2c3c3]/80 bg-[#FFDDDD]/35 text-[#49383D]'
                : 'border-[#e8c68f]/80 bg-[#FFE8C4]/45 text-[#49383D]',
          ].join(' ')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[13.5px] flex items-center gap-2">
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              <span>Voice &amp; Regional Speech Preferences</span>
              {voiceCaps?.tts_provider && (
                <span className="rounded-full border border-current/20 px-2 py-0.5 text-[10.5px] font-normal">
                  TTS: {voiceCaps.tts_provider}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowVoiceSettings(false)}
              aria-label="Close voice settings"
              className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="block font-medium text-[11.5px]">Default female voice</span>
              <select
                aria-label="Default female voice"
                value={voiceSettings.defaultVoiceId}
                onChange={(e) => updateVoiceSettings({ defaultVoiceId: e.target.value })}
                className={[
                  'w-full rounded-xl border px-2.5 py-1.5 text-[12px] focus-brand cursor-pointer',
                  isDark
                    ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC]'
                    : 'border-[#EADBD2] bg-white text-[#49383D]',
                ].join(' ')}
              >
                {DEFAULT_FEMALE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block font-medium text-[11.5px]">Malayalam voice (മലയാളം)</span>
              <select
                aria-label="Malayalam voice"
                value={voiceSettings.malayalamVoiceId}
                onChange={(e) => updateVoiceSettings({ malayalamVoiceId: e.target.value })}
                className={[
                  'w-full rounded-xl border px-2.5 py-1.5 text-[12px] focus-brand cursor-pointer',
                  isDark
                    ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC]'
                    : 'border-[#EADBD2] bg-white text-[#49383D]',
                ].join(' ')}
              >
                {MALAYALAM_FEMALE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block font-medium text-[11.5px]">Kannada voice (ಕನ್ನಡ)</span>
              <select
                aria-label="Kannada voice"
                value={voiceSettings.kannadaVoiceId}
                onChange={(e) => updateVoiceSettings({ kannadaVoiceId: e.target.value })}
                className={[
                  'w-full rounded-xl border px-2.5 py-1.5 text-[12px] focus-brand cursor-pointer',
                  isDark
                    ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC]'
                    : 'border-[#EADBD2] bg-white text-[#49383D]',
                ].join(' ')}
              >
                {KANNADA_FEMALE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={voiceSettings.voicePlaybackEnabled}
                  onChange={(e) =>
                    updateVoiceSettings({ voicePlaybackEnabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#c25b70] cursor-pointer"
                />
                <span>Enable voice playback</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={voiceSettings.autoDetectLanguage}
                  onChange={(e) =>
                    updateVoiceSettings({ autoDetectLanguage: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#c25b70] cursor-pointer"
                />
                <span>Automatic language detection</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5">
                <span>Speaking speed:</span>
                <select
                  aria-label="Voice settings speaking speed"
                  value={speechRate}
                  onChange={(e) =>
                    updateVoiceSettings({
                      speechRate: Number(e.target.value) as SpeechPlaybackRate,
                    })
                  }
                  className={[
                    'rounded-lg border px-2 py-1 text-[11.5px] cursor-pointer',
                    isDark
                      ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC]'
                      : 'border-[#EADBD2] bg-white text-[#49383D]',
                  ].join(' ')}
                >
                  <option value={0.85}>0.85x Slow</option>
                  <option value={1}>1.0x Normal</option>
                  <option value={1.15}>1.15x Clear</option>
                </select>
              </label>

              <button
                type="button"
                disabled={!lastAssistantMessage || !voiceSettings.voicePlaybackEnabled || !voiceAvailability.canSpeak}
                onClick={() => {
                  if (!lastAssistantMessage) return;
                  const lang =
                    (lastAssistantMessage.response?.language?.active_language as
                      | AssistantLanguageCode
                      | undefined) ?? effectiveVoiceLanguage;
                  void handleSpeakMessage(
                    lastAssistantMessage.id,
                    lastAssistantMessage.response?.speech_text ?? lastAssistantMessage.text,
                    lang
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-current/25 px-3 py-1.5 text-[11.5px] font-medium disabled:opacity-45 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Replay response</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Prominent Clinical Emergency Banner (never buried inside chat text) */}
      {controllerState.emergencyEscalationActive && (
        <div
          role="alert"
          className={[
            'mx-4 sm:mx-6 mt-4 rounded-2xl border-2 p-4 space-y-1.5',
            isDark
              ? 'border-rose-400 bg-rose-950/75 text-rose-100'
              : 'border-rose-500 bg-rose-50 text-rose-950',
          ].join(' ')}
        >
          <div className="flex items-center gap-2 font-bold text-[15px]">
            <AlertOctagon className="h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
            <span>URGENT CLINICAL WARNING: Immediate Medical Care Advised</span>
          </div>
          <p className="text-[14px] leading-[1.5]">
            Warning signs requiring immediate medical attention were detected. Please seek
            urgent care at your nearest Primary Health Centre (PHC), hospital, or emergency
            obstetric service right away without waiting.
          </p>
          {controllerState.latestEscalatedSigns.length > 0 && (
            <p className="text-[12px] font-medium">
              Reported danger signals:{' '}
              {controllerState.latestEscalatedSigns.join(', ')}
            </p>
          )}
        </div>
      )}

      {/* Offline Mode Honest Notice */}
      {!controllerState.isOnline && (
        <div
          role="status"
          className={[
            'mx-4 sm:mx-6 mt-4 rounded-2xl border px-4 py-3 text-[13px] flex items-start gap-2.5',
            isDark
              ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900',
          ].join(' ')}
        >
          <WifiOff className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <strong>Offline mode active:</strong> Conversational AI requires a connection to
            the backend assistant server unless an offline runtime is configured. Your local
            maternal records and any unsent message drafts remain safe here.
          </div>
        </div>
      )}

      {/* Recent Conversation Tabs (if > 1) */}
      {controllerState.recentConversations.length > 1 && (
        <div
          className={[
            'px-4 sm:px-6 pt-3 flex items-center gap-2 overflow-x-auto',
          ].join(' ')}
        >
          <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)] shrink-0">
            Recent:
          </span>
          {controllerState.recentConversations.slice(0, 5).map((thread) => {
            const selected =
              thread.conversationId === controllerState.activeConversation.conversationId;
            return (
              <button
                key={thread.conversationId}
                type="button"
                onClick={() => handleSelectConversation(thread.conversationId)}
                className={[
                  'shrink-0 rounded-full border px-3 py-1 text-[12px] max-w-[190px] truncate focus-brand cursor-pointer',
                  selected
                    ? portalAccentBg
                    : isDark
                      ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
                      : 'border-[#EADBD2] bg-[#FFF4DE]/60 text-[#806D70]',
                ].join(' ')}
              >
                {thread.title}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Message Thread Area */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Conversation messages"
        className="px-4 sm:px-6 py-5 space-y-4 min-h-[320px] max-h-[520px] overflow-y-auto"
      >
        {controllerState.activeConversation.messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <div
              className={[
                'rounded-2xl border p-4 sm:p-5 space-y-2',
                isDark
                  ? 'border-white/10 bg-[#171717]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/70',
              ].join(' ')}
            >
              <p className="text-[15px] leading-[1.65]">{welcomeMessage}</p>
              <p className="text-[12px] text-[var(--text-muted)] flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {portal === 'mother'
                    ? 'Educational & record support only — never diagnoses conditions or prescribes medicine.'
                    : 'Strictly scoped to assigned mothers; clinical record writes always ask explicit confirmation.'}
                </span>
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">
                Suggested starting topics:
              </p>
              <div className="flex flex-wrap gap-2">
                {starterPrompts.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={controllerState.isSending}
                    onClick={() => void submitMessageText(item.prompt)}
                    className={[
                      'rounded-full border px-3.5 py-1.5 text-[13px] transition-colors focus-brand cursor-pointer disabled:opacity-50',
                      isDark
                        ? 'border-white/12 bg-[#171717] text-[#ECECEC] hover:bg-[#323232]'
                        : 'border-[#EADBD2] bg-[#FFF4DE]/55 text-[#49383D] hover:bg-[#FFCED8]/40',
                    ].join(' ')}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          controllerState.activeConversation.messages.map((msg) => (
            <AssistantMessageCard
              key={msg.id}
              message={msg}
              portal={portal}
              isBusy={controllerState.isSending}
              onConfirmAction={(sourceMessageId, confirmationToken) => {
                void submitMessageText('Yes, confirm and proceed.', {
                  confirmationToken,
                  sourceMessageId,
                });
              }}
              onCancelAction={(sourceMessageId) => {
                setControllerState((prev) =>
                  cancelPendingConfirmationMessage({ state: prev, sourceMessageId })
                );
              }}
              onRetryMessage={(retryText) => {
                void submitMessageText(retryText);
              }}
              onQuickAction={(promptText) => {
                void submitMessageText(promptText);
              }}
              voiceOutputSupported={voiceAvailability.canSpeak}
              isSpeakingThisMessage={speakingMessageId === msg.id}
              isPausedThisMessage={speakingMessageId === msg.id && voiceState === 'paused'}
              onSpeakMessage={(text, langCode) => {
                void handleSpeakMessage(msg.id, text, langCode);
              }}
              onPauseSpeaking={pauseSpeaking}
              onResumeSpeaking={resumeSpeaking}
              onStopSpeaking={stopSpeaking}
            />
          ))
        )}

        {pendingUserMessageText && controllerState.isSending && (
          <div className="flex justify-end">
            <article
              className={[
                'max-w-[92%] sm:max-w-[82%] rounded-2xl border px-4 py-3 shadow-xs',
                isDark
                  ? portal === 'mother'
                    ? 'bg-[#FFCED8]/20 border-[#FFCED8]/35 text-[#ECECEC]'
                    : 'bg-[#FFE8C4]/18 border-[#FFE8C4]/35 text-[#ECECEC]'
                  : portal === 'mother'
                    ? 'bg-[#FFCED8]/60 border-[#f0b4c1] text-[#49383D]'
                    : 'bg-[#FFE8C4]/75 border-[#e8c68f] text-[#49383D]',
              ].join(' ')}
            >
              <div className="text-[11px] text-[var(--text-muted)] font-semibold uppercase tracking-wide mb-1">
                You
              </div>
              <p className="text-[14.5px] leading-[1.6] whitespace-pre-wrap">
                {pendingUserMessageText}
              </p>
            </article>
          </div>
        )}

        {controllerState.isSending && (
          streamingReplyText.trim() ? (
            <div className="flex justify-start" role="status" aria-label="Assistant is responding">
              <article
                className={[
                  'max-w-[92%] sm:max-w-[82%] rounded-2xl border px-4 py-3 shadow-xs backdrop-blur-md transition-all',
                  isDark
                    ? 'bg-[#2A2A2A]/90 border-white/12 text-[#ECECEC]'
                    : 'bg-white/90 border-[#EADBD2] text-[#49383D]',
                ].join(' ')}
              >
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] font-semibold uppercase tracking-wide mb-1">
                  <span>{portal === 'mother' ? 'MOTHER Assistant' : 'ASHA Coordinator Assistant'}</span>
                  <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                </div>
                <SafeMarkdownText text={streamingReplyText} />
              </article>
            </div>
          ) : (
            <div className="flex justify-start" role="status" aria-label="Assistant is typing">
              <div
                className={[
                  'inline-flex items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-[13px] backdrop-blur-md shadow-xs',
                  isDark
                    ? 'border-white/12 bg-[#1F1F1F]/90 text-[#ECECEC]'
                    : portal === 'mother'
                      ? 'border-[#f2c3c3]/80 bg-[#FFDDDD]/55 text-[#49383D]'
                      : 'border-[#e8c68f]/80 bg-[#FFE8C4]/55 text-[#49383D]',
                ].join(' ')}
              >
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  <span className="h-2 w-2 rounded-full bg-current opacity-80 animate-bounce [animation-delay:-0.3s]" />
                  <span className="h-2 w-2 rounded-full bg-current opacity-80 animate-bounce [animation-delay:-0.15s]" />
                  <span className="h-2 w-2 rounded-full bg-current opacity-80 animate-bounce" />
                </span>
                <span className="font-medium">
                  {portal === 'mother' ? 'MOTHER is thinking' : 'Assistant is typing'}
                </span>
              </div>
            </div>
          )
        )}

        <div ref={feedEndRef} />
      </div>

      {/* Composer Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitMessageText(controllerState.draftText);
        }}
        className={[
          'border-t px-4 sm:px-6 py-4 space-y-2.5',
          isDark ? 'border-white/10 bg-[#171717]' : 'border-[#EADBD2] bg-[#FFF4DE]/45',
        ].join(' ')}
      >
        {/* Stage 3.5 & 2.0 Voice Status, Playback Controls, Transcription Preview & Error Banner */}
        {(voiceState === 'recording' ||
          voiceState === 'transcribing' ||
          voiceState === 'speaking' ||
          voiceState === 'paused') && (
          <div
            role="status"
            className={[
              'flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-[12px] font-medium',
              portalAccentBg,
            ].join(' ')}
          >
            <span className="inline-flex items-center gap-2">
              {voiceState === 'recording' && (
                <>
                  <Mic className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                  <span className="inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                    {[0.35, 0.7, 1.0, 0.6].map((scale, barIdx) => {
                      const barPct = Math.max(25, Math.min(100, Math.round(micAudioLevel * 420 * scale)));
                      return (
                        <span
                          key={barIdx}
                          style={{ height: `${barPct}%` }}
                          className="w-1 rounded-full bg-current transition-all duration-75"
                        />
                      );
                    })}
                  </span>
                  <span>
                    {micSpeechDetected
                      ? 'Speech detected… Listening (auto-stops after pause).'
                      : 'Listening… Speak naturally or click mic to finish.'}
                  </span>
                </>
              )}
              {voiceState === 'transcribing' && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Transcribing voice input…</span>
                </>
              )}
              {(voiceState === 'speaking' || voiceState === 'paused') && (
                <>
                  <Volume2
                    className={`h-3.5 w-3.5 ${voiceState === 'speaking' ? 'animate-pulse' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {voiceState === 'paused'
                      ? 'Speech paused'
                      : 'Speaking assistant response…'}
                    {activeVoiceLabel ? ` · ${activeVoiceLabel}` : ''}
                  </span>
                </>
              )}
            </span>
            {(voiceState === 'speaking' || voiceState === 'paused') && (
              <div className="flex flex-wrap items-center gap-1.5">
                {voiceState === 'paused' ? (
                  <button
                    type="button"
                    onClick={resumeSpeaking}
                    className="inline-flex items-center gap-1 rounded-xl border border-current/25 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    <span>Resume</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={pauseSpeaking}
                    className="inline-flex items-center gap-1 rounded-xl border border-current/25 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  >
                    <Pause className="h-3 w-3" aria-hidden="true" />
                    <span>Pause</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 rounded-xl border border-current/25 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                >
                  <VolumeX className="h-3 w-3" aria-hidden="true" />
                  <span>Stop speaking</span>
                </button>
              </div>
            )}
          </div>
        )}

        {showVoiceConsentPrompt && (
          <div
            role="dialog"
            aria-label="Voice input privacy consent"
            className={[
              'rounded-2xl border-2 p-3.5 space-y-2.5 text-[13px]',
              isDark
                ? 'border-[#FFCED8]/40 bg-[#2A2A2A] text-[#ECECEC]'
                : 'border-[#e8c68f] bg-white text-[#49383D]',
            ].join(' ')}
          >
            <p className="font-semibold text-[13px]">
              Voice Input Permission &amp; Privacy Notice
            </p>
            <p className="text-[12px] text-[var(--text-muted)] leading-[1.5]">
              Your microphone turns on only when you click Record. Short audio clips are sent
              ephemerally for speech transcription, never saved on the server or stored in browser
              storage, and transcripts are shown for your review before sending.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setVoiceConsentAccepted(true);
                  setShowVoiceConsentPrompt(false);
                  void handleToggleRecording(true);
                }}
                className={[
                  'rounded-xl px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer',
                  portal === 'mother'
                    ? 'bg-[#FFCED8] text-[#49383D] hover:bg-[#f4bac6]'
                    : 'bg-[#FFE8C4] text-[#49383D] hover:bg-[#f5d8aa]',
                ].join(' ')}
              >
                Allow Mic &amp; Start Recording
              </button>
              <button
                type="button"
                onClick={() => setShowVoiceConsentPrompt(false)}
                className="rounded-xl border border-[#EADBD2] dark:border-white/15 px-3 py-1.5 text-[12px] font-medium cursor-pointer"
              >
                Keep Text-Only
              </button>
            </div>
          </div>
        )}

        {voiceState === 'review' && transcriptPreview && (
          <div
            className={[
              'rounded-2xl border p-3 space-y-2 text-[13px]',
              isDark
                ? 'border-[#FFCED8]/35 bg-[#2A2A2A] text-[#ECECEC]'
                : 'border-[#e8c68f] bg-white text-[#49383D]',
            ].join(' ')}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[12px]">
                  Review spoken transcript before sending:
                </span>
                {transcriptDetectedLang && (
                  <span className="rounded-full border border-[#EADBD2] dark:border-white/15 px-2 py-0.5 text-[10px] font-medium">
                    Detected: {transcriptDetectedLang.toUpperCase()}
                    {transcriptCodeSwitched ? ' · Mixed' : ''}
                  </span>
                )}
                {transcriptConfidence !== null && (
                  <span className="rounded-full border border-[#EADBD2] dark:border-white/15 px-2 py-0.5 text-[10px] font-medium">
                    Confidence: {Math.round(transcriptConfidence * 100)}%
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleDiscardTranscript}
                aria-label="Discard transcript"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            {transcriptUrgentSigns.length > 0 && (
              <p role="alert" className="text-[12px] text-rose-600 dark:text-rose-300 font-semibold">
                Urgent warning terms heard ({transcriptUrgentSigns.join(', ')}) — send now for immediate escalation guidance.
              </p>
            )}
            {transcriptWarning && (
              <p className="text-[12px] text-amber-700 dark:text-amber-300 font-medium">
                {transcriptWarning}
              </p>
            )}
            <input
              type="text"
              aria-label="Edit voice transcription"
              value={transcriptPreview}
              onChange={(e) => setTranscriptPreview(e.target.value)}
              className={[
                'w-full rounded-xl border px-3 py-1.5 text-[14px] focus-brand',
                isDark
                  ? 'border-white/15 bg-[#171717] text-[#ECECEC]'
                  : 'border-[#EADBD2] bg-[#FFF4DE]/50 text-[#49383D]',
              ].join(' ')}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleConfirmTranscript}
                className={[
                  'rounded-xl px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer',
                  portal === 'mother'
                    ? 'bg-[#FFCED8] text-[#49383D] hover:bg-[#f4bac6]'
                    : 'bg-[#FFE8C4] text-[#49383D] hover:bg-[#f5d8aa]',
                ].join(' ')}
              >
                Send transcript
              </button>
              <button
                type="button"
                onClick={() => {
                  clearTranscriptReviewState();
                  setVoiceState('idle');
                  void handleToggleRecording(true);
                }}
                className="rounded-xl border border-[#EADBD2] dark:border-white/15 px-3 py-1.5 text-[12px] font-medium cursor-pointer"
              >
                Re-record
              </button>
              <button
                type="button"
                onClick={handleDiscardTranscript}
                className="rounded-xl border border-[#EADBD2] dark:border-white/15 px-3 py-1.5 text-[12px] font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {voiceError && (
          <div
            role="status"
            className={[
              'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] font-medium',
              isDark
                ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-[#49383D]',
            ].join(' ')}
          >
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => {
                setVoiceError(null);
                setVoiceState('idle');
              }}
              className="underline font-medium cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {controllerState.transientError && (
          <p role="alert" className="text-[12px] text-rose-500 font-medium">
            {controllerState.transientError}
          </p>
        )}

        {lastAssistantMessage && !controllerState.isSending && (
          <div className="flex flex-wrap items-center gap-1.5 pb-1">
            {buildContextualQuickReplies({
              portal,
              lastToolName: lastAssistantMessage.response?.actions?.[0]?.tool_name,
              lastIntent: lastAssistantMessage.response?.intent,
              status: lastAssistantMessage.response?.status,
            }).map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={controllerState.isSending}
                onClick={() => void submitMessageText(chip.prompt)}
                className={[
                  'rounded-full border px-3 py-1 min-h-[34px] text-[12px] font-medium transition-colors focus-brand cursor-pointer disabled:opacity-50',
                  isDark
                    ? 'border-white/12 bg-[#232323] text-[#ECECEC] hover:bg-[#323232]'
                    : 'border-[#EADBD2] bg-white/85 text-[#49383D] hover:bg-[#FFE8C4]/65',
                ].join(' ')}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <button
            type="button"
            disabled={controllerState.isSending || voiceState === 'transcribing'}
            onClick={() => void handleToggleRecording()}
            aria-label={voiceState === 'recording' ? 'Stop voice recording' : 'Start voice input'}
            title={
              !controllerState.isOnline
                ? 'Voice unavailable offline'
                : activeLanguage === 'tcy' && !voiceAvailability.canRecord
                  ? 'Tulu voice is unverified and unavailable'
                  : voiceState === 'recording'
                    ? 'Stop recording'
                    : 'Speak question'
            }
            className={[
              'h-11 w-11 rounded-2xl border inline-flex items-center justify-center transition-colors focus-brand cursor-pointer disabled:opacity-50 shrink-0',
              voiceState === 'recording'
                ? 'border-rose-500 bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-200'
                : isDark
                  ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC] hover:bg-[#323232]'
                  : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFE8C4]/60',
            ].join(' ')}
          >
            {voiceState === 'recording' ? (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <label htmlFor="assistant-composer-input" className="sr-only">
            Message MOTHER Assistant
          </label>
          <textarea
            id="assistant-composer-input"
            ref={inputRef}
            rows={2}
            value={controllerState.draftText}
            onChange={(e) => {
              const nextVal = e.target.value;
              setControllerState((prev) => ({ ...prev, draftText: nextVal }));
            }}
            onKeyDown={handleComposerKeyDown}
            placeholder={
              portal === 'mother'
                ? 'Ask about your pregnancy records, appointments, ANC, or reminders…'
                : 'Ask about assigned mothers, pending follow-ups, visits, or profile gaps…'
            }
            className={[
              'flex-1 resize-none rounded-2xl border px-3.5 py-2.5 text-[15px] leading-[1.5] focus-brand',
              isDark
                ? 'border-white/15 bg-[#2A2A2A] text-[#ECECEC] placeholder:text-[#9B9B9B]'
                : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]',
            ].join(' ')}
          />

          <button
            type="submit"
            disabled={controllerState.isSending || !controllerState.draftText.trim()}
            aria-label="Send message"
            className={[
              'h-11 px-4 rounded-2xl font-medium text-[14px] inline-flex items-center gap-2 transition-colors focus-brand cursor-pointer disabled:opacity-50 shrink-0',
              portal === 'mother'
                ? 'bg-[#FFCED8] text-[#49383D] hover:bg-[#f4bac6]'
                : 'bg-[#FFE8C4] text-[#49383D] hover:bg-[#f5d8aa]',
            ].join(' ')}
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span>Press Enter to send · Shift+Enter for new line · Voice requires explicit consent</span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1">
              <span>Speech rate:</span>
              <select
                aria-label="Speech playback speed"
                value={speechRate}
                onChange={(e) =>
                  updateVoiceSettings({ speechRate: Number(e.target.value) as SpeechPlaybackRate })
                }
                className="rounded-lg border border-[#EADBD2] dark:border-white/15 bg-transparent px-1.5 py-0.5 text-[11px] cursor-pointer"
              >
                <option value={0.85}>0.85x Slow</option>
                <option value={1}>1.0x Normal</option>
                <option value={1.15}>1.15x Clear</option>
              </select>
            </label>
            {lastAssistantMessage && (
              <button
                type="button"
                disabled={!voiceAvailability.canSpeak || !voiceSettings.voicePlaybackEnabled}
                onClick={() => {
                  const lang =
                    (lastAssistantMessage.response?.language?.active_language as
                      | AssistantLanguageCode
                      | undefined) ?? effectiveVoiceLanguage;
                  void handleSpeakMessage(
                    lastAssistantMessage.id,
                    lastAssistantMessage.response?.speech_text ?? lastAssistantMessage.text,
                    lang
                  );
                }}
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 disabled:opacity-45 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Repeat last answer</span>
              </button>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
