const STOP = new Set('the and for with from that this than then they their there these those have has had was were are been into over under about because which while when where what also more most only other each both does will would could should'.split(' '));

function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
}

/** Pick the fetched sentence that overlaps the claim most. Never invents text. */
export function bestQuote(passage: string, claim: string): string {
  const clean = passage.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()).filter((s) => s.length >= 24) ?? [clean];
  const claimWords = new Set(words(claim));
  let best = sentences[0];
  let bestScore = -1;
  for (const sentence of sentences) {
    const score = words(sentence).filter((w) => claimWords.has(w)).length;
    if (score > bestScore) { best = sentence; bestScore = score; }
  }
  return best.replace(/^\.\.\.\s*/, '').replace(/\s*\.\.\.$/, '').slice(0, 280).trim();
}

/**
 * Browser text-fragment link to the exact fetched quote.
 * Falls back to the plain URL when there is no usable quote.
 */
export function exactQuoteUrl(url: string, passage: string, claim: string): string {
  const quote = bestQuote(passage, claim);
  if (!quote || quote.length < 24) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
    parsed.hash = `:~:text=${encodeURIComponent(quote)}`;
    return parsed.toString();
  } catch {
    return url;
  }
}
