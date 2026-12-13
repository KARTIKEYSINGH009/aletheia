'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Search,
  XCircle,
} from 'lucide-react';
import type { Turn } from '@/lib/types';

interface PipelineStatusProps {
  turn: Turn;
  /** Opens the API key settings (used by the no-sources Tavily hint). */
  onOpenKeySettings?: () => void;
}

export function PipelineStatus({ turn, onOpenKeySettings }: PipelineStatusProps) {
  const [expanded, setExpanded] = useState(turn.status !== 'completed');

  const queryCount = turn.rewrittenQueries.length;
  const sourceCount = turn.sources.length;
  const elapsedSec =
    typeof turn.elapsedMs === 'number'
      ? (turn.elapsedMs / 1000).toFixed(1)
      : null;
  const ttftSec =
    typeof turn.firstTokenMs === 'number'
      ? (turn.firstTokenMs / 1000).toFixed(2)
      : null;

  let summaryText = 'Rewriting query';
  if (turn.status === 'searching') {
    summaryText = `Searching ${queryCount || 1} ${queryCount === 1 ? 'query' : 'queries'}`;
  } else if (turn.status === 'reading') {
    summaryText = `Reading ${sourceCount} ${sourceCount === 1 ? 'source' : 'sources'}`;
  } else if (turn.status === 'streaming') {
    summaryText = `Reading ${sourceCount} ${sourceCount === 1 ? 'source' : 'sources'} — Synthesizing`;
  } else if (turn.status === 'completed') {
    summaryText = `Finished ${elapsedSec ?? '0.0'}s`;
  } else if (turn.status === 'error') {
    summaryText = 'Request failed';
  }

  const steps = [
    {
      label: 'Rewriting query',
      done: queryCount > 0 || turn.status !== 'rewriting',
      active: turn.status === 'rewriting',
    },
    {
      label: `Searching ${queryCount || 1} ${queryCount === 1 ? 'query' : 'queries'}`,
      done:
        turn.status === 'reading' ||
        turn.status === 'streaming' ||
        turn.status === 'completed',
      active: turn.status === 'searching',
    },
    {
      label: `Reading ${sourceCount} ${sourceCount === 1 ? 'source' : 'sources'}`,
      done: turn.status === 'completed' || turn.status === 'streaming',
      active: turn.status === 'reading',
    },
    {
      label: elapsedSec ? `Finished ${elapsedSec}s` : 'Synthesizing answer',
      done: turn.status === 'completed',
      active: turn.status === 'streaming',
    },
  ];

  return (
    <div className="mb-4 rounded-[3px] border border-[var(--border)] bg-[var(--surface-subtle)]">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12.5px] transition-colors hover:bg-[var(--surface-subtle)]"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          )}

          {turn.status === 'completed' && !turn.unsourcedWarning && (
            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--verified)]" />
          )}
          {turn.status === 'completed' && turn.unsourcedWarning && (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
          )}
          {turn.status === 'error' && (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
          )}
          {turn.status !== 'completed' && turn.status !== 'error' && (
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          )}

          <span className="truncate font-mono text-[12px] font-medium tabular-nums text-[var(--text)]">
            {summaryText}
          </span>

          {turn.status === 'completed' && (
            <span className="hidden text-[12px] text-[var(--text-muted)] sm:inline">
              · {queryCount} {queryCount === 1 ? 'query' : 'queries'} · {sourceCount}{' '}
              {sourceCount === 1 ? 'source' : 'sources'}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
          {turn.mode === 'extractive' && turn.status !== 'error' && (
            <span className="text-[var(--warning)]">Extractive</span>
          )}
          {turn.status === 'completed' && turn.unsourcedWarning && (
            <span className="text-[var(--warning)]">Unsourced</span>
          )}
          {turn.status === 'completed' &&
            !turn.unsourcedWarning &&
            turn.mode === 'llm' && (
              <span className="text-[var(--accent)]">Checked</span>
            )}
          {turn.status === 'error' && (
            <span className="text-[var(--danger)]">Error</span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-[var(--border)] px-3.5 py-2.5 text-[12px]">
          <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-muted)]">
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

          {turn.rewrittenQueries.length > 0 && (
            <div className="mt-2.5 border-t border-[var(--border)] pt-2">
              <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                Rewritten search queries
              </div>
              <ul className="space-y-1">
                {turn.rewrittenQueries.map((q, idx) => (
                  <li
                    key={`${q}-${idx}`}
                    className="flex items-start gap-2 font-mono text-[11.5px] text-[var(--text)]"
                  >
                    <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                      {idx + 1}.
                    </span>
                    <span>{q}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(ttftSec || turn.modelUsed) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--border)] pt-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {ttftSec && <span>First token: {ttftSec}s</span>}
              {elapsedSec && <span>Total: {elapsedSec}s</span>}
              {turn.modelUsed && <span>Model: {turn.modelUsed}</span>}
            </div>
          )}

          {turn.status === 'completed' && turn.unsourcedWarning && (
            <div className="mt-2 border-t border-[var(--border)] pt-2 text-[12px] leading-relaxed text-[var(--warning)]">
              No verified sources were found. On hosted deployments DuckDuckGo
              is often blocked — add a free Tavily search key for reliable
              sources.{' '}
              {onOpenKeySettings && (
                <button
                  type="button"
                  onClick={onOpenKeySettings}
                  className="font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
                >
                  Add it in Your API key settings
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
