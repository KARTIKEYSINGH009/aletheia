'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { parseAuditAnswer, usedSourceIndices, type AuditStep } from '@/lib/audit';
import { getDomainLabel, isSafeHttpUrl } from '@/lib/citations';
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
}

function BandLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-3 flex items-center gap-3 text-[11px] font-semibold tracking-[0.13em] text-[var(--text-muted)] uppercase">
      <span>{children}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-[var(--border)]" />
    </h2>
  );
}

/** Plain text with **bold** kept, for the dark Direct Answer block. */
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

function EvidenceDrawer({ source }: { source: SourceItem }) {
  const passage = (source.excerpt || source.snippet || '').trim();
  return (
    <div className="mt-3 border-l-2 border-[var(--accent)] bg-[var(--surface-subtle)] px-4 py-3.5">
      <p className="text-[11px] font-semibold tracking-[0.08em] text-[var(--text-muted)] uppercase">
        Fetched passage
      </p>
      {passage ? (
        <blockquote className="font-display mt-2 text-[16px] leading-[1.6] text-[var(--text)]">
          {passage}
        </blockquote>
      ) : (
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
          No passage text was fetched for this source.
        </p>
      )}
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--border)] pt-2.5 text-[12px] text-[var(--text-muted)]">
        <span className="font-medium text-[var(--text)]">{source.title}</span>
        <span className="font-mono">{getDomainLabel(source.domain)}</span>
        {isSafeHttpUrl(source.url) && (
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
          >
            Open source
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </p>
    </div>
  );
}

function CitationButtons({
  citations,
  sources,
  openIndex,
  onToggle,
  idPrefix,
}: {
  citations: number[];
  sources: SourceItem[];
  openIndex: number | null;
  onToggle: (index: number) => void;
  idPrefix: string;
}) {
  if (citations.length === 0) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {citations.map((index) => {
        const source = sources.find((s) => s.index === index);
        if (!source) return null;
        const open = openIndex === index;
        return (
          <button
            key={index}
            type="button"
            aria-expanded={open}
            aria-controls={`${idPrefix}-evidence-${index}`}
            onClick={() => onToggle(index)}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[3px] border px-3 py-1.5 font-mono text-[12.5px] font-medium tabular-nums transition-colors ${
              open
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]'
                : 'border-[var(--accent-border)] bg-[var(--surface)] text-[var(--accent)] hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)] active:bg-[var(--accent-subtle)]'
            }`}
          >
            {open ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            [{index} · {getDomainLabel(source.domain)}]
          </button>
        );
      })}
    </div>
  );
}

function StepRow({
  step,
  position,
  sources,
  turnId,
}: {
  step: AuditStep;
  position: number;
  sources: SourceItem[];
  turnId: string;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const idPrefix = `${turnId}-step-${position}`;
  const openSource =
    openIndex !== null ? sources.find((s) => s.index === openIndex) : undefined;

  return (
    <li className="border-t border-[var(--border)] py-4 first:border-t-0 first:pt-1">
      <div className="flex items-start gap-3">
        <span className="w-7 shrink-0 pt-1 font-mono text-[12.5px] font-medium tabular-nums text-[var(--accent)]">
          {String(position).padStart(2, '0')}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[15.5px] leading-[1.65] text-[var(--text)] [&_p]:my-0 [&_p]:text-[15.5px]">
            <MarkdownRenderer
              markdown={step.text}
              sources={[]}
              highlightedSourceIndex={null}
              onSelectSource={() => {}}
            />
          </div>
          <p
            className={`mt-2 text-[11px] font-semibold tracking-[0.09em] uppercase ${
              step.verified ? 'text-[var(--verified)]' : 'text-[var(--warning)]'
            }`}
          >
            {step.verified ? 'Verified' : 'Not found in fetched sources'}
          </p>
          <CitationButtons
            citations={step.citations}
            sources={sources}
            openIndex={openIndex}
            onToggle={(index) =>
              setOpenIndex((prev) => (prev === index ? null : index))
            }
            idPrefix={idPrefix}
          />
          {openSource && (
            <div id={`${idPrefix}-evidence-${openSource.index}`}>
              <EvidenceDrawer source={openSource} />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

export function AnswerView({
  turn,
  onFeedback,
  onRunExtractive,
  followups = [],
  followupsDisabled = false,
  onFollowup,
}: AnswerViewProps) {
  const [copied, setCopied] = useState(false);
  const [premiseOpen, setPremiseOpen] = useState<number | null>(null);
  const [directOpen, setDirectOpen] = useState<number | null>(null);

  const audit = useMemo(
    () => parseAuditAnswer(turn.answer, turn.sources),
    [turn.answer, turn.sources]
  );
  const usedIndices = useMemo(
    () =>
      turn.mode === 'extractive'
        ? turn.sources.map((s) => s.index)
        : usedSourceIndices(turn.answer, turn.sources),
    [turn.answer, turn.mode, turn.sources]
  );
  const unusedCount = turn.sources.filter(
    (s) => !usedIndices.includes(s.index)
  ).length;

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
        className="rounded-[3px] border border-[var(--danger-border)] bg-[var(--danger-subtle)] p-4 text-[13.5px] text-[var(--danger)]"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-2.5">
            <div className="font-semibold">Unable to complete LLM synthesis</div>
            <p className="leading-relaxed">
              {turn.errorMessage || 'An upstream error prevented answer generation.'}
            </p>
            {turn.needsKeyFallback && onRunExtractive && (
              <button
                type="button"
                onClick={() => onRunExtractive(turn.query)}
                className="inline-flex min-h-[36px] items-center rounded-[3px] bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)]"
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
      turn.status === 'reading');
  const isExtractive = turn.mode === 'extractive';
  const premiseSource =
    premiseOpen !== null
      ? turn.sources.find((s) => s.index === premiseOpen)
      : undefined;
  const directSource =
    directOpen !== null
      ? turn.sources.find((s) => s.index === directOpen)
      : undefined;

  return (
    <div>
      {isWaitingForText ? (
        <p className="py-2 text-[13.5px] text-[var(--text-muted)]" aria-live="polite">
          Searching live sources, then checking each step against them.
        </p>
      ) : isExtractive ? (
        <section aria-label="Extractive answer">
          <BandLabel>Extractive mode · no LLM key</BandLabel>
          <div className="border-l-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-3.5">
            <p className="text-[15px] leading-[1.65] text-[var(--text)]">
              No model wrote this. The passages below were fetched from live
              web sources for your question, shown as fetched. Add your own
              API key in Keys settings for a checked, written answer.
            </p>
          </div>
          {turn.sources.length > 0 ? (
            <ol className="mt-2">
              {turn.sources.map((source, idx) => (
                <li
                  key={source.index}
                  className="border-t border-[var(--border)] py-4 first:border-t-0"
                >
                  <div className="flex items-start gap-3">
                    <span className="w-7 shrink-0 pt-1 font-mono text-[12.5px] font-medium tabular-nums text-[var(--accent)]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        {source.title}
                      </p>
                      <p className="mt-0.5 font-mono text-[12px] text-[var(--text-muted)]">
                        [{source.index} · {getDomainLabel(source.domain)}]
                      </p>
                      <blockquote className="font-display mt-2 text-[16px] leading-[1.6] text-[var(--text)]">
                        {(source.excerpt || source.snippet || '').trim() ||
                          'No passage text was fetched for this source.'}
                      </blockquote>
                      {isSafeHttpUrl(source.url) && (
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex min-h-[32px] items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
                        >
                          Open source
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 border-l-2 border-[var(--warning)] bg-[var(--surface)] px-4 py-3.5 text-[15px] leading-[1.65] text-[var(--text)]">
              I do not know. Live web search returned zero accessible sources
              for this query, so nothing can be shown or checked. Try
              rephrasing the question.
            </p>
          )}
        </section>
      ) : (
        <div className="space-y-8">
          {audit.premise && (
            <section aria-label="Premise check">
              <BandLabel>Premise check</BandLabel>
              <div className="border-l-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-3.5">
                <div className="text-[15.5px] leading-[1.65] text-[var(--text)] [&_p]:my-0 [&_p]:text-[15.5px]">
                  <MarkdownRenderer
                    markdown={audit.premise}
                    sources={[]}
                    highlightedSourceIndex={null}
                    onSelectSource={() => {}}
                  />
                </div>
                <CitationButtons
                  citations={audit.premiseCitations}
                  sources={turn.sources}
                  openIndex={premiseOpen}
                  onToggle={(index) =>
                    setPremiseOpen((prev) => (prev === index ? null : index))
                  }
                  idPrefix={`${turn.id}-premise`}
                />
                {premiseSource && (
                  <div id={`${turn.id}-premise-evidence-${premiseSource.index}`}>
                    <EvidenceDrawer source={premiseSource} />
                  </div>
                )}
              </div>
            </section>
          )}

          {audit.direct && (
            <section aria-label="Direct answer">
              <BandLabel>Direct answer</BandLabel>
              <div className="rounded-[3px] bg-[var(--direct-bg)] px-5 py-4">
                <p className="font-display text-[19px] leading-[1.5] text-[var(--direct-text)]">
                  {renderDirectText(audit.direct)}
                </p>
              </div>
              <CitationButtons
                citations={audit.directCitations}
                sources={turn.sources}
                openIndex={directOpen}
                onToggle={(index) =>
                  setDirectOpen((prev) => (prev === index ? null : index))
                }
                idPrefix={`${turn.id}-direct`}
              />
              {directSource && (
                <div id={`${turn.id}-direct-evidence-${directSource.index}`}>
                  <EvidenceDrawer source={directSource} />
                </div>
              )}
            </section>
          )}

          {audit.steps.length > 0 && (
            <section aria-label="Checked steps">
              <BandLabel>Checked steps</BandLabel>
              <ol>
                {audit.steps.map((step, idx) => (
                  <StepRow
                    key={`${turn.id}-step-${idx}`}
                    step={step}
                    position={idx + 1}
                    sources={turn.sources}
                    turnId={turn.id}
                  />
                ))}
              </ol>
            </section>
          )}

          {!audit.premise && !audit.direct && audit.steps.length === 0 && turn.answer && (
            <MarkdownRenderer
              markdown={turn.answer}
              sources={[]}
              highlightedSourceIndex={null}
              onSelectSource={() => {}}
            />
          )}
        </div>
      )}

      {turn.status === 'completed' && (
        <section
          aria-label="Grounding"
          className="mt-8 border-t border-[var(--border)] pt-5"
        >
          <BandLabel>Grounding</BandLabel>
          <p className="font-mono text-[12.5px] tabular-nums text-[var(--text-muted)]">
            {turn.sources.length}{' '}
            {turn.sources.length === 1 ? 'source' : 'sources'} fetched ·{' '}
            {usedIndices.length} used · {unusedCount} unused
            {isExtractive ? ' · extractive, no LLM' : ''}
            {turn.unsourcedWarning ? ' · unsourced' : ''}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium whitespace-nowrap text-[var(--text)] transition-colors hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <span className="text-[var(--accent)]">Copied</span>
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
              onClick={() =>
                onFeedback(turn.feedback === 'helpful' ? null : 'helpful')
              }
              aria-pressed={turn.feedback === 'helpful'}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-[3px] border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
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
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-[3px] border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                turn.feedback === 'not_helpful'
                  ? 'border-[var(--danger)] bg-[var(--danger-subtle)] text-[var(--danger)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Not helpful</span>
            </button>
          </div>

          {onFollowup && (
            <FollowUps
              followups={followups}
              disabled={followupsDisabled}
              onSelect={onFollowup}
            />
          )}
        </section>
      )}
    </div>
  );
}
