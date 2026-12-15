/*
  Near-duplicate sentence removal for the answer view.

  A premise correction and the direct answer often state the same fact
  twice in slightly different words ("Einstein did not win ... for
  relativity. He was awarded the 1921 prize for the photoelectric
  effect." / "Einstein received the 1921 prize ... for the
  photoelectric effect, not for relativity."). Showing both reads as
  clutter, so direct-answer sentences that merely restate the premise
  correction are dropped. Sentences carrying new facts stay.

  The check is text similarity only: content-token containment, with
  guards so a sentence that flips a negation or introduces a number
  the premise never mentioned is never treated as a restatement.
*/

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at',
  'for', 'with', 'from', 'by', 'as', 'is', 'are', 'was', 'were', 'be',
  'been', 'being', 'it', 'its', 'this', 'that', 'these', 'those',
  'he', 'she', 'they', 'them', 'his', 'her', 'their', 'there', 'here',
  'than', 'then', 'so', 'such', 'into', 'over', 'under', 'about',
  'because', 'which', 'while', 'when', 'where', 'what', 'also',
  'more', 'most', 'only', 'other', 'each', 'both', 'does', 'did',
  'do', 'will', 'would', 'could', 'should', 'have', 'has', 'had',
  'having', 'received', 'receive', 'awarded', 'given', 'got', 'gets',
]);

const NEGATIONS = new Set([
  'not', 'no', 'never', 'none', 'neither', 'nor', 'without', 'cannot',
]);

/** Content tokens: lowercase words/numbers, stopwords and markup gone. */
export function contentTokens(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, ' ')
    .replace(/[*_`#>]/g, ' ')
    .replace(/[^a-z0-9.\s'-]/g, ' ');
  const tokens = new Set<string>();
  for (const raw of cleaned.split(/\s+/)) {
    const word = raw.replace(/^[-'.]+|[-'.]+$/g, '');
    if (!word) continue;
    // Light stemming so awarded/award, received/receive line up.
    const stem = word.length > 5 && word.endsWith('ed')
      ? word.slice(0, -2)
      : word.length > 4 && word.endsWith('s') && !word.endsWith('ss')
        ? word.slice(0, -1)
        : word;
    if (!STOPWORDS.has(word) && !STOPWORDS.has(stem)) tokens.add(stem);
  }
  return tokens;
}

function numbersIn(text: string): Set<string> {
  return new Set(text.match(/\d+(?:[.,]\d+)?/g) ?? []);
}

function hasNegation(tokens: Set<string>): boolean {
  for (const token of tokens) if (NEGATIONS.has(token)) return true;
  return false;
}

/**
 * True when `sentence` restates `reference`: most of the smaller
 * token set is shared, negations agree, and the sentence brings no
 * number the reference does not already carry.
 */
export function isRestatement(sentence: string, reference: string): boolean {
  const a = contentTokens(sentence);
  const b = contentTokens(reference);
  if (a.size < 4 || b.size < 4) return false;
  // A much longer sentence is adding material, not restating.
  if (a.size > b.size * 1.35) return false;
  if (hasNegation(a) !== hasNegation(b)) return false;
  const referenceNumbers = numbersIn(reference);
  for (const n of numbersIn(sentence)) {
    if (!referenceNumbers.has(n)) return false;
  }
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  const containment = shared / Math.min(a.size, b.size);
  return containment >= 0.8;
}

/** Split into sentences, keeping terminal punctuation. */
export function splitSentences(text: string): string[] {
  const parts = text
    .replace(/\s+/g, ' ')
    .trim()
    .match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g);
  return (parts ?? []).map((p) => p.trim()).filter(Boolean);
}

/**
 * The direct answer with premise-restating sentences removed.
 * Returns null when nothing new remains (show the premise box only),
 * and the untouched direct text when there is no premise to compare.
 */
export function dedupeDirectAgainstPremise(
  premise: string | null,
  direct: string | null
): string | null {
  if (!direct) return null;
  if (!premise) return direct;
  const premiseSentences = splitSentences(premise);
  const normalize = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const premiseNormalized = new Set(premiseSentences.map(normalize));
  const kept = splitSentences(direct).filter(
    (sentence) =>
      !premiseNormalized.has(normalize(sentence)) &&
      !isRestatement(sentence, premise) &&
      !premiseSentences.some((p) => isRestatement(sentence, p))
  );
  return kept.length > 0 ? kept.join(' ') : null;
}
