'use client';

import React, { useState } from 'react';
import { ArrowRight, Square } from 'lucide-react';

interface AskBoxProps {
  variant: 'home' | 'followup';
  selectedModel: string;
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
  submitLabel?: string;
  rows?: number;
  submitOnEnter?: boolean;
}

export function AskBox({
  variant,
  selectedModel,
  isStreaming,
  onSubmit,
  onStop,
  placeholder,
  keySource = 'none',
  onOpenKeySettings,
  disabledReason = null,
  submitLabel,
  rows,
  submitOnEnter = true,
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
    if (e.key === 'Enter' && !e.shiftKey && submitOnEnter) {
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
      className={`ask-frame w-full border bg-[var(--surface)] transition-colors focus-within:border-[var(--accent)] ${
        askBlocked ? 'border-[var(--border)]' : 'border-[var(--border-strong)]'
      } ${isHome ? 'px-4 pt-4 pb-3' : 'px-2.5 pt-2 pb-2'}`}
    >
      <label htmlFor={`ask-input-${variant}`} className="sr-only">
        {isHome ? 'Ask a research question' : 'Ask a follow-up question'}
      </label>
      <textarea
        id={`ask-input-${variant}`}
        rows={rows ?? (isHome ? 3 : 1)}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={isStreaming}
        placeholder={
          placeholder ??
          (isHome
            ? 'Ask any factual question. Every step gets checked against live sources...'
            : 'Ask a follow-up question in this thread...')
        }
        className={`w-full resize-none bg-transparent text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none disabled:opacity-60 ${
          isHome ? 'text-[16px] leading-[1.55]' : 'px-1 py-1 text-[14.5px] leading-normal'
        }`}
      />

      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          isHome ? 'mt-3 border-t border-[var(--border)] pt-3' : 'mt-1.5 border-t border-[var(--border)] pt-2'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {selectedModel === 'extractive:live' && (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap text-[var(--text-muted)]">
              <span className="h-[7px] w-[7px] bg-[var(--text-faint)]" />
              Extractive · no LLM key needed
            </span>
          )}
          {selectedModel !== 'extractive:live' && (
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-medium ${
                keySource === 'yours'
                  ? 'text-[var(--accent)]'
                  : keySource === 'server'
                    ? 'text-[var(--text-muted)]'
                    : 'text-[var(--warning)]'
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
                className={`h-[7px] w-[7px] ${
                  keySource === 'yours'
                    ? 'bg-[var(--accent)]'
                    : keySource === 'server'
                      ? 'bg-[var(--text-faint)]'
                      : 'bg-[var(--warning)]'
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
                className="whitespace-nowrap text-[11.5px] font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
              >
                Add your key
              </button>
            )}
        </div>

        <span className="micro-label hidden shrink-0 text-[var(--text-faint)] min-[560px]:inline">
          {submitOnEnter ? 'Enter to run · Shift+Enter new line' : 'Button to run'}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          {isStreaming && onStop ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex h-9 items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-[13px] font-medium whitespace-nowrap text-[var(--text)] transition-colors hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim() || isStreaming || askBlocked}
              title={askBlocked ? disabledReason ?? undefined : undefined}
              className="inline-flex h-9 items-center gap-1.5 bg-[var(--accent)] px-4 text-[13px] font-semibold whitespace-nowrap text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--surface-subtle)] disabled:text-[var(--text-faint)]"
            >
              <span>{submitLabel ?? (isHome ? 'Ask' : 'Send')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </form>
    {askBlocked && !isHome && (
      <p className="mt-2 px-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
        {disabledReason}{' '}
        {onOpenKeySettings && (
          <button
            type="button"
            onClick={onOpenKeySettings}
            className="font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
          >
            Add your key
          </button>
        )}
      </p>
    )}
    </div>
  );
}
