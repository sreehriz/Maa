/**
 * Dedicated Markdown-to-speech normalizer and sentence-chunking utility (Stage 2.0).
 *
 * Ensures TTS never speaks raw Markdown symbols (`**`, `*`, `#`, code backticks),
 * JSON blobs, URLs, or UI badges aloud while preserving dates, IDs, and clinical metrics.
 */

const FENCED_CODE_RE = /```[\s\S]*?```/g;
const INLINE_CODE_RE = /`([^`]+)`/g;
const MARKDOWN_LINK_RE = /\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g;
const RAW_URL_RE = /\bhttps?:\/\/[^\s<>()]+/gi;
const JSON_OBJECT_RE = /\{\s*"[^"]+"\s*:[\s\S]*?\}/g;
const HEADING_LINE_RE = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const BULLET_LINE_RE = /^\s*(?:[-*+•]|(?:\d{1,2})[.)])\s+(.+?)\s*$/;
const BLOCKQUOTE_RE = /^\s*>\s*/;
const UI_METADATA_LINE_RE =
  /^\s*(?:verified read|ai response generated|awaiting confirmation|completed\s+[a-z_]+\.?)\s*$/i;
const BP_SLASH_RE = /\b(\d{2,3})\s*\/\s*(\d{2,3})\b/g;
const SENTENCE_END_CHARS = new Set(['.', '!', '?', '।', '॥']);

const LONG_SUMMARY_NOTICE: Record<string, string> = {
  en: 'Full details are shown on your screen.',
  kn: 'ಪೂರ್ಣ ವಿವರಗಳು ನಿಮ್ಮ ಪರದೆಯ ಮೇಲೆ ತೋರಿಸಲಾಗಿದೆ.',
  ml: 'മുഴുവൻ വിവരങ്ങളും നിങ്ങളുടെ സ്ക്രീനിൽ നൽകിയിട്ടുണ്ട്.',
  hi: 'पूरा विवरण आपकी स्क्रीन पर दिखाया गया है।',
  tcy: 'Full details are shown on your screen.',
};

function stripEmphasisMarkers(text: string): string {
  let out = text
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(^|[\s("'[{])(\*|_)(?!\s)(.+?)(?<!\s)\2(?=$|[\s.,:;!?)\]}"'])/g, '$1$3')
    .replace(/~~(.*?)~~/g, '$1');

  out = out.replace(/\*\*/g, '').replace(/__/g, '').replace(/~~/g, '');
  out = out
    .replace(/(?:^|\s)[*_]+(?=\s|$)/g, ' ')
    .replace(/(\S)[*_]+(?=\s|$|[.,:;!?])/g, '$1')
    .replace(/(^|\s)[*_]+(?=\S)/g, '$1');
  return out;
}

export interface NormalizeSpeechOptions {
  languageCode?: string;
  speakCodeBlocks?: boolean;
  maxSpokenSentences?: number;
}

export function normalizeTextForSpeech(
  markdownText: string,
  options: NormalizeSpeechOptions = {}
): string {
  if (!markdownText || !markdownText.trim()) return '';

  const lang = (options.languageCode ?? 'en').trim().toLowerCase();
  const maxSentences = options.maxSpokenSentences ?? 8;

  let working = markdownText.replace(/\r\n/g, '\n');

  if (!options.speakCodeBlocks) {
    working = working.replace(FENCED_CODE_RE, ' ');
    working = working.replace(INLINE_CODE_RE, '$1');
  } else {
    working = working.replace(/```/g, ' ').replace(INLINE_CODE_RE, '$1');
  }

  working = working.replace(MARKDOWN_LINK_RE, '$1');
  working = working.replace(RAW_URL_RE, '');
  working = working.replace(JSON_OBJECT_RE, ' ');

  const spokenLines: string[] = [];
  for (const rawLine of working.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^[-*_]{3,}$/.test(line)) continue;
    if (UI_METADATA_LINE_RE.test(line)) continue;
    if (/^\|?(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(line)) continue;

    const noQuote = line.replace(BLOCKQUOTE_RE, '');
    const headingMatch = noQuote.match(HEADING_LINE_RE);
    if (headingMatch) {
      const cleanHead = stripEmphasisMarkers(headingMatch[1]).trim().replace(/:$/, '');
      if (cleanHead) {
        const last = cleanHead[cleanHead.length - 1];
        spokenLines.push(SENTENCE_END_CHARS.has(last) ? cleanHead : `${cleanHead}.`);
      }
      continue;
    }

    const bulletMatch = noQuote.match(BULLET_LINE_RE);
    if (bulletMatch) {
      const cleanItem = stripEmphasisMarkers(bulletMatch[1])
        .trim()
        .replace(/\s*\|\s*/g, ', ');
      if (cleanItem) {
        const last = cleanItem[cleanItem.length - 1];
        spokenLines.push(SENTENCE_END_CHARS.has(last) ? cleanItem : `${cleanItem}.`);
      }
      continue;
    }

    let prose = noQuote;
    if (prose.startsWith('|') && prose.endsWith('|')) {
      prose = prose
        .replace(/^\|+|\|+$/g, '')
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean)
        .join(', ');
    }

    const cleaned = stripEmphasisMarkers(prose)
      .trim()
      .replace(/·/g, ', ')
      .replace(/—/g, ', ');
    if (cleaned) {
      const last = cleaned[cleaned.length - 1];
      spokenLines.push(SENTENCE_END_CHARS.has(last) ? cleaned : `${cleaned}.`);
    }
  }

  let joined = spokenLines.join(' ');
  joined = joined.replace(BP_SLASH_RE, '$1 over $2');
  joined = joined
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/,\s*\./g, '.')
    .replace(/\.{2,}/g, '.')
    .trim();

  if (maxSentences > 0) {
    const sentences = joined
      .split(/(?<=[.!?।॥])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length > maxSentences) {
      const notice = LONG_SUMMARY_NOTICE[lang] ?? LONG_SUMMARY_NOTICE.en;
      joined = `${sentences.slice(0, maxSentences).join(' ')} ${notice}`;
    }
  }

  return joined.trim();
}

export function splitIntoSpeechChunks(
  spokenText: string,
  maxCharsPerChunk = 220
): string[] {
  const clean = spokenText.trim();
  if (!clean) return [];

  const sentences = clean
    .split(/(?<=[.!?।॥])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) return [clean];

  const chunks: string[] = [];
  let buffer = '';
  for (const sentence of sentences) {
    if (!buffer) {
      buffer = sentence;
    } else if (buffer.length + 1 + sentence.length <= maxCharsPerChunk) {
      buffer = `${buffer} ${sentence}`;
    } else {
      chunks.push(buffer);
      buffer = sentence;
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}
