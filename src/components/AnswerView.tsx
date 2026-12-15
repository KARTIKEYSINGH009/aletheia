'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { parseAuditAnswer, usedSourceIndices, type AuditStep } from '@/lib/audit';
import { checkClaim, type ClaimCheck, type ClaimStatus } from '@/lib/check';
import { getDomainLabel, isSafeHttpUrl } from '@/lib/citations';
import { bestQuote, exactQuoteUrl } from '@/lib/quoteLink';
import { classifySource } from '@/lib/sourceKind';
import { MarkdownRenderer } from '@/lib/markdown';
import type { FeedbackVote, SourceItem, Turn } from '@/lib/types';
import { FollowUps } from './FollowUps';

interface AnswerViewProps {
  turn: Turn;
  onFeedback: (vote: FeedbackVote) => void;
  onRunExtractive?: (query: string) => void;
  followups?: string[];
  followupsDisabled?: boolean;
  onFollowup?: (question: string) => void;
  onRetryWithoutFilters?: (query: string) => void;
  isLastTurn?: boolean;
}

/*
  The Ledger. Claims left, source receipts right, a 56px spine gutter
  between them. Solid line = verified, dashed = weak, red T-bar stop =
  not found or check failed. The empty receipt void for an unverified
  claim is the signature: scanning the gutter tells the whole story.
  On phones the row stacks and the gutter becomes a horizontal connector.
*/

type GutterKind = 'solid' | 'dashed' | 'stop';

function gutterKind(status: ClaimStatus): GutterKind {
  if (status === 'verified') return 'solid';
  if (status === 'weak' || status === 'scope-breach' || status === 'not-checkable') return 'dashed';
  return 'stop';
}

function statusColour(status: ClaimStatus): string {
  if (status === 'verified') return 'var(--verified)';
  if (status === 'contradicted' || status === 'not-found') return 'var(--danger)';
  if (status === 'not-checkable') return 'var(--text-faint)';
  return 'var(--warning)';
}

/** Deterministic check badge in plain words, derived from checker output. */
function checkBadge(check: ClaimCheck): string {
  const reason = check.reason.toLowerCase();
  if (check.status === 'verified') {
    if (reason.includes('numbers match')) return 'Numbers ok';
    if (reason.includes('names match')) return 'Names ok';
    return 'Key terms ok';
  }
  if (check.status === 'not-found') return 'No source';
  if (check.status === 'not-checkable') return 'Opinion';
  if (check.status === 'scope-breach') return 'Scope breach';
  if (reason.includes('meaning check')) return 'Meaning check';
  if (reason.includes('year')) return 'Date mismatch';
  if (reason.includes('different unit')) return 'Unit mismatch';
  if (reason.includes('number')) return 'Number mismatch';
  if (reason.includes('denial') || reason.includes('denies')) return 'Denial unchecked';
  if (reason.includes('does not mention')) return 'Terms missing';
  return 'Partial match';
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'than', 'then',
  'they', 'their', 'there', 'these', 'those', 'have', 'were', 'are',
  'been', 'into', 'over', 'under', 'about', 'because', 'which', 'while',
  'when', 'where', 'what', 'also', 'more', 'most', 'such', 'only',
  'other', 'each', 'both', 'does', 'will', 'would', 'could', 'should',
]);

/** Terms from the claim worth highlighting inside the receipt passage. */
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

/** Receipt truncates to the matched window; expanding shows the full passage. */
function matchedWindow(passage: string, claim: string): { text: string; truncated: boolean } {
  const limit = 320;
  if (passage.length <= limit) return { text: passage, truncated: false };
  const lower = passage.toLowerCase();
  let first = -1;
  for (const term of highlightTerms(claim)) {
    const at = lower.indexOf(term);
    if (at >= 0 && (first < 0 || at < first)) first = at;
  }
  const start = first > 80 ? Math.max(0, first - 80) : 0;
  const slice = passage.slice(start, start + limit);
  return {
    text: `${start > 0 ? '... ' : ''}${slice.trim()}${start + limit < passage.length ? ' ...' : ''}`,
    truncated: true,
  };
}

function Gutter({ status, colour }: { status: ClaimStatus; colour?: string }) {
  const kind = gutterKind(status);
  const ink = colour ?? statusColour(status);
  /*
    Data-bus spine v3. Orthogonal circuit trace: claim terminal, step down,
    run through the node, step back, receipt terminal. Segments draw in
    sequence and a square pulse travels the trace once on resolve.
    Solid = verified, dashed = weak, T-bar with break marks = not found.
    On phones the bus runs horizontally between claim and receipt.
  */
  const seg = (style: React.CSSProperties, cls: string) => (
    <span aria-hidden="true" className={`absolute ${cls}`} style={{ backgroundColor: ink, ...style }} />
  );
  return (
    <div
      aria-hidden="true"
      className="relative h-12 w-full shrink-0 bg-[var(--void)] md:h-auto md:w-14"
      style={{ color: ink }}
    >
      {/* Centre rail */}
      <span className="absolute top-0 bottom-0 left-1/2 hidden w-px -translate-x-1/2 bg-[var(--border-strong)] md:block" />
      <span className="absolute top-1/2 right-0 left-0 h-px -translate-y-1/2 bg-[var(--border)] md:hidden" />
      <span className="absolute top-0 left-1/2 hidden h-px w-[17px] -translate-x-1/2 bg-[var(--border-strong)] md:block" />
      <span className="absolute bottom-0 left-1/2 hidden h-px w-[17px] -translate-x-1/2 bg-[var(--border-strong)] md:block" />

      {kind !== 'stop' ? (
        <>
          {/* Orthogonal trace: in, step, through node, step, out */}
          {seg({ top: 'calc(50% - 1px)', left: 0, width: '30%', height: 3, ['--d' as string]: '0ms' },
            `trace-x md:top-[35px] ${kind === 'dashed' ? 'opacity-70' : ''}`)}
          {seg({ top: 'calc(50% - 1px)', left: '30%', width: 3, height: 11, ['--d' as string]: '120ms' },
            'trace-y hidden md:block md:top-[35px]')}
          {seg({ top: 'calc(50% + 9px)', left: '30%', width: '40%', height: 3, ['--d' as string]: '200ms' },
            `trace-x hidden md:block md:top-[45px] ${kind === 'dashed' ? 'opacity-70' : ''}`)}
          {seg({ top: 'calc(50% - 1px)', left: '70%', width: 3, height: 11, ['--d' as string]: '300ms' },
            'trace-y hidden md:block md:top-[35px]')}
          {seg({ top: 'calc(50% - 1px)', left: '70%', width: '30%', height: 3, ['--d' as string]: '340ms' },
            `trace-x md:top-[35px] ${kind === 'dashed' ? 'opacity-70' : ''}`)}
          {/* Phone: single horizontal run through the node */}
          {seg({ top: 'calc(50% - 1px)', left: '30%', width: '40%', height: 3, ['--d' as string]: '160ms' },
            `trace-x md:hidden ${kind === 'dashed' ? 'opacity-70' : ''}`)}
          {kind === 'dashed' && (
            <span className="absolute top-1/2 right-0 left-0 -translate-y-1/2 border-t-[3px] border-dashed border-[var(--void)] md:top-[46px]" />
          )}
        </>
      ) : (
        <>
          {/* Trace runs in and hits the stop. It does not close. */}
          {seg({ top: 'calc(50% - 1px)', left: 0, width: '30%', height: 3, ['--d' as string]: '0ms' }, 'trace-x md:top-[35px]')}
          {seg({ top: 'calc(50% - 1px)', left: '30%', width: 3, height: 11, ['--d' as string]: '120ms' }, 'trace-y hidden md:block md:top-[35px]')}
          {seg({ top: 'calc(50% + 9px)', left: '30%', width: '16%', height: 3, ['--d' as string]: '200ms' }, 'trace-x hidden md:block md:top-[45px]')}
          {seg({ top: 'calc(50% - 1px)', left: '30%', width: '16%', height: 3, ['--d' as string]: '160ms' }, 'trace-x md:hidden')}
          {/* T-bar stop with break marks */}
          <span
            className="tbar-hit absolute top-1/2 left-[46%] h-[38px] w-[4px] md:top-[46px]"
            style={{ backgroundColor: ink, ['--d' as string]: '260ms' }}
          />
          <span aria-hidden="true" className="absolute top-1/2 left-[56%] h-[14px] w-[3px] -translate-y-1/2 rotate-[24deg] md:top-[46px]" style={{ backgroundColor: ink }} />
          <span aria-hidden="true" className="absolute top-1/2 left-[62%] h-[14px] w-[3px] -translate-y-1/2 rotate-[24deg] opacity-50 md:top-[46px]" style={{ backgroundColor: ink }} />
        </>
      )}

      {/* Travelling square pulse, once, on resolve */}
      <span
        className="trace-pulse absolute top-1/2 left-0 h-[7px] w-[7px] md:top-[46px]"
        style={{ backgroundColor: ink, ['--travel' as string]: kind === 'stop' ? '24px' : '48px' }}
      />
      {/* Node square on the bus */}
      <span
        className="spine-node-v3 top-1/2 left-1/2 md:top-[46px]"
        style={{
          backgroundColor: kind === 'stop' ? 'var(--void)' : ink,
          border: `2px solid ${ink}`,
          color: ink,
        }}
      />
      {/* Terminals */}
      <span className="absolute top-1/2 left-0 h-[9px] w-[9px] -translate-y-1/2 md:top-[36px]" style={{ backgroundColor: ink }} />
      {kind !== 'stop' && (
        <span className="absolute top-1/2 right-0 h-[9px] w-[9px] -translate-y-1/2 md:top-[36px]" style={{ backgroundColor: ink }} />
      )}
    </div>
  );
}

function ColumnHeads() {
  return (
    <div
      aria-hidden="true"
      className="hidden border-b border-[var(--border-strong)] md:grid md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]"
    >
      <p className="px-4 py-2">
        <span className="meta-mono sec-code text-[var(--accent)]">Trail 01</span>{' '}
        <span className="meta-mono micro-label text-[var(--text-faint)]">Claim</span>
      </p>
      <span className="relative flex items-center justify-center bg-[var(--void)]">
        <span aria-hidden="true" className="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-[var(--border-strong)]" />
        <span aria-hidden="true" className="relative h-[7px] w-[7px] border-2 border-[var(--text-faint)] bg-[var(--void)]" />
      </span>
      <p className="px-4 py-2">
        <span className="meta-mono sec-code text-[var(--accent)]">Trail 02</span>{' '}
        <span className="meta-mono micro-label text-[var(--text-faint)]">Source receipt</span>
      </p>
    </div>
  );
}

function ReceiptCell({
  claimText,
  check,
  citations,
  sources,
  expanded,
  searchedQueries,
}: {
  claimText: string;
  check: ClaimCheck;
  citations: number[];
  sources: SourceItem[];
  expanded: boolean;
  searchedQueries: string[];
}) {
  const [copiedQuote, setCopiedQuote] = useState<number | null>(null);
  const cited = citations
    .map((n) => sources.find((s) => s.index === n))
    .filter((s): s is SourceItem => Boolean(s));

  if (cited.length === 0) {
    /* The void. No receipt exists, so the cell stays empty except for the
       exact queries that were searched. Nothing is invented to fill it. */
    return (
      <div className="flex min-h-[96px] flex-col bg-[var(--void)] px-4 py-4">
        <p className="meta-mono micro-label" style={{ color: statusColour(check.status) }}>
          No receipt
        </p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
          {check.reason}
        </p>
        {searchedQueries.length > 0 && (
          <div className="mt-auto pt-4">
            <p className="meta-mono micro-label text-[var(--text-faint)]">Searched</p>
            <ul className="mt-1 space-y-0.5">
              {searchedQueries.slice(0, 3).map((q, idx) => (
                <li
                  key={`${q}-${idx}`}
                  className="truncate font-mono text-[11px] text-[var(--text-faint)]"
                  title={q}
                >
                  {q}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-[var(--surface-subtle)] px-4 py-4">
      {cited.map((source, idx) => {
        const passage = (source.excerpt || source.snippet || '').trim();
        const window = passage ? matchedWindow(passage, claimText) : null;
        return (
          <div
            key={source.index}
            className={idx > 0 ? 'mt-4 border-t border-[var(--border)] pt-3' : undefined}
          >
            <p className="meta-mono flex flex-wrap items-baseline gap-x-2 font-mono text-[11.5px] tabular-nums">
              <span className="font-medium text-[var(--accent)]">[{source.index}]</span>
              <span className="text-[var(--text)]">{getDomainLabel(source.domain)}</span>
              <span className="border border-[var(--border-strong)] px-1.5 py-0.5 text-[10px] tracking-[0.06em] text-[var(--text-muted)] uppercase">{source.kind ?? classifySource(source.domain, source.url)}</span>
              {source.provider && <span className="text-[10.5px] text-[var(--text-faint)]">via {source.provider}</span>}
              {isSafeHttpUrl(source.url) && (
                <a
                  href={exactQuoteUrl(source.url, passage, claimText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--accent)]"
                >
                  Open exact quote
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
              {passage && (
                <button type="button" className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--accent)]"
                  onClick={async () => { try { await navigator.clipboard.writeText(bestQuote(passage, claimText)); setCopiedQuote(source.index); } catch { /* clipboard unavailable */ } }}>
                  <Copy className="h-3 w-3" aria-hidden="true" /> {copiedQuote === source.index ? 'Quote copied' : 'Copy quote'}
                </button>
              )}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]" title={source.title}>
              {source.title}
            </p>
            {passage ? (
              <blockquote className="mt-2 font-mono text-[12.5px] leading-[1.7] text-[var(--text-soft)]">
                <HighlightedText
                  text={expanded ? passage : (window?.text ?? passage)}
                  claim={claimText}
                />
              </blockquote>
            ) : (
              <p className="mt-2 text-[12.5px] text-[var(--text-muted)]">
                No passage text was fetched for this source.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface LedgerRowData {
  key: string;
  indexLabel: string;
  sectionLabel?: string;
  claimText: string;
  claimNode?: React.ReactNode;
  check: ClaimCheck;
  citations: number[];
  redInk?: boolean;
  gutterColour?: string;
}

/** Checker readout for the inspection bay, derived in code from the same
    claim and cited passage the status came from. Plain pass / fail / n-a. */
function checkerReadout(claim: string, check: ClaimCheck, cited: SourceItem[]) {
  const passage = cited.map((s) => `${s.title} ${s.snippet} ${s.excerpt ?? ''}`).join(' ').toLowerCase();
  const numbers = Array.from(claim.matchAll(/-?\d+(?:\.\d+)?\s*(?:%|k|km|kg|years?)?/gi)).map((m) => m[0].trim());
  const years = numbers.filter((n) => /^\d{4}$/.test(n));
  const plainNumbers = numbers.filter((n) => !/^\d{4}$/.test(n));
  const names = Array.from(new Set(
    claim.split(/\s+/).slice(1)
      .map((w) => w.replace(/^[^A-Za-z]+|[^A-Za-z.'-]+$/g, ''))
      .filter((w) => /^[A-Z][a-z]{2,}$/.test(w) || /^[A-Z]{2,}$/.test(w))
  ));
  const terms = highlightTerms(claim).filter((t) => !/^\d/.test(t));
  const matched = terms.filter((t) => passage.includes(t));
  const row = (label: string, values: string[], pass: boolean | null, note: string) => ({ label, values, pass, note });
  return [
    row('Numbers', plainNumbers,
      plainNumbers.length === 0 ? null : plainNumbers.every((n) => passage.includes(n.replace(/\s*(%|k|km|kg|years?)$/i, '').trim())),
      plainNumbers.length === 0 ? 'No number in this claim' : 'Figure must appear in the passage'),
    row('Dates', years,
      years.length === 0 ? null : years.every((y) => passage.includes(y)),
      years.length === 0 ? 'No date in this claim' : 'Year must match exactly'),
    row('Names', names,
      names.length === 0 ? null : names.every((n) => passage.includes(n.toLowerCase())),
      names.length === 0 ? 'No name in this claim' : 'Name must appear in the passage'),
    row('Key terms', terms.slice(0, 6),
      terms.length === 0 ? null : matched.length / terms.length >= 0.35,
      terms.length === 0 ? 'No key terms' : `${matched.length} of ${terms.length} key terms found`),
    row('Verdict', [check.label], check.status === 'verified' ? true : check.status === 'not-checkable' ? null : false, check.reason),
  ];
}

function LedgerRow({
  row,
  sources,
  searchedQueries,
  highlighted,
  receiptOnly = false,
}: {
  row: LedgerRowData;
  sources: SourceItem[];
  searchedQueries: string[];
  highlighted?: boolean;
  /** Paste split view: claim lives in the left document, so this row is
      the Trail 02 receipt only (header + receipt + inspection bay). */
  receiptOnly?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const ink = statusColour(row.check.status);
  const rowRef = useRef<HTMLLIElement>(null);

  /* Scroll-linked emphasis: node firms up as its row enters the viewport. */
  useEffect(() => {
    const el = rowRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => el.classList.toggle('in-view', e.isIntersecting)),
      { threshold: 0.35 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const cited = row.citations
    .map((n) => sources.find((s) => s.index === n))
    .filter((s): s is SourceItem => Boolean(s));
  const readout = checkerReadout(row.claimText, row.check, cited);

  return (
    <li
      ref={rowRef}
      id={row.key}
      data-ledger-row="true"
      tabIndex={0}
      aria-label={`Claim ${row.indexLabel}: ${row.check.label}. Press Enter to inspect.`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) {
          e.preventDefault();
          setExpanded((v) => !v);
        }
        if (e.key === 'Escape' && expanded) setExpanded(false);
      }}
      className={`ledger-row relative grid scroll-mt-32 border-b border-[var(--border)] ${
        receiptOnly ? 'grid-cols-1' : 'md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]'
      } ${
        highlighted
          ? 'paste-receipt--highlighted receipt-flash z-[1] outline-2 -outline-offset-2 outline-[var(--accent)]'
          : ''
      }`}
    >
      {row.redInk && (
        /* Premise rejected: red rule breaks the frame edge harder in v3 */
        <>
          <span aria-hidden="true" className="absolute top-0 bottom-0 -left-[5px] z-[3] w-[7px] bg-[var(--danger)]" />
          <span aria-hidden="true" className="absolute top-3 -left-[13px] z-[3] h-[16px] w-[3px] rotate-[24deg] bg-[var(--danger)]" />
          <span aria-hidden="true" className="absolute bottom-3 -left-[13px] z-[3] h-[16px] w-[3px] rotate-[24deg] bg-[var(--danger)] opacity-60" />
        </>
      )}
      {receiptOnly && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 bg-[var(--surface)] px-4 pt-3.5">
          <span className="meta-mono font-mono text-[12px] font-medium tabular-nums text-[var(--accent)]">
            {row.indexLabel}
          </span>
          <span className="meta-mono micro-label" style={{ color: ink }}>
            {row.check.label}
          </span>
          <span className="meta-mono border border-[var(--border-strong)] px-1.5 py-px font-mono text-[10px] tracking-[0.08em] text-[var(--text-muted)] uppercase">
            {checkBadge(row.check)}
          </span>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="meta-mono micro-label ml-auto inline-flex min-h-[36px] items-center border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)] active:bg-[var(--surface-subtle)]"
          >
            {expanded ? 'Close inspection' : 'Inspect'}
          </button>
          <p className="w-full pb-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
            {row.check.reason}
          </p>
        </div>
      )}
      {!receiptOnly && (
      <div className="bg-[var(--surface)] px-4 py-4">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="meta-mono font-mono text-[12px] font-medium tabular-nums text-[var(--accent)]">
            {row.indexLabel}
          </span>
          {row.sectionLabel && (
            <span
              className="meta-mono micro-label"
              style={{ color: row.redInk ? 'var(--danger)' : 'var(--text-faint)' }}
            >
              {row.sectionLabel}
            </span>
          )}
          <span className="meta-mono micro-label" style={{ color: ink }}>
            {row.check.label}
          </span>
          <span className="meta-mono border border-[var(--border-strong)] px-1.5 py-px font-mono text-[10px] tracking-[0.08em] text-[var(--text-muted)] uppercase">
            {checkBadge(row.check)}
          </span>
        </p>
        <div
          className={`mt-2 text-[15.5px] leading-[1.65] [&_p]:my-0 [&_p]:text-[15.5px] ${
            row.redInk
              ? 'text-[var(--danger)] [&_p]:text-[var(--danger)]'
              : 'text-[var(--text)]'
          }`}
          style={
            expanded
              ? undefined
              : {
                  display: '-webkit-box',
                  WebkitLineClamp: 7,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }
          }
        >
          {row.claimNode ?? <p>{row.claimText}</p>}
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
          {row.check.reason}
        </p>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="meta-mono micro-label mt-3 inline-flex min-h-[44px] items-center border border-[var(--border)] bg-[var(--surface)] px-3 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)] active:bg-[var(--surface-subtle)] md:min-h-[36px]"
        >
          {expanded ? 'Close inspection' : 'Inspect this claim'}
        </button>
      </div>
      )}
      {!receiptOnly && <Gutter status={row.check.status} colour={row.gutterColour} />}
      <ReceiptCell
        claimText={row.claimText}
        check={row.check}
        citations={row.citations}
        sources={sources}
        expanded={expanded}
        searchedQueries={searchedQueries}
      />
      {expanded && (
        /* Inspection bay: full width, optional, answer reads fine without it */
        <section
          aria-label={`Inspection bay for claim ${row.indexLabel}`}
          className={`bay-open border-t-2 border-[var(--accent)] bg-[var(--void)] ${receiptOnly ? '' : 'md:col-span-3'}`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-[var(--border)] px-4 py-2">
            <h3>
              <span className="meta-mono sec-code text-[var(--accent)]">BAY.{row.indexLabel}</span>{' '}
              <span className="meta-mono micro-label text-[var(--text-muted)]">Inspection bay · how this claim was checked</span>
            </h3>
            <span className="meta-mono font-mono text-[11px] text-[var(--text-faint)]">Esc closes</span>
          </div>
          <div className={receiptOnly ? 'grid' : 'grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)]'}>
            <div className={`bay-from-left border-b border-[var(--border)] px-4 py-3.5 ${receiptOnly ? '' : 'md:border-r md:border-b-0'}`}>
              <p className="meta-mono micro-label text-[var(--text-faint)]">The claim</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--text)]">{row.claimText}</p>
              <p className="mt-2 font-mono text-[11.5px]" style={{ color: ink }}>
                {row.check.label} · {checkBadge(row.check)}
              </p>
            </div>
            <div className={`bay-from-right border-b border-[var(--border)] px-4 py-3.5 ${receiptOnly ? '' : 'md:border-r md:border-b-0'}`}>
              <p className="meta-mono micro-label text-[var(--text-faint)]">The source</p>
              {cited.length === 0 ? (
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                  No source was fetched for this claim, so there is nothing to
                  check it against. That is why it is marked not found.
                </p>
              ) : cited.map((source) => (
                <div key={source.index} className="mt-1.5">
                  <p className="font-mono text-[12px] text-[var(--text)]">
                    [{source.index}] {getDomainLabel(source.domain)}
                  </p>
                  <p className="truncate text-[12px] text-[var(--text-muted)]" title={source.title}>{source.title}</p>
                  <blockquote className="mt-1.5 font-mono text-[12px] leading-[1.7] text-[var(--text-soft)]">
                    <HighlightedText text={(source.excerpt || source.snippet || '').trim()} claim={row.claimText} />
                  </blockquote>
                </div>
              ))}
            </div>
            <div className="px-4 py-3.5">
              <p className="meta-mono micro-label text-[var(--text-faint)]">The check · code, not opinion</p>
              <ul className="mt-2 space-y-2">
                {readout.map((line, idx) => (
                  <li
                    key={line.label}
                    className="checker-tick flex items-baseline gap-2.5 font-mono text-[12px]"
                    style={{ ['--d' as string]: `${120 + idx * 70}ms` }}
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block h-[9px] w-[9px] shrink-0 translate-y-[1px]"
                      style={{
                        backgroundColor: line.pass === null ? 'transparent' : line.pass ? 'var(--verified)' : 'var(--danger)',
                        border: `2px solid ${line.pass === null ? 'var(--text-faint)' : line.pass ? 'var(--verified)' : 'var(--danger)'}`,
                      }}
                    />
                    <span className="w-[76px] shrink-0 tracking-[0.06em] text-[var(--text-muted)] uppercase">{line.label}</span>
                    <span className="min-w-0">
                      <span className={line.pass === null ? 'text-[var(--text-faint)]' : line.pass ? 'text-[var(--verified)]' : 'text-[var(--danger)]'}>
                        {line.pass === null ? 'N/A' : line.pass ? 'PASS' : 'FAIL'}
                      </span>
                      {line.values.length > 0 && (
                        <span className="text-[var(--text-soft)]"> · {line.values.join(', ')}</span>
                      )}
                      <span className="block text-[11.5px] leading-snug text-[var(--text-muted)]">{line.note}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}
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


/**
 * Verdict strip: one segment per claim, status ink, fills left to right
 * as rows resolve. Real counts only, no decorative percentages.
 */
function VerdictStrip({
  statuses,
  onDirect = false,
}: {
  statuses: ClaimStatus[];
  onDirect?: boolean;
}) {
  if (statuses.length === 0) return null;
  const colour = (status: ClaimStatus) =>
    onDirect
      ? status === 'verified'
        ? 'var(--on-direct-verified)'
        : status === 'weak' || status === 'scope-breach'
          ? 'var(--on-direct-warning)'
          : status === 'not-checkable'
            ? 'var(--direct-muted)'
            : 'var(--on-direct-danger)'
      : statusColour(status);
  return (
    <div
      aria-hidden="true"
      className="flex h-[14px] items-stretch gap-[2px]"
    >
      {statuses.map((status, idx) => (
        <span
          key={idx}
          className="verdict-segment min-w-[14px] flex-1"
          style={{
            backgroundColor: colour(status),
            animationDelay: `${idx * 40}ms`,
            opacity: status === 'not-checkable' ? 0.45 : 1,
          }}
        />
      ))}
    </div>
  );
}

function DirectBanner({
  direct,
  directCheck,
  citations,
  sources,
  counts,
  statuses,
}: {
  direct: string;
  directCheck: ClaimCheck | null;
  citations: number[];
  sources: SourceItem[];
  counts: VerdictCounts;
  statuses: ClaimStatus[];
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const openSource =
    openIndex !== null ? sources.find((s) => s.index === openIndex) : undefined;
  return (
    <section aria-label="Direct answer" className="instrument-frame bg-[var(--direct-bg)] px-4 py-4 md:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2><span className="meta-mono sec-code text-[var(--direct-muted)]">Trail 00</span> <span className="meta-mono micro-label text-[var(--direct-muted)]">Direct answer · her verdict</span></h2>
        {counts.total > 0 && (
          <p className="meta-mono font-mono text-[11.5px] tabular-nums text-[var(--direct-muted)]">
            <span className="text-[var(--on-direct-verified)]">{counts.verified} verified</span>
            {' · '}
            <span className="text-[var(--on-direct-warning)]">{counts.weak} weak</span>
            {counts.scopeBreach > 0 && (
              <>
                {' · '}
                <span className="text-[var(--on-direct-warning)]">
                  {counts.scopeBreach} scope breach
                </span>
              </>
            )}
            {' · '}
            <span className="text-[var(--on-direct-danger)]">
              {counts.notFound + counts.failed} not found
              {counts.failed > 0 ? ` (${counts.failed} check failed)` : ''}
            </span>
            {` · ${counts.total} claims`}
          </p>
        )}
      </div>
      <div className="mt-2.5 grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_auto]">
        <p className="display-type max-w-[72ch] text-[23px] leading-[1.38] font-semibold text-[var(--direct-text)] md:text-[27px]">
          {renderDirectText(direct)}
        </p>
        {counts.total > 0 && (
          <dl aria-label="Verdict counts" className={`grid gap-x-6 self-start lg:border-l lg:border-[var(--direct-muted)] lg:pl-6 ${counts.scopeBreach > 0 ? 'grid-cols-4' : 'grid-cols-3'}`}>
            {[
              { n: counts.verified, label: 'Verified', colour: 'var(--on-direct-verified)' },
              { n: counts.weak, label: 'Weak', colour: 'var(--on-direct-warning)' },
              ...(counts.scopeBreach > 0
                ? [{ n: counts.scopeBreach, label: 'Scope breach', colour: 'var(--on-direct-warning)' }]
                : []),
              { n: counts.notFound + counts.failed, label: 'Not found', colour: 'var(--on-direct-danger)' },
            ].map((item, idx) => (
              <div key={item.label} className="checker-tick" style={{ ['--d' as string]: `${idx * 90}ms` }}>
                <dd className="display-type font-mono text-[44px] leading-none font-semibold tabular-nums" style={{ color: item.colour }}>
                  {item.n}
                </dd>
                <dt className="meta-mono micro-label mt-1.5 text-[var(--direct-muted)]">{item.label}</dt>
              </div>
            ))}
          </dl>
        )}
      </div>
      {directCheck && (
        <p className="meta-mono mt-2 font-mono text-[11px] tracking-[0.08em] text-[var(--direct-muted)] uppercase">
          {directCheck.label} · {checkBadge(directCheck)}
        </p>
      )}
      {citations.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {citations.map((index) => {
            const source = sources.find((s) => s.index === index);
            if (!source) return null;
            const open = openIndex === index;
            return (
              <button
                key={index}
                type="button"
                aria-expanded={open}
                onClick={() => setOpenIndex(open ? null : index)}
                className={`inline-flex min-h-[36px] items-center border px-2.5 font-mono text-[12px] tabular-nums transition-colors ${
                  open
                    ? 'border-[var(--direct-text)] bg-[var(--direct-text)] text-[var(--direct-bg)]'
                    : 'border-[var(--direct-muted)] text-[var(--direct-text)] hover:border-[var(--direct-text)]'
                }`}
              >
                [{index} · {getDomainLabel(source.domain)} · {source.kind ?? classifySource(source.domain, source.url)}]
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-4 border-t border-[var(--direct-muted)] pt-3">
        <VerdictStrip statuses={statuses} onDirect />
      </div>
      {openSource && (
        <blockquote className="mt-3 border-t border-[var(--direct-muted)] pt-3 font-mono text-[12.5px] leading-[1.7] text-[var(--direct-text)]">
          {(openSource.excerpt || openSource.snippet || '').trim() ||
            'No passage text was fetched for this source.'}
        </blockquote>
      )}
    </section>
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
 * one candidate: the claim's wrong figure is absent from the passage, and
 * the passage holds a single distinct figure with the same unit (or a
 * single year). Anything ambiguous gets the strike and the receipt, never
 * an invented correction.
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

interface PasteRow extends LedgerRowData {
  checkable: boolean;
}

function DiffSegment({
  row,
  cited,
  selected,
  onSelect,
}: {
  row: PasteRow;
  cited: SourceItem[];
  selected: boolean;
  onSelect: () => void;
}) {
  const status = row.check.status;
  /* Paste highlight ink: verified forest green, weak amber, and
     unverified / contradicted / scope-breach burnt orange (--accent).
     Not-checkable stays unhighlighted grey. */
  const ink =
    status === 'verified'
      ? 'var(--verified)'
      : status === 'weak'
        ? 'var(--warning)'
        : status === 'not-checkable'
          ? 'var(--text-faint)'
          : 'var(--accent)';
  const tag =
    status === 'verified'
      ? 'Verified'
      : status === 'contradicted'
        ? 'Check failed'
        : status === 'not-found'
          ? 'Not found'
          : status === 'scope-breach'
            ? 'Scope breach'
            : status === 'weak'
              ? 'Weak'
              : 'Not checkable';
  const highlightStyle: React.CSSProperties =
    status === 'not-checkable'
      ? {}
      : {
          backgroundColor: `color-mix(in srgb, ${ink} ${selected ? 30 : 17}%, transparent)`,
          boxShadow: `inset 0 -2px 0 ${ink}`,
          padding: '0 2px',
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone',
        };

  let body: React.ReactNode = row.claimText;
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
          <span className="font-mono text-[0.82em] font-medium" style={{ color: 'var(--verified)' }}>
            [{fix.correction}]
          </span>
          {row.claimText.slice(at + fix.wrong.raw.length)}
        </>
      );
    }
  }
  body = (
    <span className={`paste-claim-mark paste-claim-mark--${status}`} style={highlightStyle}>
      {body}
    </span>
  );

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      title={`${tag}. Tap to jump to its Trail 02 receipt.`}
      data-status={status}
      className={`paste-claim paste-claim--${status} text-left transition-colors hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)] ${
        selected ? 'paste-claim--selected outline-2 outline-[var(--accent)]' : ''
      } ${status === 'not-checkable' ? 'text-[var(--text-muted)]' : 'text-[var(--text)]'}`}
    >
      {body}
      <sup
        className="meta-mono ml-1 font-mono text-[9.5px] font-medium tracking-[0.08em] whitespace-nowrap uppercase"
        style={{ color: ink }}
      >
        {tag}
      </sup>
    </button>
  );
}

function DiffDocument({
  original,
  rows,
  sources,
  selectedKey,
  onSelect,
}: {
  original: string;
  rows: PasteRow[];
  sources: SourceItem[];
  selectedKey: string | null;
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
    if (!matchedAll) {
      return rows.map((row) => ({ text: row.claimText, row }));
    }
    if (cursor < original.length) out.push({ text: original.slice(cursor), row: null });
    return out;
  }, [original, rows]);

  return (
    <section aria-label="Pasted document with audit marks" className="instrument-frame border border-[var(--border-strong)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-[var(--border)] px-4 py-2 md:px-5">
        <h2><span className="meta-mono sec-code text-[var(--accent)]">Trail 01</span> <span className="meta-mono micro-label text-[var(--text-muted)]">Your document · claims</span></h2>
        <p className="meta-mono flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[var(--text-muted)]">
          <span><span aria-hidden="true" className="mr-1 inline-block h-[9px] w-[9px] align-[-1px]" style={{ backgroundColor: 'color-mix(in srgb, var(--verified) 45%, transparent)', boxShadow: 'inset 0 -2px 0 var(--verified)' }} />verified</span>
          <span><span aria-hidden="true" className="mr-1 inline-block h-[9px] w-[9px] align-[-1px]" style={{ backgroundColor: 'color-mix(in srgb, var(--warning) 45%, transparent)', boxShadow: 'inset 0 -2px 0 var(--warning)' }} />weak</span>
          <span><span aria-hidden="true" className="mr-1 inline-block h-[9px] w-[9px] align-[-1px]" style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 45%, transparent)', boxShadow: 'inset 0 -2px 0 var(--accent)' }} />not found / contradicted / scope</span>
        </p>
      </div>
      <div className="px-4 py-4 text-[16px] leading-[1.85] whitespace-pre-wrap md:px-5">
        {segments.map((segment, idx) =>
          segment.row ? (
            <React.Fragment key={`${segment.row.key}-${idx}`}>
              <DiffSegment
                row={{ ...segment.row, claimText: segment.text }}
                cited={segment.row.citations
                  .map((n) => sources.find((s) => s.index === n))
                  .filter((s): s is SourceItem => Boolean(s))}
                selected={selectedKey === segment.row.key}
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
      <p className="border-t border-[var(--border)] px-4 py-2 text-[12px] text-[var(--text-muted)] md:px-5">
        Tap a highlighted phrase to jump to its Trail 02 receipt
        <span className="lg:hidden"> below</span>
        <span className="hidden lg:inline"> on the right</span>. A correction is
        inserted only where the fetched passage holds exactly one figure with
        the same unit; otherwise the strike and receipt stand alone.
      </p>
    </section>
  );
}

/* ---------- Waiting tickers: real pipeline state only ---------- */

function WaitingLedger({ turn }: { turn: Turn }) {
  const domains = Array.from(new Set(turn.sources.map((s) => getDomainLabel(s.domain))));
  return (
    <div aria-live="polite" className="instrument-frame border border-[var(--border-strong)] bg-[var(--surface)]">
      <ColumnHeads />
      <ol>
        <li className="grid border-b border-[var(--border)] md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]">
          <div className="px-4 py-4">
            <p><span className="meta-mono sec-code text-[var(--accent)]">Trail 00</span> <span className="meta-mono micro-label text-[var(--text-faint)]">On the trail · live</span></p>
            <p className="mt-1.5 font-mono text-[12.5px] text-[var(--text)]">
              {turn.status === 'rewriting' && 'REWRITING QUERY'}
              {turn.status === 'searching' && 'SEARCHING LIVE SOURCES'}
              {turn.status === 'reading' && 'READING FETCHED SOURCES'}
              {turn.status === 'streaming' && 'WRITING CHECKED ANSWER'}
              <span aria-hidden="true" className="state-tick ml-2 inline-block h-[8px] w-[8px] bg-[var(--accent)]" />
            </p>
            {(() => {
              /* Live fetching steps. Counts are real pipeline state only:
                 queries actually rewritten, pages actually fetched,
                 claims actually extracted (paste) or sources in hand. */
              const activeStep =
                turn.status === 'reading' ? 1 : turn.status === 'streaming' ? 2 : 0;
              const claimCount = turn.claims?.length ?? 0;
              const steps = [
                `Searching live sources${turn.rewrittenQueries.length > 0 ? ` · ${turn.rewrittenQueries.length} ${turn.rewrittenQueries.length === 1 ? 'query' : 'queries'}` : ''}`,
                turn.sources.length > 0
                  ? `Reading ${turn.sources.length} ${turn.sources.length === 1 ? 'page' : 'pages'}`
                  : 'Reading pages',
                claimCount > 0
                  ? `Cross-checking ${claimCount} ${claimCount === 1 ? 'claim' : 'claims'}`
                  : turn.sources.length > 0
                    ? `Cross-checking against ${turn.sources.length} ${turn.sources.length === 1 ? 'source' : 'sources'}`
                    : 'Cross-checking claims',
              ];
              return (
                <ol aria-label="Fetching progress" className="fetch-steps mt-3 space-y-1">
                  {steps.map((label, idx) => {
                    const state = idx < activeStep ? 'done' : idx === activeStep ? 'active' : 'pending';
                    return (
                      <li
                        key={label}
                        aria-current={state === 'active' ? 'step' : undefined}
                        className={`fetch-step fetch-step--${state} meta-mono font-mono text-[12px] tabular-nums ${
                          state === 'active'
                            ? 'font-medium text-[var(--text)]'
                            : state === 'done'
                              ? 'text-[var(--text-soft)]'
                              : 'text-[var(--text-faint)]'
                        }`}
                      >
                        <span aria-hidden="true" className={state === 'done' ? 'text-[var(--verified)]' : state === 'active' ? 'text-[var(--accent)]' : undefined}>
                          {state === 'done' ? '[ok]' : state === 'active' ? '[..]' : '[  ]'}
                        </span>{' '}
                        {label}
                        {state === 'active' && (
                          <span aria-hidden="true" className="state-tick ml-2 inline-block h-[8px] w-[8px] bg-[var(--accent)]" />
                        )}
                      </li>
                    );
                  })}
                </ol>
              );
            })()}
            {turn.statusNote && (
              <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-soft)]">
                {turn.statusNote}
              </p>
            )}
            {turn.searchStatus && (
              <p className="mt-2 font-mono text-[11px] leading-relaxed text-[var(--text-muted)]">
                SEARCH {turn.searchStatus.providersTried.join(' -> ') || turn.searchStatus.provider}
                {turn.searchStatus.cached ? ' · CACHED' : ''}
                {turn.searchStatus.retries > 0 ? ` · ${turn.searchStatus.retries} RETRIES` : ''}
                {turn.searchStatus.route ? ` · ${turn.searchStatus.route.toUpperCase()} ROUTE` : ''}
              </p>
            )}
          </div>
          <Gutter status="weak" colour="var(--accent)" />
          <div className="bg-[var(--surface-subtle)] px-4 py-4 font-mono text-[12px] leading-[1.8] text-[var(--text-muted)]">
            {turn.rewrittenQueries.length === 0 && domains.length === 0 && (
              <p className="ticker-in">AWAITING SEARCH PLAN</p>
            )}
            {turn.rewrittenQueries.map((q, idx) => (
              <p key={`${q}-${idx}`} className="ticker-slide truncate" title={q}>
                <span className="text-[var(--accent)]">Q{idx + 1}</span> {q}
              </p>
            ))}
            {domains.map((domain) => (
              <p key={domain} className="ticker-slide truncate">
                <span className="text-[var(--verified)]">SRC</span> {domain}
              </p>
            ))}
          </div>
        </li>
        {[0, 1, 2].map((i) => (
          <li key={i} aria-hidden="true" className="relative grid overflow-hidden border-b border-[var(--border)] last:border-b-0 md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]">
            <span className="scan-line absolute right-0 left-0 top-0 z-[2] h-[2px] bg-[var(--accent)]" style={{ ['--scan' as string]: '76px', animationDelay: `${i * 280}ms` }} />
            <div className="px-4 py-4">
              <p className="font-mono text-[12px] tabular-nums text-[var(--text-faint)]">{String(i + 1).padStart(2, '0')} · CHECKING</p>
              <div className="mt-2.5 space-y-2">
                <span className="block h-[10px] w-4/5 bg-[var(--surface-subtle)]" />
                <span className="block h-[10px] w-3/5 bg-[var(--surface-subtle)]" />
              </div>
            </div>
            <Gutter status="weak" colour="var(--accent)" />
            <div className="bg-[var(--void)] px-4 py-4">
              <p className="meta-mono micro-label text-[var(--text-faint)]">Receipt pending</p>
              <div className="mt-2.5 space-y-2">
                <span className="block h-[10px] w-3/4 bg-[var(--surface-subtle)]" />
                <span className="block h-[10px] w-1/2 bg-[var(--surface-subtle)]" />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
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
    <div className="border border-[var(--warning-border)] bg-[var(--warning-subtle)] px-4 py-3.5">
      <p className="text-[14px] leading-relaxed text-[var(--text)]">
        The source filters returned zero sources. The filter was not dropped
        silently.
      </p>
      <button
        type="button"
        onClick={() => onRetry(turn.query)}
        className="mt-2.5 inline-flex min-h-[36px] items-center bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)]"
      >
        Retry without filters
      </button>
    </div>
  );
}

export function AnswerView({
  turn,
  onFeedback,
  onRunExtractive,
  followups = [],
  followupsDisabled = false,
  onFollowup,
  onRetryWithoutFilters,
  isLastTurn = false,
}: AnswerViewProps) {
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unverified'>('all');
  const [selectedPasteKey, setSelectedPasteKey] = useState<string | null>(null);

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
  const unusedCount = turn.sources.filter(
    (s) => !usedIndices.includes(s.index)
  ).length;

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
        indexLabel: String(idx + 1).padStart(2, '0'),
        claimText: claim.text,
        check,
        citations: claim.citations,
        checkable: claim.checkable,
      };
    });
  }, [turn.claims, turn.id, turn.kind, turn.sources]);

  const stepRows: LedgerRowData[] = useMemo(
    () =>
      audit.steps.map((step: AuditStep, idx) => ({
        key: `${turn.id}-step-${idx}`,
        indexLabel: String(idx + 1).padStart(2, '0'),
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

  /* Keyboard row navigation: j/k or arrows move, Enter inspects, Esc closes.
     Bonus only. Ignored while typing. */
  useEffect(() => {
    if (!isLastTurn) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-ledger-row="true"]'));
      if (rows.length === 0) return;
      const current = rows.findIndex((r) => r === document.activeElement || r.contains(document.activeElement));
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        rows[Math.min(rows.length - 1, current + 1)]?.focus();
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        rows[Math.max(0, current === -1 ? 0 : current - 1)]?.focus();
      }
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
        className="border border-[var(--danger-border)] bg-[var(--danger-subtle)] p-4 text-[13.5px] text-[var(--danger)]"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-2.5">
            <p className="meta-mono micro-label">Request failed</p>
            <p className="leading-relaxed text-[var(--text)]">
              {turn.errorMessage || 'An upstream error prevented answer generation.'}
            </p>
            {turn.needsKeyFallback && onRunExtractive && (
              <button
                type="button"
                onClick={() => onRunExtractive(turn.query)}
                className="inline-flex min-h-[36px] items-center bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)]"
              >
                Run extractive mode (live web sources, no LLM key)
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
  const isExtractive = turn.mode === 'extractive' && turn.kind !== 'paste';
  const filtersActive = Boolean(turn.filters?.officialOnly || turn.filters?.pastYear);
  const insufficient =
    turn.status === 'completed' && turn.kind !== 'paste' && turn.sources.length === 0;

  const visibleStepRows =
    filter === 'unverified'
      ? stepRows.filter((r) => r.check.status !== 'verified')
      : stepRows;
  const visiblePasteRows =
    filter === 'unverified'
      ? pasteRows.filter((r) => r.check.status !== 'verified')
      : pasteRows;
  const filterableCount = turn.kind === 'paste' ? pasteRows.length : stepRows.length;

  const selectPasteRow = (key: string) => {
    setSelectedPasteKey(key);
    setFilter('all');
    /* Jump to the matching Trail 02 receipt (right column on desktop,
       below the document on phones) and keep it highlighted. */
    requestAnimationFrame(() => {
      const el = document.getElementById(key);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };

  return (
    <div>
      {isWaitingForText ? (
        <WaitingLedger turn={turn} />
      ) : turn.kind === 'paste' && turn.claims ? (
        <div className="space-y-4">
          {turn.claimsCapped && (
            <p className="border border-[var(--warning-border)] bg-[var(--warning-subtle)] px-4 py-2.5 text-[12.5px] leading-relaxed text-[var(--text)]">
              Only the first {turn.claims.length} claims were checked. Paste a
              shorter passage to check the rest.
            </p>
          )}
          {/* Claim vs receipt split: document left, Trail 02 receipts
              right on desktop; stacked on phones. Left panel sticks and
              scrolls internally so long pastes stay beside receipts. */}
          <div className="paste-split grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="paste-doc-scroll min-w-0 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
          <DiffDocument
            original={turn.query}
            rows={pasteRows}
            sources={turn.sources}
            selectedKey={selectedPasteKey}
            onSelect={selectPasteRow}
          />
          </div>
          <section aria-label="Paste and check receipts" className="instrument-frame min-w-0 border border-[var(--border-strong)] bg-[var(--surface)]">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-[var(--border)] px-4 py-2">
              <h2><span className="meta-mono sec-code text-[var(--accent)]">Trail 02</span> <span className="meta-mono micro-label text-[var(--text-muted)]">Source receipts</span></h2>
              <p className="meta-mono font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
                {(() => {
                  const counts = countVerdicts(pasteRows.map((r) => r.check));
                  return `${counts.verified} verified · ${counts.weak} weak${counts.scopeBreach > 0 ? ` · ${counts.scopeBreach} scope breach` : ''} · ${counts.notFound + counts.failed} not found`;
                })()}
              </p>
            </div>
            <div className="border-b border-[var(--border)] px-4 py-2.5">
              <VerdictStrip statuses={pasteRows.map((r) => r.check.status)} />
            </div>
            <ol>
              {visiblePasteRows.map((row) => (
                <LedgerRow
                  key={row.key}
                  row={row}
                  sources={turn.sources}
                  searchedQueries={turn.rewrittenQueries}
                  highlighted={selectedPasteKey === row.key}
                  receiptOnly
                />
              ))}
            </ol>
            {visiblePasteRows.length === 0 && (
              <p className="px-4 py-4 text-[13px] text-[var(--text-muted)]">
                Every checked claim is verified. Switch to All to see the receipts.
              </p>
            )}
          </section>
          </div>
          {turn.sources.length === 0 && filtersActive && onRetryWithoutFilters && (
            <RetryWithoutFilters turn={turn} onRetry={onRetryWithoutFilters} />
          )}
        </div>
      ) : isExtractive ? (
        <section aria-label="Extractive answer" className="instrument-frame border border-[var(--border-strong)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] px-4 py-3">
            <h2><span className="meta-mono sec-code text-[var(--accent)]">Trail 01</span> <span className="meta-mono micro-label text-[var(--text-muted)]">Extractive mode · no LLM key</span></h2>
            <p className="mt-1.5 max-w-[78ch] text-[14px] leading-relaxed text-[var(--text-soft)]">
              No model wrote this. The passages below were fetched from live
              web sources for your question, shown as fetched. Add your own
              API key in Keys settings for a checked, written answer.
            </p>
          </div>
          {turn.sources.length > 0 ? (
            <>
              <ColumnHeads />
              <ol>
                {turn.sources.map((source, idx) => (
                  <LedgerRow
                    key={source.index}
                    row={{
                      key: `${turn.id}-src-${source.index}`,
                      indexLabel: String(idx + 1).padStart(2, '0'),
                      sectionLabel: 'Fetched source',
                      claimText: source.title,
                      claimNode: (
                        <p>
                          {source.title}
                          <span className="mt-1 block font-mono text-[12px] text-[var(--text-muted)]">
                            [{source.index} · {getDomainLabel(source.domain)}]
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
            </>
          ) : (
            <div className="px-4 py-4">
              <p className="meta-mono micro-label text-[var(--danger)]">Insufficient evidence</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--text)]">
                I do not know. Live web search returned zero accessible
                sources for this query, so nothing can be shown or checked.
              </p>
              {turn.rewrittenQueries.length > 0 && (
                <p className="meta-mono mt-2 font-mono text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Searched: {turn.rewrittenQueries.join(' · ')}
                </p>
              )}
            </div>
          )}
          {turn.sources.length === 0 && filtersActive && onRetryWithoutFilters && (
            <div className="border-t border-[var(--border)] p-4">
              <RetryWithoutFilters turn={turn} onRetry={onRetryWithoutFilters} />
            </div>
          )}
        </section>
      ) : (
        <div className="instrument-frame border border-[var(--border-strong)] bg-[var(--surface)]">
          {insufficient && (
            <div className="border-b border-[var(--danger-border)] bg-[var(--danger-subtle)] px-4 py-3.5">
              <p className="meta-mono micro-label text-[var(--danger)]">Insufficient evidence</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--text)]">
                I do not know. No source was fetched for this query, so no
                step below can be verified.
              </p>
              {turn.rewrittenQueries.length > 0 && (
                <p className="meta-mono mt-1.5 font-mono text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Searched: {turn.rewrittenQueries.join(' · ')}
                </p>
              )}
              {audit.change && (
                <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-soft)]">
                  What would settle this: {audit.change}
                </p>
              )}
            </div>
          )}

          {audit.premise && audit.premiseCheck && (
            <ol>
              <LedgerRow
                row={{
                  key: `${turn.id}-premise`,
                  indexLabel: '00',
                  sectionLabel: 'Premise rejected',
                  claimText: audit.premise,
                  claimNode: (
                    <MarkdownRenderer
                      markdown={audit.premise}
                      sources={[]}
                      highlightedSourceIndex={null}
                      onSelectSource={() => {}}
                    />
                  ),
                  check: audit.premiseCheck,
                  citations: audit.premiseCitations,
                  redInk: true,
                  gutterColour: 'var(--danger)',
                }}
                sources={turn.sources}
                searchedQueries={turn.rewrittenQueries}
              />
            </ol>
          )}

          {audit.direct && (
            <DirectBanner
              direct={audit.direct}
              directCheck={audit.directCheck}
              citations={audit.directCitations}
              sources={turn.sources}
              counts={countVerdicts(stepRows.map((r) => r.check))}
              statuses={stepRows.map((r) => r.check.status)}
            />
          )}

          {stepRows.length > 0 && (
            <section aria-label="Checked steps">
              <ColumnHeads />
              <ol>
                {visibleStepRows.map((row) => (
                  <LedgerRow
                    key={row.key}
                    row={row}
                    sources={turn.sources}
                    searchedQueries={turn.rewrittenQueries}
                  />
                ))}
              </ol>
              {visibleStepRows.length === 0 && (
                <p className="px-4 py-4 text-[13px] text-[var(--text-muted)]">
                  Every checked step is verified. Switch to All to see the rows.
                </p>
              )}
            </section>
          )}

          {audit.change && audit.changeCheck && (
            <ol>
              <LedgerRow
                row={{
                  key: `${turn.id}-change`,
                  indexLabel: 'Δ',
                  sectionLabel: 'What would change this answer',
                  claimText: audit.change,
                  claimNode: (
                    <MarkdownRenderer
                      markdown={audit.change}
                      sources={[]}
                      highlightedSourceIndex={null}
                      onSelectSource={() => {}}
                    />
                  ),
                  check: audit.changeCheck,
                  citations: audit.changeCitations,
                }}
                sources={turn.sources}
                searchedQueries={turn.rewrittenQueries}
              />
            </ol>
          )}

          {!audit.premise && !audit.direct && audit.steps.length === 0 && turn.answer && (
            <div className="px-4 py-4">
              <MarkdownRenderer
                markdown={turn.answer}
                sources={[]}
                highlightedSourceIndex={null}
                onSelectSource={() => {}}
              />
            </div>
          )}
          {turn.sources.length === 0 && filtersActive && onRetryWithoutFilters && (
            <div className="border-t border-[var(--border)] p-4">
              <RetryWithoutFilters turn={turn} onRetry={onRetryWithoutFilters} />
            </div>
          )}
        </div>
      )}

      {/* Mobile thumb bar: filter the ledger without scrolling to the top. */}
      {isLastTurn && turn.status === 'completed' && filterableCount > 1 && (
        <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 border-t-2 border-[var(--text)] bg-[var(--surface)] md:hidden">
          {(
            [
              { id: 'all', label: `All [${filterableCount}]` },
              {
                id: 'unverified',
                label: `Unverified [${
                  (turn.kind === 'paste' ? pasteRows : stepRows).filter(
                    (r) => r.check.status !== 'verified'
                  ).length
                }]`,
              },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={`min-h-[56px] font-mono text-[12px] tracking-[0.06em] uppercase transition-colors ${
                filter === option.id
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'text-[var(--text-muted)] active:bg-[var(--surface-subtle)]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {turn.status === 'completed' && (
        <section aria-label="Grounding" className="mt-4 border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-[var(--border)] px-4 py-2">
            <h2><span className="meta-mono sec-code text-[var(--accent)]">Trail 03</span> <span className="meta-mono micro-label text-[var(--text-muted)]">Grounding · where this came from</span></h2>
            <p className="meta-mono font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
              {turn.sources.length} fetched · {usedIndices.length} used · {unusedCount} unused
              {isExtractive ? ' · extractive' : ''}
              {turn.unsourcedWarning ? ' · unsourced' : ''}
              {turn.depth ? ` · ${turn.depth}` : ''}
              {turn.filters?.officialOnly ? ' · official only' : ''}
              {turn.filters?.pastYear ? ' · past year' : ''}
            </p>
          </div>
          {(turn.filters?.pastYear || turn.statusNote || turn.searchStatus) && (
            <div className="space-y-1 border-b border-[var(--border)] px-4 py-2.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
              {turn.filters?.pastYear && (
                <p>
                  Past-year filtering is exact with a Tavily key. On the
                  DuckDuckGo fallback, date filtering is limited.
                </p>
              )}
              {turn.searchStatus && <p className="font-mono text-[11.5px]">Search: {turn.searchStatus.providersTried.join(' -> ') || turn.searchStatus.provider}{turn.searchStatus.cached ? ' · cached' : ''}{turn.searchStatus.retries > 0 ? ` · ${turn.searchStatus.retries} retries` : ''}{turn.searchStatus.route ? ` · ${turn.searchStatus.route} route` : ''} · {turn.searchStatus.candidates} candidates · {turn.searchStatus.verified} verified</p>}
              {turn.statusNote && !turn.searchStatus && <p>{turn.statusNote}</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-3">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[36px] items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium whitespace-nowrap text-[var(--text)] transition-colors hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--verified)]" aria-hidden="true" />
                  <span className="text-[var(--verified)]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy answer</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onFeedback(turn.feedback === 'helpful' ? null : 'helpful')}
              aria-pressed={turn.feedback === 'helpful'}
              className={`inline-flex min-h-[36px] items-center gap-1.5 border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                turn.feedback === 'helpful'
                  ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Helpful</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onFeedback(turn.feedback === 'not_helpful' ? null : 'not_helpful')
              }
              aria-pressed={turn.feedback === 'not_helpful'}
              className={`inline-flex min-h-[36px] items-center gap-1.5 border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                turn.feedback === 'not_helpful'
                  ? 'border-[var(--danger)] bg-[var(--danger-subtle)] text-[var(--danger)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Not helpful</span>
            </button>
          </div>
          {onFollowup && followups.length > 0 && (
            <div className="border-t border-[var(--border)] px-4 pb-2">
              <FollowUps
                followups={followups}
                disabled={followupsDisabled}
                onSelect={onFollowup}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
