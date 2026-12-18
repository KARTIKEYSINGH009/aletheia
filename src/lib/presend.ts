import type { AtomicClaimReport, PrecisionVerdict } from './precision';

export const SAMPLE_DRAFT = `Our market grew 40% last year and every customer now saves money. In a 2019 survey of 50 users in Delhi, 40% said the tool saved them time. Einstein won the Nobel Prize for relativity.`;

export function splitDraftClaims(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [clean];
  return parts.map((p) => p.trim()).filter((p) => p.length > 12).slice(0, 12);
}

const RISK: Record<PrecisionVerdict, number> = {
  REFUTED: 0,
  CONFLICTING_PRIMARIES: 1,
  UNVERIFIABLE: 2,
  PARTIAL_OVERCLAIM: 3,
  SUPPORTED: 4,
};

export function riskOrderedClaims(claims: AtomicClaimReport[]): AtomicClaimReport[] {
  return [...claims].sort((a, b) => RISK[a.verdict] - RISK[b.verdict]);
}

export function saferLine(claim: AtomicClaimReport): string {
  if (claim.support_ceiling_rewrite) return claim.support_ceiling_rewrite;
  if (claim.verdict === 'SUPPORTED') return claim.claim_text;
  return 'Remove this line, or verify it against a primary source before sending.';
}

export function buildCleanedDraft(draft: string, claims: AtomicClaimReport[]): string {
  let out = draft;
  for (const claim of claims) {
    if (claim.verdict === 'SUPPORTED') continue;
    const target = out.includes(claim.claim_text)
      ? claim.claim_text
      : claim.input_span?.text && out.includes(claim.input_span.text)
        ? claim.input_span.text
        : null;
    if (!target) continue;
    // No defensible rewrite means the line comes out of the cleaned draft.
    // The "remove this line" instruction belongs on the card, not in copy
    // the user is about to send under their own name.
    const safe = claim.support_ceiling_rewrite;
    if (!safe) {
      out = out.replace(target, '');
      continue;
    }
    // If the safer line already stands elsewhere in the draft (or an
    // earlier claim already inserted it), drop the broken line instead
    // of repeating the same sentence twice.
    const elsewhere = out.replace(target, '');
    out = elsewhere.includes(safe) ? elsewhere : out.replace(target, safe);
  }
  return out.replace(/\s+/g, ' ').replace(/\s+([.!?])/g, '$1').trim();
}

export function verdictCounts(claims: AtomicClaimReport[]) {
  return {
    refuted: claims.filter((c) => c.verdict === 'REFUTED' || c.verdict === 'CONFLICTING_PRIMARIES').length,
    unverifiable: claims.filter((c) => c.verdict === 'UNVERIFIABLE').length,
    partial: claims.filter((c) => c.verdict === 'PARTIAL_OVERCLAIM').length,
    supported: claims.filter((c) => c.verdict === 'SUPPORTED').length,
  };
}
