import { checkClaim, type ClaimCheck } from './check';
import { extractCitedIndices } from './citations';
import type { SourceItem } from './types';

export interface AuditStep {
  /** Claim text with citation markers removed (buttons render them instead). */
  text: string;
  /** Citation indices that match sources fetched in this run. */
  citations: number[];
  /** True only when the deterministic code check passes. */
  verified: boolean;
  check: ClaimCheck;
}

export interface AuditAnswer {
  premise: string | null;
  premiseCitations: number[];
  direct: string | null;
  directCitations: number[];
  steps: AuditStep[];
  /** What would change this answer, only when a source states a condition. */
  change: string | null;
  changeCitations: number[];
  changeCheck: ClaimCheck | null;
  premiseCheck: ClaimCheck | null;
  directCheck: ClaimCheck | null;
  /** True when the model used the structured section format. */
  structured: boolean;
}

const SECTION_HEADING =
  /^#{1,4}\s*(premise\s*(check|correction)?|direct\s*answer|checked\s*steps|steps|reasoning|what\s+would\s+change\s+this\s+answer)\s*:?\s*$/i;

type SectionKind = 'premise' | 'direct' | 'steps' | 'change';

function sectionKind(heading: string): SectionKind | null {
  const h = heading.toLowerCase();
  if (h.startsWith('premise')) return 'premise';
  if (h.startsWith('direct')) return 'direct';
  if (h.startsWith('what would change')) return 'change';
  if (h.includes('step') || h.startsWith('reasoning')) return 'steps';
  return null;
}

function citedSources(citations: number[], sources: SourceItem[]): SourceItem[] {
  return citations
    .map((n) => sources.find((s) => s.index === n))
    .filter((s): s is SourceItem => Boolean(s));
}

/** Remove [n] citation markers (not Markdown links) for display text. */
export function stripCitationMarkers(text: string): string {
  return text
    .replace(/\s*\[\d+(?:\s*,\s*\d+)*\](?!\()/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}

function citationsIn(text: string, sources: SourceItem[]): number[] {
  const fetched = new Set(sources.map((s) => s.index));
  return extractCitedIndices(text, Math.max(0, ...sources.map((s) => s.index), 0)).filter(
    (n) => fetched.has(n)
  );
}

function makeStep(raw: string, sources: SourceItem[], overrides: Record<string, ClaimCheck> = {}): AuditStep | null {
  const citations = citationsIn(raw, sources);
  const text = stripCitationMarkers(raw);
  if (!text) return null;
  const check = overrides[text] ?? checkClaim(text, citedSources(citations, sources));
  return { text, citations, verified: check.status === 'verified', check };
}

/** Split a steps section into numbered/bulleted steps, keeping continuations. */
function splitSteps(section: string, sources: SourceItem[], overrides: Record<string, ClaimCheck> = {}): AuditStep[] {
  const lines = section.split('\n');
  const chunks: string[] = [];
  let current: string[] = [];
  let inFence = false;

  const flush = () => {
    if (current.join('\n').trim()) chunks.push(current.join('\n').trim());
    current = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) inFence = !inFence;
    const startsStep =
      !inFence && (/^\d{1,3}[.)]\s+/.test(trimmed) || /^[-*+]\s+/.test(trimmed));
    if (startsStep) {
      flush();
      current.push(trimmed.replace(/^\d{1,3}[.)]\s+/, '').replace(/^[-*+]\s+/, ''));
    } else if (trimmed || current.length > 0) {
      current.push(line);
    }
  }
  flush();

  // No list markers at all: fall back to paragraph-sized steps.
  const rawChunks =
    chunks.length > 0
      ? chunks
      : section
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean);

  return rawChunks
    .map((chunk) => makeStep(chunk, sources, overrides))
    .filter((s): s is AuditStep => s !== null);
}

/**
 * Parse an answer into Audit Stream bands. Degrades gracefully:
 * structured sections when present, otherwise first paragraph becomes the
 * Direct Answer and the rest becomes steps. Partial streamed text and old
 * saved threads render the same way, never blank.
 */
export function parseAuditAnswer(markdown: string, sources: SourceItem[], overrides: Record<string, ClaimCheck> = {}): AuditAnswer {
  const empty: AuditAnswer = {
    premise: null,
    premiseCitations: [],
    direct: null,
    directCitations: [],
    steps: [],
    change: null,
    changeCitations: [],
    changeCheck: null,
    premiseCheck: null,
    directCheck: null,
    structured: false,
  };
  const text = (markdown ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) return empty;

  const sections: Record<SectionKind, string[]> = {
    premise: [],
    direct: [],
    steps: [],
    change: [],
  };
  let current: SectionKind | null = null;
  let sawHeading = false;
  const preamble: string[] = [];

  for (const line of text.split('\n')) {
    const match = line.trim().match(SECTION_HEADING);
    if (match) {
      const kind = sectionKind(match[1]);
      if (kind) {
        current = kind;
        sawHeading = true;
        continue;
      }
    }
    if (current) sections[current].push(line);
    else preamble.push(line);
  }

  if (!sawHeading) {
    // Unstructured / old answer: first block is the direct answer,
    // remaining blocks or list items become checked steps.
    const blocks = text
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);
    if (blocks.length === 0) return empty;
    const [first, ...rest] = blocks;
    const restText = rest.join('\n\n');
    const steps =
      rest.length > 0
        ? splitSteps(restText, sources, overrides)
        : [];
    // A single list-only answer: keep it all as steps, no fake direct block.
    if (/^\s*([-*+]|\d{1,3}[.)])\s+/.test(first) && rest.length === 0) {
      return { ...empty, steps: splitSteps(text, sources, overrides) };
    }
    const directText = stripCitationMarkers(first.replace(/^#{1,4}\s+/, ''));
    const directCitations = citationsIn(first, sources);
    return {
      ...empty,
      direct: directText,
      directCitations,
      directCheck: overrides[directText] ?? checkClaim(directText, citedSources(directCitations, sources)),
      steps,
      structured: false,
    };
  }

  const premiseRaw = sections.premise.join('\n').trim();
  const directRaw = sections.direct.join('\n').trim();
  const stepsRaw = sections.steps.join('\n').trim();
  const changeRaw = sections.change.join('\n').trim();
  const preambleText = preamble.join('\n').trim();

  // Text before the first heading (partial stream, stray intro) is kept:
  // it becomes the direct answer when that section is still empty.
  const directSource = directRaw || preambleText;

  const premiseText =
    premiseRaw && !/^(none|no false premise|not applicable)\.?$/i.test(premiseRaw)
      ? stripCitationMarkers(premiseRaw)
      : null;
  const premiseCitations = premiseText ? citationsIn(premiseRaw, sources) : [];
  const directText = directSource ? stripCitationMarkers(directSource) : null;
  const directCitations = directSource ? citationsIn(directSource, sources) : [];
  // The change band renders only with a real cited condition. Uncited or
  // generic text is dropped, never shown as a truism.
  const changeCitations = changeRaw ? citationsIn(changeRaw, sources) : [];
  const changeText =
    changeRaw &&
    changeCitations.length > 0 &&
    !/^(none|not applicable|no condition)/i.test(changeRaw)
      ? stripCitationMarkers(changeRaw)
      : null;
  return {
    premise: premiseText,
    premiseCitations,
    premiseCheck: premiseText
      ? overrides[premiseText] ?? checkClaim(premiseText, citedSources(premiseCitations, sources))
      : null,
    direct: directText,
    directCitations,
    directCheck: directText
      ? overrides[directText] ?? checkClaim(directText, citedSources(directCitations, sources))
      : null,
    steps: stepsRaw ? splitSteps(stepsRaw, sources, overrides) : [],
    change: changeText,
    changeCitations: changeText ? changeCitations : [],
    changeCheck: changeText
      ? overrides[changeText] ?? checkClaim(changeText, citedSources(changeCitations, sources))
      : null,
    structured: true,
  };
}

/** Indices of fetched sources cited anywhere in the answer. */
export function usedSourceIndices(markdown: string, sources: SourceItem[]): number[] {
  return citationsIn(markdown ?? '', sources);
}
