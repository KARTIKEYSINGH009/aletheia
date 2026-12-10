'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { MarkdownRenderer } from '@/lib/markdown';
import type { FeedbackVote, Turn } from '@/lib/types';

interface AnswerViewProps {
  turn: Turn;
  highlightedSourceIndex: number | null;
  onSelectSource: (index: number) => void;
  onToggleSources: () => void;
  onFeedback: (vote: FeedbackVote) => void;
  onRunExtractive?: (query: string) => void;
}

export function AnswerView({
  turn,
  highlightedSourceIndex,
  onSelectSource,
  onToggleSources,
  onFeedback,
  onRunExtractive,
}: AnswerViewProps) {
  const [copied, setCopied] = useState(false);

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
        className="rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[13.5px] text-[#991B1B]"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
          <div className="space-y-2.5">
            <div className="font-semibold text-[#991B1B]">
              Unable to complete LLM synthesis
            </div>
            <p className="leading-relaxed text-[#7F1D1D]">
              {turn.errorMessage || 'An upstream error prevented answer generation.'}
            </p>
            {turn.needsKeyFallback && onRunExtractive && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onRunExtractive(turn.query)}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#0F766E] bg-[#0F766E] px-3 py-1.5 text-[12.5px] font-medium text-[#FFFFFF] transition-colors hover:bg-[#115E59]"
                >
                  Run clearly labelled extractive mode (live web sources)
                </button>
              </div>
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

  return (
    <div>
      {isWaitingForText ? (
        <div className="space-y-2.5 py-2" aria-live="polite">
          <div className="h-3.5 w-3/4 animate-pulse rounded bg-[#F1F5F9]" />
          <div className="h-3.5 w-full animate-pulse rounded bg-[#F1F5F9]" />
          <div className="h-3.5 w-5/6 animate-pulse rounded bg-[#F1F5F9]" />
          <p className="pt-1 text-[12.5px] text-[#64748B]">
            Searching live sources…
          </p>
        </div>
      ) : (
        <MarkdownRenderer
          markdown={turn.answer}
          sources={turn.sources}
          highlightedSourceIndex={highlightedSourceIndex}
          onSelectSource={onSelectSource}
        />
      )}

      {turn.status === 'completed' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#334155] whitespace-nowrap transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                  <span className="text-[#15803D]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                onFeedback(turn.feedback === 'helpful' ? null : 'helpful')
              }
              aria-pressed={turn.feedback === 'helpful'}
              className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                turn.feedback === 'helpful'
                  ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              <ThumbsUp className="h-3.5 w-3.5" />
              <span>Helpful</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onFeedback(turn.feedback === 'not_helpful' ? null : 'not_helpful')
              }
              aria-pressed={turn.feedback === 'not_helpful'}
              className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                turn.feedback === 'not_helpful'
                  ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              <ThumbsDown className="h-3.5 w-3.5" />
              <span>Not helpful</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleSources}
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 font-mono text-[12px] font-medium tabular-nums text-[#334155] whitespace-nowrap transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA] hover:text-[#0F766E]"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>
              {turn.sources.length}{' '}
              {turn.sources.length === 1 ? 'source' : 'sources'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
