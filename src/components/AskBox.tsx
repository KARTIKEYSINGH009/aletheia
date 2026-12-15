'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, Square, Volume2, VolumeX } from 'lucide-react';

/** Live fetching stage for the active turn, fed from real pipeline state
    by the parent (turn.status / sources.length / claims.length). */
export interface AskBoxFetchStatus {
  stage: 'searching' | 'reading' | 'checking' | 'thinking' | 'replying';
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
  /**
   * Where the key for the selected model comes from. 'checking' means
   * /api/models has not answered yet, so no availability claim is made.
   */
  keySource?: 'yours' | 'server' | 'none' | 'checking';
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
  /*
    One truthful label for the model the NEXT question will use. On a
    follow-up box it is scoped with "Next:" so it never reads as a
    description of the answer above it (which may have run on a
    different model). Until /api/models answers, it claims nothing.
  */
  const scope = isHome ? '' : 'Next: ';
  /* Detail drops on narrow screens instead of truncating mid-word. */
  const modelLabel =
    keySource === 'checking'
      ? { main: 'Checking models', detail: '' }
      : selectedModel === 'extractive:live'
        ? { main: `${scope}Extractive`, detail: ' · keyless' }
        : keySource === 'yours'
          ? { main: `${scope}Your key`, detail: '' }
          : keySource === 'server'
            ? { main: `${scope}Free stack`, detail: ' · ready' }
            : { main: `${scope}No key`, detail: '' };
  const modelLabelTitle =
    keySource === 'checking'
      ? 'Checking which models are available'
      : selectedModel === 'extractive:live'
        ? 'The next question runs extractive: fetched passages, no model, no key'
        : keySource === 'yours'
          ? 'Using your own API key, stored in this browser'
          : keySource === 'server'
            ? 'Ready on the capped free provider stack. Add your own free key in Keys if you prefer.'
            : 'No API key for this provider';

  return (
    <div className="w-full">
    <form
      onSubmit={handleSubmit}
      className={`ask-frame w-full border transition-colors ${
        askBlocked ? 'border-[var(--border)]' : 'border-[var(--border-strong)]'
      } ${isHome ? 'px-5 pt-4 pb-3' : 'px-4 pt-3 pb-2.5'}`}
    >
      <label htmlFor={`ask-input-${variant}`} className="sr-only">
        {placeholder ?? (isHome ? 'Ask a research question' : 'Ask a follow-up question')}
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
          'text-[16px] leading-[1.55]'
        }`}
      />

      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          'mt-2'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span
            className={`inline-flex max-w-full items-center gap-1.5 overflow-hidden text-[12px] text-ellipsis whitespace-nowrap ${
              keySource === 'yours'
                ? 'text-[var(--accent)]'
                : keySource === 'none' && selectedModel !== 'extractive:live'
                  ? 'text-[var(--warning)]'
                  : 'text-[var(--text-faint)]'
            }`}
            title={modelLabelTitle}
          >
            <span
              className={`h-[6px] w-[6px] shrink-0 rounded-full ${
                keySource === 'yours'
                  ? 'bg-[var(--accent)]'
                  : keySource === 'none' && selectedModel !== 'extractive:live'
                    ? 'bg-[var(--warning)]'
                    : 'bg-[var(--text-faint)]'
              }`}
            />
            <span>
              {modelLabel.main}
              {modelLabel.detail && (
                <span className="hidden min-[420px]:inline">{modelLabel.detail}</span>
              )}
            </span>
          </span>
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
            className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              listening
                ? 'mic-live bg-[var(--danger-subtle)] text-[var(--danger)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            }`}
          >
            <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          {onToggleVoice && (
            <button
              type="button"
              onClick={onToggleVoice}
              aria-pressed={voiceOn}
              aria-label={voiceOn ? 'Turn spoken replies off' : 'Turn spoken replies on'}
              title={voiceOn ? 'Spoken replies on. She reads her verdict aloud.' : 'Spoken replies off. Turn on and she reads her verdict aloud.'}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                voiceOn
                  ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
              }`}
            >
              {voiceOn ? <Volume2 className="h-[18px] w-[18px]" aria-hidden="true" /> : <VolumeX className="h-[18px] w-[18px]" aria-hidden="true" />}
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isStreaming && onStop ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-4 text-[13px] font-medium whitespace-nowrap text-[var(--text)] transition-colors hover:bg-[var(--border)]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim() || isStreaming || askBlocked}
              title={askBlocked ? disabledReason ?? undefined : undefined}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13.5px] font-semibold whitespace-nowrap text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--surface-subtle)] disabled:text-[var(--text-faint)]"
            >
              <span>{submitLabel ?? (isHome ? 'Ask' : 'Send')}</span>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </form>
    {(fetchStatus || justSubmitted) && (
      <p aria-live="polite" className="px-2 pt-2 text-[13px] text-[var(--text-muted)]">
        {fetchStatus
          ? fetchStatus.stage === 'thinking'
            ? 'Thinking...'
            : fetchStatus.stage === 'replying'
              ? 'Replying...'
              : fetchStatus.stage === 'searching'
            ? 'Searching live sources...'
            : fetchStatus.stage === 'reading'
              ? `Reading ${fetchStatus.pageCount && fetchStatus.pageCount > 0 ? `${fetchStatus.pageCount} ${fetchStatus.pageCount === 1 ? 'page' : 'pages'}` : 'pages'}...`
              : `Cross-checking ${fetchStatus.claimCount && fetchStatus.claimCount > 0 ? `${fetchStatus.claimCount} ${fetchStatus.claimCount === 1 ? 'claim' : 'claims'}` : 'claims'}...`
          : 'Thinking...'}
      </p>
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
