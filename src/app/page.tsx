'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, Clock, KeyRound, Moon, Plus, Sun, Trash2, X } from 'lucide-react';
import { AnswerView } from '@/components/AnswerView';
import { AletheiaAvatar, AvatarStateSheet, AVATAR_LINES, type AvatarState } from '@/components/AletheiaAvatar';
import { ApiKeySettings } from '@/components/ApiKeySettings';
import { AskBox } from '@/components/AskBox';
import { Footer } from '@/components/Footer';
import { ModelPicker, type ProviderKeyStatus } from '@/components/ModelPicker';
import { PipelineStatus } from '@/components/PipelineStatus';
import { parseAuditAnswer } from '@/lib/audit';
import { checkClaim } from '@/lib/check';
import type {
  AskMode,
  ByoProvider,
  Depth,
  SearchFilters,
  TurnKind,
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

/*
  Diagnostic rows on the home ledger: one true claim, one false premise,
  one unverifiable. Muted ink, run on click. The gutter preview shows the
  check each is built to exercise; the real verdict comes from the run.
*/
const DIAGNOSTICS: Array<{
  id: string;
  kind: string;
  question: string;
  expect: string;
  gutter: 'solid' | 'dashed' | 'stop';
  colour: string;
}> = [
  {
    id: 'D01',
    kind: 'True claim',
    question: 'What is the boiling point of liquid nitrogen in Kelvin?',
    expect: 'Expect a solid gutter: a number a fetched passage can confirm.',
    gutter: 'solid',
    colour: 'var(--verified)',
  },
  {
    id: 'D02',
    kind: 'False premise',
    question: 'Why did Einstein fail maths in school?',
    expect: 'Expect the premise rejected above the answer, in red ink.',
    gutter: 'stop',
    colour: 'var(--danger)',
  },
  {
    id: 'D03',
    kind: 'Unverifiable',
    question: 'What exact words did Shakespeare speak on the last day of his life?',
    expect: 'Expect an empty receipt void and an honest I do not know.',
    gutter: 'dashed',
    colour: 'var(--warning)',
  },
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


const DEPTH_OPTIONS: Array<{ id: Depth; label: string; hint: string }> = [
  { id: 'quick', label: 'Quick', hint: 'Fewer sources, concise answer' },
  { id: 'checked', label: 'Checked', hint: 'Full audit, the default' },
  { id: 'deep', label: 'Deep', hint: 'More sources, second search for weak steps' },
];

function SegmentedButton({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      className={`inline-flex min-h-[32px] items-center border px-2.5 py-1 font-mono text-[11.5px] font-medium tracking-[0.04em] whitespace-nowrap uppercase transition-colors ${
        active
          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]'
          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-soft)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]'
      }`}
    >
      {children}
    </button>
  );
}

/** Depth and source filters live in the top utility bar, wired to the same state. */
function UtilityControls({
  depth,
  setDepth,
  filters,
  setFilters,
}: {
  depth: Depth;
  setDepth: (depth: Depth) => void;
  filters: SearchFilters;
  setFilters: (filters: SearchFilters) => void;
}) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Depth">
        <span className="micro-label mr-0.5 hidden text-[var(--text-faint)] xl:inline">
          Depth
        </span>
        {DEPTH_OPTIONS.map((option) => (
          <SegmentedButton
            key={option.id}
            active={depth === option.id}
            onClick={() => setDepth(option.id)}
            title={option.hint}
          >
            {option.label}
          </SegmentedButton>
        ))}
      </div>
      <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Source filters">
        <SegmentedButton
          active={filters.officialOnly}
          onClick={() => setFilters({ ...filters, officialOnly: !filters.officialOnly })}
          title="Only government, university, and official sources"
        >
          Official only
        </SegmentedButton>
        <SegmentedButton
          active={filters.pastYear}
          onClick={() => setFilters({ ...filters, pastYear: !filters.pastYear })}
          title="Only sources from the past year"
        >
          Past year
        </SegmentedButton>
      </div>
    </>
  );
}

/** Ask / Paste and check: the mode switch must be impossible to miss. */
function ModeSwitch({
  inputMode,
  setInputMode,
}: {
  inputMode: TurnKind;
  setInputMode: (mode: TurnKind) => void;
}) {
  return (
    <div className="relative grid grid-cols-2 border border-[var(--border-strong)] bg-[var(--surface)]" role="group" aria-label="Mode">
      <span
        aria-hidden="true"
        className="mode-thumb absolute inset-y-0 left-0 w-1/2 bg-[var(--accent)]"
        style={{ transform: inputMode === 'paste' ? 'translateX(100%)' : 'translateX(0)' }}
      />
      <button
        type="button"
        aria-pressed={inputMode === 'ask'}
        onClick={() => setInputMode('ask')}
        className={`relative z-[1] min-h-[52px] px-3 py-2 text-left transition-colors ${
          inputMode === 'ask'
            ? 'text-[var(--on-accent)]'
            : 'text-[var(--text-soft)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]'
        }`}
      >
        <span className="block text-[15px] font-semibold tracking-[-0.01em]">
          Ask a question
        </span>
        <span
          className={`mt-0.5 hidden text-[11.5px] leading-snug min-[560px]:block ${
            inputMode === 'ask' ? 'text-[var(--on-accent)] opacity-80' : 'text-[var(--text-muted)]'
          }`}
        >
          Question in, checked ledger out
        </span>
      </button>
      <button
        type="button"
        aria-pressed={inputMode === 'paste'}
        onClick={() => setInputMode('paste')}
        title="Paste any text and check it claim by claim"
        className={`relative z-[1] min-h-[52px] border-l border-[var(--border-strong)] px-3 py-2 text-left transition-colors ${
          inputMode === 'paste'
            ? 'text-[var(--on-accent)]'
            : 'text-[var(--text-soft)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]'
        }`}
      >
        <span className="block text-[15px] font-semibold tracking-[-0.01em]">
          Paste and check
        </span>
        <span
          className={`mt-0.5 hidden text-[11.5px] leading-snug min-[560px]:block ${
            inputMode === 'paste' ? 'text-[var(--on-accent)] opacity-80' : 'text-[var(--text-muted)]'
          }`}
        >
          Any text in, diff marks out
        </span>
      </button>
    </div>
  );
}

interface MemoryLine {
  id: string;
  label: string;
  text: string;
}

/** Plain lines Aletheia carries from earlier turns. Derived in code. */
function memoryLines(thread: Thread): MemoryLine[] {
  const lines: MemoryLine[] = [];
  for (const turn of thread.turns) {
    if (turn.status !== 'completed') continue;
    if (!turn.answer && !(turn.kind === 'paste' && turn.claims)) continue;
    lines.push({
      id: `${turn.id}:q`,
      label: turn.kind === 'paste' ? 'You pasted' : 'You asked',
      text: turn.query.replace(/\s+/g, ' ').slice(0, 160),
    });
    const direct = turn.answer
      ? parseAuditAnswer(turn.answer, turn.sources).direct
      : null;
    lines.push({
      id: `${turn.id}:a`,
      label: 'Answer carried',
      text: (
        direct ??
        (turn.kind === 'paste' && turn.claims
          ? `${turn.claims.length} pasted claims checked against fetched sources.`
          : turn.answer)
      )
        .replace(/\*\*/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 200),
    });
  }
  return lines;
}

/**
 * Bottom memory bar: what Aletheia carries in this thread, as tokens.
 * The delete control is always visible; nothing depends on hover.
 * Deleted lines are excluded from the history sent with the next question.
 */
function MemoryBar({
  thread,
  onDeleteLine,
}: {
  thread: Thread;
  onDeleteLine: (lineId: string) => void;
}) {
  const deleted = new Set(thread.deletedMemoryIds ?? []);
  const lines = memoryLines(thread).filter((line) => !deleted.has(line.id));
  const [collapsing, setCollapsing] = useState<string | null>(null);
  return (
    <section
      id="memory-bar"
      aria-label="Memory carried in this thread"
      className="border-b border-[var(--border)] px-4 py-2 md:px-6"
    >
      <div className="flex items-start gap-3">
        <p className="shrink-0 pt-1.5">
          <span className="sec-code text-[var(--accent)]">MEM</span>{' '}
          <span className="micro-label text-[var(--text-faint)]">Memory · {lines.length}</span>
        </p>
        {lines.length === 0 ? (
          <p className="pt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
            Nothing carried yet. After an answer, the question and direct
            answer appear here as deletable tokens.
          </p>
        ) : (
          <ul className="flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto md:max-h-[76px] md:flex-wrap md:overflow-y-auto">
            {lines.map((line) => (
              <li
                key={line.id}
                className={`inline-flex max-w-full shrink-0 items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--surface)] py-1 pr-1 pl-2 ${collapsing === line.id ? 'token-collapsing' : ''}`}
                title={`${line.label}: ${line.text}`}
              >
                <span className="micro-label shrink-0 text-[var(--accent)]">
                  {line.label === 'Answer carried' ? 'Ans' : line.label === 'You pasted' ? 'Paste' : 'Ask'}
                </span>
                <span className="max-w-[220px] truncate text-[12px] text-[var(--text-soft)]">
                  {line.text}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCollapsing(line.id);
                    window.setTimeout(() => onDeleteLine(line.id), 180);
                  }}
                  aria-label={`Delete memory: ${line.label}: ${line.text}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center border md:h-6 md:w-6 border-[var(--border)] text-[var(--text-muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)] active:bg-[var(--danger-subtle)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Gutter preview for diagnostic rows: solid, dashed, or red T-bar stop. */
function DiagnosticGutter({
  kind,
  colour,
}: {
  kind: 'solid' | 'dashed' | 'stop';
  colour: string;
}) {
  return (
    <span aria-hidden="true" className="relative block h-10 w-full bg-[var(--void)] md:h-auto md:w-14">
      <span className="absolute top-0 bottom-0 left-1/2 hidden w-px -translate-x-1/2 bg-[var(--border-strong)] md:block" />
      <span className="absolute top-1/2 right-0 left-0 h-px -translate-y-1/2 bg-[var(--border)] md:hidden" />
      {kind === 'solid' && (
        <span className="absolute top-1/2 right-0 left-0 h-[3px] -translate-y-1/2 md:top-[34px]" style={{ backgroundColor: colour }} />
      )}
      {kind === 'dashed' && (
        <span className="absolute top-1/2 right-0 left-0 -translate-y-1/2 border-t-[3px] border-dashed md:top-[34px]" style={{ borderColor: colour }} />
      )}
      {kind === 'stop' && (
        <>
          <span className="absolute top-1/2 left-0 h-[3px] w-[46%] -translate-y-1/2 md:top-[34px]" style={{ backgroundColor: colour }} />
          <span className="absolute top-1/2 left-[46%] h-[30px] w-[3px] -translate-y-1/2 md:top-[34px]" style={{ backgroundColor: colour }} />
        </>
      )}
      <span
        className="spine-node top-1/2 left-1/2 md:top-[34px]"
        style={{ backgroundColor: kind === 'stop' ? 'var(--void)' : colour, border: `2px solid ${colour}` }}
      />
      <span className="absolute top-1/2 left-0 h-[7px] w-[7px] -translate-y-1/2 md:top-[34px]" style={{ backgroundColor: colour }} />
      {kind !== 'stop' && (
        <span className="absolute top-1/2 right-0 h-[7px] w-[7px] -translate-y-1/2 md:top-[34px]" style={{ backgroundColor: colour }} />
      )}
    </span>
  );
}

/** Coordinate tick ruler: ticks align to ledger columns, labels are real positions. */
function TickRuler() {
  return (
    <div aria-hidden="true" className="relative flex h-[22px] items-end justify-between overflow-hidden border-b border-[var(--border)] px-4">
      <span className="ruler-sweep absolute bottom-0 left-0 h-[2px] w-full bg-[var(--accent)] opacity-60" />
      {Array.from({ length: 41 }, (_, i) => (
        <span
          key={i}
          className="w-px bg-[var(--border-strong)]"
          style={{ height: i % 10 === 0 ? 11 : i % 5 === 0 ? 8 : 5, opacity: i % 5 === 0 ? 1 : 0.55 }}
        />
      ))}
      <span className="absolute top-[2px] left-6 font-mono text-[9px] tabular-nums text-[var(--text-faint)]">00</span>
      <span className="absolute top-[2px] left-1/2 -translate-x-1/2 font-mono text-[9px] tabular-nums text-[var(--text-faint)]">SPINE</span>
      <span className="absolute top-[2px] right-6 font-mono text-[9px] tabular-nums text-[var(--text-faint)]">100</span>
    </div>
  );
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
  const [inputMode, setInputMode] = useState<TurnKind>('ask');
  const [depth, setDepth] = useState<Depth>('checked');
  const [filters, setFilters] = useState<SearchFilters>({
    officialOnly: false,
    pastYear: false,
  });
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [threadsOpen, setThreadsOpen] = useState<boolean>(false);
  const [askFocused, setAskFocused] = useState<boolean>(false);
  const [showAvatarSheet, setShowAvatarSheet] = useState<boolean>(false);
  useEffect(() => { setShowAvatarSheet(window.location.search.includes('avatar-states=1')); }, []);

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
    if (inputMode === 'paste') return null;
    if (selectedModel === 'extractive:live') return null;
    if (selectedKeySource === 'none') {
      const provider = providerOfModel(selectedModel);
      const label = provider && provider !== 'extractive' ? PROVIDER_LABELS[provider] : 'this provider';
      return `Add your ${label} key to ask with this model, or switch to Extractive mode.`;
    }
    return null;
  }, [inputMode, selectedModel, selectedKeySource]);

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
    async (
      rawQuery: string,
      options: {
        forcedMode?: AskMode;
        kind?: TurnKind;
        filtersOverride?: SearchFilters;
      } = {}
    ) => {
      const query = rawQuery.trim();
      if (!query || isStreaming) return;
      const kind: TurnKind = options.kind ?? inputMode;
      const turnFilters = options.filtersOverride ?? filters;

      const mode: AskMode =
        options.forcedMode ??
        (selectedModel === 'extractive:live' ? 'extractive' : 'auto');

      const now = Date.now();
      const newTurnId = createId();
      const newTurn: Turn = {
        id: newTurnId,
        query,
        kind,
        depth,
        filters: turnFilters,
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
          title:
            kind === 'paste'
              ? `Paste and check: ${query.slice(0, 80)}`
              : query.slice(0, 120),
          createdAt: now,
          updatedAt: now,
          model: selectedModel,
          turns: [newTurn],
        };
        setThreads((prev) => [createdThread, ...prev]);
        setActiveThreadId(targetThreadId);
      } else {
        // Build thread context from completed turns
        const deletedMemory = new Set(activeThread.deletedMemoryIds ?? []);
        for (const existing of activeThread.turns) {
          if (existing.status === 'completed' && existing.answer) {
            if (!deletedMemory.has(`${existing.id}:q`)) {
              history.push({ role: 'user', content: existing.query.slice(0, 2000) });
            }
            if (!deletedMemory.has(`${existing.id}:a`)) {
              history.push({ role: 'assistant', content: existing.answer.slice(0, 1400) });
            }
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
            kind,
            depth,
            filters: turnFilters,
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
          } else if (eventName === 'status') {
            const message =
              typeof payload.message === 'string' ? payload.message : '';
            if (message) {
              updateTurn(targetThreadId!, newTurnId, (t) => ({
                ...t,
                statusNote: message,
              }));
            }
          } else if (eventName === 'claims') {
            const claims = Array.isArray(payload.claims)
              ? (payload.claims as Turn['claims'])
              : [];
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              claims,
              claimsCapped: Boolean(payload.claimsCapped),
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
    [activeThread, activeThreadId, byoKeys, byoTavilyKey, depth, filters, inputMode, isStreaming, selectedModel, updateTurn]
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

  const handleDeleteMemoryLine = (threadId: string, lineId: string) => {
    setThreads((prev) =>
      prev.map((thread) =>
        thread.id === threadId
          ? {
              ...thread,
              deletedMemoryIds: Array.from(
                new Set([...(thread.deletedMemoryIds ?? []), lineId])
              ),
            }
          : thread
      )
    );
  };

  const keysSet = hasAnyByoKey || Boolean(byoTavilyKey);

  /* Header system readout, from real pipeline state of the last turn. */
  const lastTurn = activeThread?.turns[activeThread.turns.length - 1];
  const systemState = !lastTurn || lastTurn.status === 'completed'
    ? 'IDLE'
    : lastTurn.status === 'error'
      ? 'FAULT'
      : lastTurn.depth === 'deep' && lastTurn.statusNote
        ? 'DEEP PASS'
        : lastTurn.status === 'rewriting'
          ? 'PLANNING'
          : lastTurn.status === 'searching'
            ? 'SEARCHING'
            : lastTurn.status === 'reading'
              ? 'READING'
              : 'CHECKING';
  /* Avatar mood, wired to the same real pipeline state. Completed turns
     read their actual verdicts: premise, weak, not found, or verified. */
  const avatarState: AvatarState = (() => {
    if (!lastTurn) return askFocused ? 'attentive' : 'idle';
    if (lastTurn.status === 'error') return 'error';
    if (lastTurn.status === 'searching' || lastTurn.status === 'rewriting')
      return lastTurn.depth === 'deep' && lastTurn.statusNote ? 'deep' : 'searching';
    if (lastTurn.status === 'reading' || lastTurn.status === 'streaming')
      return lastTurn.depth === 'deep' && lastTurn.statusNote ? 'deep' : 'checking';
    if (lastTurn.status === 'completed') {
      if (lastTurn.kind === 'paste' && lastTurn.claims) {
        const checks = lastTurn.claims.filter((c) => c.checkable).map((c) =>
          checkClaim(c.text, c.citations.map((n) => lastTurn.sources.find((src) => src.index === n)).filter(Boolean) as SourceItem[]));
        if (checks.some((c) => c.status === 'not-found' || c.status === 'contradicted')) return 'notfound';
        if (checks.some((c) => c.status === 'weak')) return 'weak';
        return checks.length > 0 ? 'verified' : 'idle';
      }
      const audit = parseAuditAnswer(lastTurn.answer, lastTurn.sources);
      if (audit.premise) return 'premise';
      if (lastTurn.sources.length === 0 || lastTurn.unsourcedWarning) return 'notfound';
      if (audit.steps.some((step) => step.check.status === 'not-found' || step.check.status === 'contradicted')) return 'notfound';
      if (audit.steps.some((step) => step.check.status === 'weak')) return 'weak';
      return 'verified';
    }
    return 'idle';
  })();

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

  const focusAskBox = (mode: TurnKind) => {
    setInputMode(mode);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.setTimeout(() => {
      document.querySelector<HTMLTextAreaElement>('main textarea, [data-ask-input] textarea, textarea')?.focus();
    }, 60);
  };
  const scrollToMemory = () => {
    const el = document.getElementById('memory-bar') ?? document.getElementById('recent-threads');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const railIndex = settingsOpen ? 4 : threadsOpen ? 2 : inputMode === 'paste' ? 1 : 0;
  const railItems = [
    { code: 'ASK', plain: 'Ask', action: () => focusAskBox('ask') },
    { code: 'PST', plain: 'Paste', action: () => focusAskBox('paste') },
    { code: 'THR', plain: 'Threads', action: () => setThreadsOpen((v) => !v) },
    { code: 'MEM', plain: 'Memory', action: scrollToMemory },
    { code: 'KEY', plain: 'Keys', action: () => setSettingsOpen(true) },
  ];

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text)]">
      {/* Command rail: desktop only, plain word beside every code.
          Phone uses the top bar and thumb bar instead. */}
      <aside aria-label="Sections" className="sticky top-0 hidden h-screen w-[88px] shrink-0 flex-col border-r border-[var(--border-strong)] bg-[var(--surface)] lg:flex">
        <div className="flex h-[57px] items-center justify-center border-b border-[var(--border-strong)]">
          <button type="button" onClick={() => focusAskBox(inputMode)} aria-label="Aletheia avatar, go to ask box" title={AVATAR_LINES[avatarState]}>
            <AletheiaAvatar state={avatarState} size={46} />
          </button>
        </div>
        <nav className="relative">
          <span
            aria-hidden="true"
            className="rail-indicator absolute top-0 left-0 h-16 w-[4px] bg-[var(--accent)]"
            style={{ transform: `translateY(${railIndex * 64}px)` }}
          />
          {railItems.map((item, idx) => (
            <button
              key={item.code}
              type="button"
              onClick={item.action}
              aria-current={railIndex === idx ? 'true' : undefined}
              className={`flex h-16 w-full flex-col items-center justify-center gap-0.5 border-b border-[var(--border)] ${
                railIndex === idx ? 'bg-[var(--accent-subtle)] text-[var(--accent)]' : 'text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
              }`}
            >
              <span className="font-mono text-[12px] font-semibold tracking-[0.14em]">{item.code}</span>
              <span className="text-[11.5px] font-medium">{item.plain}</span>
            </button>
          ))}
        </nav>
        <div className="mt-auto border-t border-[var(--border)] px-2 py-3 text-center">
          <p className="font-mono text-[10px] leading-[1.7] text-[var(--text-faint)]">
            J / K rows
            <br />
            Enter inspect
            <br />
            Esc close
          </p>
          <p className="micro-label mt-2 text-[var(--text-faint)]">Axis Y</p>
        </div>
      </aside>
      <div
        className="blueprint-field flex min-w-0 flex-1 flex-col"
        onFocus={(e) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') setAskFocused(true); }}
        onBlur={(e) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') setAskFocused(false); }}
      >
      {/* Top utility bar: wordmark, threads, depth, filters, model, keys, theme. */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-[var(--border-strong)] bg-[var(--bg-canvas)]">
        <div className="mx-auto flex w-full max-w-[1360px] flex-nowrap items-center gap-x-3 overflow-x-auto border-x border-[var(--border)] px-3 py-2 md:px-6">
          <button
            type="button"
            onClick={handleNewThread}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
            aria-label="Aletheia, new thread"
          >
            <AletheiaAvatar state={avatarState} size={34} />
            <span className="text-[17px] font-semibold tracking-[-0.02em]">
              Aletheia
            </span>
            <span className="hidden items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-2 py-1 md:inline-flex" aria-live="polite">
              <span
                aria-hidden="true"
                className={`h-[7px] w-[7px] ${systemState === 'IDLE' ? '' : 'state-tick'}`}
                style={{ backgroundColor: systemState === 'FAULT' ? 'var(--danger)' : systemState === 'IDLE' ? 'var(--verified)' : 'var(--accent)' }}
              />
              <span className="micro-label text-[var(--text-muted)]">System · {systemState === 'IDLE' ? 'Ready' : systemState}</span>
            </span>
          </button>

          <div className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={threadsOpen}
              onClick={() => setThreadsOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-[11.5px] font-medium tracking-[0.04em] whitespace-nowrap uppercase transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
            >
              Threads · {threads.length}
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${threadsOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {threadsOpen && (
              <div className="fixed top-[54px] left-3 z-40 lg:left-[100px] max-h-[min(70vh,520px)] w-[min(360px,calc(100vw-24px))] overflow-y-auto border border-[var(--border-strong)] bg-[var(--surface)]">
                <p className="micro-label border-b border-[var(--border)] px-3 py-2 text-[var(--text-faint)]">
                  Saved in this browser
                </p>
                {threads.length === 0 ? (
                  <p className="px-3 py-3 text-[12.5px] text-[var(--text-muted)]">
                    No threads yet. Ask a question and it lands here.
                  </p>
                ) : (
                  threads.map((thread) => (
                    <div
                      key={thread.id}
                      className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2 last:border-b-0"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setThreadsOpen(false);
                          handleOpenThread(thread.id);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="block truncate text-[13px] font-medium text-[var(--text)]">
                          {thread.title}
                        </span>
                        <span className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatRelativeDate(thread.updatedAt)}
                          </span>
                          <span>
                            {thread.turns.length}{' '}
                            {thread.turns.length === 1 ? 'turn' : 'turns'}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteThread(thread.id, e)}
                        aria-label={`Delete thread ${thread.title}`}
                        className="inline-flex min-h-[32px] shrink-0 items-center gap-1 border border-[var(--border)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)] active:bg-[var(--danger-subtle)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <UtilityControls
            depth={depth}
            setDepth={setDepth}
            filters={filters}
            setFilters={setFilters}
          />

          <div className="ml-auto flex shrink-0 items-center gap-2">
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
              className="inline-flex h-8 shrink-0 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-[11.5px] font-medium tracking-[0.04em] whitespace-nowrap uppercase transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
              title="Use your own API key (stored only in this browser)"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Keys
                <span
                  className={`hidden min-[560px]:inline ${keysSet ? 'text-[var(--verified)]' : 'text-[var(--warning)]'}`}
                >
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
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] active:bg-[var(--surface-subtle)]"
            >
              <span key={theme} className="theme-flip">
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>
            {activeThread && (
              <button
                type="button"
                onClick={handleNewThread}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-[11.5px] font-medium tracking-[0.04em] whitespace-nowrap uppercase transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden min-[560px]:inline">New thread</span>
                <span className="min-[560px]:hidden">New</span>
              </button>
            )}
          </div>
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
        <main className="mx-auto w-full max-w-[1360px] flex-1 border-x border-[var(--border)] px-4 pt-8 pb-16 md:px-6">
          {showAvatarSheet && <div className="mb-8"><AvatarStateSheet /></div>}
          {/* Avatar host: the face of the instrument, plain words first */}
          <div className="boot mb-6 flex items-center gap-4" style={{ ['--d' as string]: '0ms' }}>
            <button
              type="button"
              onClick={() => focusAskBox(inputMode)}
              aria-label="Aletheia avatar, go to ask box"
              className="shrink-0"
            >
              <AletheiaAvatar state={avatarState} size={104} />
            </button>
            <div className="relative max-w-[560px] border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3">
              <span aria-hidden="true" className="absolute top-1/2 -left-[7px] h-[12px] w-[12px] -translate-y-1/2 rotate-45 border-b border-l border-[var(--border-strong)] bg-[var(--surface)]" />
              <p aria-live="polite" className="text-[15px] leading-relaxed text-[var(--text)]">
                {AVATAR_LINES[avatarState]}
              </p>
              <p className="micro-label mt-1.5 text-[var(--text-faint)]">
                Aletheia · truth sentinel · {avatarState}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            <div className="boot max-w-[760px]" style={{ ['--d' as string]: '0ms' }}>
              <p className="micro-label flex items-center gap-3 text-[var(--accent)]">
                <span aria-hidden="true" className="h-px w-8 bg-[var(--accent)]" />
                SEC.00 · AI answer engine · double-entry truth ledger
              </p>
              <h1 className="display-type mt-3 text-[32px] leading-[1.1] font-semibold min-[560px]:text-[48px]">
                The AI answer engine that{' '}
                <span className="text-[var(--accent)]">proves</span> every step
                from live sources and admits what it cannot verify.
              </h1>
              <p className="mt-3 max-w-[62ch] text-[15.5px] leading-relaxed text-[var(--text-muted)]">
                Type a question below, or paste any text to check it. Claims
                sit on the left, the exact source passage on the right. The
                line between them is the verdict: solid means proven, dashed
                means weak, a red stop means not found.
              </p>
              <p className="mt-2 font-mono text-[11px] tracking-[0.06em] text-[var(--text-faint)] uppercase">
                Fig.01 · Spine reading · Axis X claim to receipt
              </p>
            </div>
            <dl
              style={{ ['--d' as string]: '140ms' }}
              aria-label="How to read the gutter"
              className="boot grid grid-cols-3 gap-x-5 font-mono text-[11px] text-[var(--text-muted)]"
            >
              <div>
                <span aria-hidden="true" className="relative block h-[3px] w-14 bg-[var(--verified)]"><span className="absolute top-1/2 left-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 border-2 border-[var(--verified)] bg-[var(--verified)]" /></span>
                <dt className="mt-1.5 tracking-[0.08em] uppercase">Solid</dt>
                <dd>Verified</dd>
              </div>
              <div>
                <span aria-hidden="true" className="relative block w-14 border-t-[3px] border-dashed border-[var(--warning)]"><span className="absolute top-0 left-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 border-2 border-[var(--warning)] bg-[var(--warning)]" /></span>
                <dt className="mt-1.5 tracking-[0.08em] uppercase">Dashed</dt>
                <dd>Weak check</dd>
              </div>
              <div>
                <span aria-hidden="true" className="relative block h-[3px] w-14 bg-[var(--danger)]">
                  <span className="absolute top-1/2 left-[46%] h-[22px] w-[3px] -translate-y-1/2 bg-[var(--danger)]" />
                  <span className="absolute top-1/2 left-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 border-2 border-[var(--danger)] bg-[var(--bg-canvas)]" />
                </span>
                <dt className="mt-1.5 tracking-[0.08em] uppercase">T-bar</dt>
                <dd>Not found</dd>
              </div>
            </dl>
          </div>

          {/* The ledger is the home. Row 0 is the input. */}
          <section
            aria-label="Ask ledger"
            style={{ ['--d' as string]: '220ms' }}
            className="instrument-frame boot-frame boot mt-8 border border-[var(--border-strong)] bg-[var(--surface)]"
          >
            <TickRuler />
            <div
              aria-hidden="true"
              className="hidden border-b border-[var(--border-strong)] md:grid md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]"
            >
              <p className="px-4 py-2">
                <span className="sec-code text-[var(--accent)]">SEC.01</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">Row 00 · Claim / question</span>
              </p>
              <span className="relative flex items-center justify-center bg-[var(--void)]">
                <span aria-hidden="true" className="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-[var(--border-strong)]" />
                <span aria-hidden="true" className="relative h-[7px] w-[7px] border-2 border-[var(--text-faint)] bg-[var(--void)]" />
              </span>
              <p className="px-4 py-2">
                <span className="sec-code text-[var(--accent)]">SEC.02</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">Instrument readout</span>
              </p>
            </div>

            <div className="grid border-b border-[var(--border)] md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]">
              <div className="px-4 py-4">
                <ModeSwitch inputMode={inputMode} setInputMode={setInputMode} />
                <div className="mt-3">
                  <AskBox
                    variant="home"
                    selectedModel={selectedModel}
                    isStreaming={isStreaming}
                    onSubmit={(q) => submitQuestion(q)}
                    keySource={selectedKeySource}
                    onOpenKeySettings={() => setSettingsOpen(true)}
                    disabledReason={askDisabledReason}
                    submitLabel={inputMode === 'paste' ? 'Check claims' : 'Ask'}
                    rows={inputMode === 'paste' ? 7 : 3}
                    submitOnEnter={inputMode === 'ask'}
                    placeholder={
                      inputMode === 'paste'
                        ? 'Paste any text here. A ChatGPT answer, an email, a news claim. Each factual claim is checked against live sources and marked in place.'
                        : undefined
                    }
                  />
                </div>
                {inputMode === 'paste' && (
                  <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                    Up to 12 claims are checked per paste. Opinions are
                    labelled not checkable, never forced into a verdict.
                  </p>
                )}
                {askDisabledReason && (
                  <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--warning)]">
                    {askDisabledReason}
                  </p>
                )}
              </div>
              <DiagnosticGutter kind="dashed" colour="var(--border-strong)" />
              <div className="bg-[var(--surface-subtle)] px-4 py-4">
                <dl className="space-y-3 font-mono text-[12px] leading-relaxed">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="micro-label text-[var(--text-faint)]">Model key</dt>
                    <dd
                      className={
                        selectedModel === 'extractive:live'
                          ? 'text-[var(--text-muted)]'
                          : selectedKeySource === 'none'
                            ? 'text-[var(--warning)]'
                            : 'text-[var(--verified)]'
                      }
                    >
                      {selectedModel === 'extractive:live'
                        ? 'EXTRACTIVE · NO KEY'
                        : selectedKeySource === 'yours'
                          ? 'YOUR KEY · SET'
                          : selectedKeySource === 'server'
                            ? 'SERVER KEY · SET'
                            : 'NOT SET'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="micro-label text-[var(--text-faint)]">Search key</dt>
                    <dd
                      className={
                        byoTavilyKey || hasServerTavilyKey
                          ? 'text-[var(--verified)]'
                          : 'text-[var(--warning)]'
                      }
                    >
                      {byoTavilyKey
                        ? 'TAVILY · YOUR KEY'
                        : hasServerTavilyKey
                          ? 'TAVILY · SERVER KEY'
                          : hasServerTavilyKey === null
                            ? 'CHECKING'
                            : 'DUCKDUCKGO FALLBACK'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="micro-label text-[var(--text-faint)]">Depth</dt>
                    <dd className="text-[var(--text)] uppercase">{depth}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="micro-label text-[var(--text-faint)]">Filters</dt>
                    <dd className="text-[var(--text)] uppercase">
                      {filters.officialOnly || filters.pastYear
                        ? [filters.officialOnly ? 'Official' : null, filters.pastYear ? 'Past year' : null]
                            .filter(Boolean)
                            .join(' · ')
                        : 'None'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="micro-label text-[var(--text-faint)]">Checker</dt>
                    <dd className="text-[var(--text)]">CODE · NUMBERS / DATES / NAMES</dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                  {!hasAnyByoKey && hasLlmKey === false && selectedModel !== 'extractive:live' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        className="inline-flex min-h-[36px] items-center bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)]"
                      >
                        Add a key
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModelChange('extractive:live')}
                        className="inline-flex min-h-[36px] items-center border border-[var(--border-strong)] px-3 text-[12.5px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface)] active:bg-[var(--surface)]"
                      >
                        Use Extractive
                      </button>
                    </>
                  )}
                  {!byoTavilyKey && hasServerTavilyKey === false && (
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="inline-flex min-h-[36px] items-center border border-[var(--border-strong)] px-3 text-[12.5px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface)] active:bg-[var(--surface)]"
                    >
                      Add Tavily key
                    </button>
                  )}
                </div>
                <p className="mt-3 border-t border-[var(--border)] pt-3 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  Depth is how hard it searches before answering. Official
                  only and Past year limit which sources count. Leave them
                  as they are if unsure, Checked works for most questions.
                </p>
                <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-faint)]">
                  Keys are stored only in this browser and sent only with your
                  own requests. Nothing is stored on the server.
                </p>
              </div>
            </div>

            {/* Diagnostic rows: the claim/receipt structure before asking. */}
            <div
              aria-hidden="true"
              className="hidden border-b border-[var(--border)] md:grid md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]"
            >
              <p className="px-4 py-2">
                <span className="sec-code text-[var(--accent)]">SEC.03</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">Diagnostics · run to check</span>
              </p>
              <span className="bg-[var(--void)]" />
              <p className="px-4 py-2">
                <span className="sec-code text-[var(--accent)]">SEC.04</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">Expected receipt behaviour</span>
              </p>
            </div>
            {DIAGNOSTICS.map((diag, diagIdx) => (
              <button
                key={diag.id}
                type="button"
                onClick={() => submitQuestion(diag.question, { kind: 'ask' })}
                style={{ ['--d' as string]: `${420 + diagIdx * 90}ms` }}
                className="diag-slide grid w-full border-b border-[var(--border)] text-left transition-colors last:border-b-0 hover:bg-[var(--surface-subtle)] active:bg-[var(--surface-subtle)] md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]"
              >
                <span className="block px-4 py-4">
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="font-mono text-[12px] tabular-nums text-[var(--text-faint)]">
                      {diag.id}
                    </span>
                    <span className="micro-label text-[var(--text-muted)]">{diag.kind}</span>
                  </span>
                  <span className="mt-1.5 flex items-start justify-between gap-3 text-[16px] leading-snug font-medium text-[var(--text-soft)]">
                    {diag.question}
                    <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-[var(--text-faint)]" aria-hidden="true" />
                  </span>
                </span>
                <DiagnosticGutter kind={diag.gutter} colour={diag.colour} />
                <span className="block bg-[var(--void)] px-4 py-4">
                  <span className="micro-label text-[var(--text-faint)]">Run to check</span>
                  <span className="mt-1.5 block font-mono text-[12px] leading-relaxed text-[var(--text-muted)]">
                    {diag.expect}
                  </span>
                </span>
              </button>
            ))}
          </section>

          {threads.length > 0 && (
            <section id="recent-threads" className="mt-10" aria-label="Recent threads">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="micro-label text-[var(--text-muted)]">Recent threads</h2>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {threads.length} saved locally
                </span>
              </div>
              <div className="border border-[var(--border)] bg-[var(--surface)]">
                {threads.map((thread) => {
                  const lastTurn = thread.turns[thread.turns.length - 1];
                  const srcCount = lastTurn?.sources.length ?? 0;
                  return (
                    <div
                      key={thread.id}
                      className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5 last:border-b-0"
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
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1 border border-[var(--border)] px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)] active:bg-[var(--danger-subtle)]"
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
          <main className="mx-auto w-full max-w-[1360px] flex-1 border-x border-[var(--border)] px-4 pt-6 pb-12 md:px-6">
            <div className="space-y-12">
              {activeThread.turns.map((turn, idx) => {
                const isLastTurn = idx === activeThread.turns.length - 1;
                return (
                  <article
                    key={turn.id}
                    className={
                      idx > 0 ? 'border-t border-[var(--border-strong)] pt-8' : undefined
                    }
                  >
                    {/* Query locks as the ledger header. */}
                    <div className="instrument-frame mb-4 border border-[var(--border-strong)] bg-[var(--surface)]">
                      <TickRuler />
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--border)] px-4 py-2">
                        <p className="micro-label text-[var(--accent)]">
                          {turn.kind === 'paste' ? 'Paste and check' : 'Query'}{' '}
                          {String(idx + 1).padStart(2, '0')}
                        </p>
                        <p className="font-mono text-[11.5px] tabular-nums text-[var(--text-muted)] uppercase">
                          {turn.depth ?? 'checked'} depth
                          {turn.filters?.officialOnly ? ' · official only' : ''}
                          {turn.filters?.pastYear ? ' · past year' : ''}
                          {turn.mode === 'extractive' && turn.kind !== 'paste' ? ' · extractive' : ''}
                        </p>
                      </div>
                      <h1 className="display-type px-4 py-3.5 text-[26px] leading-[1.18] font-semibold min-[560px]:text-[34px]">
                        {turn.kind === 'paste'
                          ? 'Pasted document, checked claim by claim'
                          : turn.query}
                      </h1>
                    </div>

                    <PipelineStatus
                      turn={turn}
                      onOpenKeySettings={() => setSettingsOpen(true)}
                    />

                    <AnswerView
                      turn={turn}
                      isLastTurn={isLastTurn}
                      onFeedback={(vote) =>
                        handleFeedback(activeThread.id, turn.id, vote)
                      }
                      onRunExtractive={(q) => submitQuestion(q, { forcedMode: 'extractive', kind: 'ask' })}
                      followups={isLastTurn ? turn.followups : []}
                      followupsDisabled={isStreaming}
                      onFollowup={(q) => submitQuestion(q, { kind: 'ask' })}
                      onRetryWithoutFilters={(q) =>
                        submitQuestion(q, {
                          kind: turn.kind ?? 'ask',
                          filtersOverride: { officialOnly: false, pastYear: false },
                        })
                      }
                    />
                  </article>
                );
              })}
            </div>
          </main>

          {/* Bottom stack: memory token bar, mode switch, ask box.
              On phones it sits above the All / Unverified thumb bar. */}
          <div
            className={`sticky z-20 border-t border-[var(--border-strong)] bg-[var(--bg-canvas)] ${
              activeThread.turns[activeThread.turns.length - 1]?.status === 'completed'
                ? 'bottom-11 md:bottom-0'
                : 'bottom-0'
            }`}
          >
            <div className="mx-auto w-full max-w-[1360px] border-x border-[var(--border)]">
              <MemoryBar
                thread={activeThread}
                onDeleteLine={(lineId) =>
                  handleDeleteMemoryLine(activeThread.id, lineId)
                }
              />
              <div className="px-4 py-3 md:px-6">
                <div className="grid gap-3 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
                  <ModeSwitch inputMode={inputMode} setInputMode={setInputMode} />
                  <AskBox
                    variant="followup"
                    selectedModel={selectedModel}
                    isStreaming={isStreaming}
                    onSubmit={(q) => submitQuestion(q)}
                    onStop={stopActiveStream}
                    keySource={selectedKeySource}
                    onOpenKeySettings={() => setSettingsOpen(true)}
                    disabledReason={askDisabledReason}
                    submitLabel={inputMode === 'paste' ? 'Check claims' : 'Send'}
                    rows={inputMode === 'paste' ? 5 : 1}
                    submitOnEnter={inputMode === 'ask'}
                    placeholder={
                      inputMode === 'paste'
                        ? 'Paste text to check claim by claim...'
                        : undefined
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <Footer />
      </div>
    </div>
  );
}
