'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Clock, KeyRound, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import { AnswerView } from '@/components/AnswerView';
import { ApiKeySettings } from '@/components/ApiKeySettings';
import { AskBox } from '@/components/AskBox';
import { Footer } from '@/components/Footer';
import { ModelPicker, type ProviderKeyStatus } from '@/components/ModelPicker';
import { PipelineStatus } from '@/components/PipelineStatus';
import type {
  AskMode,
  ByoProvider,
  FeedbackVote,
  HistoryMessage,
  ModelOption,
  ModelsConfigResponse,
  SourceItem,
  Thread,
  Turn,
} from '@/lib/types';

const STORAGE_KEY = 'aletheia.threads.v1';
const MODEL_STORAGE_KEY = 'aletheia.model.v1';
/** Bring-your-own API keys, stored in browser localStorage only. */
const BYO_KEYS_STORAGE_KEY = 'aletheia.byo-keys.v1';
/** Bring-your-own Tavily search key, stored in browser localStorage only. */
const BYO_TAVILY_KEY_STORAGE_KEY = 'aletheia.byo-search-key.v1';

const PROVIDER_LABELS: Record<ByoProvider, string> = {
  groq: 'Groq',
  openrouter: 'OpenRouter',
  anthropic: 'Anthropic',
  llama: 'Llama API',
};

const FALLBACK_MODELS: ModelOption[] = [
  {
    id: 'groq:openai/gpt-oss-20b',
    label: 'Groq / openai/gpt-oss-20b',
    provider: 'groq',
    available: false,
  },
  {
    id: 'groq:openai/gpt-oss-120b',
    label: 'Groq / openai/gpt-oss-120b',
    provider: 'groq',
    available: false,
  },
  {
    id: 'groq:qwen/qwen3.8-27b',
    label: 'Groq / qwen/qwen3.8-27b',
    provider: 'groq',
    available: false,
  },
  {
    id: 'openrouter:openrouter/free',
    label: 'OpenRouter / openrouter/free',
    provider: 'openrouter',
    available: false,
  },
  {
    id: 'anthropic:claude-sonnet-5-5',
    label: 'Anthropic / claude-sonnet-5-5',
    provider: 'anthropic',
    available: false,
  },
  {
    id: 'anthropic:claude-opus-5-5',
    label: 'Anthropic / claude-opus-5-5',
    provider: 'anthropic',
    available: false,
  },
  {
    id: 'anthropic:claude-haiku-4-5',
    label: 'Anthropic / claude-haiku-4-5',
    provider: 'anthropic',
    available: false,
  },
  {
    id: 'llama:Llama-4-Maverick-17B-128E-Instruct-FP8',
    label: 'Llama API / Llama-4-Maverick-17B-128E-Instruct-FP8',
    provider: 'llama',
    available: false,
  },
  {
    id: 'llama:Llama-4-Scout-8B-64E-Instruct-FP8',
    label: 'Llama API / Llama-4-Scout-8B-64E-Instruct-FP8',
    provider: 'llama',
    available: false,
  },
  {
    id: 'extractive:live',
    label: 'Extractive (Live Web Sources, No LLM)',
    provider: 'extractive',
    available: true,
  },
];

function providerOfModel(modelId: string): ByoProvider | 'extractive' | null {
  if (modelId.startsWith('groq:')) return 'groq';
  if (modelId.startsWith('openrouter:')) return 'openrouter';
  if (modelId.startsWith('anthropic:')) return 'anthropic';
  if (modelId.startsWith('llama:')) return 'llama';
  if (modelId.startsWith('extractive:')) return 'extractive';
  return null;
}

function loadByoKeys(): Partial<Record<ByoProvider, string>> {
  try {
    const raw = localStorage.getItem(BYO_KEYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<Record<ByoProvider, string>> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        (key === 'groq' || key === 'openrouter' || key === 'anthropic' || key === 'llama') &&
        typeof value === 'string' &&
        value.trim().length >= 10
      ) {
        out[key as ByoProvider] = value.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadByoTavilyKey(): string {
  try {
    const raw = localStorage.getItem(BYO_TAVILY_KEY_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'string' && parsed.trim().length >= 10
      ? parsed.trim()
      : '';
  } catch {
    return '';
  }
}

const EXAMPLE_QUESTIONS = [
  'Why did Einstein fail maths in school?',
  'What is the boiling point of liquid nitrogen in Kelvin?',
];

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatRelativeDate(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export default function HomePage() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [models, setModels] = useState<ModelOption[]>(FALLBACK_MODELS);
  const [hasLlmKey, setHasLlmKey] = useState<boolean | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>('groq:openai/gpt-oss-20b');
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [storageReady, setStorageReady] = useState<boolean>(false);
  const [byoKeys, setByoKeys] = useState<Partial<Record<ByoProvider, string>>>({});
  const [byoTavilyKey, setByoTavilyKey] = useState<string>('');
  const [hasServerTavilyKey, setHasServerTavilyKey] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem('aletheia.theme.v1', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Hydrate localStorage threads and fetch server model availability
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Thread[];
        if (Array.isArray(parsed)) {
          setThreads(parsed);
        }
      }
      const savedModel = localStorage.getItem(MODEL_STORAGE_KEY);
      if (savedModel) {
        setSelectedModel(savedModel);
      }
      setByoKeys(loadByoKeys());
      setByoTavilyKey(loadByoTavilyKey());
    } catch {
      // Ignore corrupt localStorage state
    } finally {
      setStorageReady(true);
    }

    fetch('/api/models')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ModelsConfigResponse | null) => {
        if (!data || !Array.isArray(data.models)) return;
        setModels(data.models);
        const anyKey =
          data.hasGroqKey ||
          data.hasOpenRouterKey ||
          data.hasAnthropicKey ||
          data.hasLlamaKey;
        setHasLlmKey(anyKey);
        setHasServerTavilyKey(data.hasTavilyKey);
        setSelectedModel((prev) => {
          const exists = data.models.some((m) => m.id === prev);
          return exists ? prev : data.defaultModel;
        });
      })
      .catch(() => {
        // Keep fallback options
      });
  }, []);

  // Persist BYO keys to localStorage (browser only, never sent to the server except per-request)
  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(BYO_KEYS_STORAGE_KEY, JSON.stringify(byoKeys));
    } catch {
      // Ignore quota exceeded errors
    }
  }, [byoKeys, storageReady]);

  // Persist BYO Tavily search key to localStorage (browser only)
  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(BYO_TAVILY_KEY_STORAGE_KEY, JSON.stringify(byoTavilyKey));
    } catch {
      // Ignore quota exceeded errors
    }
  }, [byoTavilyKey, storageReady]);

  const handleSaveByoKey = useCallback((provider: ByoProvider, key: string) => {
    setByoKeys((prev) => ({ ...prev, [provider]: key }));
  }, []);

  const handleRemoveByoKey = useCallback((provider: ByoProvider) => {
    setByoKeys((prev) => {
      const next = { ...prev };
      delete next[provider];
      return next;
    });
  }, []);

  const handleSaveTavilyKey = useCallback((key: string) => {
    setByoTavilyKey(key);
  }, []);

  const handleRemoveTavilyKey = useCallback(() => {
    setByoTavilyKey('');
  }, []);

  const hasAnyByoKey = useMemo(
    () => Object.values(byoKeys).some((k) => Boolean(k)),
    [byoKeys]
  );

  /** Models with availability merged from server keys and the user's own keys. */
  const effectiveModels = useMemo(
    () =>
      models.map((m) => {
        const provider = providerOfModel(m.id);
        const byoAvailable =
          provider !== null && provider !== 'extractive'
            ? Boolean(byoKeys[provider])
            : false;
        return { ...m, available: m.available || byoAvailable };
      }),
    [models, byoKeys]
  );

  /** Where the key for the currently selected model comes from. */
  const selectedKeySource: 'yours' | 'server' | 'none' = useMemo(() => {
    const provider = providerOfModel(selectedModel);
    if (provider === 'extractive' || provider === null) return 'none';
    if (byoKeys[provider]) return 'yours';
    const opt = models.find((m) => m.id === selectedModel);
    return opt?.available ? 'server' : 'none';
  }, [selectedModel, byoKeys, models]);

  /**
   * Why the Ask button is disabled, if it is. The button is disabled only
   * when there is no question or no usable key for the selected LLM model;
   * the reason is shown as a one-line hint under the ask box.
   */
  const askDisabledReason: string | null = useMemo(() => {
    if (selectedModel === 'extractive:live') return null;
    if (selectedKeySource === 'none') {
      const provider = providerOfModel(selectedModel);
      const label = provider && provider !== 'extractive' ? PROVIDER_LABELS[provider] : 'this provider';
      return `Add your ${label} key to ask with this model, or switch to Extractive mode.`;
    }
    return null;
  }, [selectedModel, selectedKeySource]);

  // Persist threads to localStorage
  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(threads.slice(0, 40)));
    } catch {
      // Ignore quota exceeded errors
    }
  }, [threads, storageReady]);

  const handleModelChange = (modelId: string) => {
    setSelectedModel(modelId);
    try {
      localStorage.setItem(MODEL_STORAGE_KEY, modelId);
    } catch {
      // Ignore storage errors
    }
  };

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  const updateTurn = useCallback(
    (threadId: string, turnId: string, updater: (turn: Turn) => Turn) => {
      setThreads((prev) =>
        prev.map((thread) => {
          if (thread.id !== threadId) return thread;
          return {
            ...thread,
            updatedAt: Date.now(),
            turns: thread.turns.map((turn) =>
              turn.id === turnId ? updater(turn) : turn
            ),
          };
        })
      );
    },
    []
  );

  const stopActiveStream = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
  }, []);

  const submitQuestion = useCallback(
    async (rawQuery: string, forcedMode?: AskMode) => {
      const query = rawQuery.trim();
      if (!query || isStreaming) return;

      const mode: AskMode =
        forcedMode ??
        (selectedModel === 'extractive:live' ? 'extractive' : 'auto');

      const now = Date.now();
      const newTurnId = createId();
      const newTurn: Turn = {
        id: newTurnId,
        query,
        status: 'rewriting',
        rewrittenQueries: [],
        sources: [],
        answer: '',
        followups: [],
        mode: mode === 'extractive' ? 'extractive' : 'llm',
        feedback: null,
        createdAt: now,
      };

      let targetThreadId = activeThreadId;
      let history: HistoryMessage[] = [];

      if (!targetThreadId || !activeThread) {
        targetThreadId = createId();
        const createdThread: Thread = {
          id: targetThreadId,
          title: query.slice(0, 120),
          createdAt: now,
          updatedAt: now,
          model: selectedModel,
          turns: [newTurn],
        };
        setThreads((prev) => [createdThread, ...prev]);
        setActiveThreadId(targetThreadId);
      } else {
        // Build thread context from completed turns
        for (const existing of activeThread.turns) {
          if (existing.status === 'completed' && existing.answer) {
            history.push({ role: 'user', content: existing.query });
            history.push({ role: 'assistant', content: existing.answer.slice(0, 1400) });
          }
        }
        const threadIdForUpdate = targetThreadId;
        setThreads((prev) =>
          prev.map((thread) =>
            thread.id === threadIdForUpdate
              ? {
                  ...thread,
                  updatedAt: now,
                  turns: [...thread.turns, newTurn],
                }
              : thread
          )
        );
      }

      setIsStreaming(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const startedAt = performance.now();
      let firstTokenRecorded = false;

      try {
        const selectedProvider = providerOfModel(selectedModel);
        const byoKeyForRequest =
          selectedProvider !== null && selectedProvider !== 'extractive'
            ? byoKeys[selectedProvider]
            : undefined;

        const response = await fetch('/api/ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            threadId: targetThreadId,
            history,
            model: mode === 'extractive' ? 'extractive:live' : selectedModel,
            mode,
            ...(byoKeyForRequest ? { byoKey: byoKeyForRequest } : {}),
            ...(byoTavilyKey ? { byoTavilyKey } : {}),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          let errorMessage = `Request failed (${response.status}).`;
          let needsKeyFallback = false;
          try {
            const errJson = (await response.json()) as {
              error?: string;
              code?: string;
              canUseExtractive?: boolean;
            };
            if (errJson.error) errorMessage = errJson.error;
            if (errJson.code === 'MISSING_API_KEY' || errJson.canUseExtractive) {
              needsKeyFallback = true;
            }
          } catch {
            // Non-JSON error
          }

          updateTurn(targetThreadId, newTurnId, (t) => ({
            ...t,
            status: 'error',
            errorMessage,
            needsKeyFallback,
            elapsedMs: Math.round(performance.now() - startedAt),
          }));
          return;
        }

        if (!response.body) {
          throw new Error('Server returned an empty SSE stream.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const handleSseBlock = (block: string) => {
          const lines = block.split('\n');
          let eventName = 'message';
          const dataLines: string[] = [];

          for (const rawLine of lines) {
            const line = rawLine.trimEnd();
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }

          if (dataLines.length === 0) return;
          const rawData = dataLines.join('\n');

          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(rawData) as Record<string, unknown>;
          } catch {
            return;
          }

          if (eventName === 'query_rewrite') {
            const queries = Array.isArray(payload.queries)
              ? (payload.queries as string[])
              : [];
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'searching',
              rewrittenQueries: queries,
            }));
          } else if (eventName === 'sources') {
            const sources = Array.isArray(payload.sources)
              ? (payload.sources as SourceItem[])
              : [];
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'reading',
              sources,
            }));
          } else if (eventName === 'delta') {
            const text = typeof payload.text === 'string' ? payload.text : '';
            if (!text) return;
            const ttft = !firstTokenRecorded
              ? Math.round(performance.now() - startedAt)
              : undefined;
            if (!firstTokenRecorded) firstTokenRecorded = true;
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'streaming',
              answer: t.answer + text,
              firstTokenMs: t.firstTokenMs ?? ttft,
            }));
          } else if (eventName === 'followups') {
            const followups = Array.isArray(payload.followups)
              ? (payload.followups as string[])
              : [];
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              followups,
            }));
          } else if (eventName === 'done') {
            const finalMode =
              payload.mode === 'extractive' ? 'extractive' : 'llm';
            const modelUsed =
              typeof payload.model === 'string' ? payload.model : undefined;
            const unsourcedWarning = Boolean(payload.unsourcedWarning);
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'completed',
              mode: finalMode,
              modelUsed,
              unsourcedWarning,
              elapsedMs: Math.round(performance.now() - startedAt),
            }));
          } else if (eventName === 'error') {
            const message =
              typeof payload.message === 'string'
                ? payload.message
                : 'Streaming failed.';
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'error',
              errorMessage: message,
              elapsedMs: Math.round(performance.now() - startedAt),
            }));
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            if (block.trim()) handleSseBlock(block);
          }
        }

        if (buffer.trim()) {
          handleSseBlock(buffer);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          updateTurn(targetThreadId, newTurnId, (t) => ({
            ...t,
            status: t.answer ? 'completed' : 'error',
            errorMessage: t.answer ? undefined : 'Generation stopped.',
            elapsedMs: Math.round(performance.now() - startedAt),
          }));
        } else {
          const msg =
            err instanceof Error ? err.message : 'Network error during streaming.';
          updateTurn(targetThreadId, newTurnId, (t) => ({
            ...t,
            status: 'error',
            errorMessage: msg,
            elapsedMs: Math.round(performance.now() - startedAt),
          }));
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
    },
    [activeThread, activeThreadId, byoKeys, byoTavilyKey, isStreaming, selectedModel, updateTurn]
  );

  const handleNewThread = () => {
    stopActiveStream();
    setActiveThreadId(null);
  };

  const handleOpenThread = (threadId: string) => {
    stopActiveStream();
    setActiveThreadId(threadId);
  };

  const handleDeleteThread = (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) {
      setActiveThreadId(null);
    }
  };

  const handleFeedback = (threadId: string, turnId: string, vote: FeedbackVote) => {
    updateTurn(threadId, turnId, (t) => ({ ...t, feedback: vote }));
  };

  const keysSet = hasAnyByoKey || Boolean(byoTavilyKey);

  const providerKeyStatus = useMemo<Record<ByoProvider, ProviderKeyStatus>>(() => {
    const providers: ByoProvider[] = ['groq', 'openrouter', 'anthropic', 'llama'];
    const out = {} as Record<ByoProvider, ProviderKeyStatus>;
    for (const provider of providers) {
      if (byoKeys[provider]) out[provider] = 'yours';
      else if (models.some((m) => providerOfModel(m.id) === provider && m.available))
        out[provider] = 'server';
      else out[provider] = 'none';
    }
    return out;
  }, [byoKeys, models]);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text)]">
      {/* Compact header: wordmark, model picker, Keys with status label */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-canvas)] px-3 min-[480px]:gap-3 min-[480px]:px-5">
        <button
          type="button"
          onClick={handleNewThread}
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
          aria-label="Aletheia, new thread"
        >
          <span className="font-display flex h-7 w-7 items-center justify-center rounded-[3px] bg-[var(--text)] text-[17px] leading-none font-semibold text-[var(--bg-canvas)]">
            A
          </span>
          <span className="font-display hidden text-[20px] font-semibold tracking-[-0.01em] min-[480px]:inline">
            Aletheia
          </span>
        </button>

        <div className="flex min-w-0 items-center gap-2">
          <ModelPicker
            models={effectiveModels}
            selectedModel={selectedModel}
            onModelChange={handleModelChange}
            disabled={isStreaming}
            providerKeyStatus={providerKeyStatus}
          />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] font-medium whitespace-nowrap text-[var(--text)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
            title="Use your own API key (stored only in this browser)"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Keys
              <span className="hidden text-[var(--text-muted)] min-[560px]:inline">
                {' '}
                · {keysSet ? 'set' : 'not set'}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] active:bg-[var(--surface-subtle)]"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          {activeThread && (
            <button
              type="button"
              onClick={handleNewThread}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] font-medium whitespace-nowrap text-[var(--text)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden min-[560px]:inline">New thread</span>
              <span className="min-[560px]:hidden">New</span>
            </button>
          )}
        </div>
      </header>

      <ApiKeySettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        byoKeys={byoKeys}
        onSave={handleSaveByoKey}
        onRemove={handleRemoveByoKey}
        byoTavilyKey={byoTavilyKey || null}
        onSaveTavilyKey={handleSaveTavilyKey}
        onRemoveTavilyKey={handleRemoveTavilyKey}
      />

      {!activeThread ? (
        <main className="mx-auto w-full max-w-[720px] flex-1 px-4 pt-14 pb-16 min-[560px]:pt-20">
          <div className="mb-8">
            <p className="flex items-center gap-3 text-[11px] font-semibold tracking-[0.16em] text-[var(--accent)] uppercase">
              <span aria-hidden="true" className="h-px w-8 bg-[var(--accent)]" />
              AI answer engine
            </p>
            <h1 className="font-display mt-3 text-[44px] leading-[1.02] font-semibold tracking-[-0.015em] min-[560px]:text-[56px]">
              Aletheia
            </h1>
            <p className="mt-3 max-w-[540px] text-[16px] leading-[1.6] text-[var(--text-muted)]">
              Direct answer first. Every step checked against a fetched
              source, with the passage one tap away. If your question rests
              on a false premise, it says so before answering.
            </p>
          </div>

          <AskBox
            variant="home"
            selectedModel={selectedModel}
            isStreaming={isStreaming}
            onSubmit={(q) => submitQuestion(q)}
            keySource={selectedKeySource}
            onOpenKeySettings={() => setSettingsOpen(true)}
            disabledReason={askDisabledReason}
          />

          <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px] text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-faint)]">Try</span>
            {EXAMPLE_QUESTIONS.map((sample, idx) => (
              <span key={sample} className="inline-flex items-baseline gap-2">
                {idx > 0 && <span aria-hidden="true" className="text-[var(--text-faint)]">·</span>}
                <button
                  type="button"
                  onClick={() => submitQuestion(sample)}
                  className="inline-flex items-baseline gap-0.5 text-left font-medium text-[var(--text-soft)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:text-[var(--accent)] hover:decoration-[var(--accent)]"
                >
                  {sample}
                  <ArrowUpRight className="h-3 w-3 shrink-0 self-center" aria-hidden="true" />
                </button>
              </span>
            ))}
          </p>

          {(!hasAnyByoKey && hasLlmKey === false) ||
          (!byoTavilyKey && hasServerTavilyKey === false) ? (
            <section
              aria-label="Key status"
              className="mt-8 rounded-[3px] border border-[var(--border)] bg-[var(--surface)]"
            >
              <h2 className="border-b border-[var(--border)] px-4 py-2.5 text-[11px] font-semibold tracking-[0.1em] text-[var(--text-muted)] uppercase">
                Runs on your keys
              </h2>
              <dl className="divide-y divide-[var(--border)] text-[13.5px]">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0">
                    <dt className="font-medium text-[var(--text)]">Written answers</dt>
                    <dd className="mt-0.5 leading-relaxed text-[var(--text-muted)]">
                      {hasAnyByoKey
                        ? 'Your model key is set in this browser.'
                        : 'No model key yet. Add one for a checked, written answer, or use Extractive mode and read the fetched passages directly.'}
                    </dd>
                  </div>
                  {!hasAnyByoKey && (
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        className="inline-flex h-8 items-center rounded-[3px] bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)]"
                      >
                        Add a key
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModelChange('extractive:live')}
                        className="inline-flex h-8 items-center rounded-[3px] border border-[var(--border)] px-3 text-[12.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
                      >
                        Use Extractive
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0">
                    <dt className="font-medium text-[var(--text)]">Web search</dt>
                    <dd className="mt-0.5 leading-relaxed text-[var(--text-muted)]">
                      {byoTavilyKey
                        ? 'Your Tavily search key is set.'
                        : 'No Tavily key. Search falls back to DuckDuckGo, which is often blocked on hosted deployments and may return no sources.'}
                    </dd>
                  </div>
                  {!byoTavilyKey && (
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="inline-flex h-8 shrink-0 items-center rounded-[3px] border border-[var(--border)] px-3 text-[12.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
                    >
                      Add Tavily key
                    </button>
                  )}
                </div>
              </dl>
              <p className="border-t border-[var(--border)] px-4 py-2.5 text-[12px] leading-relaxed text-[var(--text-faint)]">
                Keys are stored only in this browser and sent only with your
                own requests. Nothing is stored on the server.
              </p>
            </section>
          ) : (
            <p className="mt-6 text-[12.5px] text-[var(--text-faint)]">
              Your keys are set in this browser. Nothing is stored on the server.
            </p>
          )}

          {threads.length > 0 && (
            <section className="mt-10" aria-label="Recent threads">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-[11px] font-semibold tracking-[0.09em] text-[var(--text-muted)] uppercase">
                  Recent threads
                </h2>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {threads.length} saved locally
                </span>
              </div>
              <div className="border-t border-[var(--border)]">
                {threads.map((thread) => {
                  const lastTurn = thread.turns[thread.turns.length - 1];
                  const srcCount = lastTurn?.sources.length ?? 0;
                  return (
                    <div
                      key={thread.id}
                      className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-1 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenThread(thread.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="block truncate text-[13.5px] font-medium text-[var(--text)]">
                          {thread.title}
                        </span>
                        <span className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatRelativeDate(thread.updatedAt)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {thread.turns.length}{' '}
                            {thread.turns.length === 1 ? 'turn' : 'turns'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {srcCount} {srcCount === 1 ? 'source' : 'sources'}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteThread(thread.id, e)}
                        aria-label={`Delete thread ${thread.title}`}
                        className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)] active:bg-[var(--danger-subtle)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </main>
      ) : (
        <div className="flex flex-1 flex-col">
          <main className="mx-auto w-full max-w-[760px] flex-1 px-4 pt-8 pb-12">
            <div className="space-y-10">
              {activeThread.turns.map((turn, idx) => {
                const isLastTurn = idx === activeThread.turns.length - 1;
                return (
                  <article
                    key={turn.id}
                    className={
                      idx > 0 ? 'border-t border-[var(--border)] pt-8' : undefined
                    }
                  >
                    <h1 className="font-display mb-4 text-[28px] leading-[1.2] font-semibold tracking-[-0.01em]">
                      {turn.query}
                    </h1>

                    <PipelineStatus
                      turn={turn}
                      onOpenKeySettings={() => setSettingsOpen(true)}
                    />

                    <AnswerView
                      turn={turn}
                      onFeedback={(vote) =>
                        handleFeedback(activeThread.id, turn.id, vote)
                      }
                      onRunExtractive={(q) => submitQuestion(q, 'extractive')}
                      followups={isLastTurn ? turn.followups : []}
                      followupsDisabled={isStreaming}
                      onFollowup={(q) => submitQuestion(q)}
                    />
                  </article>
                );
              })}
            </div>
          </main>

          <div className="sticky bottom-0 z-20 border-t border-[var(--border)] bg-[var(--bg-canvas)] px-4 py-3">
            <div className="mx-auto max-w-[760px]">
              <AskBox
                variant="followup"
                    selectedModel={selectedModel}
                    isStreaming={isStreaming}
                onSubmit={(q) => submitQuestion(q)}
                onStop={stopActiveStream}
                keySource={selectedKeySource}
                onOpenKeySettings={() => setSettingsOpen(true)}
                disabledReason={askDisabledReason}
                  />
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
