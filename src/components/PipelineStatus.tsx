'use client';

import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { getDomainLabel } from '@/lib/citations';
import type { Turn } from '@/lib/types';

interface PipelineStatusProps {
  turn: Turn;
  /** Opens the API key settings (used by the no-sources Tavily hint). */
  onOpenKeySettings?: () => void;
}

/*
  Output v28: while a run is live, one quiet progress card. Once it
  finishes, this renders nothing: model, search, timing and source
  counts live once in the answer footer, not repeated above it.
  The only completed-state exception is the unsourced hint, which
  carries an action the footer cannot.
*/
export function PipelineStatus({ turn, onOpenKeySettings }: PipelineStatusProps) {
  const running = turn.status !== 'completed' && turn.status !== 'error';
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);

  const wrap = turn.kind === 'paste' ? 'mb-5' : 'mx-auto mb-5 max-w-[880px]';

  if (turn.status === 'completed') {
    if (!turn.unsourcedWarning) return null;
    return (
      <div className={`${wrap} rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-subtle)] px-5 py-4 text-[14px] leading-relaxed text-[var(--text)]`}>
        No fetched sources were found. On hosted deployments DuckDuckGo is
        often blocked. Add a free Tavily search key for reliable sources.{' '}
        {onOpenKeySettings && (
          <button
            type="button"
            onClick={onOpenKeySettings}
            className="font-semibold text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
          >
            Add it in Keys settings
          </button>
        )}
      </div>
    );
  }
  if (!running) return null;

  const queryCount = turn.rewrittenQueries.length;
  const sourceCount = turn.sources.length;
  const elapsedSec = Math.max(0, (nowMs - turn.createdAt) / 1000).toFixed(1);
  const domains = Array.from(new Set(turn.sources.map((s) => getDomainLabel(s.domain))));

  const steps = [
    { label: 'Understand the question', done: queryCount > 0 || turn.status !== 'rewriting', active: turn.status === 'rewriting' },
    { label: `Search live sources${queryCount ? ` · ${queryCount} ${queryCount === 1 ? 'query' : 'queries'}` : ''}`, done: turn.status === 'reading' || turn.status === 'streaming', active: turn.status === 'searching' },
    { label: `Read sources${sourceCount ? ` · ${sourceCount} fetched` : ''}`, done: turn.status === 'streaming', active: turn.status === 'reading' },
    { label: turn.depth === 'deep' ? 'Check, re-search gaps, write' : 'Check each claim, then write', done: false, active: turn.status === 'streaming' },
  ];

  return (
    <div
      aria-live="polite"
      className={`${wrap} rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-5 py-5 shadow-[var(--shadow-soft)] sm:px-6`}
    >
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-[13px] font-bold tracking-[0.08em] text-[var(--text-muted)] uppercase">
          Working
        </p>
        <p className="text-[13px] text-[var(--text-muted)] tabular-nums">{elapsedSec}s</p>
      </div>
      <ol aria-label="Progress" className="mt-3 space-y-2.5">
        {steps.map((step, idx) => (
          <li
            key={step.label}
            aria-current={step.active ? 'step' : undefined}
            className={`flex items-center gap-2.5 text-[14.5px] ${
              step.active
                ? 'font-semibold text-[var(--text)]'
                : step.done
                  ? 'text-[var(--text-soft)]'
                  : 'text-[var(--text-faint)]'
            }`}
          >
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
              style={{
                backgroundColor: step.done
                  ? 'color-mix(in srgb, var(--verified) 16%, transparent)'
                  : step.active
                    ? 'var(--accent-subtle)'
                    : 'var(--surface-subtle)',
                color: step.done
                  ? 'var(--verified)'
                  : step.active
                    ? 'var(--accent)'
                    : 'var(--text-faint)',
              }}
            >
              {step.done ? <Check className="h-3 w-3" /> : idx + 1}
            </span>
            {step.label}
            {step.active && (
              <span aria-hidden="true" className="state-tick h-2 w-2 rounded-full bg-[var(--accent)]" />
            )}
          </li>
        ))}
      </ol>
      {domains.length > 0 && (
        <p className="mt-4 border-t border-[var(--border)] pt-3 text-[13px] leading-relaxed text-[var(--text-muted)]">
          Sources so far: {domains.join(', ')}
        </p>
      )}
    </div>
  );
}
