import type { SourceItem } from './types';

/**
 * Deterministic claim checking. Status comes from code comparing the claim
 * against the cited fetched passage, never from an LLM grading itself.
 *
 * Verified   cited, and numbers/dates/entities/key terms line up.
 * Weak       cited, but code cannot confirm the passage supports the claim.
 * Contradicted  a number, year, or unit in the claim is not in the passage,
 *               or the passage says the opposite on a matched claim.
 * Not found  no citation, or the citation was invented.
 */

export type ClaimStatus =
  | 'verified'
  | 'weak'
  | 'contradicted'
  | 'not-found'
  | 'not-checkable';

export interface ClaimCheck {
  status: ClaimStatus;
  label: string;
  /** One plain line saying which check decided it. */
  reason: string;
  /** Key-term overlap 0..1, used to rank sources for a claim. */
  overlap: number;
}

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  verified: 'Verified',
  weak: 'Source cited, check weak',
  contradicted: 'Check failed',
  'not-found': 'Not found in fetched sources',
  'not-checkable': 'Not checkable',
};

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'than', 'then', 'them',
  'they', 'their', 'there', 'these', 'those', 'have', 'has', 'had', 'was',
  'were', 'are', 'is', 'be', 'been', 'being', 'into', 'over', 'under', 'about',
  'because', 'which', 'while', 'when', 'where', 'what', 'also', 'more', 'most',
  'such', 'only', 'other', 'each', 'both', 'does', 'did', 'done', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'not', 'but', 'all',
  'any', 'per', 'via', 'its', 'it', 'as', 'at', 'by', 'in', 'of', 'on', 'to',
  'a', 'an', 'or', 'if', 'so', 'no', 'yes',
]);

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/−/g, '-')
    .replace(/\s+/g, ' ');
}

function keyTerms(text: string): string[] {
  const words = normalize(text)
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[-']+|[-']+$/g, ''))
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  return Array.from(new Set(words));
}

function stem(word: string): string {
  return word.replace(/(ing|edly|edly|ed|es|s)$/, '');
}

function termInPassage(term: string, passageWords: Set<string>, passage: string): boolean {
  if (passageWords.has(term) || passage.includes(term)) return true;
  const s = stem(term);
  if (s.length >= 4) {
    for (const w of passageWords) {
      if (stem(w) === s) return true;
    }
  }
  return false;
}

interface NumberHit {
  value: number;
  raw: string;
  unit: string | null;
  isYear: boolean;
}

const UNITS =
  'kelvin|k|celsius|°c|fahrenheit|°f|km/h|mph|km|miles?|metres?|meters?|cm|mm|kg|grams?|g|mg|litres?|liters?|ml|seconds?|minutes?|hours?|days?|years?|%|percent|dollars?|usd|rupees?|inr|watts?|kw|mw|volts?|amps?|hz|ghz|mhz|gb|mb|tb|people|students?|seats?';

function extractNumbers(text: string): NumberHit[] {
  const hits: NumberHit[] = [];
  const re = new RegExp(
    `(-?\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|-?\\d+(?:\\.\\d+)?)\\s*(${UNITS})?\\b`,
    'gi'
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[1].replace(/,/g, '');
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value)) continue;
    const unit = m[2] ? m[2].toLowerCase().replace(/s$/, '') : null;
    const isYear =
      unit === null && Number.isInteger(value) && value >= 1000 && value <= 2099 && raw.length === 4;
    hits.push({ value, raw: m[0].trim(), unit, isYear });
  }
  return hits;
}

function numbersMatch(a: number, b: number): boolean {
  if (a === b) return true;
  // Whole numbers (years, counts) must match exactly. Only decimals get a
  // rounding tolerance, so 77.4 can back a claim of 77.36.
  if (Number.isInteger(a) && Number.isInteger(b)) return false;
  const tolerance = Math.max(0.05, Math.abs(a) * 0.005);
  return Math.abs(a - b) <= tolerance;
}

/** Capitalised names and acronyms, skipping the first word of the claim. */
function extractEntities(text: string): string[] {
  const entities = new Set<string>();
  const words = text.replace(/[*_`#]/g, '').split(/\s+/);
  words.forEach((word, i) => {
    const clean = word.replace(/^[^A-Za-z]+|[^A-Za-z.'-]+$/g, '');
    if (!clean) return;
    if (/^[A-Z]{2,}$/.test(clean)) entities.add(clean.toLowerCase());
    else if (i > 0 && /^[A-Z][a-z]{2,}$/.test(clean)) entities.add(clean.toLowerCase());
  });
  return Array.from(entities).filter((e) => !STOPWORDS.has(e));
}

const NEGATION = /\b(not|no|never|none|neither|nor|cannot|can't|couldn't|doesn't|didn't|don't|isn't|aren't|wasn't|weren't|won't|without)\b/i;

function passageOf(sources: SourceItem[]): string {
  return normalize(
    sources
      .map((s) => `${s.title}. ${s.snippet} ${s.excerpt ?? ''}`)
      .join(' ')
  );
}

export function checkClaim(claim: string, citedSources: SourceItem[]): ClaimCheck {
  const cleanClaim = claim.replace(/\*\*/g, '').trim();
  if (citedSources.length === 0) {
    return {
      status: 'not-found',
      label: CLAIM_STATUS_LABELS['not-found'],
      reason: 'No fetched source is cited for this claim.',
      overlap: 0,
    };
  }

  const passage = passageOf(citedSources);
  const passageWords = new Set(
    passage.replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter(Boolean)
  );
  const terms = keyTerms(cleanClaim);
  const matchedTerms = terms.filter((t) => termInPassage(t, passageWords, passage));
  const overlap = terms.length > 0 ? matchedTerms.length / terms.length : 0;

  const claimNumbers = extractNumbers(cleanClaim);
  const passageNumbers = extractNumbers(passage);

  // Numbers and years: the hardest signal. Missing means the passage does
  // not back the figure the claim states.
  for (const hit of claimNumbers) {
    const sameValue = passageNumbers.filter((p) => numbersMatch(p.value, hit.value));
    if (sameValue.length === 0) {
      return {
        status: 'contradicted',
        label: CLAIM_STATUS_LABELS.contradicted,
        reason: hit.isYear
          ? `The year ${hit.raw} is not in the cited passage.`
          : `The number ${hit.raw} is not in the cited passage.`,
        overlap,
      };
    }
    if (
      hit.unit &&
      sameValue.every((p) => p.unit && p.unit !== hit.unit)
    ) {
      return {
        status: 'contradicted',
        label: CLAIM_STATUS_LABELS.contradicted,
        reason: `The passage gives ${hit.value} in a different unit, not ${hit.raw}.`,
        overlap,
      };
    }
  }

  const entities = extractEntities(cleanClaim);
  const matchedEntities = entities.filter((e) => passage.includes(e));

  // Irrelevant citation: nothing in the claim shows up in the passage.
  if (overlap < 0.15 && matchedEntities.length === 0 && claimNumbers.length === 0) {
    return {
      status: 'weak',
      label: CLAIM_STATUS_LABELS.weak,
      reason: 'The cited passage does not mention the key terms of this claim.',
      overlap,
    };
  }

  // Negation mismatch on a well-matched claim: passage asserts the positive
  // form of what the claim denies, or the reverse. Code cannot settle this,
  // so it stays weak rather than verified.
  const claimNegated = NEGATION.test(cleanClaim);
  const passageNegated = NEGATION.test(passage);
  if (claimNegated !== passageNegated && overlap >= 0.4 && claimNumbers.length === 0) {
    return {
      status: 'weak',
      label: CLAIM_STATUS_LABELS.weak,
      reason: claimNegated
        ? 'The claim denies this, but the cited passage does not contain the denial.'
        : 'The cited passage contains a denial the claim does not mention.',
      overlap,
    };
  }

  const numbersOk = claimNumbers.length > 0;
  const entitiesOk = entities.length > 0 && matchedEntities.length === entities.length;
  const strongTerms = overlap >= 0.5;
  const decentTerms = overlap >= 0.35;

  if ((numbersOk && decentTerms) || (entitiesOk && decentTerms) || strongTerms) {
    const bits: string[] = [];
    if (numbersOk) bits.push('numbers match the passage');
    if (entitiesOk) bits.push('names match the passage');
    if (!numbersOk && !entitiesOk) bits.push('key terms match the passage');
    return {
      status: 'verified',
      label: CLAIM_STATUS_LABELS.verified,
      reason: `Code check: ${bits.join(', ')}.`,
      overlap,
    };
  }

  if (entities.length > 0 && matchedEntities.length === 0) {
    return {
      status: 'weak',
      label: CLAIM_STATUS_LABELS.weak,
      reason: `The cited passage does not mention ${entities.slice(0, 2).join(' or ')}.`,
      overlap,
    };
  }

  return {
    status: 'weak',
    label: CLAIM_STATUS_LABELS.weak,
    reason: 'Only some key terms of this claim appear in the cited passage.',
    overlap,
  };
}

/** Rank how well a source backs a claim, for Paste and Check assignment. */
export function claimSourceScore(claim: string, source: SourceItem): number {
  const check = checkClaim(claim, [source]);
  const statusRank: Record<ClaimStatus, number> = {
    verified: 4,
    weak: 2,
    contradicted: 1,
    'not-found': 0,
    'not-checkable': 0,
  };
  return statusRank[check.status] + check.overlap;
}
