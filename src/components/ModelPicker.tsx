'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { ByoProvider, ModelOption } from '@/lib/types';

export type ProviderKeyStatus = 'yours' | 'server' | 'none';

interface ModelPickerProps {
  models: ModelOption[];
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  disabled?: boolean;
  /** Where each provider's key comes from, for the status label. */
  providerKeyStatus: Record<ByoProvider, ProviderKeyStatus>;
  /** False until /api/models answers; rows then claim no availability. */
  availabilityKnown?: boolean;
  /**
   * Controlled open state. Omit to let the picker manage its own
   * open/closed state internally (the original behaviour).
   */
  open?: boolean;
  /** Called whenever the picker requests an open-state change. */
  onOpenChange?: (open: boolean) => void;
}

const PROVIDER_ORDER: Array<ByoProvider | 'free' | 'extractive'> = ['free', 'groq', 'gemini', 'zai', 'cloudflare', 'openrouter', 'anthropic', 'llama', 'extractive'];

const PROVIDER_LABELS: Record<ByoProvider | 'free' | 'extractive', string> = {
  free: 'Free stack',
  groq: 'Groq · Free',
  gemini: 'Gemini · Free',
  zai: 'Z.ai GLM · Free',
  cloudflare: 'Cloudflare · Free',
  openrouter: 'OpenRouter · Free',
  anthropic: 'Anthropic',
  llama: 'Llama API',
  extractive: 'Extractive',
};

function providerOf(modelId: string): ByoProvider | 'free' | 'extractive' | null {
  if (modelId.startsWith('free:')) return 'free';
  if (modelId.startsWith('groq:')) return 'groq';
  if (modelId.startsWith('gemini:')) return 'gemini';
  if (modelId.startsWith('zai:')) return 'zai';
  if (modelId.startsWith('cloudflare:')) return 'cloudflare';
  if (modelId.startsWith('openrouter:')) return 'openrouter';
  if (modelId.startsWith('anthropic:')) return 'anthropic';
  if (modelId.startsWith('llama:')) return 'llama';
  if (modelId.startsWith('extractive:')) return 'extractive';
  return null;
}

/**
 * Short model name for display: the part after the provider prefix.
 * Extractive reads "Extractive · No LLM" in the header button
 * (provider label + this), never the long "Live sources, no LLM".
 */
function shortName(model: ModelOption): string {
  const provider = providerOf(model.id);
  if (provider === 'extractive') return 'No LLM';
  if (provider === 'free') return 'Auto rotation';
  const raw = model.id.slice(model.id.indexOf(':') + 1);
  return raw.split('/').pop() ?? raw;
}

function statusLabel(
  model: ModelOption,
  providerKeyStatus: Record<ByoProvider, ProviderKeyStatus>,
  availabilityKnown: boolean
): string {
  const provider = providerOf(model.id);
  if (provider === 'extractive') return 'No key needed';
  if (!availabilityKnown) return 'Checking';
  if (provider === 'free') return model.available ? 'Server free stack' : 'No server key';
  if (provider === null) return '';
  const status = providerKeyStatus[provider];
  if (status === 'yours') return 'Your key';
  if (status === 'server') return 'Server key';
  return 'No key';
}

/**
 * Designed model picker: grouped by provider, key status on every row,
 * extractive labelled as its own mode. Keyboard: Tab to options,
 * ArrowUp/ArrowDown move, Escape closes and returns focus.
 */
export function ModelPicker({
  models,
  selectedModel,
  onModelChange,
  disabled = false,
  providerKeyStatus,
  availabilityKnown = true,
  open: controlledOpen,
  onOpenChange,
}: ModelPickerProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange]
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const selected = models.find((m) => m.id === selectedModel) ?? models[0];
  const selectedProvider = selected ? providerOf(selected.id) : null;

  const groups = useMemo(() => {
    return PROVIDER_ORDER.map((provider) => ({
      provider,
      label: PROVIDER_LABELS[provider],
      options: models.filter((m) => providerOf(m.id) === provider),
    })).filter((g) => g.options.length > 0);
  }, [models]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, setOpen]);

  const handlePanelKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const options = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []
    );
    if (options.length === 0) return;
    const current = options.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === 'ArrowDown'
        ? options[(current + 1) % options.length]
        : options[(current - 1 + options.length) % options.length];
    next?.focus();
  };

  const choose = (modelId: string) => {
    onModelChange(modelId);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="model-picker-root relative min-w-0">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={
          selected
            ? `Model: ${PROVIDER_LABELS[selectedProvider ?? 'extractive']} ${shortName(selected)}. Change model`
            : 'Change model'
        }
        onClick={() => setOpen(!open)}
        className="header-btn model-picker-btn w-full min-w-0 justify-between disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className="min-w-0 truncate">
          <span className="text-[var(--text-muted)]">
            {selectedProvider ? PROVIDER_LABELS[selectedProvider] : 'Model'}
          </span>
          <span aria-hidden="true" className="mx-1 text-[var(--text-faint)]">
            ·
          </span>
          <span className="font-mono text-[12px]">
            {selected ? shortName(selected) : ''}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          role="listbox"
          aria-label="Choose a model"
          onKeyDown={handlePanelKeyDown}
          className="overlay-popover absolute top-full left-0 z-50 mt-2 max-h-[min(70vh,520px)] w-[min(300px,calc(100vw-24px))] overflow-y-auto border border-[var(--border-strong)] bg-[var(--surface)] py-1.5 shadow-[var(--shadow-lift)]"
        >
          {groups.map((group, groupIdx) => (
            <div
              key={group.provider}
              className={groupIdx > 0 ? 'mt-1 border-t border-[var(--border)] pt-1' : undefined}
            >
              <p className="meta-mono px-3 pt-1.5 pb-1 text-[var(--text-faint)]">
                {group.label}
              </p>
              {group.options.map((model) => {
                const isSelected = model.id === selectedModel;
                const status = statusLabel(model, providerKeyStatus, availabilityKnown);
                const noKey = status === 'No key' || status === 'No server key';
                return (
                  <button
                    key={model.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => choose(model.id)}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-subtle)]'
                        : 'hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <span className="flex w-4 shrink-0 justify-center">
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate font-mono text-[12.5px] ${
                          isSelected
                            ? 'font-medium text-[var(--text)]'
                            : 'text-[var(--text-soft)]'
                        }`}
                      >
                        {shortName(model)}
                      </span>
                      {model.note && (
                        <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--text-muted)]">{model.free ? 'Free. ' : ''}{model.note}</span>
                      )}
                      {group.provider === 'extractive' && (
                        <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--text-muted)]">
                          Fetched passages shown directly. No model writes an answer.
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 text-[11px] font-medium whitespace-nowrap ${
                        noKey ? 'text-[var(--warning)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {status}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
          <p className="mt-1 border-t border-[var(--border)] px-3 py-2 text-[11.5px] leading-snug text-[var(--text-muted)]">
            Free stack rotates capped server free providers and fails over on 429. Keys stay in this browser. Extractive is the final fallback.
          </p>
        </div>
      )}
    </div>
  );
}
