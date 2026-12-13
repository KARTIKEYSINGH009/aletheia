'use client';

import React from 'react';
import { CornerDownRight } from 'lucide-react';

interface FollowUpsProps {
  followups: string[];
  disabled?: boolean;
  onSelect: (question: string) => void;
}

export function FollowUps({ followups, disabled, onSelect }: FollowUpsProps) {
  if (!followups || followups.length === 0) return null;

  return (
    <section aria-label="Follow-up questions" className="mt-7">
      <h3 className="mb-1 flex items-center gap-3 text-[11px] font-semibold tracking-[0.13em] text-[var(--text-muted)] uppercase">
        <span>Follow-up questions</span>
        <span aria-hidden="true" className="h-px flex-1 bg-[var(--border)]" />
      </h3>
      <div>
        {followups.map((question, idx) => (
          <button
            key={`${question}-${idx}`}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(question)}
            style={{ ['--d' as string]: `${idx * 70}ms` }}
            className="followup-in flex min-h-[48px] w-full items-center justify-between gap-3 border-b border-[var(--border)] px-1 py-3 text-left text-[14.5px] text-[var(--text)] transition-colors hover:text-[var(--accent)] active:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="leading-snug">{question}</span>
            <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-faint)]" />
          </button>
        ))}
      </div>
    </section>
  );
}
