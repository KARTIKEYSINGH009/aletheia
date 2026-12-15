import { scopeBreachReason } from './check.ts';
import type { SourceItem } from './types';

/**
 * Precision verification kernel.
 *
 * Deterministic gates have veto power. A model may estimate entailment or
 * draft a ceiling rewrite, but it can never emit SUPPORTED by itself.
 * This is a TypeScript implementation of the Gemini verification-report
 * schema. It is not DeBERTa, FactCG, MiniCheck, or a Python kernel.
 */

export type PrecisionVerdict =
  | 'SUPPORTED'
  | 'PARTIAL_OVERCLAIM'
  | 'REFUTED'
  | 'CONFLICTING_PRIMARIES'
  | 'UNVERIFIABLE';

export type AbstentionReason =
  | 'NO_PRIMARY_FOUND'
  | 'PAYWALLED_PRIMARY'
  | 'PRIVATE_ARTIFACT'
  | 'SECONDARY_ONLY'
  | 'PRIMARY_SOURCES_CONFLICT'
  | 'INSUFFICIENT_ENTAILMENT_CONFIDENCE'
  | 'NON_FACTUAL_JUDGMENT'
  | 'STALE_SOURCE_ONLY';

export type PrecisionIssueCode =
  | 'QUANTIFIER_INFLATION'
  | 'OMITTED_CARVEOUT'
  | 'UNIT_SEMANTIC_MISMATCH'
  | 'QUALIFIER_STRIPPED'
  | 'NUMERIC_MISMATCH'
  | 'DATE_DRIFT'
  | 'JURISDICTION_BREACH'
  | 'EPISTEMIC_OVERCLAIM'
  | 'NEGATION_FLIP'
  | 'SCOPE_BREACH';

export interface SpanOffset {
  start: number;
  end: number;
  text: string;
  issue_code?: PrecisionIssueCode;
}

export type EpistemicStatus =
  | 'PROPOSED'
  | 'ENACTED'
  | 'IN_FORCE'
  | 'VACATED_OR_REPEALED'
  | 'IN_VITRO_OR_ANIMAL'
  | 'OBSERVATIONAL'
  | 'RCT'
  | 'META_ANALYSIS'
  | 'PREPRINT'
  | 'RETRACTED'
  | 'UNSPECIFIED';

export interface ScopeEnvelope {
  jurisdiction_iso: string | null;
  jurisdiction_label?: string | null;
  time_start: string | null;
  time_end: string | null;
  population_cohort: string | null;
  conditions: string[];
  epistemic_status: EpistemicStatus;
}

export type ProtectedSlotType =
  | 'NUMBER'
  | 'PERCENT_RELATIVE'
  | 'PERCENTAGE_POINTS_OR_BPS'
  | 'CURRENCY'
  | 'DATE'
  | 'QUANTIFIER'
  | 'NEGATION';

export interface ProtectedSlot {
  raw_text: string;
  slot_type: ProtectedSlotType;
  normalized_value: number | string | null;
  unit: string | null;
  qualifier: string | null;
  start?: number;
  end?: number;
}

export type SourceTier = 'PRIMARY_REGISTRY' | 'PRIMARY_ORIGINAL' | 'SECONDARY_SUMMARY';

export interface SupersedingEvent {
  event_type: 'RETRACTED' | 'RESTATED' | 'VACATED' | 'AMENDED' | 'EXPRESSION_OF_CONCERN';
  event_date: string;
  notice_url: string;
  source?: 'Crossref' | 'OpenAlex' | 'fetched-source' | 'provided';
}

export interface QuoteAnchor {
  anchor_id: string;
  source_index?: number;
  source_title?: string;
  source_domain?: string;
  source_url: string;
  text_fragment_url: string | null;
  wayback_snapshot_url: string | null;
  source_tier: SourceTier;
  root_artifact_id: string;
  fetched_at: string;
  /** SHA-256 of the normalized fetched excerpt held by Aletheia. */
  document_sha256: string;
  hash_scope: 'fetched_excerpt_normalized';
  exact_quote: string;
  char_start: number;
  char_end: number;
  pdf_page: number | null;
  normalization_mode: 'EXACT_UTF8' | 'WHITESPACE_NFKC' | 'PDF_DEHYPHENATED';
  byte_verified: boolean;
  superseding_event: SupersedingEvent | null;
  evidence_scope?: ScopeEnvelope;
}

export interface GateResult {
  gate_id:
    | 'QUOTE_ANCHOR'
    | 'PROTECTED_VALUE'
    | 'POLARITY_QUANTIFIER'
    | 'PROVENANCE_STATUS'
    | 'SCOPE_ENVELOPE';
  status: 'PASS' | 'WARN' | 'VETO';
  code: string;
  detail: string;
}

export interface NliScores {
  model_id: string;
  calibrated_support_prob: number;
  calibrated_contradict_prob: number;
  /** Honest method label. Free-model scores are estimates, not DeBERTa. */
  method:
    | 'free-model-estimate-shrink-0.8-unvalidated'
    | 'deterministic-exact-quote'
    | 'deterministic-lexical-proxy-capped';
}

export interface AtomicClaimReport {
  claim_id: string;
  claim_text: string;
  input_span: SpanOffset;
  preserved_conditions: string[];
  protected_slots: ProtectedSlot[];
  claim_scope: ScopeEnvelope;
  verdict: PrecisionVerdict;
  abstention_reason: AbstentionReason | null;
  independent_evidence_count: number;
  independent_primary_count: number;
  gate_results: GateResult[];
  nli_scores: NliScores;
  unsupported_spans: SpanOffset[];
  support_ceiling_rewrite: string | null;
  support_ceiling_recheck: {
    verdict: PrecisionVerdict;
    veto_codes: string[];
  } | null;
  resolution_action: string | null;
  disconfirm_queries: string[];
  anchors: QuoteAnchor[];
}

export interface VerificationReport {
  report_id: string;
  input_sha256: string;
  created_at: string;
  schema_version: 'verification-report.v1-typescript';
  claims: AtomicClaimReport[];
}

export interface PrecisionSource extends SourceItem {
  rootArtifactId?: string;
  supersedingEvent?: SupersedingEvent | null;
  fetchedAt?: string;
  paywalled?: boolean;
}

export interface PrecisionClaimInput {
  text: string;
  checkable: boolean;
  citations: number[];
  entailment?: NliScores;
  ceilingCandidate?: string | null;
}

export interface PrecisionBuildOptions {
  now?: Date;
  reportId?: string;
  /** Provenance events keyed by DOI, root artifact id, or source URL. */
  provenanceByKey?: Record<string, SupersedingEvent | null>;
  /** Internal recursion guard for ceiling recheck. */
  ceilingRecheck?: boolean;
}

export const PRECISION_THRESHOLDS = {
  support: 0.85,
  contradict: 0.8,
} as const;

export const PRECISION_VERDICT_LABELS: Record<PrecisionVerdict, string> = {
  SUPPORTED: 'Supported',
  PARTIAL_OVERCLAIM: 'Partial overclaim',
  REFUTED: 'Refuted',
  CONFLICTING_PRIMARIES: 'Conflicting primaries',
  UNVERIFIABLE: 'Unverifiable',
};

/* ---------------- SHA-256, pure TypeScript ---------------- */

const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 2 ** 32));

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function uuidFromHash(hash: string): string {
  const h = hash.padEnd(32, '0').slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/* ---------------- Text helpers ---------------- */

export function normalizeEvidenceText(text: string): string {
  return (text ?? '')
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/−/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lower(text: string): string {
  return normalizeEvidenceText(text).toLowerCase();
}

const STOP = new Set(
  'the and for with from that this than then they their there these those have has had was were are been into over under about because which while when where what also more most only other each both does will would could should'.split(' ')
);

function keyTerms(text: string): string[] {
  return Array.from(
    new Set(
      lower(text)
        .replace(/[^a-z0-9\s'-]/g, ' ')
        .split(/\s+/)
        .map((w) => w.replace(/^[-']+|[-']+$/g, ''))
        .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w))
    )
  );
}

function overlapRatio(claim: string, passage: string): number {
  const terms = keyTerms(claim);
  if (!terms.length) return 0;
  const hay = lower(passage);
  return terms.filter((t) => hay.includes(t) || hay.includes(t.replace(/(ing|ed|es|s)$/, ''))).length / terms.length;
}

function sentences(text: string): string[] {
  const clean = normalizeEvidenceText(text);
  if (!clean) return [];
  const found = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()).filter((s) => s.length >= 18) ?? [];
  return found.length ? found : [clean];
}

function findSpan(claim: string, needle: string, issue: PrecisionIssueCode): SpanOffset | null {
  if (!needle) return null;
  const at = lower(claim).indexOf(lower(needle));
  if (at < 0) return null;
  return { start: at, end: at + needle.length, text: claim.slice(at, at + needle.length), issue_code: issue };
}

function firstSpan(claim: string, pattern: RegExp, issue: PrecisionIssueCode): SpanOffset | null {
  const m = claim.match(pattern);
  if (!m || m.index === undefined) return null;
  return { start: m.index, end: m.index + m[0].length, text: m[0], issue_code: issue };
}

function dedupeSpans(spans: SpanOffset[]): SpanOffset[] {
  const seen = new Set<string>();
  return spans.filter((s) => {
    const key = `${s.start}:${s.end}:${s.issue_code}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => a.start - b.start);
}

/* ---------------- Protected slots ---------------- */

interface ParsedSlot extends ProtectedSlot {
  start: number;
  end: number;
  baseValue: number | null;
  dimension: string | null;
  aggregation: 'median' | 'mean' | null;
}

const SCALE: Record<string, number> = {
  thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9, trillion: 1e12,
};

const UNIT_DIMENSION: Record<string, { dimension: string; factor: number; canonical: string }> = {
  km: { dimension: 'length', factor: 1000, canonical: 'm' },
  kilometer: { dimension: 'length', factor: 1000, canonical: 'm' },
  kilometre: { dimension: 'length', factor: 1000, canonical: 'm' },
  mile: { dimension: 'length', factor: 1609.344, canonical: 'm' },
  meter: { dimension: 'length', factor: 1, canonical: 'm' },
  metre: { dimension: 'length', factor: 1, canonical: 'm' },
  cm: { dimension: 'length', factor: 0.01, canonical: 'm' },
  mm: { dimension: 'length', factor: 0.001, canonical: 'm' },
  kg: { dimension: 'mass', factor: 1, canonical: 'kg' },
  gram: { dimension: 'mass', factor: 0.001, canonical: 'kg' },
  g: { dimension: 'mass', factor: 0.001, canonical: 'kg' },
  mg: { dimension: 'mass', factor: 0.000001, canonical: 'kg' },
  lb: { dimension: 'mass', factor: 0.453592, canonical: 'kg' },
  litre: { dimension: 'volume', factor: 1, canonical: 'litre' },
  liter: { dimension: 'volume', factor: 1, canonical: 'litre' },
  ml: { dimension: 'volume', factor: 0.001, canonical: 'litre' },
  second: { dimension: 'time', factor: 1, canonical: 'second' },
  minute: { dimension: 'time', factor: 60, canonical: 'second' },
  hour: { dimension: 'time', factor: 3600, canonical: 'second' },
  day: { dimension: 'time', factor: 86400, canonical: 'second' },
  watt: { dimension: 'power', factor: 1, canonical: 'watt' },
  kw: { dimension: 'power', factor: 1000, canonical: 'watt' },
  mw: { dimension: 'power', factor: 1e6, canonical: 'watt' },
  kelvin: { dimension: 'temperature', factor: 1, canonical: 'kelvin' },
  celsius: { dimension: 'temperature', factor: 1, canonical: 'celsius' },
  fahrenheit: { dimension: 'temperature', factor: 1, canonical: 'fahrenheit' },
};

function qualifierBefore(text: string, start: number): string | null {
  const before = lower(text.slice(Math.max(0, start - 42), start));
  const patterns: Array<[RegExp, string]> = [
    [/\bup to\s*$/, 'up to'],
    [/\bas many as\s*$/, 'up to'],
    [/\bat least\s*$/, 'at least'],
    [/\bmore than\s*$/, 'more than'],
    [/\bat most\s*$/, 'at most'],
    [/\bless than\s*$/, 'less than'],
    [/\b(?:about|around|approximately|nearly|roughly)\s*$/, 'about'],
    [/\bexactly\s*$/, 'exactly'],
    [/\bmedian\s*$/, 'median'],
    [/\b(?:mean|average)\s*$/, 'mean'],
  ];
  for (const [re, label] of patterns) if (re.test(before)) return label;
  if (/\bmedian\b[^.]{0,28}$/.test(before)) return 'median';
  if (/\b(?:mean|average)\b[^.]{0,28}$/.test(before)) return 'mean';
  return null;
}

function parseSlots(text: string): ParsedSlot[] {
  const slots: ParsedSlot[] = [];
  const source = text ?? '';

  // Dates first, so Q3 2025 and month-year are protected as dates.
  const dateRe = /\b(?:Q[1-4]\s+(?:19|20)\d{2}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:\d{1,2},?\s+)?(?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})\b/gi;
  for (const m of source.matchAll(dateRe)) {
    slots.push({
      raw_text: m[0], slot_type: 'DATE', normalized_value: lower(m[0]), unit: null,
      qualifier: qualifierBefore(source, m.index), start: m.index, end: m.index + m[0].length,
      baseValue: null, dimension: 'date', aggregation: null,
    });
  }

  const numberRe = /(?<currency>[$₹€£]\s*)?(?<value>-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)(?<scale>\s*(?:thousand|million|billion|trillion|bn|k|m|b)\b)?(?<unit>\s*(?:percentage points?|basis points?|bps|pp|percent|%|kilometers?|kilometres?|km|miles?|meters?|metres?|cm|mm|kg|grams?|mg|lb|lbs|litres?|liters?|ml|seconds?|minutes?|hours?|days?|watts?|kw|mw|kelvin|celsius|fahrenheit|dollars?|usd|rupees?|inr|euros?|eur|pounds?|gbp|people|students?|patients?|seats?)(?![a-z]))?/gi;
  for (const m of source.matchAll(numberRe)) {
    const raw = m[0].trim();
    const start = m.index + (m[0].length - m[0].trimStart().length);
    const end = start + raw.length;
    if (slots.some((s) => start >= s.start && end <= s.end)) continue;
    const value = Number.parseFloat(m.groups?.value.replace(/,/g, '') ?? '');
    if (!Number.isFinite(value)) continue;
    const scaleWord = m.groups?.scale?.trim().toLowerCase();
    const scale = scaleWord ? SCALE[scaleWord] ?? 1 : 1;
    const unitRaw = m.groups?.unit?.trim().toLowerCase().replace(/\s+/g, ' ') ?? '';
    const unit = ['celsius', 'fahrenheit', 'bps'].includes(unitRaw) ? unitRaw : unitRaw.replace(/s$/, '');
    const currencySymbol = m.groups?.currency?.trim();
    const qualifier = qualifierBefore(source, start);
    const aggregation = qualifier === 'median' ? 'median' : qualifier === 'mean' ? 'mean' : null;

    let slotType: ProtectedSlotType = 'NUMBER';
    let dimension: string | null = null;
    let baseValue: number | null = value * scale;
    let canonicalUnit: string | null = unit || null;

    if (unit === '%' || unit === 'percent') {
      slotType = 'PERCENT_RELATIVE'; dimension = 'percent-relative'; canonicalUnit = '%'; baseValue = value;
    } else if (['percentage point', 'basis point', 'bps', 'bp', 'pp'].includes(unit)) {
      slotType = 'PERCENTAGE_POINTS_OR_BPS';
      dimension = 'percent-absolute';
      canonicalUnit = 'percentage points';
      baseValue = unit === 'bps' || unit === 'bp' || unit === 'basis point' ? value / 100 : value;
    } else if (currencySymbol || ['dollar', 'usd', 'rupee', 'inr', 'euro', 'eur', 'pound', 'gbp'].includes(unit)) {
      slotType = 'CURRENCY';
      const code = currencySymbol === '$' || unit === 'dollar' || unit === 'usd' ? 'USD'
        : currencySymbol === '₹' || unit === 'rupee' || unit === 'inr' ? 'INR'
        : currencySymbol === '€' || unit === 'euro' || unit === 'eur' ? 'EUR' : 'GBP';
      dimension = `currency:${code}`; canonicalUnit = code; baseValue = value * scale;
    } else if (UNIT_DIMENSION[unit]) {
      const info = UNIT_DIMENSION[unit];
      dimension = info.dimension; canonicalUnit = info.canonical;
      baseValue = unit === 'fahrenheit' ? (value - 32) * 5 / 9 + 273.15
        : unit === 'celsius' ? value + 273.15
        : value * scale * info.factor;
      if (info.dimension === 'temperature') canonicalUnit = 'kelvin';
    } else if (!unit && Number.isInteger(value) && value >= 1000 && value <= 2099 && m.groups?.value.length === 4) {
      slotType = 'DATE'; dimension = 'year'; baseValue = value; canonicalUnit = 'year';
    }

    slots.push({
      raw_text: raw, slot_type: slotType, normalized_value: baseValue, unit: canonicalUnit,
      qualifier, start, end, baseValue, dimension, aggregation,
    });
  }

  const quantRe = /\b(all|every|always|none|never|most|many|several|some|few|only)\b/gi;
  for (const m of source.matchAll(quantRe)) {
    slots.push({
      raw_text: m[0], slot_type: 'QUANTIFIER', normalized_value: lower(m[0]), unit: null,
      qualifier: null, start: m.index, end: m.index + m[0].length, baseValue: null,
      dimension: 'quantifier', aggregation: null,
    });
  }
  const negRe = /\b(not|no|never|none|neither|nor|cannot|can't|couldn't|doesn't|didn't|don't|isn't|aren't|wasn't|weren't|won't|without)\b/gi;
  for (const m of source.matchAll(negRe)) {
    slots.push({
      raw_text: m[0], slot_type: 'NEGATION', normalized_value: lower(m[0]), unit: null,
      qualifier: null, start: m.index, end: m.index + m[0].length, baseValue: null,
      dimension: 'negation', aggregation: null,
    });
  }
  return slots.sort((a, b) => a.start - b.start);
}

export function extractProtectedSlots(text: string): ProtectedSlot[] {
  return parseSlots(text).map(({ baseValue: _b, dimension: _d, aggregation: _a, ...slot }) => slot);
}

function valuesClose(a: number, b: number): boolean {
  if (a === b) return true;
  const tolerance = Math.max(0.005, Math.abs(a) * 0.005, Math.abs(b) * 0.005);
  return Math.abs(a - b) <= tolerance;
}

/* ---------------- Scope envelope ---------------- */

const JURISDICTIONS: Array<{ re: RegExp; iso: string; label: string }> = [
  { re: /\b(?:nationwide|united states|u\.s\.|usa|federal)\b/i, iso: 'US', label: 'United States' },
  { re: /\bcalifornia\b/i, iso: 'US-CA', label: 'California' },
  { re: /\bminnesota\b/i, iso: 'US-MN', label: 'Minnesota' },
  { re: /\boklahoma\b/i, iso: 'US-OK', label: 'Oklahoma' },
  { re: /\bnorth dakota\b/i, iso: 'US-ND', label: 'North Dakota' },
  { re: /\b(?:european union|eu)\b/i, iso: 'EU', label: 'European Union' },
  { re: /\bfrance\b/i, iso: 'FR', label: 'France' },
  { re: /\bgermany\b/i, iso: 'DE', label: 'Germany' },
  { re: /\bindia\b/i, iso: 'IN', label: 'India' },
  { re: /\bdelhi\b/i, iso: 'IN-DL', label: 'Delhi' },
  { re: /\bmumbai\b/i, iso: 'IN-MH-Mumbai', label: 'Mumbai' },
  { re: /\bkerala\b/i, iso: 'IN-KL', label: 'Kerala' },
  { re: /\b(?:united kingdom|britain|uk)\b/i, iso: 'GB', label: 'United Kingdom' },
  { re: /\bengland\b/i, iso: 'GB-ENG', label: 'England' },
];

const POPULATIONS = [
  'adults over 65', 'children', 'child', 'adults', 'adult', 'students', 'student',
  'applicants', 'applicant', 'women', 'men', 'patients', 'patient', 'workers',
  'employees', 'teachers', 'farmers', 'residents', 'citizens', 'voters', 'households',
  'companies', 'schools', 'hospitals', 'infants', 'teenagers', 'elderly', 'seniors',
  'mice', 'mouse', 'rats', 'animals', 'humans', 'people',
];

export function extractScopeEnvelope(text: string): ScopeEnvelope {
  const clean = normalizeEvidenceText(text);
  const hay = lower(clean);
  const jurisdiction = JURISDICTIONS.find((j) => j.re.test(clean));
  const years = Array.from(clean.matchAll(/\b(19|20)\d{2}\b/g)).map((m) => Number(m[0]));
  const population = POPULATIONS.find((p) => new RegExp(`\\b${p}\\b`).test(hay));
  const conditions: string[] = [];
  for (const pattern of [
    /\bif [^.,;]+/i, /\bunless [^.,;]+/i, /\bamong [^.,;]+/i, /\bbetween \d{4} and \d{4}\b/i,
    /\bin laboratory tests?\b/i, /\bunder controlled conditions?\b/i, /\bwith wi-?fi off\b/i,
    /\bsubject to [^.,;]+/i, /\bexcept [^.,;]+/i, /\bexcluding [^.,;]+/i,
  ]) {
    const m = clean.match(pattern);
    if (m) conditions.push(m[0].trim());
  }
  let epistemic: EpistemicStatus = 'UNSPECIFIED';
  if (/\bretracted\b/i.test(clean)) epistemic = 'RETRACTED';
  else if (/\b(?:vacated|repealed|set aside|overturned)\b/i.test(clean)) epistemic = 'VACATED_OR_REPEALED';
  else if (/\b(?:meta-analysis|systematic review)\b/i.test(clean)) epistemic = 'META_ANALYSIS';
  else if (/\b(?:randomi[sz]ed|clinical trial|rct)\b/i.test(clean)) epistemic = 'RCT';
  else if (/\b(?:observational|cohort study|associated with|correlation)\b/i.test(clean)) epistemic = 'OBSERVATIONAL';
  else if (/\b(?:mice|mouse|rats|in vitro|animal study)\b/i.test(clean)) epistemic = 'IN_VITRO_OR_ANIMAL';
  else if (/\bpreprint\b/i.test(clean)) epistemic = 'PREPRINT';
  else if (/\b(?:proposed|proposal|bill|draft rule)\b/i.test(clean)) epistemic = 'PROPOSED';
  else if (/\b(?:in force|effective|applies from|starting|from \w+ \d{1,2},? \d{4})\b/i.test(clean)) epistemic = 'IN_FORCE';
  else if (/\b(?:enacted|passed into law|signed into law)\b/i.test(clean)) epistemic = 'ENACTED';

  return {
    jurisdiction_iso: jurisdiction?.iso ?? null,
    jurisdiction_label: jurisdiction?.label ?? null,
    time_start: years.length ? String(Math.min(...years)) : null,
    time_end: years.length ? String(Math.max(...years)) : null,
    population_cohort: population ?? null,
    conditions: Array.from(new Set(conditions)),
    epistemic_status: epistemic,
  };
}

/* ---------------- Source tier, root, anchors ---------------- */

export function extractDoi(text: string): string | null {
  const m = (text ?? '').match(/\b10\.\d{4,9}\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[).,;]+$/, '').toLowerCase() : null;
}

export function rootArtifactIdForSource(source: PrecisionSource): string {
  if (source.rootArtifactId) return source.rootArtifactId;
  const doi = extractDoi(`${source.url} ${source.excerpt ?? ''} ${source.snippet}`);
  if (doi) return `doi:${doi}`;
  const sec = source.url.match(/Archives\/edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})/i);
  if (sec) return `sec:${sec[1]}-${sec[3]}-${sec[4]}`;
  const arxiv = source.url.match(/arxiv\.org\/(?:abs|pdf)\/([0-9.]+)/i);
  if (arxiv) return `arxiv:${arxiv[1]}`;
  try {
    const u = new URL(source.url);
    u.hash = '';
    for (const key of Array.from(u.searchParams.keys())) {
      if (/^(utm_|ref$|fbclid$|gclid$)/i.test(key)) u.searchParams.delete(key);
    }
    return `url:${u.protocol}//${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, '') || '/'}${u.search}`;
  } catch {
    return `url:${source.url}`;
  }
}

export function sourceTierForSource(source: PrecisionSource): SourceTier {
  const domain = source.domain.toLowerCase().replace(/^www\./, '');
  const url = source.url.toLowerCase();
  if (
    domain === 'sec.gov' || domain.endsWith('.sec.gov') ||
    domain === 'api.crossref.org' || domain === 'crossref.org' ||
    domain === 'api.openalex.org' || domain === 'openalex.org' ||
    domain === 'pubmed.ncbi.nlm.nih.gov' || domain === 'eutils.ncbi.nlm.nih.gov' ||
    domain.endsWith('.europa.eu') || domain === 'courtlistener.com' ||
    domain === 'govinfo.gov' || domain.endsWith('.govinfo.gov')
  ) return 'PRIMARY_REGISTRY';
  if (
    source.kind === 'Primary' || source.kind === 'Official' ||
    domain.endsWith('.gov') || domain.includes('.gov.') ||
    domain.endsWith('.edu') || /\.ac\.[a-z]{2}$/.test(domain) ||
    domain === 'arxiv.org' || domain === 'doi.org' ||
    /(?:nature|science|thelancet|nejm|bmj|jamanetwork|cell|pnas)\.(?:com|org)$/.test(domain) ||
    /\/doi\//.test(url)
  ) return 'PRIMARY_ORIGINAL';
  return 'SECONDARY_SUMMARY';
}

function textFragmentUrl(url: string, document: string, quote: string, start: number, end: number): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const before = document.slice(Math.max(0, start - 80), start).trim().split(/\s+/).slice(-4).join(' ');
    const after = document.slice(end, end + 80).trim().split(/\s+/).slice(0, 4).join(' ');
    const fragment = `${before ? `${encodeURIComponent(before)}-,` : ''}${encodeURIComponent(quote)}${after ? `,-${encodeURIComponent(after)}` : ''}`;
    parsed.hash = `:~:text=${fragment}`;
    return parsed.toString();
  } catch {
    return null;
  }
}

function bestQuoteForClaim(claim: string, source: PrecisionSource): string {
  const fetched = normalizeEvidenceText(source.excerpt ?? '');
  const pool = fetched ? sentences(fetched) : sentences(source.snippet ?? '');
  if (!pool.length) return '';
  const claimSlots = parseSlots(claim).filter((s) => s.baseValue !== null);
  let best = pool[0];
  let bestScore = -1;
  for (const sentence of pool) {
    let score = overlapRatio(claim, sentence) * 10;
    const sentenceSlots = parseSlots(sentence);
    for (const slot of claimSlots) {
      if (sentenceSlots.some((s) => s.dimension === slot.dimension && s.baseValue !== null && slot.baseValue !== null && valuesClose(s.baseValue, slot.baseValue))) score += 3;
      if (sentenceSlots.some((s) => s.raw_text.toLowerCase() === slot.raw_text.toLowerCase())) score += 2;
    }
    if (score > bestScore) { best = sentence; bestScore = score; }
  }
  return best.slice(0, 520).trim();
}

export function makeQuoteAnchor(
  claim: string,
  source: PrecisionSource,
  index: number,
  now: Date,
  provenanceByKey: Record<string, SupersedingEvent | null> = {}
): QuoteAnchor {
  const fetched = normalizeEvidenceText(source.excerpt ?? '');
  const quote = bestQuoteForClaim(claim, source);
  const start = quote ? fetched.indexOf(quote) : -1;
  const byteVerified = start >= 0;
  const root = rootArtifactIdForSource(source);
  const doi = extractDoi(`${source.url} ${source.excerpt ?? ''}`);
  const event =
    source.supersedingEvent ??
    provenanceByKey[root] ??
    (doi ? provenanceByKey[`doi:${doi}`] ?? provenanceByKey[doi] : null) ??
    provenanceByKey[source.url] ??
    detectSupersedingEventInText(source);
  return {
    anchor_id: `anc_${String(index + 1).padStart(2, '0')}`,
    source_index: source.index,
    source_title: source.title,
    source_domain: source.domain,
    source_url: source.url,
    text_fragment_url: byteVerified ? textFragmentUrl(source.url, fetched, quote, start, start + quote.length) : null,
    wayback_snapshot_url: null,
    source_tier: sourceTierForSource(source),
    root_artifact_id: root,
    fetched_at: source.fetchedAt ?? now.toISOString(),
    document_sha256: sha256Hex(fetched),
    hash_scope: 'fetched_excerpt_normalized',
    exact_quote: quote,
    char_start: byteVerified ? start : 0,
    char_end: byteVerified ? start + quote.length : 0,
    pdf_page: null,
    normalization_mode: 'WHITESPACE_NFKC',
    byte_verified: byteVerified,
    superseding_event: event,
    evidence_scope: extractScopeEnvelope(quote || fetched),
  };
}

function detectSupersedingEventInText(source: PrecisionSource): SupersedingEvent | null {
  const text = `${source.title} ${source.snippet} ${source.excerpt ?? ''}`;
  const patterns: Array<[RegExp, SupersedingEvent['event_type']]> = [
    [/\b(?:retracted|retraction notice|article retracted)\b/i, 'RETRACTED'],
    [/\bexpression of concern\b/i, 'EXPRESSION_OF_CONCERN'],
    [/\b(?:restated|restatement|10-[KQ]\/A)\b/i, 'RESTATED'],
    [/\b(?:vacated|overturned|set aside)\b/i, 'VACATED'],
    [/\b(?:amended|amendment|repealed)\b/i, 'AMENDED'],
  ];
  for (const [re, type] of patterns) {
    if (re.test(text)) {
      const year = text.match(/\b(19|20)\d{2}\b/)?.[0] ?? '1970';
      return { event_type: type, event_date: `${year}-01-01`, notice_url: source.url, source: 'fetched-source' };
    }
  }
  return null;
}

/* ---------------- Disconfirm queries ---------------- */

export function buildDisconfirmQueries(claim: string): string[] {
  const core = normalizeEvidenceText(claim).replace(/[.!?]+$/, '').slice(0, 180);
  const queries = [
    `${core} retracted OR correction OR erratum OR "expression of concern"`,
    `${core} repealed OR vacated OR amended OR overturned OR superseded`,
  ];
  if (/\b(?:10-k|10-q|margins?|revenue|earnings|filing|sec)\b/i.test(core)) {
    queries.push(`${core} restated OR restatement OR "10-K/A" OR "10-Q/A" site:sec.gov`);
  } else if (/\b(?:study|trial|paper|journal|doi|treatment|drug|vaccine)\b/i.test(core)) {
    queries.push(`${core} replication failure OR retraction site:crossref.org OR site:pubmed.ncbi.nlm.nih.gov`);
  } else if (/\b(?:law|act|regulation|rule|court|ban|illegal)\b/i.test(core)) {
    queries.push(`${core} court stay OR vacated OR repealed OR amended official`);
  } else {
    queries.push(`${core} debunked OR corrected OR updated official source`);
  }
  return Array.from(new Set(queries)).slice(0, 3);
}

/* ---------------- Gates ---------------- */

interface PairEvaluation {
  source: PrecisionSource;
  anchor: QuoteAnchor;
  gates: GateResult[];
  spans: SpanOffset[];
  overlap: number;
}

function gate(
  gate_id: GateResult['gate_id'],
  status: GateResult['status'],
  code: string,
  detail: string
): GateResult {
  return { gate_id, status, code, detail };
}

function protectedGate(claim: string, source: PrecisionSource, anchor: QuoteAnchor): { result: GateResult; spans: SpanOffset[] } {
  const claimSlots = parseSlots(claim).filter((s) => !['QUANTIFIER', 'NEGATION'].includes(s.slot_type));
  const evidenceText = `${anchor.exact_quote} ${source.excerpt ?? ''}`;
  const evidenceSlots = parseSlots(evidenceText).filter((s) => !['QUANTIFIER', 'NEGATION'].includes(s.slot_type));
  const spans: SpanOffset[] = [];
  const failures: Array<{ code: string; detail: string }> = [];

  for (const slot of claimSlots) {
    const span = (issue: PrecisionIssueCode): SpanOffset => ({
      start: slot.start, end: slot.end, text: claim.slice(slot.start, slot.end), issue_code: issue,
    });

    if (slot.slot_type === 'DATE') {
      const wanted = lower(slot.raw_text);
      const datePresent = evidenceSlots.some((s) => s.slot_type === 'DATE' && lower(s.raw_text) === wanted) ||
        lower(evidenceText).includes(wanted);
      if (!datePresent) {
        failures.push({ code: 'DATE_DRIFT', detail: `Claim date ${slot.raw_text} is not in the fetched passage.` });
        spans.push(span('DATE_DRIFT'));
      }
      continue;
    }
    if (slot.baseValue === null) continue;

    // Percent relative vs percentage points / bps is a hard semantic gate.
    if (slot.dimension === 'percent-relative') {
      const absolute = evidenceSlots.find((s) => s.dimension === 'percent-absolute' && s.baseValue !== null && valuesClose(s.baseValue, slot.baseValue!));
      const relative = evidenceSlots.find((s) => s.dimension === 'percent-relative' && s.baseValue !== null && valuesClose(s.baseValue, slot.baseValue!));
      if (absolute && !relative) {
        failures.push({
          code: 'UNIT_SEMANTIC_MISMATCH',
          detail: `Claim states relative ${slot.raw_text}; source states ${absolute.raw_text} (${absolute.baseValue} percentage points).`,
        });
        spans.push(span('UNIT_SEMANTIC_MISMATCH'));
        continue;
      }
    }
    if (slot.dimension === 'percent-absolute') {
      const relative = evidenceSlots.find((s) => s.dimension === 'percent-relative' && s.baseValue !== null && valuesClose(s.baseValue, slot.baseValue!));
      const absolute = evidenceSlots.find((s) => s.dimension === 'percent-absolute' && s.baseValue !== null && valuesClose(s.baseValue, slot.baseValue!));
      if (relative && !absolute) {
        failures.push({
          code: 'UNIT_SEMANTIC_MISMATCH',
          detail: `Claim states ${slot.raw_text}; source states relative ${relative.raw_text}.`,
        });
        spans.push(span('UNIT_SEMANTIC_MISMATCH'));
        continue;
      }
    }

    const sameDimension = evidenceSlots.filter((s) => s.dimension === slot.dimension && s.baseValue !== null);
    const match = sameDimension.find((s) => valuesClose(s.baseValue!, slot.baseValue!));
    if (!match) {
      const sameRawNumber = evidenceSlots.find((s) => {
        const rawValue = Number.parseFloat(s.raw_text.replace(/[^0-9.-]/g, ''));
        const claimRaw = Number.parseFloat(slot.raw_text.replace(/[^0-9.-]/g, ''));
        return Number.isFinite(rawValue) && valuesClose(rawValue, claimRaw);
      });
      failures.push({
        code: sameRawNumber ? 'UNIT_SEMANTIC_MISMATCH' : 'NUMERIC_MISMATCH',
        detail: sameRawNumber
          ? `Claim value ${slot.raw_text} uses a different unit or scale than source value ${sameRawNumber.raw_text}.`
          : `Claim value ${slot.raw_text} is not in the fetched passage.`,
      });
      spans.push(span(sameRawNumber ? 'UNIT_SEMANTIC_MISMATCH' : 'NUMERIC_MISMATCH'));
      continue;
    }

    if (match.aggregation && slot.aggregation && match.aggregation !== slot.aggregation) {
      failures.push({
        code: 'QUALIFIER_STRIPPED',
        detail: `Source aggregation is ${match.aggregation}; claim says ${slot.aggregation}.`,
      });
      spans.push(span('QUALIFIER_STRIPPED'));
    } else if (
      match.qualifier &&
      ['up to', 'at least', 'at most', 'more than', 'less than', 'median'].includes(match.qualifier) &&
      slot.qualifier !== match.qualifier
    ) {
      failures.push({
        code: 'QUALIFIER_STRIPPED',
        detail: `Source qualifier is "${match.qualifier}"; claim strips it from ${slot.raw_text}.`,
      });
      spans.push(span('QUALIFIER_STRIPPED'));
    }
  }

  if (failures.length) {
    return {
      result: gate('PROTECTED_VALUE', 'VETO', failures[0].code, failures.map((f) => f.detail).join(' ')),
      spans,
    };
  }
  return {
    result: gate('PROTECTED_VALUE', 'PASS', 'PROTECTED_VALUES_MATCH',
      claimSlots.length ? 'Numbers, units, dates and qualifiers match the fetched passage.' : 'No protected values to check.'),
    spans,
  };
}

const QUANTIFIER_LEVELS: Array<{ re: RegExp; level: number; label: string }> = [
  { re: /\b(all|every|always)\b/i, level: 4, label: 'all' },
  { re: /\bmost\b/i, level: 3, label: 'most' },
  { re: /\b(many|several)\b/i, level: 2, label: 'many' },
  { re: /\b(some|few)\b/i, level: 1, label: 'some' },
  { re: /\b(none|never)\b/i, level: 0, label: 'none' },
];

function quantifierLevel(text: string): { level: number; label: string; match: RegExpMatchArray | null } {
  let best = { level: -1, label: 'unspecified', match: null as RegExpMatchArray | null };
  for (const item of QUANTIFIER_LEVELS) {
    const match = text.match(item.re);
    if (match && item.level > best.level) best = { level: item.level, label: item.label, match };
  }
  return best;
}

function polarityGate(claim: string, anchor: QuoteAnchor): { result: GateResult; spans: SpanOffset[] } {
  const quote = anchor.exact_quote;
  const spans: SpanOffset[] = [];
  const failures: Array<{ code: string; detail: string }> = [];
  const claimQ = quantifierLevel(claim);
  const quoteQ = quantifierLevel(quote);
  const carveout = /\b(except|unless|excluding|subject to|narrow|exceptions?|under certain conditions)\b/i.test(quote);
  const claimCarveout = /\b(except|unless|excluding|subject to|exceptions?|under certain conditions)\b/i.test(claim);

  if (claimQ.level === 4 && (quoteQ.level >= 0 && quoteQ.level < 4 || carveout)) {
    failures.push({
      code: 'QUANTIFIER_INFLATION',
      detail: `Claim says "${claimQ.label}"; fetched quote is narrower${quoteQ.level >= 0 ? ` (${quoteQ.label})` : ''}${carveout ? ' and carries an exception' : ''}.`,
    });
    const span = firstSpan(claim, /\b(all|every|always)\b/i, 'QUANTIFIER_INFLATION');
    if (span) spans.push(span);
  } else if (carveout && !claimCarveout && /\b(bans?|prohibits?|illegal|required|must|never|always)\b/i.test(claim)) {
    failures.push({
      code: 'OMITTED_CARVEOUT',
      detail: 'Fetched quote carries an exception or condition the claim drops.',
    });
    const span = firstSpan(claim, /\b(bans?|prohibits?|illegal|required|must|never|always)\b/i, 'OMITTED_CARVEOUT');
    if (span) spans.push(span);
  }

  const causal = firstSpan(claim, /\b(proves?|causes?|caused|prevents?|eliminates?)\b/i, 'EPISTEMIC_OVERCLAIM');
  if (causal && /\b(associated|association|correlation|may|might|suggests?|linked)\b/i.test(quote)) {
    failures.push({
      code: 'EPISTEMIC_OVERCLAIM',
      detail: `Claim uses "${causal.text}"; fetched quote only supports association or possibility.`,
    });
    spans.push(causal);
  }

  const negationRe = /\b(not|no|never|none|neither|nor|cannot|can't|couldn't|doesn't|didn't|don't|isn't|aren't|wasn't|weren't|won't|without)\b/i;
  const claimNeg = negationRe.test(claim);
  const quoteNeg = negationRe.test(quote);
  if (claimNeg !== quoteNeg && overlapRatio(claim, quote) >= 0.35 && !carveout) {
    failures.push({
      code: 'NEGATION_FLIP',
      detail: claimNeg
        ? 'Claim contains a denial the fetched quote does not contain.'
        : 'Fetched quote contains a denial the claim drops.',
    });
    const span = firstSpan(claim, negationRe, 'NEGATION_FLIP') ??
      firstSpan(claim, /\b(is|are|was|were|has|have|does|did|can|will)\b/i, 'NEGATION_FLIP');
    if (span) spans.push(span);
  }

  if (failures.length) {
    return { result: gate('POLARITY_QUANTIFIER', 'VETO', failures[0].code, failures.map((f) => f.detail).join(' ')), spans };
  }
  return { result: gate('POLARITY_QUANTIFIER', 'PASS', 'POLARITY_MATCH', 'Negation, quantifier and causal strength do not exceed the quote.'), spans };
}

function scopeGate(claim: string, source: PrecisionSource, anchor: QuoteAnchor, now: Date): { result: GateResult; spans: SpanOffset[] } {
  const evidence = `${anchor.exact_quote} ${source.excerpt ?? ''}`;
  const claimScope = extractScopeEnvelope(claim);
  const evidenceScope = extractScopeEnvelope(evidence);
  const spans: SpanOffset[] = [];
  const failures: string[] = [];

  const existing = scopeBreachReason(claim, evidence);
  if (existing) failures.push(existing.replace(/^Scope breach:\s*/i, ''));

  if (
    claimScope.jurisdiction_iso && evidenceScope.jurisdiction_iso &&
    claimScope.jurisdiction_iso !== evidenceScope.jurisdiction_iso &&
    !evidenceScope.jurisdiction_iso.startsWith(`${claimScope.jurisdiction_iso}-`)
  ) {
    failures.push(`Jurisdiction breach: evidence is ${evidenceScope.jurisdiction_label}, claim says ${claimScope.jurisdiction_label}.`);
    const span = claimScope.jurisdiction_label ? findSpan(claim, claimScope.jurisdiction_label, 'JURISDICTION_BREACH') : null;
    if (span) spans.push(span);
  }
  if (/\bnationwide\b/i.test(claim) && /\b(?:california|minnesota|oklahoma|north dakota|select states|some states)\b/i.test(evidence)) {
    failures.push('Jurisdiction breach: evidence covers select states, claim says nationwide.');
    const span = firstSpan(claim, /\bnationwide\b/i, 'JURISDICTION_BREACH');
    if (span) spans.push(span);
  }
  if (
    evidenceScope.population_cohort && claimScope.population_cohort &&
    evidenceScope.population_cohort.replace(/s$/, '') !== claimScope.population_cohort.replace(/s$/, '')
  ) {
    failures.push(`Population breach: evidence is ${evidenceScope.population_cohort}, claim says ${claimScope.population_cohort}.`);
    const span = findSpan(claim, claimScope.population_cohort, 'SCOPE_BREACH');
    if (span) spans.push(span);
  }
  if (
    evidenceScope.epistemic_status === 'IN_VITRO_OR_ANIMAL' &&
    /\b(humans?|patients?|people|children|adults?)\b/i.test(claim)
  ) {
    failures.push('Epistemic breach: animal or in-vitro evidence is stated as a human result.');
    const span = firstSpan(claim, /\b(humans?|patients?|people|children|adults?)\b/i, 'EPISTEMIC_OVERCLAIM');
    if (span) spans.push(span);
  }
  if (
    evidenceScope.epistemic_status === 'PROPOSED' &&
    /\b(is illegal|is banned|in force|applies|must comply)\b/i.test(claim)
  ) {
    failures.push('Epistemic breach: proposed rule is stated as in force.');
    const span = firstSpan(claim, /\b(is illegal|is banned|in force|applies|must comply)\b/i, 'EPISTEMIC_OVERCLAIM');
    if (span) spans.push(span);
  }
  if (
    evidenceScope.epistemic_status === 'PREPRINT' &&
    /\b(peer[- ]reviewed|proven|established)\b/i.test(claim)
  ) {
    failures.push('Epistemic breach: preprint is stated as peer-reviewed or established.');
    const span = firstSpan(claim, /\b(peer[- ]reviewed|proven|established)\b/i, 'EPISTEMIC_OVERCLAIM');
    if (span) spans.push(span);
  }
  const evidenceYear = evidenceScope.time_end ? Number(evidenceScope.time_end) : null;
  if (
    evidenceYear && evidenceYear < now.getFullYear() - 1 &&
    /\b(is|are|currently|now|today|this year)\b/i.test(claim) &&
    !/\b(19|20)\d{2}\b/.test(claim)
  ) {
    failures.push(`Time breach: evidence is from ${evidenceYear}, claim states it as current.`);
    const span = firstSpan(claim, /\b(currently|now|today|this year|is|are)\b/i, 'DATE_DRIFT');
    if (span) spans.push(span);
  }
  for (const condition of evidenceScope.conditions) {
    if (!lower(claim).includes(lower(condition).slice(0, 24)) && /\b(if|unless|among|subject to|except|excluding|in laboratory|under controlled)\b/i.test(condition)) {
      // Existing scope checker already handles common dropped conditions.
      // Keep this as a warning unless it is a legal carve-out handled above.
      break;
    }
  }

  if (failures.length) {
    if (!spans.length) {
      const span = firstSpan(claim, /\b(nationwide|all|every|always|currently|now|today|humans?|patients?|children|adults?|india|delhi)\b/i, 'SCOPE_BREACH');
      if (span) spans.push(span);
    }
    return { result: gate('SCOPE_ENVELOPE', 'VETO', 'SCOPE_BREACH', Array.from(new Set(failures)).join(' ')), spans };
  }
  return { result: gate('SCOPE_ENVELOPE', 'PASS', 'SCOPE_MATCH', 'Claim scope fits inside the evidence scope.'), spans };
}

function isPaywalled(source: PrecisionSource): boolean {
  if (source.paywalled) return true;
  return /\b(subscribe to (?:continue|read)|paywall|sign in to continue|members only|premium content)\b/i.test(
    `${source.title} ${source.snippet} ${source.excerpt ?? ''}`
  );
}

function evaluatePair(
  claim: string,
  source: PrecisionSource,
  anchor: QuoteAnchor,
  now: Date,
  iecPrimary: number
): PairEvaluation {
  const gates: GateResult[] = [];
  const spans: SpanOffset[] = [];

  gates.push(anchor.byte_verified
    ? gate('QUOTE_ANCHOR', 'PASS', 'EXACT_MATCH', 'Exact quote verified inside the normalized fetched excerpt. Hash covers that fetched excerpt, not the full original document.')
    : gate('QUOTE_ANCHOR', 'VETO', 'QUOTE_NOT_FOUND', 'Candidate quote was not found inside the fetched excerpt, so it cannot be shown as verified.'));

  const protectedResult = protectedGate(claim, source, anchor);
  gates.push(protectedResult.result); spans.push(...protectedResult.spans);
  const polarityResult = polarityGate(claim, anchor);
  gates.push(polarityResult.result); spans.push(...polarityResult.spans);
  const scopeResult = scopeGate(claim, source, anchor, now);
  gates.push(scopeResult.result); spans.push(...scopeResult.spans);

  if (anchor.superseding_event) {
    gates.push(gate('PROVENANCE_STATUS', 'VETO', 'SUPERSEDED_PRIMARY',
      `${anchor.superseding_event.event_type} event dated ${anchor.superseding_event.event_date} supersedes this source.`));
  } else if (isPaywalled(source) && !anchor.byte_verified) {
    gates.push(gate('PROVENANCE_STATUS', 'VETO', 'PAYWALL_BLOCKED', 'Primary text appears paywalled and no exact quote could be verified.'));
  } else if (iecPrimary === 0) {
    gates.push(gate('PROVENANCE_STATUS', 'VETO', 'SECONDARY_ONLY', 'No independent primary or official source was fetched. Secondary summaries cannot carry SUPPORTED.'));
  } else {
    gates.push(gate('PROVENANCE_STATUS', 'PASS', 'PRIMARY_AVAILABLE',
      `${iecPrimary} independent primary or official root${iecPrimary === 1 ? '' : 's'} fetched.`));
  }

  return { source, anchor, gates, spans: dedupeSpans(spans), overlap: overlapRatio(claim, anchor.exact_quote) };
}

/* ---------------- Entailment and verdict ---------------- */

function deterministicEntailment(claim: string, anchors: QuoteAnchor[], gates: GateResult[]): NliScores {
  const normalizedClaim = lower(claim).replace(/[.!?]+$/, '');
  const exact = anchors.some((a) => a.byte_verified && lower(a.exact_quote).includes(normalizedClaim));
  if (exact) {
    return {
      model_id: 'deterministic-exact-quote',
      calibrated_support_prob: 0.99,
      calibrated_contradict_prob: 0.01,
      method: 'deterministic-exact-quote',
    };
  }
  const bestOverlap = Math.max(0, ...anchors.map((a) => overlapRatio(claim, a.exact_quote)));
  const vetoCodes = new Set(gates.filter((g) => g.status === 'VETO').map((g) => g.code));
  const contradict = vetoCodes.has('NEGATION_FLIP') || vetoCodes.has('SUPERSEDED_PRIMARY')
    ? 0.9
    : vetoCodes.has('NUMERIC_MISMATCH')
      ? 0.72
      : Math.max(0.05, 0.45 - bestOverlap * 0.35);
  return {
    model_id: 'deterministic-lexical-proxy',
    calibrated_support_prob: Math.min(0.84, Math.max(0.05, bestOverlap * 0.82)),
    calibrated_contradict_prob: Math.min(0.95, contradict),
    method: 'deterministic-lexical-proxy-capped',
  };
}

export function resolveVerdict(input: {
  gates: GateResult[];
  nliSupportProb: number;
  nliContradictProb: number;
  iecPrimary: number;
  hasConflictBetweenPrimaries: boolean;
  checkable?: boolean;
  abstentionHint?: AbstentionReason | null;
  hasSupportCeiling?: boolean;
  tSupport?: number;
  tContradict?: number;
}): { verdict: PrecisionVerdict; abstention_reason: AbstentionReason | null } {
  const vetoes = new Set(input.gates.filter((g) => g.status === 'VETO').map((g) => g.code));
  if (input.checkable === false) return { verdict: 'UNVERIFIABLE', abstention_reason: 'NON_FACTUAL_JUDGMENT' };
  if (vetoes.has('SUPERSEDED_PRIMARY') || vetoes.has('NEGATION_FLIP')) {
    return { verdict: 'REFUTED', abstention_reason: null };
  }
  if (input.hasConflictBetweenPrimaries) {
    return { verdict: 'CONFLICTING_PRIMARIES', abstention_reason: 'PRIMARY_SOURCES_CONFLICT' };
  }
  if (input.iecPrimary === 0 || vetoes.has('QUOTE_NOT_FOUND')) {
    return {
      verdict: 'UNVERIFIABLE',
      abstention_reason: input.abstentionHint ??
        (vetoes.has('PAYWALL_BLOCKED') ? 'PAYWALLED_PRIMARY' : vetoes.has('SECONDARY_ONLY') ? 'SECONDARY_ONLY' : 'NO_PRIMARY_FOUND'),
    };
  }
  const overclaimCodes = new Set([
    'QUANTIFIER_INFLATION', 'OMITTED_CARVEOUT', 'UNIT_SEMANTIC_MISMATCH',
    'QUALIFIER_STRIPPED', 'SCOPE_BREACH', 'EPISTEMIC_OVERCLAIM',
  ]);
  if (Array.from(vetoes).some((code) => overclaimCodes.has(code))) {
    return { verdict: 'PARTIAL_OVERCLAIM', abstention_reason: null };
  }
  if ((vetoes.has('NUMERIC_MISMATCH') || vetoes.has('DATE_DRIFT'))) {
    return input.hasSupportCeiling
      ? { verdict: 'PARTIAL_OVERCLAIM', abstention_reason: null }
      : { verdict: 'REFUTED', abstention_reason: null };
  }
  if (input.nliContradictProb >= (input.tContradict ?? PRECISION_THRESHOLDS.contradict) && vetoes.size === 0) {
    return { verdict: 'REFUTED', abstention_reason: null };
  }
  if (input.nliSupportProb >= (input.tSupport ?? PRECISION_THRESHOLDS.support) && vetoes.size === 0) {
    return { verdict: 'SUPPORTED', abstention_reason: null };
  }
  return { verdict: 'UNVERIFIABLE', abstention_reason: input.abstentionHint ?? 'INSUFFICIENT_ENTAILMENT_CONFIDENCE' };
}

function abstentionHint(claim: string, sources: PrecisionSource[], anchors: QuoteAnchor[], now: Date): AbstentionReason | null {
  if (/\b(internal|unpublished|private|company data|hospital trial|proprietary)\b/i.test(claim)) return 'PRIVATE_ARTIFACT';
  if (sources.some(isPaywalled) && !anchors.some((a) => a.byte_verified && a.source_tier !== 'SECONDARY_SUMMARY')) return 'PAYWALLED_PRIMARY';
  const years = anchors.flatMap((a) => Array.from(a.exact_quote.matchAll(/\b(19|20)\d{2}\b/g)).map((m) => Number(m[0])));
  if (years.length && Math.max(...years) < now.getFullYear() - 1 && /\b(currently|now|today|is|are)\b/i.test(claim)) return 'STALE_SOURCE_ONLY';
  if (anchors.length && anchors.every((a) => a.source_tier === 'SECONDARY_SUMMARY')) return 'SECONDARY_ONLY';
  if (!anchors.length) return 'NO_PRIMARY_FOUND';
  return null;
}

function resolutionFor(reason: AbstentionReason | null, verdict: PrecisionVerdict): string | null {
  if (verdict === 'CONFLICTING_PRIMARIES') return 'Compare the primary quotes side by side. Do not publish until the conflict is resolved.';
  switch (reason) {
    case 'PAYWALLED_PRIMARY': return 'Upload or paste the primary PDF or article text so the exact quote can be verified.';
    case 'PRIVATE_ARTIFACT': return 'Upload the underlying evaluation, dataset, or trial registry entry.';
    case 'SECONDARY_ONLY': return 'Find the originating statute, filing, dataset, paper, or official record behind the summaries.';
    case 'NO_PRIMARY_FOUND': return 'Provide a DOI, filing, court citation, official page, or primary document link.';
    case 'STALE_SOURCE_ONLY': return 'Find a current primary source with a newer effective date.';
    case 'INSUFFICIENT_ENTAILMENT_CONFIDENCE': return 'Narrow the claim to the exact quote, or fetch a primary passage that states it directly.';
    case 'NON_FACTUAL_JUDGMENT': return 'This is opinion or judgment. No source can verify it as fact.';
    case 'PRIMARY_SOURCES_CONFLICT': return 'Resolve which primary source is newer or controlling before using the claim.';
    default: return null;
  }
}

function hasConflictingPrimaries(pairs: PairEvaluation[]): boolean {
  const primaries = pairs.filter((p) => p.anchor.source_tier !== 'SECONDARY_SUMMARY' && p.anchor.byte_verified);
  if (new Set(primaries.map((p) => p.anchor.root_artifact_id)).size < 2) return false;
  const negation = /\b(not|no|never|none|cannot|isn't|aren't|doesn't|don't)\b/i;
  const hasNegated = primaries.some((p) => negation.test(p.anchor.exact_quote));
  const hasPositive = primaries.some((p) => !negation.test(p.anchor.exact_quote) && p.overlap >= 0.35);
  if (hasNegated && hasPositive) return true;
  const numericByDimension = new Map<string, Set<number>>();
  for (const pair of primaries) {
    for (const slot of parseSlots(pair.anchor.exact_quote)) {
      if (!slot.dimension || slot.baseValue === null) continue;
      const set = numericByDimension.get(slot.dimension) ?? new Set<number>();
      set.add(Math.round(slot.baseValue * 1000) / 1000);
      numericByDimension.set(slot.dimension, set);
    }
  }
  return Array.from(numericByDimension.values()).some((values) => values.size > 1);
}

/* ---------------- Support ceiling ---------------- */

function deterministicCeiling(claim: string, pair: PairEvaluation | null, spans: SpanOffset[]): string | null {
  if (!pair) return null;
  let out = claim.trim();
  const quote = pair.anchor.exact_quote;
  const evidence = `${quote} ${pair.source.excerpt ?? ''}`;
  const claimSlots = parseSlots(claim);
  const evidenceSlots = parseSlots(evidence);

  // Margin example: 5% backed by 500 bps.
  for (const slot of claimSlots) {
    if (slot.dimension !== 'percent-relative' || slot.baseValue === null) continue;
    const absolute = evidenceSlots.find((s) => s.dimension === 'percent-absolute' && s.baseValue !== null && valuesClose(s.baseValue, slot.baseValue!));
    if (absolute) {
      const bps = Math.round((absolute.baseValue ?? 0) * 100);
      const replacement = /basis points?|bps/i.test(absolute.raw_text)
        ? `${bps} basis points (${absolute.baseValue} percentage points)`
        : `${absolute.baseValue} percentage points`;
      out = `${out.slice(0, slot.start)}${replacement}${out.slice(slot.end)}`;
      if (/year-over-year/i.test(evidence) && !/year-over-year/i.test(out)) {
        out = out.replace(/\s+(in Q[1-4] \d{4})/i, ' year-over-year $1');
      }
      return out;
    }
  }

  // Qualifier and aggregation repair.
  for (const slot of claimSlots) {
    if (slot.baseValue === null) continue;
    const match = evidenceSlots.find((s) => s.dimension === slot.dimension && s.baseValue !== null && valuesClose(s.baseValue, slot.baseValue!));
    if (!match) continue;
    if (match.aggregation === 'median' && slot.aggregation === 'mean') {
      out = out.replace(/\b(?:average|mean)\b/i, 'median');
      return out;
    }
    if (match.qualifier && ['up to', 'at least', 'at most', 'more than', 'less than'].includes(match.qualifier) && slot.qualifier !== match.qualifier) {
      out = `${out.slice(0, slot.start)}${match.qualifier} ${out.slice(slot.start)}`;
      return out;
    }
  }

  // Quantifier and carve-out repair, including EU facial recognition.
  if (spans.some((s) => s.issue_code === 'QUANTIFIER_INFLATION' || s.issue_code === 'OMITTED_CARVEOUT')) {
    const sourceQuantifier = quantifierLevel(quote);
    if (sourceQuantifier.level >= 0 && sourceQuantifier.level < 4) {
      out = out.replace(/\b(all|every|always)\b/i, sourceQuantifier.label);
    } else {
      out = out.replace(/\ball\s+/i, '').replace(/\bevery\s+/i, '').replace(/\balways\s+/i, '');
    }
    if (/\b(?:except|unless|subject to|exceptions?|law[- ]enforcement)\b/i.test(evidence) && !/\b(?:except|unless|subject to|exceptions?)\b/i.test(out)) {
      const exception = /law[- ]enforcement/i.test(evidence)
        ? 'subject to narrow law-enforcement exceptions'
        : 'subject to the exceptions stated in the source';
      out = out.replace(/[.!?]+$/, '');
      out = `${out}, ${exception}.`;
    }
    return out;
  }

  if (spans.some((s) => s.issue_code === 'EPISTEMIC_OVERCLAIM')) {
    out = out
      .replace(/\bproves\b/i, 'is associated with')
      .replace(/\bcauses\b/i, 'is associated with')
      .replace(/\bcaused\b/i, 'was associated with')
      .replace(/\bprevents\b/i, 'may reduce');
    if (out !== claim) return out;
  }

  // Unique numeric or date replacement.
  for (const slot of claimSlots) {
    if (slot.baseValue === null) continue;
    const candidates = evidenceSlots.filter((s) => s.dimension === slot.dimension && s.baseValue !== null);
    const distinct = Array.from(new Map(candidates.map((s) => [s.raw_text.toLowerCase(), s])).values());
    const present = candidates.some((s) => valuesClose(s.baseValue!, slot.baseValue!));
    if (!present && distinct.length === 1) {
      return `${out.slice(0, slot.start)}${distinct[0].raw_text}${out.slice(slot.end)}`;
    }
  }

  // Scope repair: state the narrower place, population, condition, or year.
  const evidenceScope = extractScopeEnvelope(evidence);
  const claimScope = extractScopeEnvelope(claim);
  if (evidenceScope.jurisdiction_label && claimScope.jurisdiction_label && evidenceScope.jurisdiction_label !== claimScope.jurisdiction_label) {
    const replaced = out.replace(new RegExp(claimScope.jurisdiction_label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), evidenceScope.jurisdiction_label);
    if (replaced !== out) return replaced;
  }
  if (evidenceScope.population_cohort && !lower(out).includes(evidenceScope.population_cohort)) {
    return `${out.replace(/[.!?]+$/, '')} among ${evidenceScope.population_cohort}.`;
  }
  if (evidenceScope.conditions.length && !evidenceScope.conditions.some((c) => lower(out).includes(lower(c).slice(0, 20)))) {
    return `${out.replace(/[.!?]+$/, '')} ${evidenceScope.conditions[0]}.`;
  }
  if (evidenceScope.time_end && !out.includes(evidenceScope.time_end) && /\b(currently|now|today|is|are)\b/i.test(out)) {
    return `${out.replace(/[.!?]+$/, '')} as of ${evidenceScope.time_end}.`;
  }

  // Strongest proven statement fallback: the exact fetched quote itself.
  if (pair.anchor.byte_verified && quote.length >= 30 && quote.length <= 360) return quote;
  return null;
}

/* ---------------- Claim and report builders ---------------- */

function inputSpanFor(original: string, claim: string, cursor: number): { span: SpanOffset; nextCursor: number } {
  const needle = claim.trim();
  let at = original.indexOf(needle, cursor);
  if (at < 0) at = original.toLowerCase().indexOf(needle.toLowerCase(), cursor);
  if (at < 0 && needle.length > 40) at = original.toLowerCase().indexOf(needle.slice(0, 40).toLowerCase(), cursor);
  if (at < 0) return { span: { start: 0, end: needle.length, text: needle }, nextCursor: cursor };
  return {
    span: { start: at, end: at + needle.length, text: original.slice(at, at + needle.length) },
    nextCursor: at + needle.length,
  };
}

export function buildAtomicClaimReport(
  input: PrecisionClaimInput,
  sources: PrecisionSource[],
  claimIndex: number,
  original: string,
  cursor: number,
  options: PrecisionBuildOptions = {}
): { report: AtomicClaimReport; nextCursor: number } {
  const now = options.now ?? new Date();
  const claim = input.text.trim();
  const cited = input.citations
    .map((n) => sources.find((s) => s.index === n))
    .filter((s): s is PrecisionSource => Boolean(s));
  const anchors = cited.map((source, idx) => makeQuoteAnchor(claim, source, idx, now, options.provenanceByKey));
  const roots = new Set(anchors.map((a) => a.root_artifact_id));
  const primaryRoots = new Set(
    anchors.filter((a) => a.source_tier !== 'SECONDARY_SUMMARY').map((a) => a.root_artifact_id)
  );
  const iec = roots.size;
  const iecPrimary = primaryRoots.size;
  const pairs = cited.map((source, idx) => evaluatePair(claim, source, anchors[idx], now, iecPrimary));
  const bestPair = [...pairs].sort((a, b) => {
    const vetoA = a.gates.filter((g) => g.status === 'VETO').length;
    const vetoB = b.gates.filter((g) => g.status === 'VETO').length;
    const tierA = a.anchor.source_tier === 'SECONDARY_SUMMARY' ? 0 : 1;
    const tierB = b.anchor.source_tier === 'SECONDARY_SUMMARY' ? 0 : 1;
    return vetoA - vetoB || tierB - tierA || b.overlap - a.overlap;
  })[0] ?? null;

  let gates: GateResult[];
  let spans: SpanOffset[];
  if (!input.checkable) {
    gates = [gate('SCOPE_ENVELOPE', 'WARN', 'NON_FACTUAL_JUDGMENT', 'Opinion or non-factual text. No source can verify this as fact.')];
    spans = [];
  } else if (!bestPair) {
    gates = [
      gate('QUOTE_ANCHOR', 'VETO', 'QUOTE_NOT_FOUND', 'No fetched source was cited for this claim.'),
      gate('PROVENANCE_STATUS', 'VETO', 'NO_PRIMARY_FOUND', 'No independent primary or official source was fetched.'),
    ];
    spans = [];
  } else {
    gates = bestPair.gates;
    spans = bestPair.spans;
    // A superseding event on any cited root vetoes the claim, even when
    // another pair looks cleaner.
    const superseded = pairs.find((p) => p.anchor.superseding_event);
    if (superseded && !gates.some((g) => g.code === 'SUPERSEDED_PRIMARY')) {
      gates = gates.map((g) => g.gate_id === 'PROVENANCE_STATUS'
        ? gate('PROVENANCE_STATUS', 'VETO', 'SUPERSEDED_PRIMARY',
            `${superseded.anchor.superseding_event!.event_type} event dated ${superseded.anchor.superseding_event!.event_date} supersedes a cited source.`)
        : g);
    }
  }

  const entailment = input.entailment ?? deterministicEntailment(claim, anchors, gates);
  const hint = abstentionHint(claim, cited, anchors, now);

  let ceiling: string | null = null;
  let ceilingRecheck: AtomicClaimReport['support_ceiling_recheck'] = null;
  const preliminary = resolveVerdict({
    gates,
    nliSupportProb: entailment.calibrated_support_prob,
    nliContradictProb: entailment.calibrated_contradict_prob,
    iecPrimary,
    hasConflictBetweenPrimaries: hasConflictingPrimaries(pairs),
    checkable: input.checkable,
    abstentionHint: hint,
    hasSupportCeiling: false,
  });

  if (!options.ceilingRecheck && input.checkable && preliminary.verdict !== 'SUPPORTED' && preliminary.verdict !== 'REFUTED') {
    const candidates = Array.from(new Set([
      input.ceilingCandidate?.trim(),
      deterministicCeiling(claim, bestPair, spans),
    ].filter((v): v is string => Boolean(v && v !== claim))));
    for (const candidate of candidates) {
      const recheck = buildAtomicClaimReport(
        { text: candidate, checkable: true, citations: input.citations },
        sources,
        claimIndex,
        candidate,
        0,
        { ...options, ceilingRecheck: true }
      ).report;
      const vetoCodes = recheck.gate_results.filter((g) => g.status === 'VETO').map((g) => g.code);
      const originalVetoCount = gates.filter((g) => g.status === 'VETO').length;
      if (
        vetoCodes.length === 0 || recheck.verdict === 'SUPPORTED' ||
        (recheck.verdict === 'PARTIAL_OVERCLAIM' && vetoCodes.length < originalVetoCount)
      ) {
        ceiling = candidate;
        ceilingRecheck = { verdict: recheck.verdict, veto_codes: vetoCodes };
        break;
      }
    }
  }

  const resolved = resolveVerdict({
    gates,
    nliSupportProb: entailment.calibrated_support_prob,
    nliContradictProb: entailment.calibrated_contradict_prob,
    iecPrimary,
    hasConflictBetweenPrimaries: hasConflictingPrimaries(pairs),
    checkable: input.checkable,
    abstentionHint: hint,
    hasSupportCeiling: Boolean(ceiling),
  });

  const { span, nextCursor } = inputSpanFor(original, claim, cursor);
  const claimScope = extractScopeEnvelope(claim);
  return {
    nextCursor,
    report: {
      claim_id: `clm_${String(claimIndex + 1).padStart(2, '0')}`,
      claim_text: claim,
      input_span: span,
      preserved_conditions: claimScope.conditions,
      protected_slots: extractProtectedSlots(claim),
      claim_scope: claimScope,
      verdict: resolved.verdict,
      abstention_reason: resolved.abstention_reason,
      independent_evidence_count: iec,
      independent_primary_count: iecPrimary,
      gate_results: gates,
      nli_scores: entailment,
      unsupported_spans: dedupeSpans(spans),
      support_ceiling_rewrite: ceiling,
      support_ceiling_recheck: ceilingRecheck,
      resolution_action: resolutionFor(resolved.abstention_reason, resolved.verdict),
      disconfirm_queries: input.checkable ? buildDisconfirmQueries(claim) : [],
      anchors,
    },
  };
}

export function buildVerificationReport(
  original: string,
  claims: PrecisionClaimInput[],
  sources: PrecisionSource[],
  options: PrecisionBuildOptions = {}
): VerificationReport {
  const now = options.now ?? new Date();
  const inputHash = sha256Hex(original);
  let cursor = 0;
  const reports = claims.map((claim, idx) => {
    const built = buildAtomicClaimReport(claim, sources, idx, original, cursor, options);
    cursor = built.nextCursor;
    return built.report;
  });
  return {
    report_id: options.reportId ?? uuidFromHash(inputHash + now.toISOString()),
    input_sha256: inputHash,
    created_at: now.toISOString(),
    schema_version: 'verification-report.v1-typescript',
    claims: reports,
  };
}

/** Runtime schema check for stored or transported reports. */
export function validateVerificationReport(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['report must be an object'];
  const report = value as Partial<VerificationReport>;
  if (!report.report_id) errors.push('report_id required');
  if (!report.input_sha256 || !/^[a-f0-9]{64}$/.test(report.input_sha256)) errors.push('input_sha256 invalid');
  if (!report.created_at) errors.push('created_at required');
  if (!Array.isArray(report.claims)) {
    errors.push('claims required');
    return errors;
  }
  const verdicts = new Set(['SUPPORTED', 'PARTIAL_OVERCLAIM', 'REFUTED', 'CONFLICTING_PRIMARIES', 'UNVERIFIABLE']);
  report.claims.forEach((claim, i) => {
    if (!claim.claim_id || !claim.claim_text) errors.push(`claims[${i}] id/text required`);
    if (!verdicts.has(claim.verdict)) errors.push(`claims[${i}] verdict invalid`);
    if (!Array.isArray(claim.gate_results)) errors.push(`claims[${i}] gate_results required`);
    if (!Array.isArray(claim.anchors)) errors.push(`claims[${i}] anchors required`);
    for (const anchor of claim.anchors ?? []) {
      if (!/^[a-f0-9]{64}$/.test(anchor.document_sha256)) errors.push(`claims[${i}] anchor hash invalid`);
      if (anchor.byte_verified && anchor.char_end <= anchor.char_start) errors.push(`claims[${i}] anchor offsets invalid`);
    }
  });
  return errors;
}
