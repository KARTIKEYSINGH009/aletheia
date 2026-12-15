'use client';

import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import type { ByoProvider } from '@/lib/types';

interface ApiKeySettingsProps {
  open: boolean;
  onClose: () => void;
  byoKeys: Partial<Record<ByoProvider, string>>;
  onSave: (provider: ByoProvider, key: string) => void;
  onRemove: (provider: ByoProvider) => void;
  /** Bring-your-own Tavily search key (null when none saved). */
  byoTavilyKey: string | null;
  onSaveTavilyKey: (key: string) => void;
  onRemoveTavilyKey: () => void;
  hasSharedGroqKey?: boolean | null;
  hasFreeStack?: boolean | null;
  cloudflareAccountId: string;
  onSaveCloudflareAccountId: (id: string) => void;
}

const PROVIDER_META: Record<
  ByoProvider,
  { label: string; keyName: string; getKeyUrl: string; getKeyLabel: string; hint: string; free?: string }
> = {
  groq: {
    label: 'Groq',
    keyName: 'Groq API key',
    getKeyUrl: 'https://console.groq.com/keys',
    getKeyLabel: 'Get a key at console.groq.com',
    hint: 'Starts with gsk_',
  },
  gemini: {
    label: 'Gemini',
    keyName: 'Gemini API key',
    getKeyUrl: 'https://aistudio.google.com/apikey',
    getKeyLabel: 'Get a free key in Google AI Studio',
    hint: 'Free tier. Limits are shown per project in AI Studio.',
    free: 'Free tier warning: outside EEA/UK/CH, free-tier prompts and outputs may be used to improve Google products and may be reviewed by humans.',
  },
  openrouter: {
    label: 'OpenRouter',
    keyName: 'OpenRouter API key',
    getKeyUrl: 'https://openrouter.ai/keys',
    getKeyLabel: 'Get a key at openrouter.ai',
    hint: 'Starts with sk-or-',
    free: 'Free models only in Aletheia. 20/min, 50/day until $10 lifetime credits bought.',
  },
  cloudflare: {
    label: 'Cloudflare',
    keyName: 'Cloudflare Workers AI token',
    getKeyUrl: 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai',
    getKeyLabel: 'Create a Workers AI token in Cloudflare',
    hint: 'Needs the account ID below too.',
    free: 'Free 10,000 Neurons/day per account, resets 00:00 UTC.',
  },
  zai: {
    label: 'Z.ai GLM',
    keyName: 'Z.ai API key',
    getKeyUrl: 'https://z.ai/manage-apikey/apikey-list',
    getKeyLabel: 'Get a key at z.ai',
    hint: 'GLM Flash models are listed free.',
    free: 'Free GLM Flash. Dynamic concurrency limits.',
  },
  anthropic: {
    label: 'Anthropic',
    keyName: 'Anthropic API key',
    getKeyUrl: 'https://console.anthropic.com/settings/keys',
    getKeyLabel: 'Get a key at console.anthropic.com',
    hint: 'Starts with sk-ant-',
  },
  llama: {
    label: 'Llama API',
    keyName: 'Llama API key',
    getKeyUrl: 'https://llama.developer.meta.com/',
    getKeyLabel: 'Get a key at the Llama API dashboard',
    hint: 'Bearer token from the Llama API dashboard',
  },
};

const PROVIDER_ORDER: ByoProvider[] = ['groq', 'gemini', 'zai', 'cloudflare', 'openrouter', 'anthropic', 'llama'];

/** Show only the last 4 characters; the key itself is never displayed. */
function maskKey(key: string): string {
  return `••••••••${key.slice(-4)}`;
}

export function ApiKeySettings({
  open,
  onClose,
  byoKeys,
  onSave,
  onRemove,
  byoTavilyKey,
  onSaveTavilyKey,
  onRemoveTavilyKey,
  hasSharedGroqKey = null,
  hasFreeStack = null,
  cloudflareAccountId,
  onSaveCloudflareAccountId,
}: ApiKeySettingsProps) {
  const [provider, setProvider] = useState<ByoProvider>('groq');
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [tavilyInput, setTavilyInput] = useState('');
  const [tavilyError, setTavilyError] = useState<string | null>(null);
  const [tavilySavedFlash, setTavilySavedFlash] = useState(false);
  const [accountInput, setAccountInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setInput('');
      setError(null);
      setSavedFlash(false);
      setTavilyInput('');
      setTavilyError(null);
      setTavilySavedFlash(false);
      setAccountInput(cloudflareAccountId);
      const t = window.setTimeout(() => inputRef.current?.focus(), 50);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [open, provider, cloudflareAccountId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const meta = PROVIDER_META[provider];
  const savedKey = byoKeys[provider];
  const hasAnyKey = PROVIDER_ORDER.some((p) => Boolean(byoKeys[p]));

  const handleSave = () => {
    const trimmed = input.trim();
    if (trimmed.length < 10) {
      setError('That key looks too short. Paste the full key.');
      return;
    }
    if (provider === 'cloudflare' && !/^[A-Za-z0-9_-]{8,128}$/.test(accountInput.trim())) { setError('Cloudflare also needs your account ID.'); return; }
    if (provider === 'cloudflare') onSaveCloudflareAccountId(accountInput.trim());
    onSave(provider, trimmed);
    setInput('');
    setError(null);
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 2500);
  };

  const handleRemove = () => {
    onRemove(provider);
    setInput('');
    setError(null);
  };

  const handleSaveTavily = () => {
    const trimmed = tavilyInput.trim();
    if (trimmed.length < 10) {
      setTavilyError('That key looks too short. Paste the full key.');
      return;
    }
    onSaveTavilyKey(trimmed);
    setTavilyInput('');
    setTavilyError(null);
    setTavilySavedFlash(true);
    window.setTimeout(() => setTavilySavedFlash(false), 2500);
  };

  const handleRemoveTavily = () => {
    onRemoveTavilyKey();
    setTavilyInput('');
    setTavilyError(null);
  };

  return (
    <div
      className="overlay-drawer fixed inset-0 flex items-start justify-center bg-[var(--overlay)] px-4 pt-[10vh]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your API key settings"
        className="max-h-[86vh] w-full max-w-[560px] overflow-y-auto rounded-[2px] border border-[var(--border)] bg-[var(--surface)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <h2 className="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
            <KeyRound className="h-4 w-4 text-[var(--accent)]" />
            Your API key
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API key settings"
            className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-4">
          <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
            {hasFreeStack
              ? 'Aletheia is ready by default on a capped free provider stack: Groq, Gemini, Z.ai, Cloudflare and OpenRouter free models rotate, and a 429 fails over to the next. Your own key is optional, overrides the stack, lifts shared limits, and unlocks Deep.'
              : hasFreeStack === null
                ? 'Checking whether the free provider stack is active on this deployment.'
                : 'No server free-provider key is active yet. Add your own free key below, or use Extractive, which works keyless.'}{' '}
            Your keys are
            stored only in this browser and sent only to the provider you
            pick, through this site&apos;s server. They are never stored on
            the server, never put in a URL, and never shown after saving.
          </p>

          <h3 className="mt-5 text-[12px] font-semibold tracking-wide text-[var(--text-muted)]">
            Chat model keys
          </h3>

          {/* Provider picker */}
          <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Provider">
            {PROVIDER_ORDER.map((p) => {
              const active = p === provider;
              const hasKey = Boolean(byoKeys[p]);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProvider(p)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2.5 py-1.5 text-[12.5px] font-medium transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-soft)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <span>{PROVIDER_META[p].label}</span>
                  {hasKey && (
                    <span
                      className={`h-1.5 w-1.5 rounded-[1px] ${
                        active ? 'bg-[var(--accent)]' : 'bg-[var(--accent)]'
                      }`}
                      title="Key saved for this provider"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Saved state for this provider */}
          {savedKey ? (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-[2px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[var(--text)]">
                  Key saved for {meta.label}
                </div>
                <div className="mt-0.5 font-mono text-[12px] text-[var(--text-muted)]">
                  {maskKey(savedKey)}
                </div>
              </div>
              <button
                type="button"
                onClick={handleRemove}
                className="shrink-0 rounded-[2px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-subtle)]"
              >
                Remove
              </button>
            </div>
          ) : (
            <p className="mt-4 text-[12.5px] text-[var(--text-muted)]">
              No key saved for {meta.label} yet.
            </p>
          )}

          {/* Key input */}
          <label
            htmlFor="byo-key-input"
            className="mt-4 block text-[12px] font-medium text-[var(--text-soft)]"
          >
            {savedKey ? `Replace ${meta.keyName}` : meta.keyName}
          </label>
          <input
            ref={inputRef}
            id="byo-key-input"
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSave();
              }
            }}
            placeholder={`Paste your ${meta.label} key here`}
            className="mt-1.5 w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 font-mono text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent)] focus:outline-none"
          />
          <p className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">{meta.hint}</p>
          {meta.free && <p className="mt-2 border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-[12px] leading-relaxed text-[var(--text-muted)]"><strong className="text-[var(--text)]">Free tier.</strong> {meta.free}</p>}
          {provider === 'cloudflare' && (
            <>
              <label htmlFor="cloudflare-account-id" className="mt-4 block text-[12px] font-medium text-[var(--text-soft)]">Cloudflare account ID</label>
              <input id="cloudflare-account-id" type="text" autoComplete="off" spellCheck={false} value={accountInput} onChange={(e) => setAccountInput(e.target.value)} placeholder="Paste your Cloudflare account ID" className="mt-1.5 w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 font-mono text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent)] focus:outline-none" />
              <p className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">Stored only in this browser with your token. Both are required.</p>
            </>
          )}

          {error && (
            <p className="mt-2 text-[12.5px] font-medium text-[var(--danger)]">{error}</p>
          )}
          {savedFlash && (
            <p className="mt-2 text-[12.5px] font-medium text-[var(--accent)]">
              Key saved in this browser.
            </p>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <a
              href={meta.getKeyUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[12.5px] font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
            >
              {meta.getKeyLabel}
            </a>
            <button
              type="button"
              onClick={handleSave}
              disabled={!input.trim()}
              className="rounded-[2px] bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--surface)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--border-strong)] disabled:text-[var(--text-muted)]"
            >
              {savedKey ? 'Replace key' : 'Save key'}
            </button>
          </div>

          {hasAnyKey && (
            <p className="mt-4 text-[12px] leading-relaxed text-[var(--text-muted)]">
              Chats use your key for the provider you pick in the model menu.
              With no key saved for a provider, that provider&apos;s models
              stay unavailable. Extractive mode works without any key.
            </p>
          )}

          {/* Web search key */}
          <div className="mt-5 border-t border-[var(--border)] pt-4">
            <h3 className="text-[12px] font-semibold tracking-wide text-[var(--text-muted)]">
              Web search key
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              On hosted deployments, DuckDuckGo is often blocked, so a Tavily
              key keeps sources reliable. Tavily offers 1,000 free searches a
              month. Without one, Aletheia falls back to DuckDuckGo, which may
              return no sources.
            </p>

            {byoTavilyKey ? (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-[2px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[var(--text)]">
                    Tavily key saved
                  </div>
                  <div className="mt-0.5 font-mono text-[12px] text-[var(--text-muted)]">
                    {maskKey(byoTavilyKey)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRemoveTavily}
                  className="shrink-0 rounded-[2px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-subtle)]"
                >
                  Remove
                </button>
              </div>
            ) : (
              <p className="mt-3 text-[12.5px] text-[var(--text-muted)]">
                No Tavily key saved yet.
              </p>
            )}

            <label
              htmlFor="byo-tavily-key-input"
              className="mt-3 block text-[12px] font-medium text-[var(--text-soft)]"
            >
              {byoTavilyKey ? 'Replace Tavily API key' : 'Tavily API key'}
            </label>
            <input
              id="byo-tavily-key-input"
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={tavilyInput}
              onChange={(e) => {
                setTavilyInput(e.target.value);
                setTavilyError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveTavily();
                }
              }}
              placeholder="Paste your Tavily key here"
              className="mt-1.5 w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 font-mono text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:border-[var(--accent)] focus:outline-none"
            />
            <p className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
              Starts with tvly-
            </p>

            {tavilyError && (
              <p className="mt-2 text-[12.5px] font-medium text-[var(--danger)]">
                {tavilyError}
              </p>
            )}
            {tavilySavedFlash && (
              <p className="mt-2 text-[12.5px] font-medium text-[var(--accent)]">
                Tavily key saved in this browser.
              </p>
            )}

            <div className="mt-3 flex items-center justify-between gap-3">
              <a
                href="https://app.tavily.com"
                target="_blank"
                rel="noreferrer"
                className="text-[12.5px] font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
              >
                Get a free key at tavily.com
              </a>
              <button
                type="button"
                onClick={handleSaveTavily}
                disabled={!tavilyInput.trim()}
                className="rounded-[2px] bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--surface)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--border-strong)] disabled:text-[var(--text-muted)]"
              >
                {byoTavilyKey ? 'Replace key' : 'Save key'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
