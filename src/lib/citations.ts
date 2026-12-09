import type { SourceItem } from './types';

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getDomainLabel(domain: string): string {
  const cleaned = domain.trim().toLowerCase().replace(/^www\./, '');
  const parts = cleaned.split('.');
  if (parts.length >= 3 && (parts[0] === 'en' || parts[0] === 'm')) {
    return parts.slice(1).join('.');
  }
  return cleaned || 'source';
}

export function getFaviconUrl(domain: string): string {
  const host = domain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
  return `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(host)}`;
}

/**
 * Strips any numeric citation marker [n] or [n, m] whose index falls outside 1..maxIndex.
 * Preserves Markdown links like [label](https://...) and fenced/inline code blocks.
 */
export function stripInvalidCitations(markdown: string, maxIndex: number): string {
  if (!markdown) return '';

  // Split by fenced code blocks and inline code spans so we never alter code.
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);

  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;

      return segment.replace(/\[(\d+(?:\s*,\s*\d+)*)\](?!\()/g, (_match, inner: string) => {
        if (maxIndex <= 0) return '';
        const validNums = inner
          .split(',')
          .map((s) => Number.parseInt(s.trim(), 10))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxIndex);

        if (validNums.length === 0) return '';
        return validNums.map((n) => `[${n}]`).join('');
      });
    })
    .join('');
}

export function extractCitedIndices(markdown: string, maxIndex: number): number[] {
  const cleaned = stripInvalidCitations(markdown, maxIndex);
  const found = new Set<number>();
  const segments = cleaned.split(/(```[\s\S]*?```|`[^`\n]+`)/g);

  for (let i = 0; i < segments.length; i += 2) {
    const regex = /\[(\d+)\](?!\()/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(segments[i])) !== null) {
      const num = Number.parseInt(match[1], 10);
      if (num >= 1 && num <= maxIndex) {
        found.add(num);
      }
    }
  }

  return Array.from(found).sort((a, b) => a - b);
}

export type InlineCitationSegment =
  | { type: 'text'; value: string }
  | { type: 'citation'; sources: SourceItem[] };

/**
 * Splits a plain text fragment (outside code spans) into text runs and grouped citation clusters.
 * Consecutive markers like "[1][2]" or "[1, 2]" collapse into one grouped citation pill.
 */
export function splitTextWithCitations(
  text: string,
  sources: SourceItem[]
): InlineCitationSegment[] {
  if (!text) return [];
  const sourceByIndex = new Map<number, SourceItem>();
  for (const source of sources) {
    sourceByIndex.set(source.index, source);
  }

  // Matches one or more adjacent bracketed numeric citations not followed by "(" (Markdown link)
  const clusterRegex = /(?:\s*)((?:\[\d+(?:\s*,\s*\d+)*\](?!\()(?:\s*)?)+)/g;
  const result: InlineCitationSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = clusterRegex.exec(text)) !== null) {
    const matchStart = match.index;
    const rawCluster = match[1];

    if (matchStart > lastIndex) {
      result.push({ type: 'text', value: text.slice(lastIndex, matchStart) });
    }

    const nums: number[] = [];
    const numRegex = /\d+/g;
    let numMatch: RegExpExecArray | null;
    while ((numMatch = numRegex.exec(rawCluster)) !== null) {
      const n = Number.parseInt(numMatch[0], 10);
      if (sourceByIndex.has(n) && !nums.includes(n)) {
        nums.push(n);
      }
    }

    if (nums.length > 0) {
      const matchedSources = nums
        .map((n) => sourceByIndex.get(n))
        .filter((s): s is SourceItem => Boolean(s));

      if (matchedSources.length > 0) {
        result.push({ type: 'citation', sources: matchedSources });
      }
    }

    lastIndex = matchStart + match[0].length;
    // Preserve trailing whitespace that was consumed inside the optional trailing group
    const trailingSpaces = match[0].match(/(\s+)$/);
    if (trailingSpaces && lastIndex < text.length) {
      result.push({ type: 'text', value: trailingSpaces[1] });
    }
  }

  if (lastIndex < text.length) {
    result.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return result;
}
