import type { ReactNode } from 'react';

interface SafeMarkdownTextProps {
  text: string;
  className?: string;
}

const TOKEN_SPLIT_RE = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;

function renderInlineTokens(line: string, keyPrefix: string): ReactNode[] {
  const parts = line.split(TOKEN_SPLIT_RE);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-tok-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={key} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={key}
          className="rounded px-1.5 py-0.5 text-[13px] font-mono bg-black/5 dark:bg-white/10"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={key}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 font-medium hover:opacity-80"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

/**
 * Pure React JSX Markdown renderer (no HTML injection) converting headings,
 * bold emphasis, italics, bullet lists, and numbered lists into clean UI prose.
 */
export function SafeMarkdownText({ text, className = '' }: SafeMarkdownTextProps) {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i].trim();
    if (!raw) {
      i += 1;
      continue;
    }

    // Fenced code block (rendered safely as pre/code)
    if (raw.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre
          key={`code-${i}`}
          className="my-2 overflow-x-auto rounded-xl border border-black/10 dark:border-white/15 bg-black/5 dark:bg-black/30 p-3 text-[12px] font-mono"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Headings (# .. ######)
    const headingMatch = raw.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <h4 key={`h-${i}`} className="font-semibold text-[15px] leading-[1.4] mt-2 first:mt-0">
          {renderInlineTokens(headingMatch[2], `h-${i}`)}
        </h4>
      );
      i += 1;
      continue;
    }

    // Bullet lists (-, *, •)
    if (/^(?:[-*•])\s+/.test(raw)) {
      const items: string[] = [];
      const startIdx = i;
      while (i < lines.length && /^(?:[-*•])\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^(?:[-*•])\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${startIdx}`} className="list-disc pl-5 space-y-1 text-[14.5px] leading-[1.55]">
          {items.map((item, idx) => (
            <li key={`li-${startIdx}-${idx}`}>{renderInlineTokens(item, `li-${startIdx}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered lists (1. 2. ...)
    if (/^\d{1,2}[.)]\s+/.test(raw)) {
      const items: string[] = [];
      const startIdx = i;
      while (i < lines.length && /^\d{1,2}[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d{1,2}[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${startIdx}`} className="list-decimal pl-5 space-y-1 text-[14.5px] leading-[1.55]">
          {items.map((item, idx) => (
            <li key={`oli-${startIdx}-${idx}`}>{renderInlineTokens(item, `oli-${startIdx}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (gather adjacent regular prose lines)
    const paraLines: string[] = [];
    const startIdx = i;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(?:#{1,6}\s+|[-*•]\s+|\d{1,2}[.)]\s+|```)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(
      <p key={`p-${startIdx}`} className="text-[15px] leading-[1.6]">
        {paraLines.map((pLine, idx) => (
          <span key={`pl-${startIdx}-${idx}`}>
            {idx > 0 && <br />}
            {renderInlineTokens(pLine, `pl-${startIdx}-${idx}`)}
          </span>
        ))}
      </p>
    );
  }

  return <div className={`space-y-1.5 ${className}`}>{blocks}</div>;
}
