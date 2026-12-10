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
}

const PROVIDER_META: Record<
  ByoProvider,
  { label: string; keyName: string; getKeyUrl: string; getKeyLabel: string; hint: string }
> = {
  groq: {
    label: 'Groq',
    keyName: 'Groq API key',
    getKeyUrl: 'https://console.groq.com/keys',
    getKeyLabel: 'Get a key at console.groq.com',
    hint: 'Starts with gsk_',
  },
  openrouter: {
    label: 'OpenRouter',
    keyName: 'OpenRouter API key',
    getKeyUrl: 'https://openrouter.ai/keys',
    getKeyLabel: 'Get a key at openrouter.ai',
    hint: 'Starts with sk-or-',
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

const PROVIDER_ORDER: ByoProvider[] = ['groq', 'openrouter', 'anthropic', 'llama'];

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
}: ApiKeySettingsProps) {
  const [provider, setProvider] = useState<ByoProvider>('groq');
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [tavilyInput, setTavilyInput] = useState('');
  const [tavilyError, setTavilyError] = useState<string | null>(null);
  const [tavilySavedFlash, setTavilySavedFlash] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setInput('');
      setError(null);
      setSavedFlash(false);
      setTavilyInput('');
      setTavilyError(null);
      setTavilySavedFlash(false);
      const t = window.setTimeout(() => inputRef.current?.focus(), 50);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [open, provider]);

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
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0F172A]/40 px-4 pt-[10vh]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your API key settings"
        className="w-full max-w-[480px] rounded-[6px] border border-[#E2E8F0] bg-[#FFFFFF] shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
          <h2 className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#0F172A]">
            <KeyRound className="h-4 w-4 text-[#0F766E]" />
            Your API key
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API key settings"
            className="rounded p-1 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-4">
          <p className="text-[13px] leading-relaxed text-[#475569]">
            Aletheia runs entirely on your own keys. There is no server key.
            Keys are stored only in this browser and sent only to the provider
            you pick, through this site&apos;s server. They are never stored
            on the server, never put in a URL, and never shown after saving.
          </p>

          <h3 className="mt-5 text-[12px] font-semibold tracking-wide text-[#64748B]">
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
                  className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1.5 text-[12.5px] font-medium transition-colors ${
                    active
                      ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
                      : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <span>{PROVIDER_META[p].label}</span>
                  {hasKey && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        active ? 'bg-[#0F766E]' : 'bg-[#0F766E]'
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
            <div className="mt-4 flex items-center justify-between gap-3 rounded-[5px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#0F172A]">
                  Key saved for {meta.label}
                </div>
                <div className="mt-0.5 font-mono text-[12px] text-[#64748B]">
                  {maskKey(savedKey)}
                </div>
              </div>
              <button
                type="button"
                onClick={handleRemove}
                className="shrink-0 rounded-[5px] border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2]"
              >
                Remove
              </button>
            </div>
          ) : (
            <p className="mt-4 text-[12.5px] text-[#64748B]">
              No key saved for {meta.label} yet.
            </p>
          )}

          {/* Key input */}
          <label
            htmlFor="byo-key-input"
            className="mt-4 block text-[12px] font-medium text-[#334155]"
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
            className="mt-1.5 w-full rounded-[5px] border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-2 font-mono text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
          />
          <p className="mt-1.5 text-[11.5px] text-[#64748B]">{meta.hint}</p>

          {error && (
            <p className="mt-2 text-[12.5px] font-medium text-[#B91C1C]">{error}</p>
          )}
          {savedFlash && (
            <p className="mt-2 text-[12.5px] font-medium text-[#0F766E]">
              Key saved in this browser.
            </p>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <a
              href={meta.getKeyUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[12.5px] font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59]"
            >
              {meta.getKeyLabel}
            </a>
            <button
              type="button"
              onClick={handleSave}
              disabled={!input.trim()}
              className="rounded-[5px] bg-[#0F766E] px-3.5 py-1.5 text-[12.5px] font-medium text-[#FFFFFF] transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B]"
            >
              {savedKey ? 'Replace key' : 'Save key'}
            </button>
          </div>

          {hasAnyKey && (
            <p className="mt-4 text-[12px] leading-relaxed text-[#64748B]">
              Chats use your key for the provider you pick in the model menu.
              With no key saved for a provider, that provider&apos;s models
              stay unavailable. Extractive mode works without any key.
            </p>
          )}

          {/* Web search key */}
          <div className="mt-5 border-t border-[#E2E8F0] pt-4">
            <h3 className="text-[12px] font-semibold tracking-wide text-[#64748B]">
              Web search key
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#475569]">
              On hosted deployments, DuckDuckGo is often blocked, so a Tavily
              key keeps sources reliable. Tavily offers 1,000 free searches a
              month. Without one, Aletheia falls back to DuckDuckGo, which may
              return no sources.
            </p>

            {byoTavilyKey ? (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-[5px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[#0F172A]">
                    Tavily key saved
                  </div>
                  <div className="mt-0.5 font-mono text-[12px] text-[#64748B]">
                    {maskKey(byoTavilyKey)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRemoveTavily}
                  className="shrink-0 rounded-[5px] border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2]"
                >
                  Remove
                </button>
              </div>
            ) : (
              <p className="mt-3 text-[12.5px] text-[#64748B]">
                No Tavily key saved yet.
              </p>
            )}

            <label
              htmlFor="byo-tavily-key-input"
              className="mt-3 block text-[12px] font-medium text-[#334155]"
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
              className="mt-1.5 w-full rounded-[5px] border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-2 font-mono text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
            />
            <p className="mt-1.5 text-[11.5px] text-[#64748B]">
              Starts with tvly-
            </p>

            {tavilyError && (
              <p className="mt-2 text-[12.5px] font-medium text-[#B91C1C]">
                {tavilyError}
              </p>
            )}
            {tavilySavedFlash && (
              <p className="mt-2 text-[12.5px] font-medium text-[#0F766E]">
                Tavily key saved in this browser.
              </p>
            )}

            <div className="mt-3 flex items-center justify-between gap-3">
              <a
                href="https://app.tavily.com"
                target="_blank"
                rel="noreferrer"
                className="text-[12.5px] font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59]"
              >
                Get a free key at tavily.com
              </a>
              <button
                type="button"
                onClick={handleSaveTavily}
                disabled={!tavilyInput.trim()}
                className="rounded-[5px] bg-[#0F766E] px-3.5 py-1.5 text-[12.5px] font-medium text-[#FFFFFF] transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B]"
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
