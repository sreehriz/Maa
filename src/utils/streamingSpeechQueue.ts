/**
 * Incremental Sentence-Boundary Streaming TTS Queue.
 *
 * Consumes streaming response text progressively, splits completed phrase/sentence
 * boundaries cleanly (without speaking partial words or Markdown syntax), prefetches
 * next audio chunk concurrently while playing current chunk in strict FIFO order,
 * and supports instant interruption/cancellation on user speech or new turn.
 */

import { base64ToAudioObjectUrl } from '@/services/voiceSessionService';
import { normalizeTextForSpeech } from '@/utils/speechNormalizer';

export interface SynthesizedChunkResult {
  audioBase64: string;
  mimeType: string;
  voiceId?: string | null;
}

export interface StreamingSpeechQueueCallbacks {
  synthesizeFn: (spokenChunk: string) => Promise<SynthesizedChunkResult | null>;
  playbackRate?: number;
  maxAutoSpokenChunks?: number;
  onFirstAudioStart?: (voiceId: string | null | undefined, chunkText: string) => void;
  onAudioFinished?: () => void;
  onChunkError?: (message: string) => void;
}

const SENTENCE_TERMINATOR_RE = /^([\s\S]*?(?:[.!?।॥]+(?:\s+|$)|\n+))/;

/**
 * Extracts completed speakable phrases from accumulating streamed Markdown/text
 * while leaving trailing partial sentence text in `remainder` until finished.
 */
export function extractCompletedSpeechPhrases(
  accumulatedBuffer: string,
  options?: { minClauseChars?: number }
): { phrases: string[]; remainder: string } {
  const minClauseChars = options?.minClauseChars ?? 42;
  let working = accumulatedBuffer;
  const phrases: string[] = [];

  while (working.length > 0) {
    const sentMatch = working.match(SENTENCE_TERMINATOR_RE);
    if (sentMatch && sentMatch[1].trim().length > 0) {
      phrases.push(sentMatch[1].trim());
      working = working.slice(sentMatch[1].length);
      continue;
    }

    // If first phrase is long and hits a natural clause break (comma/semicolon/colon) + whitespace,
    // flush cleanly to minimize time-to-first-audio without cutting words.
    const commaMatch = working.match(/^([\s\S]*?[,;:]\s+)/);
    if (commaMatch && commaMatch[1].trim().length >= minClauseChars) {
      phrases.push(commaMatch[1].trim());
      working = working.slice(commaMatch[1].length);
      continue;
    }
    break;
  }

  return { phrases, remainder: working };
}

export class StreamingSpeechQueue {
  private readonly synthesizeFn: StreamingSpeechQueueCallbacks['synthesizeFn'];
  private readonly playbackRate: number;
  private readonly maxAutoSpokenChunks: number;
  private readonly onFirstAudioStart?: StreamingSpeechQueueCallbacks['onFirstAudioStart'];
  private readonly onAudioFinished?: StreamingSpeechQueueCallbacks['onAudioFinished'];
  private readonly onChunkError?: StreamingSpeechQueueCallbacks['onChunkError'];

  private generation = 0;
  private rawTailBuffer = '';
  private languageCode = 'en';
  private pendingSynthPromises: Array<Promise<SynthesizedChunkResult | null>> = [];
  private enqueuedCount = 0;
  private streamFinalized = false;
  private isPlayingLoopActive = false;
  private paused = false;
  private activeAudio: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private startedFirstAudio = false;
  private resumeResolve: (() => void) | null = null;

  constructor(callbacks: StreamingSpeechQueueCallbacks) {
    this.synthesizeFn = callbacks.synthesizeFn;
    this.playbackRate = callbacks.playbackRate ?? 0.96;
    this.maxAutoSpokenChunks = callbacks.maxAutoSpokenChunks ?? 5;
    this.onFirstAudioStart = callbacks.onFirstAudioStart;
    this.onAudioFinished = callbacks.onAudioFinished;
    this.onChunkError = callbacks.onChunkError;
  }

  setLanguageCode(langCode: string): void {
    this.languageCode = langCode;
  }

  pushDelta(deltaText: string): void {
    if (!deltaText || this.streamFinalized) return;
    this.rawTailBuffer += deltaText;
    const { phrases, remainder } = extractCompletedSpeechPhrases(this.rawTailBuffer);
    this.rawTailBuffer = remainder;
    for (const phrase of phrases) {
      this.enqueuePhrase(phrase);
    }
  }

  finalize(): void {
    if (this.streamFinalized) return;
    this.streamFinalized = true;
    const tail = this.rawTailBuffer.trim();
    this.rawTailBuffer = '';
    if (tail) {
      this.enqueuePhrase(tail);
    }
    if (this.pendingSynthPromises.length === 0 && !this.isPlayingLoopActive) {
      this.onAudioFinished?.();
    }
  }

  pause(): void {
    this.paused = true;
    if (this.activeAudio && !this.activeAudio.paused) {
      this.activeAudio.pause();
    }
  }

  resume(): void {
    this.paused = false;
    if (this.activeAudio && this.activeAudio.paused) {
      void this.activeAudio.play();
    }
    if (this.resumeResolve) {
      const res = this.resumeResolve;
      this.resumeResolve = null;
      res();
    }
  }

  cancel(): void {
    this.generation += 1;
    this.streamFinalized = true;
    this.rawTailBuffer = '';
    this.pendingSynthPromises = [];
    this.isPlayingLoopActive = false;
    this.paused = false;
    if (this.resumeResolve) {
      const res = this.resumeResolve;
      this.resumeResolve = null;
      res();
    }
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
      } catch {
        // ignore audio pause errors during teardown
      }
      this.activeAudio = null;
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  private enqueuePhrase(rawPhrase: string): void {
    if (this.enqueuedCount >= this.maxAutoSpokenChunks) return;
    const spoken = normalizeTextForSpeech(rawPhrase, {
      languageCode: this.languageCode,
      speakCodeBlocks: false,
      maxSpokenSentences: 3,
    });
    if (!spoken) return;

    this.enqueuedCount += 1;
    const gen = this.generation;
    // Start synthesis immediately (pipelining/prefetching ahead while previous chunk plays).
    const synthPromise = this.synthesizeFn(spoken).catch(() => null);
    this.pendingSynthPromises.push(synthPromise);
    if (!this.isPlayingLoopActive) {
      void this.drainPlaybackQueue(gen, spoken);
    }
  }

  private async drainPlaybackQueue(gen: number, firstTextHint: string): Promise<void> {
    if (this.isPlayingLoopActive) return;
    this.isPlayingLoopActive = true;
    try {
      while (gen === this.generation && this.pendingSynthPromises.length > 0) {
        const nextPromise = this.pendingSynthPromises.shift()!;
        const result = await nextPromise;
        if (gen !== this.generation) return;
        if (!result || !result.audioBase64) continue;

        if (this.paused) {
          await new Promise<void>((resolve) => {
            this.resumeResolve = resolve;
          });
          if (gen !== this.generation) return;
        }

        if (!this.startedFirstAudio) {
          this.startedFirstAudio = true;
          this.onFirstAudioStart?.(result.voiceId, firstTextHint);
        }

        await this.playSingleClip(gen, result.audioBase64, result.mimeType);
      }
    } finally {
      if (gen === this.generation) {
        this.isPlayingLoopActive = false;
        if (this.streamFinalized && this.pendingSynthPromises.length === 0) {
          this.onAudioFinished?.();
        }
      }
    }
  }

  private playSingleClip(gen: number, audioBase64: string, mimeType: string): Promise<void> {
    if (typeof Audio === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      if (gen !== this.generation) {
        resolve();
        return;
      }
      const objectUrl = base64ToAudioObjectUrl(audioBase64, mimeType);
      const audio = new Audio(objectUrl);
      audio.playbackRate = this.playbackRate;
      this.activeAudio = audio;
      this.activeObjectUrl = objectUrl;

      const cleanup = () => {
        if (this.activeAudio === audio) this.activeAudio = null;
        if (this.activeObjectUrl === objectUrl) {
          URL.revokeObjectURL(objectUrl);
          this.activeObjectUrl = null;
        }
      };

      audio.onended = () => {
        cleanup();
        resolve();
      };
      audio.onerror = () => {
        cleanup();
        this.onChunkError?.('Audio playback interrupted.');
        resolve();
      };
      audio.play().catch(() => {
        // Autoplay policies on muted/headless environments fail gracefully without crashing stream.
        cleanup();
        resolve();
      });
    });
  }
}
