'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { getDomainLabel } from '@/lib/citations';
import type { Turn } from '@/lib/types';

interface PipelineStatusProps {
  turn: Turn;
  /** Opens the API key settings (used by the no-sources Tavily hint). */
  onOpenKeySettings?: () => void;
}

/**
 * Mechanical state ticker. Stages tick [ok] / [..] / [  ], elapsed time
 * counts live while the pipeline runs, fetched domains tick in as real
 * sources arrive. No spinners, no shimmer, no fabricated progress.
 */
export function PipelineStatus({ turn, onOpenKeySettings }: PipelineStatusProps) {
  const [expanded, setExpanded] = useState(turn.status !== 'completed');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const running = turn.status !== 'completed' && turn.status !== 'error';

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(timer);
  }, [running]);

  const queryCount = turn.rewrittenQueries.length;
  const sourceCount = turn.sources.length;
  const elapsedMs = running
    ? Math.max(0, nowMs - turn.createdAt)
    : turn.elapsedMs;
  const elapsedSec =
    typeof elapsedMs === 'number' ? (elapsedMs / 1000).toFixed(1) : null;
  const ttftSec =
    typeof turn.firstTokenMs === 'number'
      ? (turn.firstTokenMs / 1000).toFixed(2)
      : null;
  const domains = Array.from(new Set(turn.sources.map((s) => getDomainLabel(s.domain))));

  let summaryText = 'REWRITING QUERY';
  if (turn.status === 'searching') {
    summaryText = `SEARCHING ${queryCount || 1} ${queryCount === 1 ? 'QUERY' : 'QUERIES'}`;
  } else if (turn.status === 'reading') {
    summaryText = `READING ${sourceCount} ${sourceCount === 1 ? 'SOURCE' : 'SOURCES'}`;
  } else if (turn.status === 'streaming') {
    summaryText = `CHECKING ${sourceCount} ${sourceCount === 1 ? 'SOURCE' : 'SOURCES'} · WRITING`;
  } else if (turn.status === 'completed') {
    summaryText = `FINISHED ${elapsedSec ?? '0.0'}S`;
  } else if (turn.status === 'error') {
    summaryText = 'REQUEST FAILED';
  }

  const steps = [
    {
      label: 'Rewrite',
      done: queryCount > 0 || turn.status !== 'rewriting',
      active: turn.status === 'rewriting',
    },
    {
      label: `Search ${queryCount || 1}`,
      done:
        turn.status === 'reading' ||
        turn.status === 'streaming' ||
        turn.status === 'completed',
      active: turn.status === 'searching',
    },
    {
      label: `Read ${sourceCount}`,
      done: turn.status === 'completed' || turn.status === 'streaming',
      active: turn.status === 'reading',
    },
    {
      label: turn.depth === 'deep' ? 'Deep re-search + write' : 'Check + write',
      done: turn.status === 'completed',
      active: turn.status === 'streaming',
    },
  ];

  return (
    <div className="instrument-frame mb-4 border border-[var(--border-strong)] bg-[var(--surface)]">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          )}
          <span
            aria-hidden="true"
            className={`h-[7px] w-[7px] shrink-0 ${running ? 'state-tick' : ''}`}
            style={{
              backgroundColor:
                turn.status === 'error'
                  ? 'var(--danger)'
                  : turn.status === 'completed'
                    ? turn.unsourcedWarning
                      ? 'var(--warning)'
                      : 'var(--verified)'
                    : 'var(--accent)',
            }}
          />
          <span className="truncate font-mono text-[12px] font-medium tracking-[0.06em] tabular-nums text-[var(--text)]">
            {summaryText}
          </span>
          {running && elapsedSec && (
            <span className="shrink-0 font-mono text-[12px] tabular-nums text-[var(--accent)]">
              T+{elapsedSec}s
            </span>
          )}
          {turn.status === 'completed' && (
            <span className="hidden shrink-0 font-mono text-[11.5px] tabular-nums text-[var(--text-muted)] sm:inline">
              {queryCount} {queryCount === 1 ? 'query' : 'queries'} · {sourceCount}{' '}
              {sourceCount === 1 ? 'source' : 'sources'}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 font-mono text-[11px] tracking-[0.06em] tabular-nums uppercase">
          {turn.mode === 'extractive' && turn.kind !== 'paste' && turn.status !== 'error' && (
            <span className="text-[var(--warning)]">Extractive</span>
          )}
          {turn.status === 'completed' && turn.unsourcedWarning && (
            <span className="text-[var(--warning)]">Unsourced</span>
          )}
          {turn.status === 'completed' &&
            !turn.unsourcedWarning &&
            turn.mode === 'llm' && (
              <span className="text-[var(--verified)]">Checked</span>
            )}
          {turn.status === 'error' && <span className="text-[var(--danger)]">Error</span>}
          {turn.depth && <span className="text-[var(--text-faint)]">{turn.depth}</span>}
        </span>
      </button>

      {/* Stage bus: nodes light in sequence from real pipeline state.
          Plain words under each node, elapsed timer large while running. */}
      <div className="flex items-center gap-4 border-t border-[var(--border)] px-3 py-2.5">
        <ol aria-label="Progress" className="relative flex flex-1 items-start">
          <span aria-hidden="true" className="absolute top-[6px] right-[6%] left-[6%] h-[3px] bg-[var(--border)]" />
          {steps.map((step) => (
            <li key={step.label} className="relative flex flex-1 flex-col items-center gap-1.5 text-center">
              <span
                aria-hidden="true"
                className={`relative z-[1] h-[13px] w-[13px] ${step.active ? 'stage-node-active' : ''}`}
                style={{
                  backgroundColor: step.done ? 'var(--verified)' : step.active ? 'var(--accent)' : 'var(--surface)',
                  border: `2px solid ${step.done ? 'var(--verified)' : step.active ? 'var(--accent)' : 'var(--border-strong)'}`,
                }}
              />
              <span className={`font-mono text-[10.5px] tracking-[0.04em] uppercase ${step.active ? 'font-semibold text-[var(--text)]' : step.done ? 'text-[var(--text-soft)]' : 'text-[var(--text-faint)]'}`}>
                {step.label}
              </span>
            </li>
          ))}
        </ol>
        {running && elapsedSec && (
          <p aria-label={`Elapsed ${elapsedSec} seconds`} className="shrink-0 text-right">
            <span className="display-type block font-mono text-[30px] leading-none font-semibold tabular-nums text-[var(--accent)]">
              {elapsedSec}s
            </span>
            <span className="micro-label text-[var(--text-faint)]">Elapsed</span>
          </p>
        )}
      </div>

      {expanded && (
        <div className="border-t border-[var(--border)] px-3.5 py-2.5">
          <ol className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {steps.map((step, idx) => (
              <li
                key={step.label}
                className="inline-flex items-center gap-1.5 font-mono text-[11.5px] tabular-nums"
              >
                <span
                  className={
                    step.done
                      ? 'text-[var(--verified)]'
                      : step.active
                        ? 'font-medium text-[var(--accent)]'
                        : 'text-[var(--text-faint)]'
                  }
                >
                  {step.done ? '[ok]' : step.active ? '[..]' : '[  ]'}
                </span>
                <span
                  className={
                    step.active
                      ? 'font-medium text-[var(--text)]'
                      : step.done
                        ? 'text-[var(--text-soft)]'
                        : 'text-[var(--text-faint)]'
                  }
                >
                  {step.label}
                </span>
                {idx < steps.length - 1 && (
                  <span aria-hidden="true" className="text-[var(--border-strong)]">
                    /
                  </span>
                )}
              </li>
            ))}
          </ol>

          {turn.statusNote && (
            <p
              className="mt-2 border-t border-[var(--border)] pt-2 text-[12.5px] leading-relaxed text-[var(--text-soft)]"
              aria-live="polite"
            >
              <span className="micro-label mr-2 text-[var(--accent)]">Deep pass</span>
              {turn.statusNote}
            </p>
          )}

          {turn.rewrittenQueries.length > 0 && (
            <div className="mt-2.5 border-t border-[var(--border)] pt-2">
              <p className="micro-label text-[var(--text-faint)]">Search queries run</p>
              <ul className="mt-1 space-y-0.5">
                {turn.rewrittenQueries.map((q, idx) => (
                  <li
                    key={`${q}-${idx}`}
                    className="ticker-slide flex items-start gap-2 font-mono text-[11.5px] text-[var(--text)]"
                  >
                    <span className="shrink-0 tabular-nums text-[var(--accent)]">
                      Q{idx + 1}
                    </span>
                    <span className="min-w-0">{q}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {domains.length > 0 && (
            <p className="mt-2 border-t border-[var(--border)] pt-2 font-mono text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              <span className="micro-label mr-2 text-[var(--text-faint)]">Fetched</span>
              {domains.join(' · ')}
            </p>
          )}

          {(ttftSec || turn.modelUsed || elapsedSec) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border)] pt-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {ttftSec && <span>First token {ttftSec}s</span>}
              {elapsedSec && <span>Total {elapsedSec}s</span>}
              {turn.modelUsed && <span>Model {turn.modelUsed}</span>}
              {turn.depth && <span>Depth {turn.depth}</span>}
              {turn.filters?.officialOnly && <span>Official only</span>}
              {turn.filters?.pastYear && <span>Past year</span>}
            </div>
          )}

          {turn.status === 'completed' && turn.unsourcedWarning && (
            <div className="mt-2 border-t border-[var(--border)] pt-2 text-[12.5px] leading-relaxed text-[var(--warning)]">
              No verified sources were found. On hosted deployments DuckDuckGo
              is often blocked. Add a free Tavily search key for reliable
              sources.{' '}
              {onOpenKeySettings && (
                <button
                  type="button"
                  onClick={onOpenKeySettings}
                  className="font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
                >
                  Add it in Keys settings
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
