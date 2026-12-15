import { parseAuditAnswer } from '@/lib/audit';
import { checkClaim } from '@/lib/check';
import type { SourceItem, Turn } from '@/lib/types';

/*
  Aletheia's spoken register. Calm, competent, dry, brief.
  First person, Friday-like: acknowledge, narrate, deliver, offer one step.
  Never claims feelings or consciousness. She is an agent, not a person.
  Every line here is derived from real turn state, never invented results.
*/

export function greetingForHour(hour: number): string {
  if (hour < 5) return 'Still up. What needs checking?';
  if (hour < 12) return 'Good morning. What shall we verify?';
  if (hour < 17) return 'Good afternoon. What shall we verify?';
  if (hour < 22) return 'Good evening. What shall we verify?';
  return 'Late shift. What needs checking?';
}

export function homeLine(opts: {
  threadCount: number;
  memoryCount: number;
  keysSet: boolean;
}): string {
  if (opts.memoryCount > 0) {
    return `I am carrying ${opts.memoryCount} ${opts.memoryCount === 1 ? 'line' : 'lines'} from our last conversation. Ask me anything factual, or hand me text and I will check it claim by claim.`;
  }
  if (opts.threadCount > 0) {
    return 'Good to see you back. Ask me anything factual, or hand me text and I will check it claim by claim. Every claim gets a receipt.';
  }
  if (!opts.keysSet) {
    return 'I am Aletheia, your verification agent. Ask me anything factual, or hand me text to check. I prove every step from live sources, and I say so when I cannot.';
  }
  return 'I am Aletheia, your verification agent. Ask, or hand me a document. I check every claim against live sources before I answer.';
}

export interface VerdictCounts {
  verified: number;
  weak: number;
  notFound: number;
  total: number;
  premise: boolean;
}

export function verdictCounts(turn: Turn): VerdictCounts {
  if (turn.kind === 'paste' && turn.claims) {
    const checks = turn.claims
      .filter((c) => c.checkable)
      .map((c) => c.checkOverride ??
        checkClaim(
          c.text,
          c.citations
            .map((n) => turn.sources.find((s) => s.index === n))
            .filter(Boolean) as SourceItem[]
        )
      );
    return {
      verified: checks.filter((c) => c.status === 'verified').length,
      weak: checks.filter((c) => (c.status === 'weak' || c.status === 'scope-breach')).length,
      notFound: checks.filter(
        (c) => c.status === 'not-found' || c.status === 'contradicted'
      ).length,
      total: checks.length,
      premise: false,
    };
  }
  const audit = parseAuditAnswer(turn.answer, turn.sources, turn.checkOverrides ?? {});
  const steps = audit.steps;
  return {
    verified: steps.filter((s) => s.check.status === 'verified').length,
    weak: steps.filter((s) => (s.check.status === 'weak' || s.check.status === 'scope-breach')).length,
    notFound: steps.filter(
      (s) => s.check.status === 'not-found' || s.check.status === 'contradicted'
    ).length,
    total: steps.length,
    premise: Boolean(audit.premise),
  };
}

/**
 * Memory/follow-up guard, shared by UI and server contract: a turn may
 * only seed memory lines or follow-up questions when it completed with at
 * least one actually fetched source. Error and zero-source turns carry
 * nothing forward, however plausible the text looks.
 */
export function canCarryMemoryOrFollowups(
  turn: Pick<Turn, 'status' | 'sources' | 'sourcesUsed' | 'unsourcedWarning'>
): boolean {
  if (turn.status !== 'completed' || turn.unsourcedWarning) return false;
  return (turn.sourcesUsed ?? turn.sources.length) > 0;
}

function countPhrase(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

/** Her spoken-style line for a turn, from its real state. */
export function agentLineForTurn(turn: Turn, memoryCount = 0): string {
  const paste = turn.kind === 'paste';
  if (turn.status === 'error') {
    return 'That run broke. Nothing was proven, so I will not dress it up. Try again, or run me extractive with no key.';
  }
  if (turn.status === 'rewriting') {
    return paste
      ? 'Got it. Reading your document and splitting it into claims I can check.'
      : 'On it. Breaking that into claims I can actually prove.';
  }
  if (turn.status === 'searching') {
    const deep = turn.depth === 'deep' && turn.statusNote;
    if (deep) return 'Going deeper. Searching again for the claims I could not prove the first pass.';
    return paste
      ? 'Searching live sources for each claim. Receipts as I find them.'
      : 'Searching live sources now. I answer after the receipts land, not before.';
  }
  if (turn.status === 'reading' || turn.status === 'streaming') {
    return 'Sources in. Checking numbers, dates and names against the exact passages now.';
  }

  // Completed.
  const counts = verdictCounts(turn);
  const audit = paste ? null : parseAuditAnswer(turn.answer, turn.sources, turn.checkOverrides ?? {});
  const memoryNote =
    memoryCount > 0
      ? ` I am carrying ${countPhrase(memoryCount, 'memory line')} from this conversation; delete any of them below and I drop it.`
      : '';

  if (counts.premise) {
    const direct = audit?.direct ? ` ${audit.direct}` : '';
    return `Stop there. That question rests on a false premise, so I corrected it first.${direct} Proof is in the ledger below.${memoryNote}`;
  }
  if (paste) {
    if (counts.total === 0) {
      return `I read it. Nothing in there was a checkable factual claim, so I marked it honestly instead of inventing a verdict.${memoryNote}`;
    }
    if (counts.notFound > 0) {
      return `Done. ${countPhrase(counts.verified, 'claim')} verified, ${counts.weak} weak, ${counts.notFound} I cannot back from live sources. The strikes and brackets are on your text below. Want me to dig deeper on the unbacked ones?${memoryNote}`;
    }
    if (counts.weak > 0) {
      return `Done. ${countPhrase(counts.verified, 'claim')} verified, ${counts.weak} only weakly backed. I marked exactly where. Want a deep pass?${memoryNote}`;
    }
    return `Clean. All ${countPhrase(counts.verified, 'checkable claim')} verified against live sources. Receipts below.${memoryNote}`;
  }
  if (turn.sources.length === 0 || turn.unsourcedWarning) {
    return `I do not know, and I will not guess. Live sources did not settle that. What I searched is listed below, and a deep pass may do better.${memoryNote}`;
  }
  const direct = audit?.direct ? `${audit.direct} ` : '';
  if (counts.total > 0 && counts.notFound > 0) {
    return `${direct}${countPhrase(counts.verified, 'step')} verified, ${counts.weak} weak, ${counts.notFound} I cannot back. I left the gaps visible. Want me to dig deeper?${memoryNote}`;
  }
  if (counts.total > 0 && counts.weak > 0) {
    return `${direct}${countPhrase(counts.verified, 'step')} verified, ${counts.weak} weakly backed. Marked honestly below. A deep pass could firm it up.${memoryNote}`;
  }
  if (counts.total > 0) {
    return `${direct}All ${countPhrase(counts.verified, 'step')} verified. Every claim traces to a passage below.${memoryNote}`;
  }
  return `${direct}Answer below, with the sources I fetched attached.${memoryNote}`;
}

/** Short line for speech synthesis: her verdict, no ledger detail. */
export function spokenLineForTurn(turn: Turn): string {
  return agentLineForTurn(turn, 0).replace(/\s+/g, ' ').slice(0, 420);
}

export function depthConfirmation(depth: string): string {
  if (depth === 'deep') return 'Deep it is. More sources, and I search again for anything I cannot prove first pass.';
  if (depth === 'quick') return 'Quick mode. Fewer sources, concise answer, same honesty about gaps.';
  return 'Checked mode. Full audit, every step against a fetched passage.';
}

export function filterConfirmation(officialOnly: boolean, pastYear: boolean): string {
  if (officialOnly && pastYear) return 'Understood. Official sources only, past year only. If that leaves me nothing, I will say so, not quietly widen it.';
  if (officialOnly) return 'Official sources only. Government, university and primary records, or I mark it not found.';
  if (pastYear) return 'Past year only. Older sources do not count on the next run.';
  return 'Filters off. I will use the best live sources I can fetch.';
}
