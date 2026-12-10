'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Clock, KeyRound, Plus, Trash2 } from 'lucide-react';
import { AnswerView } from '@/components/AnswerView';
import { ApiKeySettings } from '@/components/ApiKeySettings';
import { AskBox } from '@/components/AskBox';
import { FollowUps } from '@/components/FollowUps';
import { Footer } from '@/components/Footer';
import { PipelineStatus } from '@/components/PipelineStatus';
import { SourcesSidebar } from '@/components/SourcesSidebar';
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
  'What is the boiling point of liquid nitrogen in Kelvin?',
  'Latest major developments in fusion energy 2026',
  'Compare PostgreSQL vs DuckDB for analytical workloads',
  'How does a lithium-ion battery degrade over time?',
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
  const [activeTab, setActiveTab] = useState<'answer' | 'sources'>('answer');
  const [sourcesSidebarOpen, setSourcesSidebarOpen] = useState<boolean>(true);
  const [highlightedSourceIndex, setHighlightedSourceIndex] = useState<number | null>(null);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [storageReady, setStorageReady] = useState<boolean>(false);
  const [byoKeys, setByoKeys] = useState<Partial<Record<ByoProvider, string>>>({});
  const [byoTavilyKey, setByoTavilyKey] = useState<string>('');
  const [hasServerTavilyKey, setHasServerTavilyKey] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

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

  const currentSidebarTurn = useMemo(() => {
    if (!activeThread || activeThread.turns.length === 0) return null;
    if (activeTurnId) {
      const found = activeThread.turns.find((t) => t.id === activeTurnId);
      if (found) return found;
    }
    return activeThread.turns[activeThread.turns.length - 1];
  }, [activeThread, activeTurnId]);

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

      setActiveTurnId(newTurnId);
      setActiveTab('answer');
      setHighlightedSourceIndex(null);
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
    setActiveTurnId(null);
    setHighlightedSourceIndex(null);
    setActiveTab('answer');
  };

  const handleOpenThread = (threadId: string) => {
    stopActiveStream();
    setActiveThreadId(threadId);
    const found = threads.find((t) => t.id === threadId);
    const lastTurn = found?.turns[found.turns.length - 1];
    setActiveTurnId(lastTurn?.id ?? null);
    setHighlightedSourceIndex(null);
    setActiveTab('answer');
  };

  const handleDeleteThread = (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) {
      setActiveThreadId(null);
      setActiveTurnId(null);
    }
  };

  const handleSelectCitationSource = (turnId: string, sourceIndex: number) => {
    setActiveTurnId(turnId);
    setHighlightedSourceIndex(sourceIndex);
    setSourcesSidebarOpen(true);
  };

  const handleToggleSources = (turnId?: string) => {
    if (turnId) setActiveTurnId(turnId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setActiveTab((prev) => (prev === 'sources' ? 'answer' : 'sources'));
    } else {
      setSourcesSidebarOpen((prev) => !prev);
    }
  };

  const handleFeedback = (threadId: string, turnId: string, vote: FeedbackVote) => {
    updateTurn(threadId, turnId, (t) => ({ ...t, feedback: vote }));
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FFFFFF] text-[#0F172A]">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-[#FFFFFF] px-4 lg:px-6">
        <button
          type="button"
          onClick={handleNewThread}
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
          aria-label="Aletheia — new thread"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-[5px] bg-[#0F766E] text-[14px] font-bold text-[#FFFFFF]">
            A
          </span>
          <span className="text-[16px] font-semibold tracking-[-0.01em] text-[#0F172A] hover:text-[#0F766E]">
            Aletheia
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-[12px] font-medium text-[#334155] whitespace-nowrap transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            title="Use your own API key (stored only in this browser)"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Your API key</span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hasAnyByoKey || byoTavilyKey ? 'bg-[#0F766E]' : 'bg-[#CBD5E1]'
              }`}
              title={hasAnyByoKey || byoTavilyKey ? 'Your key is saved' : 'No key saved yet'}
            />
          </button>
          {activeThread && (
            <>
              <button
                type="button"
                onClick={handleNewThread}
                className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#334155] whitespace-nowrap transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New thread</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleSources()}
                className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1 font-mono text-[12px] font-medium tabular-nums whitespace-nowrap transition-colors ${
                  sourcesSidebarOpen
                    ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC]'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Sources ({currentSidebarTurn?.sources.length ?? 0})</span>
              </button>
            </>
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

      {/* Main Content */}
      {!activeThread ? (
        <main className="mx-auto flex w-full max-w-[740px] flex-1 flex-col justify-center px-4 py-16 sm:py-20">
          <div className="mb-7">
            <p className="text-[11.5px] font-semibold tracking-[0.14em] text-[#0F766E] uppercase">
              AI answer engine
            </p>
            <h1 className="mt-2 text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#0F172A] sm:text-[40px]">
              Aletheia
            </h1>
            <p className="mt-2 max-w-[480px] text-[15px] leading-relaxed text-[#475569]">
              Every claim traced to its source.
            </p>
          </div>

          <AskBox
            variant="home"
            models={effectiveModels}
            selectedModel={selectedModel}
            onModelChange={handleModelChange}
            isStreaming={isStreaming}
            onSubmit={(q) => submitQuestion(q)}
            keySource={selectedKeySource}
            onOpenKeySettings={() => setSettingsOpen(true)}
            disabledReason={askDisabledReason}
          />

          {hasLlmKey === false && !hasAnyByoKey && (
            <div className="mt-3 rounded-[6px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#92400E]">
              <span className="font-semibold">No LLM key set:</span> Aletheia
              runs on your own keys.{' '}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="font-medium underline hover:text-[#78350F]"
              >
                Add your own API key
              </button>{' '}
              (Groq, OpenRouter, Anthropic, or Llama API) for LLM synthesis, or
              select{' '}
              <button
                type="button"
                onClick={() => handleModelChange('extractive:live')}
                className="font-medium underline hover:text-[#78350F]"
              >
                Extractive (Live Web Sources, No LLM)
              </button>{' '}
              above.
            </div>
          )}

          {!byoTavilyKey && hasServerTavilyKey === false && (
            <div className="mt-3 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#475569]">
              For reliable sources, add a free Tavily search key — on hosted
              deployments DuckDuckGo is often blocked and may return no
              sources.{' '}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59]"
              >
                Add it in Your API key settings
              </button>
            </div>
          )}

          {/* Sample Research Questions */}
          <section className="mt-7" aria-label="Example questions">
            <h2 className="mb-2 text-[12px] font-semibold text-[#64748B]">
              Sample queries
            </h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {EXAMPLE_QUESTIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => submitQuestion(sample)}
                  className="rounded-[5px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-left text-[12.5px] leading-snug text-[#334155] transition-all hover:border-[#0F766E] hover:bg-[#FFFFFF] hover:text-[#0F172A] hover:shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
                >
                  {sample}
                </button>
              ))}
            </div>
          </section>

          {/* Local Recent Search History */}
          {threads.length > 0 && (
            <section className="mt-8" aria-label="Recent threads">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-[12px] font-semibold text-[#64748B]">
                  Recent threads
                </h2>
                <span className="font-mono text-[11px] tabular-nums text-[#94A3B8]">
                  {threads.length} saved locally
                </span>
              </div>
              <div className="divide-y divide-[#E2E8F0] rounded-[6px] border border-[#E2E8F0] bg-[#FFFFFF]">
                {threads.map((thread) => {
                  const lastTurn = thread.turns[thread.turns.length - 1];
                  const srcCount = lastTurn?.sources.length ?? 0;
                  return (
                    <div
                      key={thread.id}
                      onClick={() => handleOpenThread(thread.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenThread(thread.id);
                        }
                      }}
                      className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-[#F8FAFC]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium text-[#0F172A]">
                          {thread.title}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#64748B]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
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
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteThread(thread.id, e)}
                        aria-label={`Delete thread ${thread.title}`}
                        className="shrink-0 rounded p-1.5 text-[#94A3B8] transition-colors hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </main>
      ) : (
        <div className="flex min-h-[calc(100vh-3.5rem)] flex-1">
          {/* Primary Thread Stream */}
          <div className="flex min-w-0 flex-1 flex-col">
            <main className="mx-auto w-full max-w-[780px] flex-1 px-4 pt-6 pb-28 lg:px-8">
              <div className="space-y-10">
                {activeThread.turns.map((turn, idx) => {
                  const isFocusedTurn = currentSidebarTurn?.id === turn.id;
                  const isLastTurn = idx === activeThread.turns.length - 1;

                  return (
                    <article
                      key={turn.id}
                      onClick={() => setActiveTurnId(turn.id)}
                      className={
                        idx > 0 ? 'border-t border-[#E2E8F0] pt-8' : undefined
                      }
                    >
                      <h1 className="mb-3 text-[21px] font-semibold leading-snug tracking-tight text-[#0F172A]">
                        {turn.query}
                      </h1>

                      <PipelineStatus
                        turn={turn}
                        onOpenKeySettings={() => setSettingsOpen(true)}
                      />

                      {/* Answer | Sources Tabs */}
                      <div
                        role="tablist"
                        aria-label="View mode"
                        className="mb-4 flex items-center gap-5 border-b border-[#E2E8F0]"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={!isFocusedTurn || activeTab === 'answer'}
                          onClick={() => {
                            setActiveTurnId(turn.id);
                            setActiveTab('answer');
                          }}
                          className={`border-b-2 pb-2 text-[13px] font-medium whitespace-nowrap transition-colors ${
                            !isFocusedTurn || activeTab === 'answer'
                              ? 'border-[#0F766E] text-[#0F766E]'
                              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                          }`}
                        >
                          Answer
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={isFocusedTurn && activeTab === 'sources'}
                          onClick={() => {
                            setActiveTurnId(turn.id);
                            setActiveTab('sources');
                          }}
                          className={`inline-flex items-center gap-1.5 border-b-2 pb-2 text-[13px] font-medium whitespace-nowrap transition-colors ${
                            isFocusedTurn && activeTab === 'sources'
                              ? 'border-[#0F766E] text-[#0F766E]'
                              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                          }`}
                        >
                          <span>Sources</span>
                          <span className="font-mono text-[11.5px] tabular-nums">
                            ({turn.sources.length})
                          </span>
                        </button>
                      </div>

                      {isFocusedTurn && activeTab === 'sources' ? (
                        <SourcesSidebar
                          variant="tab"
                          sources={turn.sources}
                          highlightedSourceIndex={highlightedSourceIndex}
                          onSelectSource={(index) =>
                            setHighlightedSourceIndex(index)
                          }
                        />
                      ) : (
                        <>
                          <AnswerView
                            turn={turn}
                            highlightedSourceIndex={
                              isFocusedTurn ? highlightedSourceIndex : null
                            }
                            onSelectSource={(sourceIdx) =>
                              handleSelectCitationSource(turn.id, sourceIdx)
                            }
                            onToggleSources={() => handleToggleSources(turn.id)}
                            onFeedback={(vote) =>
                              handleFeedback(activeThread.id, turn.id, vote)
                            }
                            onRunExtractive={(q) => submitQuestion(q, 'extractive')}
                          />

                          {isLastTurn && turn.status === 'completed' && (
                            <FollowUps
                              followups={turn.followups}
                              disabled={isStreaming}
                              onSelect={(q) => submitQuestion(q)}
                            />
                          )}
                        </>
                      )}
                    </article>
                  );
                })}
              </div>
            </main>

            {/* Sticky Bottom Follow-up Input */}
            <div className="sticky bottom-0 z-20 border-t border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3 lg:px-8">
              <div className="mx-auto max-w-[780px]">
                <AskBox
                  variant="followup"
                  models={effectiveModels}
                  selectedModel={selectedModel}
                  onModelChange={handleModelChange}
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

          {/* Collapsible Right Sources Sidebar */}
          {sourcesSidebarOpen && (
            <div className="hidden w-[340px] shrink-0 lg:block">
              <div className="sticky top-14 h-[calc(100vh-3.5rem)]">
                <SourcesSidebar
                  variant="sidebar"
                  sources={currentSidebarTurn?.sources ?? []}
                  highlightedSourceIndex={highlightedSourceIndex}
                  onSelectSource={(idx) => setHighlightedSourceIndex(idx)}
                  onClose={() => setSourcesSidebarOpen(false)}
                />
              </div>
            </div>
          )}
        </div>
      )}

      <Footer />
    </div>
  );
}
