'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Minus,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { parseAuditAnswer, usedSourceIndices, type AuditStep } from '@/lib/audit';
import { checkClaim, type ClaimCheck, type ClaimStatus } from '@/lib/check';
import { getDomainLabel, isSafeHttpUrl } from '@/lib/citations';
import { bestQuote, exactQuoteUrl } from '@/lib/quoteLink';
import { classifySource } from '@/lib/sourceKind';
import { dedupeDirectAgainstPremise } from '@/lib/dedupeText';
import { MarkdownRenderer } from '@/lib/markdown';
import type { FeedbackVote, SourceItem, Turn } from '@/lib/types';
import { PRECISION_VERDICT_LABELS, type AtomicClaimReport, type PrecisionVerdict } from '@/lib/precision';

interface AnswerViewProps {
  turn: Turn;
  onFeedback: (vote: FeedbackVote) => void;
  onRunExtractive?: (query: string) => void;
  onRetryWithoutFilters?: (query: string) => void;
  isLastTurn?: boolean;
}

/*
  Output v28. One reading path, top to bottom:
  premise correction, answer, verdict summary, checked steps,
  sources, one quiet metadata line. Evidence is collapsed until asked
  for. Nothing repeats: a status is shown once, counts once, the
  model/search detail once in the footer.
*/

const STATUS_LABEL: Record<ClaimStatus, string> = {
  verified: 'Verified',
  weak: 'Weak',
  'scope-breach': 'Scope breach',
  contradicted: 'Check failed',
  'not-found': 'Not found',
  'not-checkable': 'Opinion',
};

function statusColour(status: ClaimStatus): string {
  if (status === 'verified') return 'var(--verified)';
  if (status === 'contradicted' || status === 'not-found') return 'var(--danger)';
  if (status === 'not-checkable') return 'var(--text-muted)';
  return 'var(--warning)';
}

function StatusPill({ status }: { status: ClaimStatus }) {
  const ink = statusColour(status);
  const Icon =
    status === 'verified'
      ? Check
      : status === 'contradicted' || status === 'not-found'
        ? X
        : status === 'not-checkable'
          ? Minus
          : AlertTriangle;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap"
      style={{
        color: ink,
        backgroundColor: `color-mix(in srgb, ${ink} 12%, transparent)`,
      }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'than', 'then',
  'they', 'their', 'there', 'these', 'those', 'have', 'were', 'are',
  'been', 'into', 'over', 'under', 'about', 'because', 'which', 'while',
  'when', 'where', 'what', 'also', 'more', 'most', 'such', 'only',
  'other', 'each', 'both', 'does', 'will', 'would', 'could', 'should',
]);

function highlightTerms(claim: string): string[] {
  const words = claim
    .toLowerCase()
    .replace(/[^a-z0-9.\s'-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[-'.]+|[-'.]+$/g, ''))
    .filter(
      (w) =>
        (/^\d/.test(w) && w.length >= 2) ||
        (w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
    );
  return Array.from(new Set(words)).sort((a, b) => b.length - a.length);
}

function HighlightedText({ text, claim }: { text: string; claim: string }) {
  const terms = useMemo(() => highlightTerms(claim), [claim]);
  const parts = useMemo(() => {
    if (terms.length === 0) return [text];
    const pattern = new RegExp(
      `(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
      'gi'
    );
    return text.split(pattern);
  }, [text, terms]);
  const termSet = useMemo(() => new Set(terms), [terms]);
  return (
    <>
      {parts.map((part, idx) =>
        termSet.has(part.toLowerCase()) ? (
          <mark key={idx}>{part}</mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

function matchedWindow(passage: string, claim: string): string {
  const limit = 420;
  if (passage.length <= limit) return passage;
  const lower = passage.toLowerCase();
  let first = -1;
  for (const term of highlightTerms(claim)) {
    const at = lower.indexOf(term);
    if (at >= 0 && (first < 0 || at < first)) first = at;
  }
  const start = first > 100 ? Math.max(0, first - 100) : 0;
  const slice = passage.slice(start, start + limit);
  return `${start > 0 ? '... ' : ''}${slice.trim()}${start + limit < passage.length ? ' ...' : ''}`;
}

/** Evidence for one claim. Rendered only when the row is expanded. */
function Evidence({
  claimText,
  check,
  citations,
  sources,
  searchedQueries,
}: {
  claimText: string;
  check: ClaimCheck;
  citations: number[];
  sources: SourceItem[];
  searchedQueries: string[];
}) {
  const [copiedQuote, setCopiedQuote] = useState<number | null>(null);
  const [showFull, setShowFull] = useState(false);
  const cited = citations
    .map((n) => sources.find((s) => s.index === n))
    .filter((s): s is SourceItem => Boolean(s));

  return (
    <div className="answer-evidence mt-3 border-l-2 border-[var(--border-strong)] pl-4">
      <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">{check.reason}</p>
      {cited.length === 0 ? (
        <div className="mt-2">
          <p className="text-[14px] leading-relaxed text-[var(--text-soft)]">
            No fetched source backs this claim, so it stays unproven.
          </p>
          {searchedQueries.length > 0 && (
            <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              Searched: {searchedQueries.slice(0, 3).join(' · ')}
            </p>
          )}
        </div>
      ) : (
        cited.map((source, idx) => {
          const passage = (source.excerpt || source.snippet || '').trim();
          const windowed = passage ? matchedWindow(passage, claimText) : '';
          const isWindowed = windowed !== passage;
          return (
            <div key={source.index} className={idx > 0 ? 'mt-4 border-t border-[var(--border)] pt-4' : 'mt-3'}>
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
                <span className="font-semibold text-[var(--text)]">
                  [{source.index}] {getDomainLabel(source.domain)}
                </span>
                <span className="text-[var(--text-muted)]">
                  {source.kind ?? classifySource(source.domain, source.url)}
                  {source.provider ? ` · via ${source.provider}` : ''}
                </span>
              </p>
              <p className="mt-0.5 truncate text-[13px] text-[var(--text-muted)]" title={source.title}>
                {source.title}
              </p>
              {passage ? (
                <blockquote className="mt-2 border-l-2 border-[var(--accent-border)] pl-3 text-[14px] leading-[1.7] text-[var(--text-soft)]">
                  <HighlightedText text={showFull ? passage : windowed} claim={claimText} />
                </blockquote>
              ) : (
                <p className="mt-2 text-[13.5px] text-[var(--text-muted)]">
                  No passage text was fetched for this source.
                </p>
              )}
              <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
                {isWindowed && (
                  <button
                    type="button"
                    onClick={() => setShowFull((v) => !v)}
                    className="text-[13px] font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
                  >
                    {showFull ? 'Show less' : 'Show full passage'}
                  </button>
                )}
                {isSafeHttpUrl(source.url) && (
                  <a
                    href={exactQuoteUrl(source.url, passage, claimText)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
                  >
                    Open exact quote
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                {passage && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(bestQuote(passage, claimText));
                        setCopiedQuote(source.index);
                      } catch {
                        /* clipboard unavailable */
                      }
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {copiedQuote === source.index ? 'Quote copied' : 'Copy quote'}
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

interface ClaimRowData {
  key: string;
  indexLabel: string;
  claimText: string;
  claimNode?: React.ReactNode;
  check: ClaimCheck;
  citations: number[];
}

/** One checked step: number, claim, status on the right, evidence on tap. */
function ClaimRow({
  row,
  sources,
  searchedQueries,
  highlighted = false,
  defaultOpen = false,
}: {
  row: ClaimRowData;
  sources: SourceItem[];
  searchedQueries: string[];
  highlighted?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (highlighted) setOpen(true);
  }, [highlighted]);
  const evidenceId = `${row.key}-evidence`;
  return (
    <li
      id={row.key}
      data-ledger-row="true"
      className={`scroll-mt-28 px-1 py-4 ${
        highlighted ? 'rounded-xl bg-[var(--accent-subtle)] px-3' : ''
      }`}
    >
      <div className="flex items-start gap-3 sm:gap-4">
        <span
          aria-hidden="true"
          className="mt-0.5 w-6 shrink-0 text-[13px] font-medium text-[var(--text-faint)] tabular-nums"
        >
          {row.indexLabel.replace(/^0/, '')}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 max-w-[68ch] flex-1 text-[15.5px] leading-[1.65] text-[var(--text)] [&_p]:my-0 [&_p]:text-[15.5px]">
              {row.claimNode ?? <p>{row.claimText}</p>}
            </div>
            <StatusPill status={row.check.status} />
          </div>
          {row.check.status !== 'verified' && (
            <p className="mt-1.5 max-w-[68ch] text-[13px] leading-relaxed text-[var(--text-muted)]">
              {row.check.reason}
            </p>
          )}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={evidenceId}
            onClick={() => setOpen((v) => !v)}
            className="mt-2 inline-flex min-h-[36px] items-center gap-1 text-[13px] font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
          >
            {open ? 'Hide evidence' : 'Evidence'}
            <ChevronDown
              className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {open && (
            <div id={evidenceId}>
              <Evidence
                claimText={row.claimText}
                check={row.check}
                citations={row.citations}
                sources={sources}
                searchedQueries={searchedQueries}
              />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function renderDirectText(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={idx} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part.replace(/\*\*/g, '')}</React.Fragment>
    )
  );
}

interface VerdictCounts {
  verified: number;
  weak: number;
  scopeBreach: number;
  notFound: number;
  failed: number;
  total: number;
}

function countVerdicts(checks: ClaimCheck[]): VerdictCounts {
  return {
    verified: checks.filter((c) => c.status === 'verified').length,
    weak: checks.filter((c) => c.status === 'weak').length,
    scopeBreach: checks.filter((c) => c.status === 'scope-breach').length,
    notFound: checks.filter((c) => c.status === 'not-found').length,
    failed: checks.filter((c) => c.status === 'contradicted').length,
    total: checks.length,
  };
}

/** The one verdict summary. Simple chips, zero counts left out. */
function VerdictChips({ counts }: { counts: VerdictCounts }) {
  if (counts.total === 0) return null;
  const parts = [
    { n: counts.verified, label: 'verified', status: 'verified' },
    { n: counts.weak, label: 'weak', status: 'weak' },
    { n: counts.scopeBreach, label: 'scope breach', status: 'scope-breach' },
    { n: counts.failed, label: 'check failed', status: 'contradicted' },
    { n: counts.notFound, label: 'not found', status: 'not-found' },
  ] as Array<{ n: number; label: string; status: ClaimStatus }>;
  const shown = parts.filter((c) => c.n > 0);
  return (
    <p className="text-[13.5px] text-[var(--text-muted)]" aria-label="Verdict summary">
      {shown.map((part, i) => (
        <span key={part.label}>
          {i > 0 && <span aria-hidden="true"> · </span>}
          <span className="font-semibold" style={{ color: statusColour(part.status) }}>
            {part.n} {part.label}
          </span>
        </span>
      ))}
      <span> of {counts.total} {counts.total === 1 ? 'claim' : 'claims'} checked</span>
    </p>
  );
}

function SectionHeading({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 className="text-[13.5px] font-semibold text-[var(--text-muted)]">
        {title}
      </h2>
      {action}
    </div>
  );
}

/* ---------- Paste and Check: the Diff document ---------- */

interface NumberToken {
  raw: string;
  value: number;
  unit: string | null;
  isYear: boolean;
  start: number;
}

const NUMBER_RE =
  /(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*(kelvin|celsius|fahrenheit|km\/h|mph|km|miles?|metres?|meters?|cm|mm|kg|grams?|mg|litres?|liters?|ml|seconds?|minutes?|hours?|days?|years?|%|percent|dollars?|usd|rupees?|inr|watts?|kw|mw|volts?|amps?|hz|ghz|mhz|gb|mb|tb|k|g)?\b/gi;

function numberTokens(text: string): NumberToken[] {
  const out: NumberToken[] = [];
  NUMBER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUMBER_RE.exec(text)) !== null) {
    const value = Number.parseFloat(m[1].replace(/,/g, ''));
    if (!Number.isFinite(value)) continue;
    const unit = m[2] ? m[2].toLowerCase().replace(/s$/, '') : null;
    out.push({
      raw: m[0].trim(),
      value,
      unit,
      isYear:
        unit === null &&
        Number.isInteger(value) &&
        value >= 1000 &&
        value <= 2099 &&
        m[1].length === 4,
      start: m.index,
    });
  }
  return out;
}

/**
 * A correction is inserted only when the fetched passage supports exactly
 * one candidate. Anything ambiguous gets the strike and the evidence,
 * never an invented correction.
 */
function derivableCorrection(
  claimText: string,
  cited: SourceItem[]
): { wrong: NumberToken; correction: string } | null {
  const passage = cited
    .map((s) => `${s.title}. ${s.snippet} ${s.excerpt ?? ''}`)
    .join(' ');
  const passageTokens = numberTokens(passage);
  for (const token of numberTokens(claimText)) {
    const present = passageTokens.some(
      (p) =>
        p.value === token.value ||
        (!Number.isInteger(p.value) &&
          Math.abs(p.value - token.value) <= Math.max(0.05, Math.abs(token.value) * 0.005))
    );
    if (present) continue;
    const candidates = passageTokens.filter((p) =>
      token.isYear ? p.isYear : p.unit !== null && token.unit !== null && p.unit === token.unit
    );
    const distinct = Array.from(new Set(candidates.map((c) => c.raw)));
    if (distinct.length === 1) return { wrong: token, correction: distinct[0] };
    return null;
  }
  return null;
}

interface PasteRow extends ClaimRowData {
  checkable: boolean;
  precision?: AtomicClaimReport;
}


function precisionColour(verdict: PrecisionVerdict): string {
  if (verdict === 'SUPPORTED') return 'var(--verified)';
  if (verdict === 'PARTIAL_OVERCLAIM' || verdict === 'CONFLICTING_PRIMARIES') return 'var(--warning)';
  if (verdict === 'REFUTED') return 'var(--danger)';
  return 'var(--text-muted)';
}

function PrecisionPill({ report }: { report: AtomicClaimReport }) {
  const ink = precisionColour(report.verdict);
  const Icon = report.verdict === 'SUPPORTED' ? Check : report.verdict === 'REFUTED' ? X : report.verdict === 'UNVERIFIABLE' ? Minus : AlertTriangle;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 justify-self-start rounded-full px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap sm:justify-self-end"
      style={{ color: ink, backgroundColor: `color-mix(in srgb, ${ink} 12%, transparent)` }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {PRECISION_VERDICT_LABELS[report.verdict]}
    </span>
  );
}

const RED_ISSUES = new Set([
  'QUANTIFIER_INFLATION',
  'UNIT_SEMANTIC_MISMATCH',
  'NUMERIC_MISMATCH',
  'NEGATION_FLIP',
]);

/**
 * Claim-span diff. Red strike means the exact words exceed evidence.
 * Amber underline means scope, qualifier, date, or strength slipped.
 * Green underline means the whole claim is supported.
 */
function PrecisionDiffText({ text, report }: { text: string; report?: AtomicClaimReport }) {
  if (!report) return <>{text}</>;
  if (report.verdict === 'SUPPORTED' && report.unsupported_spans.length === 0) {
    return (
      <span
        style={{
          backgroundColor: 'color-mix(in srgb, var(--verified) 14%, transparent)',
          boxShadow: 'inset 0 -2px 0 var(--verified)',
          padding: '0 2px',
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone',
        }}
      >
        {text}
      </span>
    );
  }
  const spans = report.unsupported_spans
    .map((span) => {
      const direct = text.slice(span.start, span.end);
      if (direct.toLowerCase() === span.text.toLowerCase()) return span;
      const at = text.toLowerCase().indexOf(span.text.toLowerCase());
      return at >= 0 ? { ...span, start: at, end: at + span.text.length } : null;
    })
    .filter((span): span is NonNullable<typeof span> => Boolean(span))
    .sort((a, b) => a.start - b.start);
  if (!spans.length) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  spans.forEach((span, idx) => {
    if (span.start < cursor) return;
    if (span.start > cursor) parts.push(<React.Fragment key={`plain-${idx}`}>{text.slice(cursor, span.start)}</React.Fragment>);
    const red = span.issue_code ? RED_ISSUES.has(span.issue_code) : false;
    const ink = red ? 'var(--danger)' : 'var(--warning)';
    parts.push(
      red ? (
        <s
          key={`span-${idx}`}
          title={span.issue_code?.replace(/_/g, ' ')}
          className="decoration-2"
          style={{
            color: ink,
            textDecorationColor: ink,
            backgroundColor: `color-mix(in srgb, ${ink} 12%, transparent)`,
            padding: '0 1px',
          }}
        >
          {text.slice(span.start, span.end)}
        </s>
      ) : (
        <mark
          key={`span-${idx}`}
          title={span.issue_code?.replace(/_/g, ' ')}
          style={{
            color: 'inherit',
            backgroundColor: `color-mix(in srgb, ${ink} 22%, transparent)`,
            boxShadow: `inset 0 -2px 0 ${ink}`,
            padding: '0 1px',
          }}
        >
          {text.slice(span.start, span.end)}
        </mark>
      )
    );
    cursor = span.end;
  });
  if (cursor < text.length) parts.push(<React.Fragment key="tail">{text.slice(cursor)}</React.Fragment>);
  return <>{parts}</>;
}

function PrecisionReceipt({
  report,
  swapped,
  onSwap,
}: {
  report: AtomicClaimReport;
  swapped: boolean;
  onSwap: () => void;
}) {
  const [quoteOpen, setQuoteOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const veto = report.gate_results.find((g) => g.status === 'VETO');
  const entailmentLabel = report.nli_scores.method === 'free-model-estimate-shrink-0.8-unvalidated'
    ? 'Free-model entailment estimate, not DeBERTa'
    : report.nli_scores.method === 'deterministic-exact-quote'
      ? 'Deterministic exact-quote entailment'
      : 'Deterministic lexical proxy, capped below Supported';
  return (
    <div className="mt-4 space-y-4 border-t border-[var(--border)] pt-4">
      <p className="max-w-[72ch] text-[13.5px] leading-relaxed text-[var(--text-muted)]">
        {veto?.detail ?? report.resolution_action ?? 'Deterministic gates passed. The model score did not decide alone.'}
      </p>
      <dl className="grid grid-cols-2 gap-2.5 md:grid-cols-4" aria-label="Precision metrics">
        {[
          ['Primary roots', String(report.independent_primary_count)],
          ['Independent roots', String(report.independent_evidence_count)],
          ['Support estimate', `${report.nli_scores.calibrated_support_prob.toFixed(2)} / 0.85`],
          ['Contradict estimate', `${report.nli_scores.calibrated_contradict_prob.toFixed(2)} / 0.80`],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">{label}</dt>
            <dd className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[var(--text)]">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[12px] text-[var(--text-faint)]">
        {entailmentLabel}: {report.nli_scores.model_id}
        {report.abstention_reason ? ` · Abstention: ${report.abstention_reason.replace(/_/g, ' ')}` : ''}
      </p>

      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Deterministic gates</p>
        <ul aria-label="Deterministic gates" className="divide-y divide-[var(--border)]">
          {report.gate_results.map((gate) => (
            <li key={gate.gate_id} className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 py-2.5 text-[13px] leading-relaxed sm:grid-cols-[72px_minmax(0,1fr)_minmax(0,1fr)]">
              <span
                className="font-mono text-[11px] font-bold tracking-wide"
                style={{ color: gate.status === 'PASS' ? 'var(--verified)' : gate.status === 'VETO' ? 'var(--danger)' : 'var(--warning)' }}
              >
                {gate.status}
              </span>
              <span className="min-w-0 font-medium text-[var(--text)]">{gate.gate_id.replace(/_/g, ' ')}</span>
              <span className="col-start-2 min-w-0 text-[var(--text-muted)] sm:col-start-auto">{gate.code.replace(/_/g, ' ')}</span>
            </li>
          ))}
        </ul>
      </div>

      {report.anchors.length > 0 && (
        <div className="space-y-2">
          {report.anchors.map((anchor) => (
            <div key={anchor.anchor_id} className="relative">
              <button
                type="button"
                aria-expanded={quoteOpen === anchor.anchor_id}
                onClick={() => setQuoteOpen((v) => v === anchor.anchor_id ? null : anchor.anchor_id)}
                className="inline-flex min-h-[36px] flex-wrap items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: anchor.byte_verified ? 'var(--verified)' : 'var(--danger)' }}
              >
                {anchor.byte_verified ? 'Exact quote receipt' : 'Quote not verified'}
                <span className="font-normal text-[var(--text-muted)]">
                  {anchor.source_domain} · {anchor.source_tier.replace(/_/g, ' ')}
                </span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${quoteOpen === anchor.anchor_id ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {quoteOpen === anchor.anchor_id && (
                <div
                  role="dialog"
                  aria-label="Exact quote receipt"
                  className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4"
                >
                  <blockquote
                    className="border-l-2 pl-3 text-[14px] leading-[1.7] text-[var(--text-soft)]"
                    style={{ borderColor: anchor.byte_verified ? 'var(--verified)' : 'var(--danger)' }}
                  >
                    {anchor.exact_quote || 'No exact quote was found in the fetched excerpt.'}
                  </blockquote>
                  <dl className="mt-3 space-y-1 font-mono text-[11px] leading-relaxed text-[var(--text-muted)] [overflow-wrap:anywhere]">
                    <div>Root: {anchor.root_artifact_id}</div>
                    <div>Fetched excerpt SHA-256: {anchor.document_sha256}</div>
                    <div>Offsets in normalized fetched excerpt: {anchor.char_start}–{anchor.char_end}</div>
                    <div>Hash scope: fetched excerpt only, not full original document.</div>
                    {anchor.superseding_event && (
                      <div style={{ color: 'var(--danger)' }}>
                        Superseding: {anchor.superseding_event.event_type} · {anchor.superseding_event.event_date}
                        {anchor.superseding_event.source ? ` · ${anchor.superseding_event.source}` : ''}
                      </div>
                    )}
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                    {anchor.text_fragment_url && isSafeHttpUrl(anchor.text_fragment_url) && (
                      <a
                        href={anchor.text_fragment_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
                      >
                        Open exact quote
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                    {anchor.exact_quote && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
                        onClick={async () => {
                          try { await navigator.clipboard.writeText(anchor.exact_quote); } catch { /* clipboard unavailable */ }
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy quote
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {report.support_ceiling_rewrite && (
        <section aria-label="Support ceiling rewrite" className="rounded-xl border border-[var(--verified)]/40 bg-[color-mix(in_srgb,var(--verified)_8%,transparent)] p-4">
          <p className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--verified)' }}>
            Support ceiling
          </p>
          <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--text)]">{report.support_ceiling_rewrite}</p>
          <p className="mt-1.5 text-[12px] text-[var(--text-muted)]">
            Rechecked through the same gates
            {report.support_ceiling_recheck
              ? `: ${PRECISION_VERDICT_LABELS[report.support_ceiling_recheck.verdict]}${report.support_ceiling_recheck.veto_codes.length ? `, vetoes ${report.support_ceiling_recheck.veto_codes.join(', ')}` : ', no vetoes'}.`
              : '.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(report.support_ceiling_rewrite!);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                } catch { /* clipboard unavailable */ }
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[var(--verified)] px-3.5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {copied ? 'Ceiling copied' : 'Copy ceiling'}
            </button>
            <button
              type="button"
              aria-pressed={swapped}
              onClick={onSwap}
              className="inline-flex min-h-[38px] items-center rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-[13px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--verified)]"
            >
              {swapped ? 'Show original' : 'Use ceiling in document'}
            </button>
          </div>
        </section>
      )}

      {report.resolution_action && report.verdict !== 'SUPPORTED' && (
        <p className="text-[13px] leading-relaxed text-[var(--text-soft)]">
          <span className="font-semibold text-[var(--text)]">To settle it: </span>
          {report.resolution_action}
        </p>
      )}
      {report.disconfirm_queries.length > 0 && (
        <details className="group">
          <summary className="inline-flex min-h-[36px] cursor-pointer list-none items-center gap-1 text-[12.5px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)] [&::-webkit-details-marker]:hidden">
            Disconfirm-first queries
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <ul className="mt-1 space-y-1 font-mono text-[11.5px] leading-relaxed text-[var(--text-muted)] [overflow-wrap:anywhere]">
            {report.disconfirm_queries.map((query) => <li key={query}>{query}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function PrecisionClaimRow({
  row,
  highlighted = false,
  swapped,
  onSwap,
}: {
  row: PasteRow;
  highlighted?: boolean;
  swapped: boolean;
  onSwap: () => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (highlighted) setOpen(true); }, [highlighted]);
  const report = row.precision!;
  const evidenceId = `${row.key}-precision`;
  return (
    <li
      id={row.key}
      data-ledger-row="true"
      className={`w-full scroll-mt-28 rounded-2xl border bg-[var(--surface)] p-4 sm:p-5 ${highlighted ? 'border-[var(--accent-border)] ring-2 ring-[var(--accent-subtle)]' : 'border-[var(--border)]'}`}
    >
      <div className="flex items-start gap-3 sm:gap-4">
        <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[12.5px] font-semibold text-[var(--text-muted)] tabular-nums">
          {row.indexLabel.replace(/^0/, '')}
        </span>
        <div className="min-w-0 flex-1">
          <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-x-5">
            <p className="min-w-0 max-w-[72ch] text-[16px] font-medium leading-[1.6] text-[var(--text)]">
              <PrecisionDiffText text={row.claimText} report={report} />
            </p>
            <PrecisionPill report={report} />
          </div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={evidenceId}
            onClick={() => setOpen((v) => !v)}
            className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-[13px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            {open ? 'Hide precision receipt' : 'Precision receipt'}
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>
      {open && (
        <div id={evidenceId}>
          <PrecisionReceipt report={report} swapped={swapped} onSwap={onSwap} />
        </div>
      )}
    </li>
  );
}

function DiffSegment({
  row,
  cited,
  selected,
  swapped,
  onSelect,
}: {
  row: PasteRow;
  cited: SourceItem[];
  selected: boolean;
  swapped: boolean;
  onSelect: () => void;
}) {
  const status = row.check.status;
  const precision = row.precision;
  const ink = precision
    ? precisionColour(precision.verdict)
    : status === 'verified'
      ? 'var(--verified)'
      : status === 'weak'
        ? 'var(--warning)'
        : status === 'not-checkable'
          ? 'var(--text-faint)'
          : 'var(--accent)';
  const highlightStyle: React.CSSProperties =
    status === 'not-checkable' && !precision
      ? {}
      : {
          backgroundColor: `color-mix(in srgb, ${ink} ${selected ? 18 : 8}%, transparent)`,
          boxShadow: `inset 0 -2px 0 ${ink}`,
          padding: '0 2px',
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone',
        };

  let body: React.ReactNode;
  if (swapped && precision?.support_ceiling_rewrite) {
    body = (
      <span
        style={{
          backgroundColor: 'color-mix(in srgb, var(--verified) 16%, transparent)',
          boxShadow: 'inset 0 -2px 0 var(--verified)',
          padding: '0 2px',
        }}
      >
        {precision.support_ceiling_rewrite}
      </span>
    );
  } else if (precision) {
    body = <PrecisionDiffText text={row.claimText} report={precision} />;
  } else {
    body = row.claimText;
    if (status === 'contradicted') {
      const fix = derivableCorrection(row.claimText, cited);
      if (fix) {
        const at = row.claimText.indexOf(fix.wrong.raw);
        body = (
          <>
            {row.claimText.slice(0, at)}
            <s className="decoration-2" style={{ textDecorationColor: ink }}>
              {fix.wrong.raw}
            </s>{' '}
            <span className="font-semibold" style={{ color: 'var(--verified)' }}>
              [{fix.correction}]
            </span>
            {row.claimText.slice(at + fix.wrong.raw.length)}
          </>
        );
      }
    }
  }

  const label = precision ? PRECISION_VERDICT_LABELS[precision.verdict] : STATUS_LABEL[status];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      title={`${label}. Tap for the precision receipt.`}
      data-status={precision?.verdict ?? status}
      className={`text-left transition-colors hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)] ${
        selected ? 'outline-2 outline-[var(--accent)]' : ''
      } ${status === 'not-checkable' ? 'text-[var(--text-muted)]' : 'text-[var(--text)]'}`}
    >
      <span style={highlightStyle}>{body}</span>
    </button>
  );
}

function DiffDocument({
  original,
  rows,
  sources,
  selectedKey,
  swappedKeys,
  onSelect,
}: {
  original: string;
  rows: PasteRow[];
  sources: SourceItem[];
  selectedKey: string | null;
  swappedKeys: Set<string>;
  onSelect: (key: string) => void;
}) {
  const segments = useMemo(() => {
    const out: Array<{ text: string; row: PasteRow | null }> = [];
    let cursor = 0;
    let matchedAll = true;
    for (const row of rows) {
      const needle = row.claimText.trim();
      if (!needle) continue;
      const pattern = new RegExp(
        needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'),
        'i'
      );
      const rest = original.slice(cursor);
      const match = pattern.exec(rest);
      if (!match) {
        matchedAll = false;
        break;
      }
      if (match.index > 0) out.push({ text: rest.slice(0, match.index), row: null });
      out.push({ text: match[0], row });
      cursor += match.index + match[0].length;
    }
    if (!matchedAll) return rows.map((row) => ({ text: row.claimText, row }));
    if (cursor < original.length) out.push({ text: original.slice(cursor), row: null });
    return out;
  }, [original, rows]);

  return (
    <section
      aria-label="Your document with check marks"
      className="w-full min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <SectionHeading title="Your document" />
        <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-[var(--text-muted)]" aria-label="Document mark legend">
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--verified)' }} />Supported</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--warning)' }} />Partial</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--danger)' }} />Unsupported</span>
        </p>
      </div>
      <div className="mt-3 max-w-[78ch] text-[16px] leading-[1.8] whitespace-pre-wrap">
        {segments.map((segment, idx) =>
          segment.row ? (
            <React.Fragment key={`${segment.row.key}-${idx}`}>
              <DiffSegment
                row={{ ...segment.row, claimText: segment.text }}
                cited={segment.row.citations
                  .map((n) => sources.find((s) => s.index === n))
                  .filter((s): s is SourceItem => Boolean(s))}
                selected={selectedKey === segment.row.key}
                swapped={swappedKeys.has(segment.row.key)}
                onSelect={() => onSelect(segment.row!.key)}
              />{' '}
            </React.Fragment>
          ) : (
            <span key={`plain-${idx}`} className="text-[var(--text-soft)]">
              {segment.text}
            </span>
          )
        )}
      </div>
    </section>
  );
}

function RetryWithoutFilters({
  turn,
  onRetry,
}: {
  turn: Turn;
  onRetry: (query: string) => void;
}) {
  return (
    <div className="rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-subtle)] px-5 py-4">
      <p className="text-[14.5px] leading-relaxed text-[var(--text)]">
        The source filters returned zero sources. The filter was not dropped silently.
      </p>
      <button
        type="button"
        onClick={() => onRetry(turn.query)}
        className="mt-3 inline-flex min-h-[40px] items-center rounded-full bg-[var(--accent)] px-4 text-[13.5px] font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
      >
        Retry without filters
      </button>
    </div>
  );
}

/** Clean source list. Title, domain, kind. Nothing else. */
function SourcesList({
  sources,
  usedIndices,
}: {
  sources: SourceItem[];
  usedIndices: number[];
}) {
  const [open, setOpen] = useState(false);
  if (sources.length === 0) return null;
  return (
    <section aria-label="Sources" className="mt-6">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="proof-toggle"
      >
        Sources · {sources.length}
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
      <ol className="mt-2 divide-y divide-[var(--border)]">
        {sources.map((source) => {
          const used = usedIndices.includes(source.index);
          const title = (
            <>
              <span className="font-semibold text-[var(--text-muted)] tabular-nums">
                [{source.index}]
              </span>{' '}
              <span className={used ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'}>
                {source.title}
              </span>
            </>
          );
          return (
            <li key={source.index} className="py-3">
              {isSafeHttpUrl(source.url) ? (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[14.5px] leading-snug underline-offset-2 hover:text-[var(--accent)] hover:underline"
                >
                  {title}
                </a>
              ) : (
                <p className="text-[14.5px] leading-snug">{title}</p>
              )}
              <p className="mt-0.5 pl-0 text-[12.5px] text-[var(--text-muted)]">
                {getDomainLabel(source.domain)} ·{' '}
                {source.kind ?? classifySource(source.domain, source.url)}
                {used ? '' : ' · fetched, not used'}
              </p>
            </li>
          );
        })}
      </ol>
      )}
    </section>
  );
}

export function AnswerView({
  turn,
  onFeedback,
  onRunExtractive,
  onRetryWithoutFilters,
  isLastTurn = false,
}: AnswerViewProps) {
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<'all' | 'attention'>('all');
  const [selectedPasteKey, setSelectedPasteKey] = useState<string | null>(null);
  const [proofOpen, setProofOpen] = useState(false);
  const [swappedCeilings, setSwappedCeilings] = useState<Set<string>>(new Set());
  const [copiedCorrected, setCopiedCorrected] = useState(false);
  const isChatTurn = turn.intent === 'chat' || turn.intent === 'ambiguous' || turn.mode === 'chat';

  const audit = useMemo(
    () => parseAuditAnswer(turn.answer, turn.sources, turn.checkOverrides ?? {}),
    [turn.answer, turn.sources, turn.checkOverrides]
  );
  const usedIndices = useMemo(
    () =>
      turn.kind === 'paste' && turn.claims
        ? Array.from(new Set(turn.claims.flatMap((c) => c.citations)))
        : turn.mode === 'extractive'
          ? turn.sources.map((s) => s.index)
          : usedSourceIndices(turn.answer, turn.sources),
    [turn.answer, turn.claims, turn.kind, turn.mode, turn.sources]
  );

  if (isChatTurn) return null;

  const pasteRows: PasteRow[] = useMemo(() => {
    if (turn.kind !== 'paste' || !turn.claims) return [];
    return turn.claims.map((claim, idx) => {
      const cited = claim.citations
        .map((n) => turn.sources.find((src) => src.index === n))
        .filter((src): src is SourceItem => Boolean(src));
      const check: ClaimCheck = claim.checkable
        ? claim.checkOverride ?? checkClaim(claim.text, cited)
        : {
            status: 'not-checkable',
            label: 'Not checkable',
            reason: 'Opinion or non-factual text. No source can verify this.',
            overlap: 0,
          };
      return {
        key: `${turn.id}-claim-${idx}`,
        indexLabel: String(idx + 1),
        claimText: claim.text,
        check,
        citations: claim.citations,
        checkable: claim.checkable,
        precision: turn.precisionReport?.claims[idx],
      };
    });
  }, [turn.claims, turn.id, turn.kind, turn.precisionReport, turn.sources]);

  const stepRows: ClaimRowData[] = useMemo(
    () =>
      audit.steps.map((step: AuditStep, idx) => ({
        key: `${turn.id}-step-${idx}`,
        indexLabel: String(idx + 1),
        claimText: step.text,
        claimNode: (
          <MarkdownRenderer
            markdown={step.text}
            sources={[]}
            highlightedSourceIndex={null}
            onSelectSource={() => {}}
          />
        ),
        check: step.check,
        citations: step.citations,
      })),
    [audit.steps, turn.id]
  );

  /* j/k moves between claim rows; the Evidence button is the tab stop. */
  useEffect(() => {
    if (!isLastTurn) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      const buttons = Array.from(
        document.querySelectorAll<HTMLElement>('[data-ledger-row="true"] button[aria-expanded]')
      );
      if (buttons.length === 0) return;
      const current = buttons.findIndex((b) => b === document.activeElement);
      e.preventDefault();
      const next =
        e.key === 'j'
          ? Math.min(buttons.length - 1, current + 1)
          : Math.max(0, current === -1 ? 0 : current - 1);
      buttons[next]?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLastTurn]);

  const handleCopy = async () => {
    if (!turn.answer) return;
    try {
      await navigator.clipboard.writeText(turn.answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  if (turn.status === 'error') {
    return (
      <div
        role="alert"
        className="border-l-2 border-[var(--danger)] py-1 pl-4"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
          <div>
            <p className="text-[15px] font-semibold text-[var(--text)]">That run failed</p>
            <p className="mt-1 max-w-[68ch] text-[14.5px] leading-relaxed text-[var(--text-soft)]">
              {turn.errorMessage || 'An upstream error prevented answer generation.'}
            </p>
            {turn.needsKeyFallback && onRunExtractive && (
              <button
                type="button"
                onClick={() => onRunExtractive(turn.query)}
                className="mt-3 inline-flex min-h-[40px] items-center rounded-full bg-[var(--accent)] px-4 text-[13.5px] font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
              >
                Run extractive mode, no key needed
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isWaitingForText =
    !turn.answer &&
    (turn.status === 'rewriting' ||
      turn.status === 'searching' ||
      turn.status === 'reading' ||
      turn.status === 'streaming');
  const isPaste = turn.kind === 'paste' && Boolean(turn.claims);
  const isExtractive = turn.mode === 'extractive' && turn.kind !== 'paste';
  const filtersActive = Boolean(turn.filters?.officialOnly || turn.filters?.pastYear);
  const insufficient =
    turn.status === 'completed' && turn.kind !== 'paste' && turn.sources.length === 0;

  const activeRows = isPaste ? pasteRows : stepRows;
  const attentionCount = activeRows.filter((r) => r.check.status !== 'verified').length;
  const visibleRows =
    filter === 'attention'
      ? activeRows.filter((r) => r.check.status !== 'verified')
      : activeRows;
  const counts = countVerdicts(activeRows.map((r) => r.check));
  /* One statement of the fact, one count. Direct-answer sentences that
     only restate the premise correction are dropped (new facts stay),
     and the verified count lives on the Proof pill alone; the plain
     verdict line renders only when no Proof pill will. */
  const directDisplay = dedupeDirectAgainstPremise(audit.premise, audit.direct);
  const proofPillShown =
    !isPaste && (stepRows.length > 0 || Boolean(audit.change && audit.changeCheck));
  const showVerdictLine = !isPaste && counts.total > 0 && !proofPillShown;

  const selectPasteRow = (key: string) => {
    setSelectedPasteKey(key);
    setFilter('all');
    requestAnimationFrame(() => {
      document
        .getElementById(key)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const filterControl = attentionCount > 0 && activeRows.length > 1 && (
    <div
      role="group"
      aria-label="Filter claims"
      className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-1"
    >
      {(
        [
          { id: 'all', label: `All ${activeRows.length}` },
          { id: 'attention', label: `Needs attention ${attentionCount}` },
        ] as const
      ).map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={filter === option.id}
          onClick={() => setFilter(option.id)}
          className={`min-h-[36px] rounded-full px-3.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
            filter === option.id
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-hover)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );

  const metadataParts = [
    turn.modelUsed,
    turn.depth ? `${turn.depth} depth` : null,
    turn.searchStatus
      ? `Search ${turn.searchStatus.providersTried.join(' → ') || turn.searchStatus.provider}${turn.searchStatus.cached ? ' · cached' : ''}${turn.searchStatus.retries > 0 ? ` · ${turn.searchStatus.retries} retries` : ''}`
      : null,
    turn.sources.length > 0
      ? `${turn.sources.length} fetched · ${usedIndices.length} used`
      : null,
    turn.filters?.officialOnly ? 'official only' : null,
    turn.filters?.pastYear ? 'past year' : null,
    typeof turn.elapsedMs === 'number' ? `${(turn.elapsedMs / 1000).toFixed(1)}s` : null,
  ].filter(Boolean) as string[];

  return (
    <div>
      {isWaitingForText ? null : isPaste ? (
        <div className="space-y-5">
          {turn.precisionReport ? (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="text-[13.5px] text-[var(--text-muted)]" aria-label="Precision verdict summary">
                {(['SUPPORTED', 'PARTIAL_OVERCLAIM', 'REFUTED', 'CONFLICTING_PRIMARIES', 'UNVERIFIABLE'] as PrecisionVerdict[])
                  .map((verdict) => ({
                    verdict,
                    n: turn.precisionReport!.claims.filter((c, idx) => c.verdict === verdict && turn.claims?.[idx]?.checkable).length,
                  }))
                  .filter((part) => part.n > 0)
                  .map((part, i) => (
                    <span key={part.verdict}>
                      {i > 0 && <span aria-hidden="true"> · </span>}
                      <span className="font-semibold" style={{ color: precisionColour(part.verdict) }}>
                        {part.n} {PRECISION_VERDICT_LABELS[part.verdict].toLowerCase()}
                      </span>
                    </span>
                  ))}
                <span> · deterministic gates veto the model score</span>
              </p>
              {turn.precisionReport.claims.some((c) => c.support_ceiling_rewrite) && (
                <button
                  type="button"
                  onClick={async () => {
                    let corrected = turn.query;
                    for (const row of pasteRows) {
                      const ceiling = row.precision?.support_ceiling_rewrite;
                      if (ceiling && corrected.includes(row.claimText)) {
                        corrected = corrected.replace(row.claimText, ceiling);
                      }
                    }
                    try {
                      await navigator.clipboard.writeText(corrected);
                      setCopiedCorrected(true);
                      window.setTimeout(() => setCopiedCorrected(false), 1600);
                    } catch { /* clipboard unavailable */ }
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-[13px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--verified)]"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  {copiedCorrected ? 'Corrected text copied' : 'Copy corrected text'}
                </button>
              )}
            </div>
          ) : (
            <VerdictChips counts={counts} />
          )}
          {turn.claimsCapped && (
            <p className="rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-subtle)] px-5 py-3.5 text-[14px] leading-relaxed text-[var(--text)]">
              Only the first {turn.claims!.length} claims were checked. Paste a
              shorter passage to check the rest.
            </p>
          )}
          <div className="grid w-full min-w-0 gap-5">
            <div className="min-w-0">
              <DiffDocument
                original={turn.query}
                rows={pasteRows}
                sources={turn.sources}
                selectedKey={selectedPasteKey}
                swappedKeys={swappedCeilings}
                onSelect={selectPasteRow}
              />
            </div>
            <section aria-label="Precision audit claims" className="min-w-0">
              <div>
                <SectionHeading title={turn.precisionReport ? 'Precision audit' : 'Checked claims'} action={filterControl} />
              </div>
              <ol className="mt-3 space-y-3">
                {(visibleRows as PasteRow[]).map((row) => row.precision ? (
                  <PrecisionClaimRow
                    key={row.key}
                    row={row}
                    highlighted={selectedPasteKey === row.key}
                    swapped={swappedCeilings.has(row.key)}
                    onSwap={() => setSwappedCeilings((prev) => {
                      const next = new Set(prev);
                      if (next.has(row.key)) next.delete(row.key);
                      else next.add(row.key);
                      return next;
                    })}
                  />
                ) : (
                  <ClaimRow
                    key={row.key}
                    row={row}
                    sources={turn.sources}
                    searchedQueries={turn.rewrittenQueries}
                    highlighted={selectedPasteKey === row.key}
                  />
                ))}
              </ol>
              {visibleRows.length === 0 && (
                <p className="px-4 py-4 text-[14px] text-[var(--text-muted)]">
                  Every checked claim is supported.
                </p>
              )}
            </section>
          </div>
          {turn.sources.length === 0 && filtersActive && onRetryWithoutFilters && (
            <RetryWithoutFilters turn={turn} onRetry={onRetryWithoutFilters} />
          )}
        </div>
      ) : isExtractive ? (
        <div>
          <section
            aria-label="Extractive answer"
            className="min-w-0"
          >
            <SectionHeading title="From live sources" />
            <p className="mt-2 max-w-[68ch] text-[15px] leading-relaxed text-[var(--text-soft)]">
              No model wrote this. These passages were fetched from live web
              sources, shown as fetched. Add a key in Keys for a written,
              checked answer.
            </p>
            {turn.sources.length > 0 ? (
              <ol className="mt-4 divide-y divide-[var(--border)]">
                {turn.sources.map((source, idx) => (
                  <ClaimRow
                    key={source.index}
                    row={{
                      key: `${turn.id}-src-${source.index}`,
                      indexLabel: String(idx + 1),
                      claimText: source.title,
                      claimNode: (
                        <p>
                          {source.title}
                          <span className="mt-1 block text-[13px] text-[var(--text-muted)]">
                            [{source.index}] {getDomainLabel(source.domain)}
                          </span>
                        </p>
                      ),
                      check: {
                        status: 'weak',
                        label: 'Fetched, not checked',
                        reason:
                          'Extractive mode shows the passage as fetched. No claim was written or checked against it.',
                        overlap: 0,
                      },
                      citations: [source.index],
                    }}
                    sources={turn.sources}
                    searchedQueries={turn.rewrittenQueries}
                  />
                ))}
              </ol>
            ) : (
              <div className="mt-4">
                <p className="text-[16px] leading-relaxed text-[var(--text)]">
                  I do not know. Live search returned no accessible sources, so
                  nothing can be shown or checked.
                </p>
                {turn.rewrittenQueries.length > 0 && (
                  <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
                    Searched: {turn.rewrittenQueries.join(' · ')}
                  </p>
                )}
              </div>
            )}
          </section>
          {turn.sources.length === 0 && filtersActive && onRetryWithoutFilters && (
            <div className="mt-4">
              <RetryWithoutFilters turn={turn} onRetry={onRetryWithoutFilters} />
            </div>
          )}
        </div>
      ) : (
        <div>
          {insufficient && (
            <div className="mb-6 border-l-2 border-[var(--danger)] py-1 pl-4">
              <p className="flex items-center gap-2 text-[15px] font-semibold text-[var(--danger)]">
                <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
                Not enough evidence
              </p>
              <p className="mt-1.5 max-w-[68ch] text-[15.5px] leading-relaxed text-[var(--text)]">
                I do not know. No source was fetched for this question, so
                nothing below can be verified.
              </p>
              {turn.rewrittenQueries.length > 0 && (
                <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  Searched: {turn.rewrittenQueries.join(' · ')}
                </p>
              )}
              {audit.change && (
                <p className="mt-2 max-w-[68ch] text-[14px] leading-relaxed text-[var(--text-soft)]">
                  What would settle this: {audit.change}
                </p>
              )}
            </div>
          )}

          {audit.premise && (
            <section
              aria-label="Premise correction"
              className="mb-6 border-l-2 border-[var(--danger)] py-1 pl-4"
            >
              <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--danger)]">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                Premise correction
              </p>
              <div className="mt-1.5 max-w-[68ch] text-[16px] leading-[1.65] text-[var(--text)] [&_p]:my-0 [&_p]:text-[16px]">
                <MarkdownRenderer
                  markdown={audit.premise}
                  sources={[]}
                  highlightedSourceIndex={null}
                  onSelectSource={() => {}}
                />
              </div>
              {audit.premiseCheck && (
                <div className="mt-3">
                  <ClaimRowEvidenceOnly
                    claimText={audit.premise}
                    check={audit.premiseCheck}
                    citations={audit.premiseCitations}
                    sources={turn.sources}
                    searchedQueries={turn.rewrittenQueries}
                  />
                </div>
              )}
            </section>
          )}

          {(directDisplay || showVerdictLine) && (
            <section aria-label="Answer">
              {directDisplay && (
                <p className="max-w-[68ch] text-[17px] leading-[1.65] text-[var(--text)]">
                  {renderDirectText(directDisplay)}
                </p>
              )}
              {showVerdictLine && (
                <div className={directDisplay ? 'mt-4' : undefined}>
                  <VerdictChips counts={counts} />
                </div>
              )}
            </section>
          )}

          {(stepRows.length > 0 || (audit.change && audit.changeCheck)) && (
            <div className="mt-6">
              <button
                type="button"
                aria-expanded={proofOpen}
                onClick={() => setProofOpen((v) => !v)}
                className="proof-toggle"
              >
                Proof{counts.total > 0 ? ` · ${counts.verified} of ${counts.total} verified` : ''}
                <ChevronDown className={`h-4 w-4 transition-transform ${proofOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
            </div>
          )}
          {proofOpen && stepRows.length > 0 && (
            <section aria-label="Checked steps" className="mt-4">
              <SectionHeading title="Checked steps" action={filterControl} />
              <ol className="mt-1 divide-y divide-[var(--border)]">
                {(visibleRows as ClaimRowData[]).map((row) => (
                  <ClaimRow
                    key={row.key}
                    row={row}
                    sources={turn.sources}
                    searchedQueries={turn.rewrittenQueries}
                  />
                ))}
              </ol>
              {visibleRows.length === 0 && (
                <p className="mt-3 text-[14px] text-[var(--text-muted)]">
                  Every checked step is verified.
                </p>
              )}
            </section>
          )}

          {proofOpen && audit.change && audit.changeCheck && (
            <section aria-label="What would change this answer" className="mt-8">

              <SectionHeading title="What would change this answer" />
              <div className="mt-2 max-w-[68ch] text-[15.5px] leading-[1.65] text-[var(--text)] [&_p]:my-0 [&_p]:text-[15.5px]">
                <MarkdownRenderer
                  markdown={audit.change}
                  sources={[]}
                  highlightedSourceIndex={null}
                  onSelectSource={() => {}}
                />
              </div>
              <div className="mt-2">
                <ClaimRowEvidenceOnly
                  claimText={audit.change}
                  check={audit.changeCheck}
                  citations={audit.changeCitations}
                  sources={turn.sources}
                  searchedQueries={turn.rewrittenQueries}
                />
              </div>
            </section>
          )}

          {!audit.premise && !audit.direct && audit.steps.length === 0 && turn.answer && (
            <section aria-label="Answer">
              <div className="max-w-[68ch] text-[16.5px] leading-[1.65]">
                <MarkdownRenderer
                  markdown={turn.answer}
                  sources={[]}
                  highlightedSourceIndex={null}
                  onSelectSource={() => {}}
                />
              </div>
            </section>
          )}
          {turn.sources.length === 0 && filtersActive && onRetryWithoutFilters && (
            <div className="mt-4">
              <RetryWithoutFilters turn={turn} onRetry={onRetryWithoutFilters} />
            </div>
          )}
        </div>
      )}

      {turn.status === 'completed' && (
        <>
          <SourcesList sources={turn.sources} usedIndices={usedIndices} />
          {turn.unsourcedWarning && (
            <p className="mt-4 border-l-2 border-[var(--warning)] py-1 pl-4 text-[13.5px] leading-relaxed text-[var(--text)]">
              This answer was not fully sourced. Treat unmarked claims with care.
            </p>
          )}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p className="min-w-0 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              {metadataParts.join(' · ')}
              {turn.filters?.pastYear && (
                <span className="block">
                  Past-year filtering is exact with a Tavily key; on the
                  DuckDuckGo fallback it is limited.
                </span>
              )}
            </p>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                aria-label={copied ? 'Answer copied' : 'Copy answer'}
                title={copied ? 'Copied' : 'Copy answer'}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-[var(--verified)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => onFeedback(turn.feedback === 'helpful' ? null : 'helpful')}
                aria-pressed={turn.feedback === 'helpful'}
                aria-label="Helpful"
                title="Helpful"
                className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  turn.feedback === 'helpful'
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                }`}
              >
                <ThumbsUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onFeedback(turn.feedback === 'not_helpful' ? null : 'not_helpful')
                }
                aria-pressed={turn.feedback === 'not_helpful'}
                aria-label="Not helpful"
                title="Not helpful"
                className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  turn.feedback === 'not_helpful'
                    ? 'bg-[var(--danger-subtle)] text-[var(--danger)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                }`}
              >
                <ThumbsDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

/** Evidence toggle without a claim row, for premise / change callouts. */
function ClaimRowEvidenceOnly({
  claimText,
  check,
  citations,
  sources,
  searchedQueries,
}: {
  claimText: string;
  check: ClaimCheck;
  citations: number[];
  sources: SourceItem[];
  searchedQueries: string[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-[36px] items-center gap-1 text-[13px] font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
      >
        {open ? 'Hide evidence' : 'Evidence'}
        <ChevronDown
          className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <Evidence
          claimText={claimText}
          check={check}
          citations={citations}
          sources={sources}
          searchedQueries={searchedQueries}
        />
      )}
    </div>
  );
}
