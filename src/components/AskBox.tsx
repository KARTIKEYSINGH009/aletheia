'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Mic, Square, Volume2, VolumeX } from 'lucide-react';

/** Live fetching stage for the active turn, fed from real pipeline state
    by the parent (turn.status / sources.length / claims.length). */
export interface AskBoxFetchStatus {
  stage: 'searching' | 'reading' | 'checking';
  pageCount?: number;
  claimCount?: number;
}

interface AskBoxProps {
  /**
   * When the parent wires this from the active turn, AskBox shows the
   * monospace fetching steps with real counts. Without it, AskBox only
   * shows an immediate "starting" line on submit; the detailed steps
   * live in AnswerView's WaitingLedger / PipelineStatus.
   */
  fetchStatus?: AskBoxFetchStatus | null;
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
  /** Voice: spoken replies on/off. Default off, never autoplays. */
  voiceOn?: boolean;
  onToggleVoice?: () => void;
  /** Avatar follows voice state. */
  onListeningChange?: (listening: boolean) => void;
  /** Plain-word voice status for her line (unsupported, denied, heard). */
  onVoiceNote?: (note: string | null) => void;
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
  voiceOn = false,
  onToggleVoice,
  onListeningChange,
  onVoiceNote,
  fetchStatus = null,
}: AskBoxProps) {
  const [value, setValue] = useState('');
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [listening, setListening] = useState(false);
  const [micSupported, setMicSupported] = useState<boolean | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    setMicSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => recognitionRef.current?.stop();
  }, []);

  useEffect(() => {
    if (!justSubmitted) return;
    if (isStreaming) {
      const t = setTimeout(() => setJustSubmitted(false), 600);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setJustSubmitted(false), 4000);
    return () => clearTimeout(t);
  }, [justSubmitted, isStreaming]);

  const setListeningBoth = (next: boolean) => {
    setListening(next);
    onListeningChange?.(next);
  };

  /* Browser-native speech recognition. No server, no key, nothing stored.
     Transcript lands in the box for the user to review before sending. */
  const toggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListeningBoth(false);
      return;
    }
    const w = window as unknown as Record<string, unknown>;
    const Ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => Record<string, unknown>)
      | undefined;
    if (!Ctor) {
      onVoiceNote?.('Voice input is not available in this browser. Type it and I will check it the same way.');
      return;
    }
    try {
      const rec = new Ctor() as unknown as {
        lang: string; interimResults: boolean; continuous: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((e: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void; stop: () => void;
      };
      rec.lang = navigator.language || 'en-IN';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setValue((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
          onVoiceNote?.('Heard you. Review it in the box, then send and I will check it.');
        }
      };
      rec.onerror = (e) => {
        setListeningBoth(false);
        onVoiceNote?.(
          e.error === 'not-allowed'
            ? 'Microphone is blocked for this site. Allow it in the browser, or type instead.'
            : 'I could not hear that clearly. Try again, or type it.'
        );
      };
      rec.onend = () => setListeningBoth(false);
      recognitionRef.current = rec;
      rec.start();
      setListeningBoth(true);
      onVoiceNote?.('Listening. Say it plainly.');
    } catch {
      setListeningBoth(false);
      onVoiceNote?.('Voice input could not start in this browser. Type it and I will check it the same way.');
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || isStreaming || disabledReason) return;
    setValue('');
    setJustSubmitted(true);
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
            <span className="meta-mono inline-flex max-w-full items-center gap-1.5 overflow-hidden text-[11.5px] font-medium text-ellipsis whitespace-nowrap text-[var(--text-muted)]">
              <span className="h-[7px] w-[7px] bg-[var(--text-faint)]" />
              Extractive · no LLM key needed
            </span>
          )}
          {selectedModel !== 'extractive:live' && (
            <span
              className={`meta-mono inline-flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-medium ${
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
                    ? 'Ready on the capped free provider stack. Add your own free key in Keys if you prefer.'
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
                  ? 'Ready · free stack'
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

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={toggleMic}
            aria-pressed={listening}
            aria-label={listening ? 'Stop listening' : 'Talk to Aletheia'}
            title={micSupported === false ? 'Voice input is not available in this browser' : listening ? 'Stop listening' : 'Talk to Aletheia'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 border px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
              listening
                ? 'mic-live border-[var(--danger)] bg-[var(--danger-subtle)] text-[var(--danger)]'
                : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]'
            }`}
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            <span>{listening ? 'Listening' : 'Talk'}</span>
          </button>
          {onToggleVoice && (
            <button
              type="button"
              onClick={onToggleVoice}
              aria-pressed={voiceOn}
              aria-label={voiceOn ? 'Turn spoken replies off' : 'Turn spoken replies on'}
              title={voiceOn ? 'Spoken replies on. She reads her verdict aloud.' : 'Spoken replies off. Turn on and she reads her verdict aloud.'}
              className={`inline-flex min-h-[40px] items-center gap-1.5 border px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                voiceOn
                  ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]'
                  : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]'
              }`}
            >
              {voiceOn ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
              <span>{voiceOn ? 'Voice on' : 'Voice off'}</span>
            </button>
          )}
        </div>
        <span className="meta-mono micro-label hidden shrink-0 text-[var(--text-faint)] min-[1440px]:inline">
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
    {(fetchStatus || justSubmitted) && (
      <div aria-live="polite" className="fetch-steps px-1 pt-2">
        {fetchStatus ? (
          <ol aria-label="Fetching progress" className="space-y-0.5">
            {(
              [
                { id: 'searching', label: 'Searching live sources' },
                {
                  id: 'reading',
                  label:
                    fetchStatus.pageCount && fetchStatus.pageCount > 0
                      ? `Reading ${fetchStatus.pageCount} ${fetchStatus.pageCount === 1 ? 'page' : 'pages'}`
                      : 'Reading pages',
                },
                {
                  id: 'checking',
                  label:
                    fetchStatus.claimCount && fetchStatus.claimCount > 0
                      ? `Cross-checking ${fetchStatus.claimCount} ${fetchStatus.claimCount === 1 ? 'claim' : 'claims'}`
                      : 'Cross-checking claims',
                },
              ] as const
            ).map((step, idx, arr) => {
              const activeIdx = arr.findIndex((x) => x.id === fetchStatus.stage);
              const state = idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending';
              return (
                <li
                  key={step.id}
                  aria-current={state === 'active' ? 'step' : undefined}
                  className={`fetch-step fetch-step--${state} meta-mono font-mono text-[12px] tabular-nums ${
                    state === 'active'
                      ? 'font-medium text-[var(--text)]'
                      : state === 'done'
                        ? 'text-[var(--text-soft)]'
                        : 'text-[var(--text-faint)]'
                  }`}
                >
                  <span aria-hidden="true" className={state === 'done' ? 'text-[var(--verified)]' : state === 'active' ? 'text-[var(--accent)]' : undefined}>
                    {state === 'done' ? '[ok]' : state === 'active' ? '[..]' : '[  ]'}
                  </span>{' '}
                  {step.label}
                  {state === 'active' && (
                    <span aria-hidden="true" className="state-tick ml-2 inline-block h-[8px] w-[8px] bg-[var(--accent)]" />
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="fetch-step fetch-step--active meta-mono font-mono text-[12px] font-medium text-[var(--text)]">
            <span aria-hidden="true" className="text-[var(--accent)]">[..]</span>{' '}
            Searching live sources
            <span aria-hidden="true" className="state-tick ml-2 inline-block h-[8px] w-[8px] bg-[var(--accent)]" />
          </p>
        )}
      </div>
    )}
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
