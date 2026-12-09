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
    <section aria-label="Follow-up questions" className="mt-5">
      <h3 className="mb-2 text-[12.5px] font-semibold text-[#475569]">
        Follow-up questions
      </h3>
      <div className="divide-y divide-[#E2E8F0] rounded-[6px] border border-[#E2E8F0] bg-[#FFFFFF]">
        {followups.map((question, idx) => (
          <button
            key={`${question}-${idx}`}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(question)}
            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[13.5px] text-[#0F172A] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="leading-snug">{question}</span>
            <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
          </button>
        ))}
      </div>
    </section>
  );
}
