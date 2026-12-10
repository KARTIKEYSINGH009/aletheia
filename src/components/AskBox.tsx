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
  /** Where the key for the selected model comes from. */
  keySource?: 'yours' | 'server' | 'none';
  onOpenKeySettings?: () => void;
  /**
   * When set, the Ask button is disabled and this one-line hint is shown
   * under the box, so the user always knows why they cannot ask yet.
   */
  disabledReason?: string | null;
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
  keySource = 'none',
  onOpenKeySettings,
  disabledReason = null,
}: AskBoxProps) {
  const [value, setValue] = useState('');

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || isStreaming || disabledReason) return;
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
  const askBlocked = Boolean(disabledReason);

  return (
    <div className="w-full">
    <form
      onSubmit={handleSubmit}
      className={`w-full rounded-[8px] border bg-[#FFFFFF] transition-shadow focus-within:border-[#0F766E] focus-within:shadow-[0_0_0_1px_#0F766E,0_16px_40px_-20px_rgba(15,23,42,0.35)] ${
        askBlocked ? 'border-[#E2E8F0]' : 'border-[#CBD5E1] shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
      } ${isHome ? 'p-4' : 'p-2'}`}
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
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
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
            className="max-w-[170px] truncate rounded-[4px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 font-mono text-[11.5px] text-[#0F172A] focus:border-[#0F766E] focus:outline-none disabled:opacity-60 min-[420px]:max-w-[270px]"
          >
            {models.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
                {!opt.available ? ' (key not set)' : ''}
              </option>
            ))}
          </select>
          {selectedModel !== 'extractive:live' && (
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-medium ${
                keySource === 'yours'
                  ? 'text-[#0F766E]'
                  : keySource === 'server'
                    ? 'text-[#64748B]'
                    : 'text-[#B45309]'
              }`}
              title={
                keySource === 'yours'
                  ? 'Using your own API key, stored in this browser'
                  : keySource === 'server'
                    ? 'Using the server API key'
                    : 'No API key for this provider'
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  keySource === 'yours'
                    ? 'bg-[#0F766E]'
                    : keySource === 'server'
                      ? 'bg-[#94A3B8]'
                      : 'bg-[#D97706]'
                }`}
              />
              {keySource === 'yours'
                ? 'Your key'
                : keySource === 'server'
                  ? 'Server key'
                  : 'No key'}
            </span>
          )}
          {selectedModel !== 'extractive:live' &&
            keySource === 'none' &&
            onOpenKeySettings && (
              <button
                type="button"
                onClick={onOpenKeySettings}
                className="whitespace-nowrap text-[11.5px] font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59]"
              >
                Add your key
              </button>
            )}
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
              disabled={!value.trim() || isStreaming || askBlocked}
              title={askBlocked ? disabledReason ?? undefined : undefined}
              className="inline-flex items-center gap-1.5 rounded-[5px] bg-[#0F766E] px-3.5 py-1.5 text-[12.5px] font-medium text-[#FFFFFF] whitespace-nowrap transition-colors hover:bg-[#115E59] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B]"
            >
              <span>{isHome ? 'Ask' : 'Send'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </form>
    {askBlocked && (
      <p className="mt-2 px-1 text-[12.5px] leading-relaxed text-[#92400E]">
        {disabledReason}{' '}
        {onOpenKeySettings && (
          <button
            type="button"
            onClick={onOpenKeySettings}
            className="font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59]"
          >
            Add your key
          </button>
        )}
      </p>
    )}
    </div>
  );
}
