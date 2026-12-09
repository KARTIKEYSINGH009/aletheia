'use client';

import React, { useState } from 'react';
import { ArrowRight, Square } from 'lucide-react';
import type { ModelOption } from '@/lib/types';

interface AskBoxProps {
  variant: 'home' | 'followup';
  models: ModelOption[];
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  isStreaming: boolean;
  onSubmit: (query: string) => void;
  onStop?: () => void;
  placeholder?: string;
}

export function AskBox({
  variant,
  models,
  selectedModel,
  onModelChange,
  isStreaming,
  onSubmit,
  onStop,
  placeholder,
}: AskBoxProps) {
  const [value, setValue] = useState('');

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || isStreaming) return;
    setValue('');
    onSubmit(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const isHome = variant === 'home';

  return (
    <form
      onSubmit={handleSubmit}
      className={`w-full rounded-[6px] border border-[#CBD5E1] bg-[#FFFFFF] transition-colors focus-within:border-[#0F766E] ${
        isHome ? 'p-3' : 'p-2'
      }`}
    >
      <label htmlFor={`ask-input-${variant}`} className="sr-only">
        {isHome ? 'Ask a research question' : 'Ask a follow-up question'}
      </label>
      <textarea
        id={`ask-input-${variant}`}
        rows={isHome ? 3 : 1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={isStreaming}
        placeholder={
          placeholder ??
          (isHome
            ? 'Ask any factual, technical, or current-events question...'
            : 'Ask a follow-up question in this thread...')
        }
        className={`w-full resize-none bg-transparent text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none disabled:opacity-60 ${
          isHome ? 'text-[15px] leading-relaxed' : 'px-1.5 py-1 text-[14px] leading-normal'
        }`}
      />

      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          isHome ? 'mt-2 border-t border-[#E2E8F0] pt-2.5' : 'mt-1.5 pt-1'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <label
            htmlFor={`model-select-${variant}`}
            className="text-[11.5px] font-medium text-[#64748B] whitespace-nowrap"
          >
            Model
          </label>
          <select
            id={`model-select-${variant}`}
            value={selectedModel}
            onChange={(e) => onModelChange(e.target.value)}
            disabled={isStreaming}
            className="max-w-[270px] truncate rounded-[4px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 font-mono text-[11.5px] text-[#0F172A] focus:border-[#0F766E] focus:outline-none disabled:opacity-60"
          >
            {models.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
                {!opt.available ? ' (key not set)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isStreaming && onStop ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#CBD5E1] bg-[#F1F5F9] px-3 py-1.5 text-[12.5px] font-medium text-[#0F172A] whitespace-nowrap transition-colors hover:bg-[#E2E8F0]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim() || isStreaming}
              className="inline-flex items-center gap-1.5 rounded-[5px] bg-[#0F766E] px-3.5 py-1.5 text-[12.5px] font-medium text-[#FFFFFF] whitespace-nowrap transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B]"
            >
              <span>{isHome ? 'Ask' : 'Send'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
