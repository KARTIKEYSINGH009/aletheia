'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BadgeCheck, Brain, Calculator, Info, ChevronDown, CircleAlert, CircleHelp, ClipboardPaste, Clock, Command, Download, Ear, FileText, GitCompareArrows, History, Keyboard, KeyRound, ListChecks, MessageCircleQuestion, MessagesSquare, Moon, PanelLeft, PanelRight, Plus, ScanSearch, Search, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Sun, Trash2, Volume2, X } from 'lucide-react';
import { AnswerView } from '@/components/AnswerView';
import { AvatarStateSheet, AVATAR_LINES, type AvatarState } from '@/components/AletheiaAvatar';
import { FoxVideoAvatar } from '@/components/FoxVideoAvatar';
import { ApiKeySettings } from '@/components/ApiKeySettings';
import { AskBox } from '@/components/AskBox';
import { AboutUs } from '@/components/Footer';
import { ModelPicker, type ProviderKeyStatus } from '@/components/ModelPicker';
import { PipelineStatus } from '@/components/PipelineStatus';
import { parseAuditAnswer } from '@/lib/audit';
import {
  agentLineForTurn,
  depthConfirmation,
  filterConfirmation,
  greetingForHour,
  spokenLineForTurn,
  verdictCounts,
} from '@/lib/agent';
import { checkClaim } from '@/lib/check';
import { classifyIntent } from '@/lib/intent';
import { pickVoice, rankFemaleVoices, speechChunks, VOICE_PITCH, VOICE_PREVIEW_LINE, VOICE_RATE } from '@/lib/voice';
import { runEval } from '@/lib/evalClaims';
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
  SearchStatus,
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
const CLOUDFLARE_ACCOUNT_STORAGE_KEY = 'aletheia.cloudflare-account.v1';

const PROVIDER_LABELS: Record<ByoProvider, string> = {
  groq: 'Groq', gemini: 'Gemini', zai: 'Z.ai GLM', cloudflare: 'Cloudflare', openrouter: 'OpenRouter', anthropic: 'Anthropic', llama: 'Llama API',
};

const FALLBACK_MODELS: ModelOption[] = [
  { id: 'free:auto', label: 'Free stack / auto rotation', provider: 'free', available: false, free: true, note: 'Rotates server free providers. Extractive is final fallback.' },
  { id: 'gemini:gemini-3.5-flash-lite', label: 'Gemini / gemini-3.5-flash-lite', provider: 'gemini', available: false, free: true, note: 'Free tier. Prompts may improve Google products outside EEA/UK/CH.' },
  { id: 'zai:glm-4.7-flash', label: 'Z.ai / glm-4.7-flash', provider: 'zai', available: false, free: true, note: 'Free GLM Flash.' },
  { id: 'cloudflare:@cf/openai/gpt-oss-20b', label: 'Cloudflare / @cf/openai/gpt-oss-20b', provider: 'cloudflare', available: false, free: true, note: 'Free 10,000 Neurons/day.' },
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

function providerOfModel(modelId: string): ByoProvider | 'free' | 'extractive' | null {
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

function loadByoKeys(): Partial<Record<ByoProvider, string>> {
  try {
    const raw = localStorage.getItem(BYO_KEYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<Record<ByoProvider, string>> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        (['groq','gemini','zai','cloudflare','openrouter','anthropic','llama'].includes(key)) &&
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
    expect: 'Expect a solid trail: a number a fetched passage can confirm.',
    gutter: 'solid',
    colour: 'var(--verified)',
  },
  {
    id: 'D02',
    kind: 'False premise',
    question: 'Why did Einstein fail maths in school?',
    expect: 'Expect her to stop and correct the premise first.',
    gutter: 'stop',
    colour: 'var(--danger)',
  },
  {
    id: 'D03',
    kind: 'Unverifiable',
    question: 'What exact words did Shakespeare speak on the last day of his life?',
    expect: 'Expect an honest I do not know, with nothing invented.',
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

/** Depth and source filters: grouped, translucent sliding selection. */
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
  const depthIndex = Math.max(0, DEPTH_OPTIONS.findIndex((o) => o.id === depth));
  return (
    <div className="utility-controls flex flex-wrap items-center gap-2">
      <div className="flex items-center" role="group" aria-label="Depth">
        <span className="depth-track">
          <span
            aria-hidden="true"
            className="depth-thumb"
            style={{ transform: `translateX(${depthIndex * 100}%)` }}
          />
          {DEPTH_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={depth === option.id}
              title={option.hint}
              onClick={() => setDepth(option.id)}
              className="depth-btn"
            >
              {option.label}
            </button>
          ))}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Source filters">
        <button
          type="button"
          aria-pressed={filters.officialOnly}
          onClick={() => setFilters({ ...filters, officialOnly: !filters.officialOnly })}
          title="Only government, university, and official sources"
          className="filter-chip"
        >
          Official only
        </button>
        <button
          type="button"
          aria-pressed={filters.pastYear}
          onClick={() => setFilters({ ...filters, pastYear: !filters.pastYear })}
          title="Only sources from the past year"
          className="filter-chip"
        >
          Past year
        </button>
      </div>
    </div>
  );
}

/** Paste Audit first. Ask and chat support it. */
function ModeSwitch({
  inputMode,
  setInputMode,
}: {
  inputMode: TurnKind;
  setInputMode: (mode: TurnKind) => void;
}) {
  const options = [
    { mode: 'paste' as TurnKind, title: 'Paste Audit' },
    { mode: 'ask' as TurnKind, title: 'Ask or chat' },
  ];
  return (
    <div className="mode-switch relative inline-grid grid-cols-2 gap-1 rounded-full p-1" role="group" aria-label="Mode">
      <span
        aria-hidden="true"
        className="mode-thumb absolute top-1 bottom-1 left-1 rounded-full"
        style={{ width: 'calc(50% - 6px)', transform: inputMode === 'ask' ? 'translateX(calc(100% + 4px))' : 'translateX(0)' }}
      />
      {options.map(({ mode, title }) => {
        const active = inputMode === mode;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            onClick={() => setInputMode(mode)}
            className={`relative z-[1] min-h-[36px] rounded-full px-4 text-[13.5px] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
              active ? 'font-semibold text-[var(--text)]' : 'font-medium text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            {title}
          </button>
        );
      })}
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
    if ((turn.sourcesUsed ?? turn.sources.length) === 0 || turn.unsourcedWarning) continue;
    if (!turn.answer && !(turn.kind === 'paste' && turn.claims)) continue;
    lines.push({
      id: `${turn.id}:q`,
      label: turn.kind === 'paste' ? 'You pasted' : 'You asked',
      text: turn.query.replace(/\s+/g, ' ').slice(0, 160),
    });
    const direct = turn.answer
      ? parseAuditAnswer(turn.answer, turn.sources, turn.checkOverrides ?? {}).direct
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
 * Memory drawer: always opens, fresh home included. Shows every line she
 * carries across saved conversations, deletable per line. Empty state in
 * her voice when there is nothing yet.
 */
function MemoryPanel({
  open,
  threads,
  activeThreadId,
  onClose,
  onDeleteLine,
  onOpenThread,
}: {
  open: boolean;
  threads: Thread[];
  activeThreadId: string | null;
  onClose: () => void;
  onDeleteLine: (threadId: string, lineId: string) => void;
  onOpenThread: (threadId: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const groups = threads
    .map((thread) => ({
      thread,
      lines: memoryLines(thread).filter(
        (line) => !(thread.deletedMemoryIds ?? []).includes(line.id)
      ),
    }))
    .filter((group) => group.lines.length > 0);
  const total = groups.reduce((sum, group) => sum + group.lines.length, 0);
  return (
    <div className="overlay-drawer fixed inset-0" role="dialog" aria-modal="true" aria-label="What Aletheia remembers">
      <button
        type="button"
        aria-label="Close memory"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-black/45"
      />
      <aside className="memory-panel absolute top-0 right-0 flex h-full w-[min(420px,calc(100vw-24px))] flex-col border-l border-[var(--border-strong)] bg-[var(--surface)] shadow-[-12px_0_40px_rgb(60_35_5/0.25)]">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div>
            <p className="micro-label text-[var(--accent)]">Memory · {total} {total === 1 ? 'line' : 'lines'}</p>
            <h2 className="display-type mt-1 text-[22px] leading-tight font-semibold text-[var(--text)]">
              What I am carrying
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
              Saved only in this browser. Delete a line and I drop it from what I carry forward.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close memory panel"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {total === 0 ? (
            <div className="rounded-[20px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-5 py-8 text-center">
              <Brain className="mx-auto h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
              <p className="mt-3 text-[15px] leading-relaxed text-[var(--text)]">
                Nothing yet. Ask me something and I will carry the trail here.
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
                What you asked and what I concluded will appear here, and you can delete any line.
              </p>
            </div>
          ) : (
            groups.map(({ thread, lines }) => (
              <section key={thread.id} className="mb-6 last:mb-0" aria-label={`Memory from ${thread.title}`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="min-w-0 truncate text-[13px] font-semibold text-[var(--text)]">{thread.title}</h3>
                  {thread.id !== activeThreadId && (
                    <button
                      type="button"
                      onClick={() => { onClose(); onOpenThread(thread.id); }}
                      className="shrink-0 text-[12px] font-semibold text-[var(--accent)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                    >
                      Open
                    </button>
                  )}
                </div>
                <ul className="space-y-2">
                  {lines.map((line) => (
                    <li key={line.id} className="flex items-start gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <span className="micro-label text-[var(--accent)]">{line.label}</span>
                        <p className="mt-0.5 text-[13px] leading-relaxed break-words text-[var(--text-soft)]">{line.text}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteLine(thread.id, line.id)}
                        aria-label={`Delete memory: ${line.label}: ${line.text}`}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </aside>
    </div>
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

const SPOT_ROUNDS = [
  {
    source: 'SAMPLE source: Air pollution in Delhi rose by 20 percent last year. The report covers Delhi only.',
    claims: ['Air pollution in Delhi rose by 20 percent last year.', 'Air pollution in India rose by 20 percent last year.'],
    breach: 1,
    payoff: 'Scope breach. The source covers Delhi. The second claim widens it to India. Aletheia blocks Verified for exactly this move.',
  },
  {
    source: 'SAMPLE source: In adults over 65, the treatment cut falls by 30 percent.',
    claims: ['The treatment cuts falls by 30 percent in children.', 'In adults over 65, the treatment cut falls by 30 percent.'],
    breach: 0,
    payoff: 'Scope breach. The study was adults over 65. The first claim moves it to children, a population never tested.',
  },
  {
    source: 'SAMPLE source: In lab tests at 25 degrees, the battery kept 90 percent capacity.',
    claims: ['In lab tests at 25 degrees, the battery kept 90 percent capacity.', 'The battery keeps 90 percent capacity.'],
    breach: 1,
    payoff: 'Scope breach. The condition was dropped. Lab result at 25 degrees is not a promise everywhere.',
  },
];

function SpotTheBreach({ onTryOwn }: { onTryOwn: () => void }) {
  const [round, setRound] = useState(0);
  const [guess, setGuess] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const current = SPOT_ROUNDS[round];
  const done = guess !== null;
  const choose = (index: number) => {
    if (done) return;
    setGuess(index);
    if (index === current.breach) setScore((value) => value + 1);
  };
  const next = () => {
    if (round < SPOT_ROUNDS.length - 1) {
      setRound(round + 1);
      setGuess(null);
    }
  };
  return (
    <div className="spot-panel mt-4 border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-4" aria-label="Catch the lie sample challenge">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="micro-label text-[var(--accent)]">Sample · catch the lie</p>
        <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]" aria-live="polite">
          {String(round + 1).padStart(2, '0')}/03 · score {score}/{round + (done ? 1 : 0)}
        </p>
      </div>
      <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{current.source}</p>
      <p className="mt-3 text-[15px] font-semibold text-[var(--text)]">A viral post makes one of these claims. Tap the part that is false.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {current.claims.map((claim, index) => {
          const isBreach = index === current.breach;
          const chosen = guess === index;
          return (
            <button
              key={claim}
              type="button"
              onClick={() => choose(index)}
              aria-pressed={chosen}
              className={`min-h-[56px] border px-3.5 py-3 text-left text-[14px] leading-snug transition-transform duration-100 active:scale-[0.99] ${done && isBreach ? 'border-[var(--warning)] bg-[var(--warning-subtle)] text-[var(--text)]' : done && chosen ? 'border-[var(--danger)] bg-[var(--danger-subtle)] text-[var(--text)]' : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]'}`}
            >
              <span className="micro-label mr-2 text-[var(--text-faint)]">{index === 0 ? 'A' : 'B'}</span>
              {claim}
              {done && isBreach && <span className="micro-label mt-2 block text-[var(--warning)]">Scope breach</span>}
              {done && !isBreach && <span className="micro-label mt-2 block text-[var(--verified)]">Holds</span>}
            </button>
          );
        })}
      </div>
      {done && (
        <div className="agent-line-in mt-3 border-t border-[var(--border)] pt-3" aria-live="polite">
          <p className="text-[14px] leading-relaxed text-[var(--text)]">
            <strong>{guess === current.breach ? 'Caught it. ' : 'That one holds. '}</strong>
            {current.payoff}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {round < SPOT_ROUNDS.length - 1 ? (
              <button type="button" onClick={next} className="command-chip inline-flex min-h-[44px] items-center border border-[var(--accent)] bg-[var(--accent)] px-4 text-[13.5px] font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]">
                Next claim {round + 2}/03
              </button>
            ) : (
              <p className="font-mono text-[12px] text-[var(--text-muted)]">Final score {score}/03. Now try a real one.</p>
            )}
            <button type="button" onClick={onTryOwn} className="command-chip inline-flex min-h-[44px] items-center border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-[13.5px] font-semibold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]">
              Check my own claim
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function HomePage() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [models, setModels] = useState<ModelOption[]>(FALLBACK_MODELS);
  const [hasLlmKey, setHasLlmKey] = useState<boolean | null>(null);
  /*
    Start on the server default, not extractive: until /api/models
    answers, availability is unknown and the UI must not claim
    "Extractive · keyless" (the live free stack would contradict it).
    The fetch below replaces this with the saved choice or the
    server's real defaultModel; a submit before then sends free:auto
    and the server falls back to extractive itself when keyless.
  */
  const [selectedModel, setSelectedModel] = useState<string>('free:auto');
  const [modelsKnown, setModelsKnown] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [storageReady, setStorageReady] = useState<boolean>(false);
  const [byoKeys, setByoKeys] = useState<Partial<Record<ByoProvider, string>>>({});
  const [byoTavilyKey, setByoTavilyKey] = useState<string>('');
  const [hasServerTavilyKey, setHasServerTavilyKey] = useState<boolean | null>(null);
  const [hasSharedGroqKey, setHasSharedGroqKey] = useState<boolean | null>(null);
  const [hasFreeStack, setHasFreeStack] = useState<boolean | null>(null);
  const [cloudflareAccountId, setCloudflareAccountId] = useState('');
  const [searchProviders, setSearchProviders] = useState<string[]>([]);
  const [activeOverlay, setActiveOverlay] = useState<'threads' | 'model' | 'keys' | 'memory' | 'shortcuts' | 'search' | null>(null);
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  /* No motion until the saved state is applied, so a saved collapsed
     rail never animates shut on page load. */
  const [sidebarReady, setSidebarReady] = useState(false);
  useEffect(() => {
    try { setSidebarExpanded(localStorage.getItem('aletheia.sidebar.v1') !== 'collapsed'); } catch { /* ignore */ }
    const raf = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setSidebarReady(true)));
    return () => window.cancelAnimationFrame(raf);
  }, []);
  /* The toggle lives inside the sidebar itself. On mobile the drawer is
     off-canvas when closed, so a slim handle on the sidebar's own edge is
     the one open affordance; the close control sits inside the drawer. */
  const [isMobileSidebar, setIsMobileSidebar] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const apply = () => setIsMobileSidebar(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarEdgeHandleRef = useRef<HTMLButtonElement>(null);
  const toggleSidebar = () => {
    /* Popovers would spill across the moving edge; close them first. */
    setActiveOverlay(null);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      const opening = !mobileSidebarOpen;
      setMobileSidebarOpen(opening);
      /* Keep keyboard focus with the control that owns the drawer. */
      window.setTimeout(() => {
        (opening ? sidebarToggleRef.current : sidebarEdgeHandleRef.current)?.focus({ preventScroll: true });
      }, 60);
      return;
    }
    setSidebarExpanded((v) => { try { localStorage.setItem('aletheia.sidebar.v1', v ? 'collapsed' : 'expanded'); } catch { /* ignore */ } return !v; });
  };
  const settingsOpen = activeOverlay === 'keys';
  const setSettingsOpen = (open: boolean) => setActiveOverlay(open ? 'keys' : null);
  const [inputMode, setInputMode] = useState<TurnKind>('paste');
  /* Main sections: Ask is the den only; Proof is its own sidebar view. */
  const [mainView, setMainView] = useState<'ask' | 'proof' | 'about'>('ask');
  const [depth, setDepth] = useState<Depth>('checked');
  const [filters, setFilters] = useState<SearchFilters>({
    officialOnly: false,
    pastYear: false,
  });
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const threadsOpen = activeOverlay === 'threads';
  const memoryOpen = activeOverlay === 'memory';
  const setThreadsOpen = (next: boolean | ((v: boolean) => boolean)) => setActiveOverlay((prev) => { const open = typeof next === 'function' ? (next as (v:boolean)=>boolean)(prev === 'threads') : next; return open ? 'threads' : null; });
  const setMemoryOpen = (open: boolean) => setActiveOverlay(open ? 'memory' : null);
  const [askFocused, setAskFocused] = useState<boolean>(false);
  /* Hovering the fox: status reads Attentive while she perks up. */
  const [foxHovered, setFoxHovered] = useState<boolean>(false);
  /* Typing in the composer: she listens (waking movement) while
     keys are landing, settles back shortly after they stop. */
  const [typing, setTyping] = useState<boolean>(false);
  const typingTimerRef = useRef<number | null>(null);
  const noteTyping = useCallback(() => {
    setTyping(true);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => setTyping(false), 1800);
  }, []);
  const [showAvatarSheet, setShowAvatarSheet] = useState<boolean>(false);
  /* v4 agent presence: voice in/out, her spoken line, time-aware greeting. */
  const [voiceOn, setVoiceOn] = useState<boolean>(false);
  /* Her spoken voice: best cute female voice this browser offers,
     picked by score, user choice saved. Empty list means the
     browser has no female voice and she falls back honestly. */
  const [femaleVoices, setFemaleVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [savedVoiceName, setSavedVoiceName] = useState<string | null>(null);
  const [voicesKnown, setVoicesKnown] = useState(false);
  useEffect(() => {
    try { setSavedVoiceName(localStorage.getItem('aletheia.voice-name.v1')); } catch { /* ignore */ }
    if (!('speechSynthesis' in window)) { setVoicesKnown(true); return; }
    const load = () => {
      const all = window.speechSynthesis.getVoices();
      if (all.length > 0) {
        setFemaleVoices(rankFemaleVoices(all));
        setVoicesKnown(true);
      }
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    const timer = window.setTimeout(() => setVoicesKnown(true), 1500);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', load);
      window.clearTimeout(timer);
    };
  }, []);
  const chosenVoice = pickVoice(femaleVoices, savedVoiceName);
  const [listening, setListening] = useState<boolean>(false);
  const [speaking, setSpeaking] = useState<boolean>(false);
  const [agentNotice, setAgentNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [controlsOpen, setControlsOpen] = useState(false);
  /* Right panel: desktop column, collapsible and remembered; on
     mobile it is a bottom sheet, closed until asked for. */
  const [panelOpen, setPanelOpen] = useState(true);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<'overview' | 'proof' | 'tools'>('overview');
  useEffect(() => {
    try { setPanelOpen(localStorage.getItem('aletheia.panel.v1') !== 'closed'); } catch { /* ignore */ }
  }, []);
  const togglePanel = () => {
    if (window.matchMedia('(max-width: 1023px)').matches) {
      setMobilePanelOpen((v) => !v);
      return;
    }
    setPanelOpen((v) => {
      try { localStorage.setItem('aletheia.panel.v1', v ? 'closed' : 'open'); } catch { /* ignore */ }
      return !v;
    });
  };
  const [hour, setHour] = useState<number>(12);
  const spokenTurnRef = useRef<string | null>(null);
  useEffect(() => {
    setHour(new Date().getHours());
    try { setVoiceOn(localStorage.getItem('aletheia.voice.v1') === 'on'); } catch { /* ignore */ }
  }, []);
  useEffect(() => { setShowAvatarSheet(window.location.search.includes('avatar-states=1')); }, []);

  /* ? opens keyboard shortcuts (never while typing); Esc closes it. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchQuery('');
        setActiveOverlay((prev) => (prev === 'search' ? null : 'search'));
      } else if (e.key === '?' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setActiveOverlay((prev) => (prev === 'shortcuts' ? null : 'shortcuts'));
      } else if (e.key === 'Escape') {
        setActiveOverlay((prev) => (prev === 'shortcuts' || prev === 'search' ? null : prev));
        setControlsOpen(false);
        setMobilePanelOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
      if (savedModel) sessionStorage.setItem('aletheia.saved-model-pending', savedModel);
      setByoKeys(loadByoKeys());
      setByoTavilyKey(loadByoTavilyKey());
      setCloudflareAccountId(localStorage.getItem(CLOUDFLARE_ACCOUNT_STORAGE_KEY) ?? '');
    } catch {
      // Ignore corrupt localStorage state
    } finally {
      setStorageReady(true);
    }

    fetch('/api/models')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ModelsConfigResponse | null) => {
        if (!data || !Array.isArray(data.models)) return;
        setModelsKnown(true);
        setModels(data.models);
        const anyKey = data.hasGroqKey || data.hasGeminiKey || data.hasOpenRouterKey || data.hasCloudflareKey || data.hasZaiKey || data.hasAnthropicKey || data.hasLlamaKey;
        setHasFreeStack(Boolean(data.freeProviders?.length));
        setHasLlmKey(anyKey);
        setHasSharedGroqKey(Boolean((data as unknown as {hasSharedGroqKey?: boolean}).hasSharedGroqKey ?? data.hasGroqKey));
        setHasServerTavilyKey(data.hasTavilyKey);
        setSearchProviders(data.searchProviders ?? []);
        setSelectedModel((prev) => {
          const pending = sessionStorage.getItem('aletheia.saved-model-pending');
          if (pending) prev = pending;
          const opt = data.models.find((m) => m.id === prev);
          const provider = providerOfModel(prev);
          const hasByo = provider !== null && provider !== 'extractive' && provider !== 'free' && Boolean(loadByoKeys()[provider]);
          return pending && opt && (opt.available || hasByo) ? prev : data.defaultModel;
        });
      })
      .catch(() => { setHasSharedGroqKey(false); setHasFreeStack(false); setHasLlmKey(false); });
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

  useEffect(() => { if (storageReady) { try { localStorage.setItem(CLOUDFLARE_ACCOUNT_STORAGE_KEY, cloudflareAccountId); } catch {} } }, [cloudflareAccountId, storageReady]);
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
          provider !== null && provider !== 'extractive' && provider !== 'free'
            ? Boolean(byoKeys[provider]) && (provider !== 'cloudflare' || Boolean(cloudflareAccountId))
            : false;
        return { ...m, available: m.available || byoAvailable };
      }),
    [models, byoKeys, cloudflareAccountId]
  );

  /** Where the key for the currently selected model comes from. */
  const selectedKeySource: 'yours' | 'server' | 'none' | 'checking' = useMemo(() => {
    if (!modelsKnown) return 'checking';
    const provider = providerOfModel(selectedModel);
    if (provider === 'extractive' || provider === null) return 'none';
    if (provider === 'free') return models.find((m) => m.id === selectedModel)?.available ? 'server' : 'none';
    if (byoKeys[provider] && (provider !== 'cloudflare' || cloudflareAccountId)) return 'yours';
    const opt = models.find((m) => m.id === selectedModel);
    return opt?.available ? 'server' : 'none';
  }, [selectedModel, byoKeys, models, cloudflareAccountId, modelsKnown]);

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
      const label = provider && provider !== 'extractive' && provider !== 'free' ? PROVIDER_LABELS[provider] : 'free provider';
      return provider === 'free' ? 'No server free-provider key is active. Add your own free key, or switch to Extractive mode.' : `Add your ${label} key to ask with this model, or switch to Extractive mode.`;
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
        depthOverride?: Depth;
      } = {}
    ) => {
      const query = rawQuery.trim();
      if (!query || isStreaming) return;
      setMainView('ask');
      const kind: TurnKind = options.kind ?? inputMode;
      const turnFilters = options.filtersOverride ?? filters;
      const turnDepth = options.depthOverride ?? depth;

      const mode: AskMode =
        options.forcedMode ??
        (selectedModel === 'extractive:live' ? 'extractive' : 'auto');

      const now = Date.now();
      const newTurnId = createId();
      let turnIntent = classifyIntent(query, kind).intent;
      const newTurn: Turn = {
        id: newTurnId,
        query,
        kind,
        depth: turnDepth,
        filters: turnFilters,
        status: turnIntent === 'research' ? 'rewriting' : 'streaming',
        intent: turnIntent,
        rewrittenQueries: [],
        sources: [],
        answer: '',
        followups: [],
        mode: turnIntent !== 'research' ? 'chat' : mode === 'extractive' ? 'extractive' : 'llm',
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
          selectedProvider !== null && selectedProvider !== 'extractive' && selectedProvider !== 'free'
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
            depth: turnDepth,
            filters: turnFilters,
            model: mode === 'extractive' ? 'extractive:live' : selectedModel,
            mode,
            ...(byoKeyForRequest ? { byoKey: byoKeyForRequest } : {}),
            ...(selectedProvider === 'cloudflare' && cloudflareAccountId ? { byoCloudflareAccountId: cloudflareAccountId } : {}),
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
            followups: [],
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

          if (eventName === 'intent') {
            const intent = payload.intent === 'chat' || payload.intent === 'ambiguous' ? payload.intent : 'research';
            // Server may upgrade an ambiguous ask to research after
            // model classification; guards below must follow it.
            turnIntent = intent;
            updateTurn(targetThreadId!, newTurnId, (t) => ({ ...t, intent, status: intent === 'research' && t.status === 'streaming' ? 'rewriting' : t.status, mode: intent === 'research' ? (mode === 'extractive' ? 'extractive' : 'llm') : 'chat', sources: intent === 'research' ? t.sources : [], sourcesUsed: intent === 'research' ? t.sourcesUsed : 0, followups: [] }));
          } else if (eventName === 'pipeline') {
            if (turnIntent !== 'research') return;
            const pipeline = payload as unknown as Turn['pipeline'];
            updateTurn(targetThreadId!, newTurnId, (t) => ({ ...t, pipeline, sourcesUsed: typeof payload.sourcesUsed === 'number' ? payload.sourcesUsed : t.sourcesUsed }));
          } else if (eventName === 'query_rewrite') {
            if (turnIntent !== 'research') return;
            const queries = Array.isArray(payload.queries)
              ? (payload.queries as string[])
              : [];
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'searching',
              rewrittenQueries: queries,
            }));
          } else if (eventName === 'search_status') {
            if (turnIntent !== 'research') return;
            const searchStatus = payload.searchStatus as SearchStatus | undefined;
            if (searchStatus) updateTurn(targetThreadId!, newTurnId, (t) => ({ ...t, searchStatus }));
          } else if (eventName === 'checks') {
            if (turnIntent !== 'research') return;
            const checkOverrides = payload.checkOverrides as Turn['checkOverrides'];
            if (checkOverrides) updateTurn(targetThreadId!, newTurnId, (t) => ({ ...t, checkOverrides }));
          } else if (eventName === 'sources') {
            if (turnIntent !== 'research') return;
            const sources = Array.isArray(payload.sources)
              ? (payload.sources as SourceItem[])
              : [];
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'reading',
              sources,
              sourcesUsed: typeof payload.sourcesUsed === 'number' ? payload.sourcesUsed : sources.length,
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
            if (turnIntent !== 'research') return;
            const claims = Array.isArray(payload.claims)
              ? (payload.claims as Turn['claims'])
              : [];
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              claims,
              claimsCapped: Boolean(payload.claimsCapped),
              precisionReport: payload.precisionReport as Turn['precisionReport'],
            }));
          } else if (eventName === 'precision') {
            if (turnIntent !== 'research') return;
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              precisionReport: payload.precisionReport as Turn['precisionReport'],
            }));
          } else if (eventName === 'done') {
            const finalMode =
              payload.mode === 'chat' ? 'chat' : payload.mode === 'extractive' ? 'extractive' : 'llm';
            const finalIntent = payload.intent === 'chat' || payload.intent === 'ambiguous' || payload.intent === 'research' ? payload.intent : undefined;
            const modelUsed =
              typeof payload.model === 'string' ? payload.model : undefined;
            const unsourcedWarning = Boolean(payload.unsourcedWarning);
            updateTurn(targetThreadId!, newTurnId, (t) => ({
              ...t,
              status: 'completed',
              mode: finalMode,
              ...(finalIntent ? { intent: finalIntent } : {}),
              modelUsed,
              unsourcedWarning,
              sourcesUsed: typeof payload.sourcesUsed === 'number' ? payload.sourcesUsed : t.sourcesUsed ?? t.sources.length,
              followups: [],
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
              followups: [],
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
    [activeThread, activeThreadId, byoKeys, cloudflareAccountId, byoTavilyKey, depth, filters, inputMode, isStreaming, selectedModel, updateTurn]
  );

  const handleNewThread = () => {
    stopActiveStream();
    setMainView('ask');
    setActiveThreadId(null);
    setAgentNotice(null);
  };

  /* Export the current trail as Markdown: downloads a .md file and
     copies the same text. Fresh state explains instead of faking it. */
  const handleExportTrail = async () => {
    setMobileSidebarOpen(false);
    if (!activeThread || activeThread.turns.length === 0) {
      setMainView('ask');
      setAgentNotice('Nothing to export yet. Ask me something or paste a claim, then export the trail from here.');
      return;
    }
    const lines: string[] = [
      `# ${activeThread.title}`,
      '',
      `Exported from Aletheia on ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}.`,
      '',
    ];
    for (const turn of activeThread.turns) {
      lines.push(`## ${turn.kind === 'paste' ? 'Pasted for checking' : 'Question'}`, '', turn.query, '');
      if (turn.answer) lines.push('### Answer', '', turn.answer, '');
      if (turn.sources.length > 0) {
        lines.push('### Sources', '');
        for (const source of turn.sources) {
          lines.push(`- [${source.title || source.domain}](${source.url})`);
        }
        lines.push('');
      }
    }
    const markdown = lines.join('\n');
    const slug = activeThread.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'trail';
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `aletheia-${slug}.md`;
    link.click();
    URL.revokeObjectURL(url);
    try { await navigator.clipboard.writeText(markdown); } catch { /* download already done */ }
    setAgentNotice('Trail exported as Markdown, and copied to your clipboard.');
  };

  const handleOpenThread = (threadId: string) => {
    stopActiveStream();
    setMainView('ask');
    setActiveThreadId(threadId);
    // Open at the first turn, not wherever the previous view was scrolled.
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'auto' }));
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

  const keysSet = hasAnyByoKey || Boolean(byoTavilyKey) || hasLlmKey === true;
  const ownKeySet = hasAnyByoKey || Boolean(byoTavilyKey);

  /* Instructions she confirms back, Friday-style. */
  const confirmDepth = (next: Depth) => {
    setDepth(next);
    setAgentNotice(depthConfirmation(next));
  };
  const confirmFilters = (next: SearchFilters) => {
    setFilters(next);
    setAgentNotice(filterConfirmation(next.officialOnly, next.pastYear));
  };
  const speakLine = useCallback((text: string, voiceOverride?: SpeechSynthesisVoice | null) => {
    try {
      if (!('speechSynthesis' in window)) {
        setAgentNotice('Spoken replies are not available in this browser. I will keep answering in text.');
        return;
      }
      window.speechSynthesis.cancel();
      /* Fresh list at speak time: voices often arrive late, and the
         saved choice must win even if state has not caught up. */
      const saved = (() => { try { return localStorage.getItem('aletheia.voice-name.v1'); } catch { return null; } })();
      const voice = voiceOverride !== undefined
        ? voiceOverride
        : pickVoice(window.speechSynthesis.getVoices(), saved);
      const chunks = speechChunks(text);
      chunks.forEach((chunk, index) => {
        const utter = new SpeechSynthesisUtterance(chunk);
        if (voice) {
          utter.voice = voice;
          utter.lang = voice.lang;
        }
        utter.pitch = VOICE_PITCH;
        utter.rate = VOICE_RATE;
        if (index === 0) utter.onstart = () => setSpeaking(true);
        if (index === chunks.length - 1) {
          utter.onend = () => setSpeaking(false);
          utter.onerror = () => setSpeaking(false);
        }
        window.speechSynthesis.speak(utter);
      });
    } catch {
      setSpeaking(false);
    }
  }, []);
  const chooseVoice = (name: string) => {
    const next = name === '' ? null : name;
    setSavedVoiceName(next);
    try {
      if (next) localStorage.setItem('aletheia.voice-name.v1', next);
      else localStorage.removeItem('aletheia.voice-name.v1');
    } catch { /* ignore */ }
    const voice = pickVoice(femaleVoices, next);
    speakLine(VOICE_PREVIEW_LINE, voice);
  };
  const toggleVoice = () => {
    setVoiceOn((prev) => {
      const next = !prev;
      try { localStorage.setItem('aletheia.voice.v1', next ? 'on' : 'off'); } catch { /* ignore */ }
      if (!next) {
        try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
        setSpeaking(false);
        setAgentNotice('Voice off. Text only from here.');
      } else {
        setAgentNotice('Voice on. I will read my verdict aloud when a run finishes. Nothing plays until then.');
      }
      return next;
    });
  };

  /* Header system readout, from real pipeline state of the last turn. */
  const lastTurn = activeThread?.turns[activeThread.turns.length - 1];
  const lastTurnIsChat = Boolean(lastTurn && (lastTurn.intent === 'chat' || lastTurn.intent === 'ambiguous' || lastTurn.mode === 'chat'));
  const systemState = !lastTurn || lastTurn.status === 'completed'
    ? 'IDLE'
    : lastTurnIsChat
      ? (lastTurn.answer ? 'REPLYING' : 'THINKING')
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
    if (listening) return 'listening';
    if (speaking) return 'speaking';
    /* Real work first: audit/search/check is the working movement,
       never the idle blink. */
    if (lastTurn && lastTurn.status !== 'completed' && lastTurn.status !== 'error') {
      if (lastTurnIsChat) return 'speaking'; /* normal chat: idea movement, not laptop */
      if (lastTurn.status === 'searching' || lastTurn.status === 'rewriting')
        return lastTurn.depth === 'deep' && lastTurn.statusNote ? 'deep' : 'searching';
      if (lastTurn.status === 'reading' || lastTurn.status === 'streaming')
        return lastTurn.depth === 'deep' && lastTurn.statusNote ? 'deep' : 'checking';
    }
    /* Typing and focus always count, even after a completed turn:
       typing is listening, focus is attentive. */
    if (typing) return 'listening';
    if (askFocused) return 'attentive';
    if (!lastTurn) return 'idle';
    if (lastTurn.status === 'error') return 'error';
    if (lastTurnIsChat) return 'idle';
    if (lastTurn.status === 'completed') {
      /* Precision report is the real verdict: partial is weak,
         unverifiable/refuted/conflicting is notfound, only all
         supported earns the verified milestone. */
      if (lastTurn.precisionReport && lastTurn.precisionReport.claims.length > 0) {
        const verdicts = lastTurn.precisionReport.claims.map((c) => c.verdict);
        if (verdicts.some((v) => v === 'REFUTED' || v === 'CONFLICTING_PRIMARIES' || v === 'UNVERIFIABLE')) return 'notfound';
        if (verdicts.some((v) => v === 'PARTIAL_OVERCLAIM')) return 'weak';
        return 'verified';
      }
      if (lastTurn.kind === 'paste' && lastTurn.claims) {
        const checks = lastTurn.claims.filter((c) => c.checkable).map((c) =>
          (c.checkOverride ?? checkClaim(c.text, c.citations.map((n) => lastTurn.sources.find((src) => src.index === n)).filter(Boolean) as SourceItem[])));
        if (checks.some((c) => c.status === 'not-found' || c.status === 'contradicted')) return 'notfound';
        if (checks.some((c) => c.status === 'weak' || c.status === 'scope-breach')) return 'weak';
        return checks.length > 0 ? 'verified' : 'idle';
      }
      const audit = parseAuditAnswer(lastTurn.answer, lastTurn.sources, lastTurn.checkOverrides ?? {});
      if (audit.premise) return 'premise';
      if (lastTurn.sources.length === 0 || lastTurn.unsourcedWarning) return 'notfound';
      if (audit.steps.some((step) => step.check.status === 'not-found' || step.check.status === 'contradicted')) return 'notfound';
      if (audit.steps.some((step) => (step.check.status === 'weak' || step.check.status === 'scope-breach'))) return 'weak';
      return 'verified';
    }
    return 'idle';
  })();

  /* Spoken verdict: only when the user turned voice on, once per turn. */
  useEffect(() => {
    if (!voiceOn || !lastTurn || lastTurn.status !== 'completed') return;
    if (spokenTurnRef.current === lastTurn.id) return;
    spokenTurnRef.current = lastTurn.id;
    speakLine(spokenLineForTurn(lastTurn));
  }, [voiceOn, lastTurn, speakLine]);

  const providerKeyStatus = useMemo<Record<ByoProvider, ProviderKeyStatus>>(() => {
    const providers: ByoProvider[] = ['groq', 'gemini', 'zai', 'cloudflare', 'openrouter', 'anthropic', 'llama'];
    const out = {} as Record<ByoProvider, ProviderKeyStatus>;
    for (const provider of providers) {
      if (byoKeys[provider] && (provider !== 'cloudflare' || cloudflareAccountId)) out[provider] = 'yours';
      else if (models.some((m) => providerOfModel(m.id) === provider && m.available))
        out[provider] = 'server';
      else out[provider] = 'none';
    }
    return out;
  }, [byoKeys, models, cloudflareAccountId]);

  const focusAskBox = (mode: TurnKind) => {
    setMainView('ask');
    setThreadsOpen(false);
    setInputMode(mode);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.setTimeout(() => {
      document.querySelector<HTMLTextAreaElement>('main textarea, [data-ask-input] textarea, textarea')?.focus();
    }, 60);
  };
  const openMemory = () => {
    setThreadsOpen(false);
    setMemoryOpen(true);
  };
  const openProof = () => {
    setThreadsOpen(false);
    setMainView('proof');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const openAbout = () => {
    setThreadsOpen(false);
    setMainView('about');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const railIndex = mainView === 'about' ? 3 : mainView === 'proof' ? 2 : inputMode === 'ask' ? 1 : 0;
  const dockNavRef = useRef<HTMLElement>(null);
  const dockBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [dockPill, setDockPill] = useState<{ top: number; height: number }>({ top: 7, height: 54 });
  useEffect(() => {
    const measure = () => {
      const btn = dockBtnRefs.current[railIndex];
      if (btn) setDockPill((prev) => (prev.top === btn.offsetTop && prev.height === btn.offsetHeight ? prev : { top: btn.offsetTop, height: btn.offsetHeight }));
    };
    measure();
    window.addEventListener('resize', measure);
    const btn = dockBtnRefs.current[railIndex];
    const observer = typeof ResizeObserver !== 'undefined' && btn ? new ResizeObserver(measure) : null;
    if (observer && btn) observer.observe(btn);
    if (observer && dockNavRef.current) observer.observe(dockNavRef.current);
    return () => { window.removeEventListener('resize', measure); observer?.disconnect(); };
  }, [railIndex, sidebarExpanded, mobileSidebarOpen]);
  const railItems = [
    { plain: 'Paste Audit', Icon: ClipboardPaste, action: () => { focusAskBox('paste'); setMobileSidebarOpen(false); } },
    { plain: 'Ask or chat', Icon: MessageCircleQuestion, action: () => { focusAskBox('ask'); setMobileSidebarOpen(false); } },
    { plain: 'Proof', Icon: ShieldCheck, action: () => { openProof(); setMobileSidebarOpen(false); } },
    { plain: 'About Us', Icon: Info, action: () => { openAbout(); setMobileSidebarOpen(false); } },
  ];
  /* Live status under her name, Muse style: one icon, one plain
     line, driven by the same real state as her movement. Research
     labels come from the server pipeline detail emitted when that
     exact work starts, never a timed script. */
  const pipelineDetail = lastTurn && !lastTurnIsChat && lastTurn.status !== 'completed' && lastTurn.status !== 'error'
    ? lastTurn.pipeline?.detail
    : undefined;
  const pipelineCounts = lastTurn?.pipeline;
  const statusMeta = (() => {
    if (listening || avatarState === 'listening') return { label: 'Listening', Icon: Ear, tone: 'var(--accent)', active: true };
    if (speaking) return { label: 'Speaking', Icon: Volume2, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'rewriting-query') return { label: 'Rewriting query', Icon: Command, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'splitting-claims') return { label: 'Splitting claims', Icon: ListChecks, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'searching-live') return { label: `Searching live sources${pipelineCounts?.queryCount ? ` · ${pipelineCounts.queryCount} ${pipelineCounts.queryCount === 1 ? 'query' : 'queries'}` : ''}`, Icon: Search, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'fetching-pages') return { label: `Fetching pages${pipelineCounts?.candidates ? ` · ${pipelineCounts.sourcesUsed}/${pipelineCounts.candidates}` : ''}`, Icon: Download, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'hunting-disconfirming') return { label: 'Hunting disconfirming evidence', Icon: ShieldAlert, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'tracing-claims') return { label: `Tracing claims${pipelineCounts?.claimCount ? ` · ${pipelineCounts.claimCount}` : pipelineCounts?.sourcesUsed ? ` · ${pipelineCounts.sourcesUsed} sources` : ''}`, Icon: ScanSearch, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'comparing-sources') return { label: 'Comparing sources', Icon: GitCompareArrows, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'checking-numbers') return { label: 'Checking numbers', Icon: Calculator, tone: 'var(--accent)', active: true };
    if (pipelineDetail === 'building-proof') return { label: 'Building proof', Icon: ShieldCheck, tone: 'var(--accent)', active: true };
    if (avatarState === 'searching') return { label: 'Searching live sources', Icon: Search, tone: 'var(--accent)', active: true };
    if (avatarState === 'checking' || avatarState === 'deep') return { label: 'Tracing claims', Icon: ScanSearch, tone: 'var(--accent)', active: true };
    if (systemState === 'THINKING' || systemState === 'REPLYING') return { label: 'Thinking', Icon: Brain, tone: 'var(--accent)', active: true };
    if (foxHovered && (avatarState === 'idle' || avatarState === 'attentive')) return { label: 'Attentive', Icon: Ear, tone: 'var(--accent)', active: false };
    if (avatarState === 'attentive') return { label: 'Attentive', Icon: Ear, tone: 'var(--accent)', active: false };
    if (avatarState === 'verified') return { label: 'Verified', Icon: BadgeCheck, tone: 'var(--verified)', active: false };
    if (avatarState === 'weak') return { label: 'Partially proven', Icon: CircleAlert, tone: 'var(--warning)', active: false };
    if (avatarState === 'notfound') return { label: 'Unverifiable', Icon: CircleHelp, tone: 'var(--warning)', active: false };
    if (avatarState === 'premise') return { label: 'Premise corrected', Icon: ShieldCheck, tone: 'var(--accent)', active: false };
    if (avatarState === 'error') return { label: 'That run broke', Icon: CircleAlert, tone: 'var(--danger)', active: false };
    return { label: 'Ready', Icon: Sparkles, tone: 'var(--verified)', active: false };
  })();
  const statusText = statusMeta.label;

  /* Composer status: chat turns only ever say Thinking/Replying.
     Research stages come from real pipeline state, research only. */
  const composerFetchStatus = isStreaming && lastTurn
    ? lastTurnIsChat
      ? undefined
      : { stage: lastTurn.pipeline?.stage === 'reading' ? 'reading' as const : lastTurn.pipeline?.stage === 'cross-checking' || lastTurn.pipeline?.stage === 'writing' ? 'checking' as const : 'searching' as const, pageCount: lastTurn.pipeline?.candidates ?? lastTurn.sources.length, claimCount: lastTurn.pipeline?.claimCount ?? lastTurn.claims?.length }
    : undefined;
  const panelCounts = lastTurn && lastTurn.status === 'completed' && lastTurn.intent !== 'chat' && lastTurn.intent !== 'ambiguous' && lastTurn.mode !== 'chat' ? verdictCounts(lastTurn) : null;
  const panelMemory = activeThread
    ? memoryLines(activeThread).filter((l) => !(activeThread.deletedMemoryIds ?? []).includes(l.id))
    : [];

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text)]">
      <button type="button" aria-label="Close sidebar" aria-hidden={!mobileSidebarOpen} tabIndex={mobileSidebarOpen ? 0 : -1} onClick={() => setMobileSidebarOpen(false)} className={`sidebar-scrim fixed inset-0 z-40 bg-[var(--overlay)] lg:hidden ${mobileSidebarOpen ? 'sidebar-scrim-open' : ''}`} />
      {/* Mobile only: the closed drawer is off-canvas, so its own edge
          handle is the minimal way back in. It leaves with the drawer. */}
      <button ref={sidebarEdgeHandleRef} type="button" onClick={toggleSidebar} aria-controls="aletheia-sidebar" aria-expanded={mobileSidebarOpen} aria-hidden={mobileSidebarOpen} tabIndex={mobileSidebarOpen ? -1 : 0} aria-label="Open sidebar" title="Open sidebar" className={`sidebar-edge-handle lg:hidden ${mobileSidebarOpen ? 'sidebar-edge-handle-hidden' : ''}`}><PanelLeft className="h-4 w-4" aria-hidden="true" /></button>
      <aside id="aletheia-sidebar" aria-label="Sections and controls" data-expanded={sidebarExpanded} className={`fox-dock sidebar-shell ${sidebarExpanded ? 'sidebar-expanded' : 'sidebar-collapsed'} ${mobileSidebarOpen ? 'sidebar-mobile-open' : ''} ${sidebarReady ? '' : 'sidebar-no-motion'}`}>
        <div className="sidebar-top flex shrink-0 items-start gap-2 pr-3 pl-[29px] pt-[12px]">
          <button type="button" onClick={() => focusAskBox(inputMode)} aria-label="Aletheia" title={AVATAR_LINES[avatarState]} className="sidebar-wordmark display-type flex h-10 shrink-0 items-center text-[24px] leading-none font-bold tracking-[-0.02em]">
            <span className="sidebar-wordmark-a" aria-hidden="true">A</span>
            <span className="sidebar-wordmark-letters" aria-hidden="true">
              {'letheia'.split('').map((letter, i) => (
                <span key={i} className="sidebar-wordmark-letter" style={{ ['--letter-i' as string]: i }}>{letter}</span>
              ))}
            </span>
          </button>
          {/* Toggle inside the sidebar: top-right beside the wordmark when
              expanded, centred under the A in the collapsed rail, and the
              drawer close control on mobile. */}
          <button ref={sidebarToggleRef} type="button" onClick={toggleSidebar} aria-controls="aletheia-sidebar" aria-expanded={isMobileSidebar ? mobileSidebarOpen : sidebarExpanded} aria-label={isMobileSidebar ? 'Close sidebar' : sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'} title={isMobileSidebar ? 'Close sidebar' : sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'} className="sidebar-toggle-btn"><span className={`sidebar-toggle-icon ${!isMobileSidebar && !sidebarExpanded ? 'sidebar-toggle-collapsed' : ''}`}><PanelLeft className="h-4 w-4" aria-hidden="true" /></span></button>
        </div>
        <div className="sidebar-scroll min-h-0 flex-1 overflow-y-auto overflow-x-visible px-0 pb-4">
          <button type="button" onClick={() => { setSearchQuery(''); setActiveOverlay('search'); setMobileSidebarOpen(false); }} aria-haspopup="dialog" aria-expanded={activeOverlay === 'search'} aria-label="Search trails and actions" title="Search trails and actions (Ctrl+K)" className="sidebar-action sidebar-search-btn">
            <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="sidebar-expanded-only flex-1 text-left">Search</span>
            <span className="sidebar-expanded-only"><kbd className="sidebar-kbd">Ctrl K</kbd></span>
          </button>
          <button type="button" onClick={() => { handleNewThread(); setMobileSidebarOpen(false); focusAskBox('paste'); }} aria-label="New audit" title="Start a new Paste Audit" className="sidebar-action sidebar-new-chat">
            <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="sidebar-expanded-only flex-1 text-left">New audit</span>
          </button>
          <p className="micro-label sidebar-group-label sidebar-nav-group-label sidebar-expanded-only">Navigation</p>
          <nav ref={dockNavRef} aria-label="Main sections" className="relative flex flex-col gap-[6px]">
            <span aria-hidden="true" className="dock-selection" style={{ ['--dock-pill-top' as string]: `${dockPill.top}px`, ['--dock-pill-height' as string]: `${dockPill.height}px` }} />
            {railItems.map((item, idx) => (
              <button ref={(el) => { dockBtnRefs.current[idx] = el; }} key={item.plain} title={item.plain} aria-label={item.plain} type="button" onClick={item.action} aria-current={railIndex === idx ? 'page' : undefined} style={{ ['--sidebar-stagger' as string]: `${idx * 45}ms` }} className="dock-item sidebar-nav-item relative z-[1] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]">
                <item.Icon size={20} strokeWidth={2} aria-hidden="true" />
                <span className="sidebar-nav-label">{item.plain}</span>
              </button>
            ))}
          </nav>

          {/* Recent trails: real saved threads, expanded sidebar only. */}
          <div className="sidebar-recent" aria-label="Recent trails">
            <div className="sidebar-recent-inner">
              <p className="micro-label sidebar-group-label">Recent trails</p>
              {threads.length === 0 ? (
                <p className="sidebar-recent-empty">No trails yet.</p>
              ) : (
                [...threads].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4).map((thread) => (
                  <button key={thread.id} type="button" onClick={() => { handleOpenThread(thread.id); setMobileSidebarOpen(false); }} aria-current={thread.id === activeThreadId ? 'true' : undefined} title={thread.title} className="sidebar-recent-item">
                    <MessagesSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-left">{thread.title}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Collapsed rail group break: nav above, library below.
              Expanded state uses the Search/Model/Library labels instead. */}
          <div aria-hidden="true" className="sidebar-group-sep"><span /></div>

          <div className="sidebar-library">
            <p className="micro-label sidebar-group-label sidebar-expanded-only">Library</p>
            <div className="relative">
              <button type="button" aria-haspopup="true" aria-expanded={threadsOpen} aria-label="Threads" onClick={() => setThreadsOpen((v) => !v)} className="sidebar-action" title="Threads" style={{ ['--sidebar-stagger' as string]: '150ms' }}>
                <MessagesSquare className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="sidebar-expanded-only flex-1 text-left">Threads</span>
                <span className="sidebar-expanded-only text-[var(--text-faint)]">{threads.length}</span>
                <ChevronDown className={`sidebar-expanded-only h-3.5 w-3.5 transition-transform ${threadsOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {threadsOpen && (
                <div className="overlay-popover sidebar-popover max-h-[min(70vh,520px)] w-[min(340px,calc(100vw-24px))] overflow-y-auto border border-[var(--border-strong)] bg-[var(--surface)]">
                  <p className="micro-label border-b border-[var(--border)] px-3 py-2 text-[var(--text-faint)]">Past conversations, saved in this browser</p>
                  {threads.length === 0 ? <p className="px-3 py-3 text-[12.5px] text-[var(--text-muted)]">No conversations yet. Talk to me and it lands here.</p> : threads.map((thread) => (
                    <div key={thread.id} className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2 last:border-b-0">
                      <button type="button" onClick={() => { setThreadsOpen(false); setMobileSidebarOpen(false); handleOpenThread(thread.id); }} className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-[13px] font-medium text-[var(--text)]">{thread.title}</span>
                        <span className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]"><span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden="true" />{formatRelativeDate(thread.updatedAt)}</span><span>{thread.turns.length} {thread.turns.length === 1 ? 'turn' : 'turns'}</span></span>
                      </button>
                      <button type="button" onClick={(e) => handleDeleteThread(thread.id, e)} aria-label={`Delete thread ${thread.title}`} className="inline-flex min-h-[32px] shrink-0 items-center gap-1 border border-[var(--border)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:border-[var(--danger-border)] hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)]"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button type="button" onClick={() => { openMemory(); setMobileSidebarOpen(false); }} aria-haspopup="dialog" aria-expanded={memoryOpen} aria-label="Memory" className="sidebar-action" title="What Aletheia remembers" style={{ ['--sidebar-stagger' as string]: '195ms' }}>
              <Brain className="h-5 w-5 shrink-0" aria-hidden="true" /><span className="sidebar-expanded-only flex-1 text-left">Memory</span>
            </button>
          </div>

        </div>
        {/* Bottom utility: theme and Keys, pinned under the scroll area. */}
        <div className="sidebar-bottom">
          <button type="button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={theme === 'dark'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'} className="sidebar-action sidebar-bottom-btn">
            {theme === 'dark' ? <Sun className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Moon className="h-5 w-5 shrink-0" aria-hidden="true" />}
            <span className="sidebar-expanded-only flex-1 text-left">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button type="button" onClick={() => { setSettingsOpen(true); setMobileSidebarOpen(false); }} aria-label="Keys" title={hasFreeStack ? 'Optional: use your own API key. Free provider stack is ready without one.' : 'Add your own free API key, or use Extractive mode. No server free stack is active.'} className="sidebar-action sidebar-bottom-btn">
            <KeyRound className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="sidebar-expanded-only flex-1 text-left">Keys</span>
            <span aria-hidden="true" title={ownKeySet ? 'Your key is set' : hasFreeStack ? 'Free stack ready' : 'No key set'} className="sidebar-expanded-only h-2 w-2 shrink-0 rounded-full" style={{ background: keysSet ? 'var(--verified)' : 'var(--warning)' }} />
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]" onFocus={(e) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') setAskFocused(true); }} onBlur={(e) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') { setAskFocused(false); setTyping(false); } }} onInput={(e) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') noteTyping(); }}>
      <header className="header-bar sticky top-0 z-30 shrink-0">
        <div className="relative mx-auto flex h-[52px] w-full max-w-[1100px] items-center gap-3 px-4 md:px-6">
          {/* Status lives once, under the fox in the right panel.
              The header keeps only Controls and the panel toggle. */}
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={controlsOpen}
              aria-label="Search and model controls"
              title="Depth, source filters and model"
              onClick={() => setControlsOpen((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-full px-3 text-[13.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Controls
            </button>
            <button
              type="button"
              aria-controls="aletheia-right-panel"
              aria-expanded={panelOpen || mobilePanelOpen}
              aria-label="Toggle Aletheia panel"
              title="Aletheia panel"
              onClick={togglePanel}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <PanelRight className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
          {controlsOpen && (
            <div className="controls-popover" role="group" aria-label="Search and model controls">
              <p className="text-[12px] font-semibold tracking-[0.04em] text-[var(--text-faint)] uppercase">Depth</p>
              <div className="mt-2">
                <UtilityControls depth={depth} setDepth={confirmDepth} filters={filters} setFilters={confirmFilters} />
              </div>
              <p className="mt-4 text-[12px] font-semibold tracking-[0.04em] text-[var(--text-faint)] uppercase">Model</p>
              <div className="header-model mt-2 min-w-0">
                <ModelPicker models={effectiveModels} selectedModel={selectedModel} onModelChange={handleModelChange} disabled={isStreaming} providerKeyStatus={providerKeyStatus} availabilityKnown={modelsKnown} open={activeOverlay === 'model'} onOpenChange={(open) => setActiveOverlay(open ? 'model' : null)} />
              </div>
              <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-muted)]">Checked suits most questions. Official only and Past year limit which sources count.</p>
              <p className="mt-4 text-[12px] font-semibold tracking-[0.04em] text-[var(--text-faint)] uppercase">Her voice</p>
              {femaleVoices.length > 0 ? (
                <>
                  <div className="mt-2 flex items-center gap-2">
                    <select
                      aria-label="Aletheia voice"
                      value={savedVoiceName ?? ''}
                      onChange={(e) => chooseVoice(e.target.value)}
                      className="voice-select min-h-[40px] min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[13.5px] text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                    >
                      <option value="">Mellow (best female voice){chosenVoice && !savedVoiceName ? ` (${chosenVoice.name})` : ''}</option>
                      {femaleVoices.map((voice) => (
                        <option key={`${voice.name}-${voice.lang}`} value={voice.name}>
                          {voice.name} · {voice.lang}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => speakLine(VOICE_PREVIEW_LINE, chosenVoice)}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-[13.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                    >
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                      Preview
                    </button>
                  </div>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                    {chosenVoice ? `Speaking as ${chosenVoice.name}.` : 'Mellow voice in this browser.'} Picking one previews her voice and saves it.
                  </p>
                </>
              ) : (
                <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  {voicesKnown
                    ? 'This browser offers no female voice, so she uses its default voice. Chrome or Edge on Windows gives her Aria or Jenny.'
                    : 'Listening for voices in this browser…'}
                </p>
              )}
            </div>
          )}
        </div>
      </header>

      {activeOverlay === 'search' && (() => {
        const q = searchQuery.trim().toLowerCase();
        const actions = [
          { label: 'New Paste Audit', hint: 'Start fresh', run: () => { handleNewThread(); focusAskBox('paste'); } },
          { label: 'Paste Audit', hint: 'Claim-span diff and support ceiling', run: () => focusAskBox('paste') },
          { label: 'Ask or chat', hint: 'Research or small talk', run: () => focusAskBox('ask') },
          { label: 'Proof', hint: 'How I prove it', run: () => openProof() },
          { label: 'About Us', hint: 'What Aletheia is', run: () => openAbout() },
          { label: 'Export trail', hint: 'Markdown download and copy', run: () => { void handleExportTrail(); } },
          { label: 'Memory', hint: 'What I am carrying', run: () => openMemory() },
          { label: 'Keys', hint: 'Your own API key, optional', run: () => setSettingsOpen(true) },
          { label: 'Keyboard shortcuts', hint: '?', run: () => setActiveOverlay('shortcuts') },
          { label: theme === 'dark' ? 'Light mode' : 'Dark mode', hint: 'Theme', run: () => toggleTheme() },
        ].filter((a) => !q || `${a.label} ${a.hint}`.toLowerCase().includes(q));
        const matchedThreads = [...threads]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .filter((t) => !q || t.title.toLowerCase().includes(q) || t.turns.some((turn) => turn.query.toLowerCase().includes(q)))
          .slice(0, 6);
        const runFirst = () => {
          const first = matchedThreads[0]
            ? () => handleOpenThread(matchedThreads[0].id)
            : actions[0]?.run;
          if (first) { setActiveOverlay(null); first(); }
        };
        return (
          <div className="overlay-scrim-wrap fixed inset-0 z-50 flex items-start justify-center px-3 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search trails and actions">
            <button type="button" aria-label="Close search" onClick={() => setActiveOverlay(null)} className="absolute inset-0 bg-[var(--overlay)]" />
            <div className="sidebar-overlay-panel relative w-full max-w-[560px] overflow-hidden rounded-[20px] border border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--shadow-lift)]">
              <div className="flex items-center gap-2 border-b border-[var(--border)] px-4">
                <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <input autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); runFirst(); } }} placeholder="Search trails and actions" aria-label="Search trails and actions" className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text)] outline-none placeholder:text-[var(--text-faint)]" />
                <kbd className="sidebar-kbd">Esc</kbd>
              </div>
              <div className="max-h-[min(56vh,460px)] overflow-y-auto p-2">
                {matchedThreads.length > 0 && (
                  <>
                    <p className="micro-label px-2 pt-1 pb-1.5 text-[var(--text-faint)]">Trails</p>
                    {matchedThreads.map((thread) => (
                      <button key={thread.id} type="button" onClick={() => { setActiveOverlay(null); handleOpenThread(thread.id); }} className="sidebar-search-result">
                        <MessagesSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-left">{thread.title}</span>
                        <span className="shrink-0 text-[11px] text-[var(--text-faint)]">{formatRelativeDate(thread.updatedAt)}</span>
                      </button>
                    ))}
                  </>
                )}
                {actions.length > 0 && (
                  <>
                    <p className="micro-label px-2 pt-2 pb-1.5 text-[var(--text-faint)]">Actions</p>
                    {actions.map((action) => (
                      <button key={action.label} type="button" onClick={() => { setActiveOverlay(null); action.run(); }} className="sidebar-search-result">
                        <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-left">{action.label}</span>
                        <span className="shrink-0 text-[11px] text-[var(--text-faint)]">{action.hint}</span>
                      </button>
                    ))}
                  </>
                )}
                {matchedThreads.length === 0 && actions.length === 0 && (
                  <p className="px-2 py-6 text-center text-[13px] text-[var(--text-muted)]">Nothing matches. Try a trail title or an action like Export.</p>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {activeOverlay === 'shortcuts' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-3" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
          <button type="button" aria-label="Close shortcuts" onClick={() => setActiveOverlay(null)} className="absolute inset-0 bg-[var(--overlay)]" />
          <div className="sidebar-overlay-panel relative w-full max-w-[440px] rounded-[20px] border border-[var(--border-strong)] bg-[var(--surface)] p-5 shadow-[var(--shadow-lift)]">
            <div className="flex items-center justify-between gap-3">
              <h2 className="display-type text-[20px] font-bold text-[var(--text)]">Keyboard shortcuts</h2>
              <button autoFocus type="button" onClick={() => setActiveOverlay(null)} aria-label="Close" className="sidebar-toggle-btn !static"><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <dl className="mt-4 flex flex-col gap-2.5 text-[13.5px] text-[var(--text-soft)]">
              {[
                ['Ctrl K', 'Search trails and actions'],
                ['?', 'This shortcuts panel'],
                ['Enter', 'Run the question'],
                ['Shift Enter', 'New line in the ask box'],
                ['J / K', 'Move between claim rows'],
                ['Arrow keys', 'Move between claim rows'],
                ['Esc', 'Close panels and drawers'],
              ].map(([keys, what]) => (
                <div key={keys} className="flex items-center justify-between gap-4">
                  <dt><kbd className="sidebar-kbd">{keys}</kbd></dt>
                  <dd className="text-right">{what}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      <ApiKeySettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        byoKeys={byoKeys}
        onSave={handleSaveByoKey}
        onRemove={handleRemoveByoKey}
        byoTavilyKey={byoTavilyKey || null}
        onSaveTavilyKey={handleSaveTavilyKey}
        onRemoveTavilyKey={handleRemoveTavilyKey}
        hasSharedGroqKey={hasSharedGroqKey}
        hasFreeStack={hasFreeStack}
        cloudflareAccountId={cloudflareAccountId}
        onSaveCloudflareAccountId={setCloudflareAccountId}
      />

      <MemoryPanel
        open={memoryOpen}
        threads={threads}
        activeThreadId={activeThreadId}
        onClose={() => setMemoryOpen(false)}
        onDeleteLine={handleDeleteMemoryLine}
        onOpenThread={handleOpenThread}
      />

      {mainView === 'proof' ? (
        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-16 pb-8 md:px-6 lg:pt-5">
          <section aria-label="How Aletheia proves it" className="proof-section -mx-4 px-4 py-6 md:-mx-6 md:px-6 md:py-8">
          <div className="mb-10 flex items-center gap-4" aria-hidden="true">
            <span className="micro-label shrink-0 text-[var(--text-faint)]">The proof</span>
            <span className="h-px flex-1 bg-[var(--border-strong)]" />
            <button type="button" onClick={() => focusAskBox(inputMode)} className="header-btn shrink-0">
              Back to Ask
            </button>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            <div className="max-w-[760px]">
              <p className="micro-label flex items-center gap-3 text-[var(--accent)]">
                <span aria-hidden="true" className="h-px w-8 bg-[var(--accent)]" />
                How I prove it · follow the trail
              </p>
              <h2 className="display-type mt-3 text-[26px] leading-[1.15] font-semibold min-[560px]:text-[34px]">
                I <span className="text-[var(--accent)]">prove</span> every step from live sources, and admit what I cannot verify.
              </h2>
              <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-[var(--text-muted)]">
                Claims sit on the left, the exact source passage on the right. The line between them is the verdict: solid means proven, dashed means weak, a red stop means not found.
              </p>
            </div>
            <dl aria-label="How to read the trail" className="grid grid-cols-3 gap-x-5 font-mono text-[11px] text-[var(--text-muted)]">
              <div>
                <span aria-hidden="true" className="relative block h-[3px] w-14 bg-[var(--verified)]"><span className="absolute top-1/2 left-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 border-2 border-[var(--verified)] bg-[var(--verified)]" /></span>
                <dt className="mt-1.5 tracking-[0.08em] uppercase">Solid</dt><dd>Verified</dd>
              </div>
              <div>
                <span aria-hidden="true" className="relative block w-14 border-t-[3px] border-dashed border-[var(--warning)]"><span className="absolute top-0 left-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 border-2 border-[var(--warning)] bg-[var(--warning)]" /></span>
                <dt className="mt-1.5 tracking-[0.08em] uppercase">Dashed</dt><dd>Weak check</dd>
              </div>
              <div>
                <span aria-hidden="true" className="relative block h-[3px] w-14 bg-[var(--danger)]"><span className="absolute top-1/2 left-[46%] h-[22px] w-[3px] -translate-y-1/2 bg-[var(--danger)]" /><span className="absolute top-1/2 left-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 border-2 border-[var(--danger)] bg-[var(--bg-canvas)]" /></span>
                <dt className="mt-1.5 tracking-[0.08em] uppercase">T-bar</dt><dd>Not found</dd>
              </div>
            </dl>
          </div>

          {/* The ledger is the home. Row 0 is the input. */}
          <section
            aria-label="Ask ledger"
            style={{ ['--d' as string]: '220ms' }}
            className="instrument-frame boot mt-8 border border-[var(--border)] bg-[var(--surface)]"
          >
                        <div
              aria-hidden="true"
              className="hidden border-b border-[var(--border-strong)] md:grid md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]"
            >
              <p className="px-4 py-2">
                <span className="sec-code text-[var(--accent)]">Trail 01</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">How I work</span>
              </p>
              <span className="relative flex items-center justify-center bg-[var(--void)]">
                <span aria-hidden="true" className="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-[var(--border-strong)]" />
                <span aria-hidden="true" className="relative h-[7px] w-[7px] border-2 border-[var(--text-faint)] bg-[var(--void)]" />
              </span>
              <p className="px-4 py-2">
                <span className="sec-code text-[var(--accent)]">Trail 02</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">My current setup</span>
              </p>
            </div>

            <div className="grid border-b border-[var(--border)] md:grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)]">
              <div className="px-4 py-4">
                <p className="text-[15px] leading-relaxed text-[var(--text-soft)]">
                  Ask me in the Ask section. When I answer, my verdict comes first in plain words, then the trail underneath: every claim, its exact fetched passage, and the code check that passed or failed.
                </p>
                <ul className="mt-3 space-y-2 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                  <li><span className="font-medium text-[var(--text)]">Ask</span> and I break it into claims, fetch live sources, check numbers, dates and names in code.</li>
                  <li><span className="font-medium text-[var(--text)]">Hand me text</span> and I strike wrong figures, bracket what I cannot back, underline what holds.</li>
                  <li><span className="font-medium text-[var(--text)]">False premise?</span> I stop you first, with proof, instead of playing along.</li>
                </ul>
              </div>
              <DiagnosticGutter kind="dashed" colour="var(--border-strong)" />
              <div className="bg-[var(--surface-subtle)] px-4 py-4">
                <dl className="space-y-3 font-mono text-[12px] leading-relaxed">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="micro-label text-[var(--text-faint)]">Model key</dt>
                    <dd
                      className={
                        !modelsKnown || selectedModel === 'extractive:live'
                          ? 'text-[var(--text-muted)]'
                          : selectedKeySource === 'none'
                            ? 'text-[var(--warning)]'
                            : 'text-[var(--verified)]'
                      }
                    >
                      {!modelsKnown
                        ? 'CHECKING'
                        : selectedModel === 'extractive:live'
                          ? 'EXTRACTIVE · NO KEY'
                          : selectedKeySource === 'yours'
                            ? 'YOUR KEY · SET'
                            : selectedKeySource === 'server'
                              ? 'SERVER KEY · READY'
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
                            : 'BACKUP CHAIN · NO SERVER SEARCH KEY'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="micro-label text-[var(--text-faint)]">Search chain</dt>
                    <dd className="max-w-[62%] text-right text-[var(--text-muted)]">{searchProviders.length > 0 ? searchProviders.join(' -> ') : 'CHECKING'}</dd>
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
                    <dd className="text-[var(--text)]">CODE + SCOPE + MEANING GATE</dd>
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
                  Tell me how hard to search with Quick, Checked or Deep above. Official only and Past year limit which sources I count. Unsure? Leave it on Checked, it suits most questions.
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
                <span className="sec-code text-[var(--accent)]">Trail 03</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">Diagnostics · run to check</span>
              </p>
              <span className="bg-[var(--void)]" />
              <p className="px-4 py-2">
                <span className="sec-code text-[var(--accent)]">Trail 04</span>{' '}
                <span className="micro-label text-[var(--text-faint)]">Expected receipt behaviour</span>
              </p>
            </div>
            {DIAGNOSTICS.map((diag, diagIdx) => (
              <button
                key={diag.id}
                type="button"
                onClick={() => { setInputMode('ask'); submitQuestion(diag.question, { kind: 'ask' }); }}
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

          <section aria-label="Checker eval" className="instrument-frame mt-8 border border-[var(--border)] bg-[var(--surface)] px-4 py-5 md:px-6">
            <p className="micro-label text-[var(--accent)]">Trail 05 · Checker eval, measured locally</p>
            <h3 className="display-type mt-2 text-[22px] font-semibold">Verified has to earn the word.</h3>
            <p className="mt-2 max-w-[72ch] text-[14px] leading-relaxed text-[var(--text-muted)]">
              200 labelled synthetic claim and passage pairs, 10 classes of 20: supported, paraphrased, number-swapped, entity-swapped, negated, place-widened, population-swapped, denominator-swapped, time-widened, condition-dropped. Synthetic templates, not real-world traffic. Numbers below are computed in your browser from the same checker code, not typed in.
            </p>
            {(() => { const ev = runEval(); return (
              <>
                <dl className="mt-4 grid grid-cols-2 gap-3 font-mono text-[12px] md:grid-cols-4">
                  <div className="border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3"><dt className="micro-label text-[var(--text-faint)]">Citation recall</dt><dd className="display-type mt-1 text-[26px] font-semibold text-[var(--verified)]">{Math.round(ev.citationRecall * 100)}%</dd><dd className="text-[var(--text-muted)]">{ev.trueVerified}/{ev.supported} supported verified</dd></div>
                  <div className="border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3"><dt className="micro-label text-[var(--text-faint)]">Citation precision</dt><dd className="display-type mt-1 text-[26px] font-semibold text-[var(--verified)]">{Math.round(ev.citationPrecision * 100)}%</dd><dd className="text-[var(--text-muted)]">{ev.trueVerified}/{ev.verified} verified were supported</dd></div>
                  <div className="border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3"><dt className="micro-label text-[var(--text-faint)]">False Verified</dt><dd className="display-type mt-1 text-[26px] font-semibold text-[var(--accent)]">{ev.falseVerified}</dd><dd className="text-[var(--text-muted)]">{Math.round(ev.falseVerifiedRate * 100)}% of {ev.unsupported} unsupported</dd></div>
                  <div className="border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3"><dt className="micro-label text-[var(--text-faint)]">Scope breach caught</dt><dd className="display-type mt-1 text-[26px] font-semibold text-[var(--accent)]">{ev.byStatus['scope-breach'] ?? 0}</dd><dd className="text-[var(--text-muted)]">of 100 scope-widened cases</dd></div>
                </dl>
                <ul className="mt-4 grid gap-x-6 gap-y-1 font-mono text-[11.5px] text-[var(--text-muted)] md:grid-cols-2">
                  {ev.byClass.map((row) => <li key={row.klass} className="flex justify-between gap-3 border-b border-[var(--border)] py-1"><span>{row.klass}</span><span>{row.verified}/{row.total} verified · {row.falseVerified} false</span></li>)}
                </ul>
              </>
            ); })()}
          </section>
          </section>
        </main>
      ) : mainView === 'about' ? (
        <AboutUs
          hasFreeStack={hasFreeStack}
          ownKeySet={ownKeySet}
          searchProviders={searchProviders}
          onBackToAsk={() => focusAskBox(inputMode)}
          onOpenKeys={() => setSettingsOpen(true)}
        />
      ) : !activeThread ? (
        <main className="mx-auto w-full max-w-[800px] flex-1 px-4 pt-20 pb-10 md:px-6 lg:pt-16">
          {showAvatarSheet && <div className="mb-8"><AvatarStateSheet /></div>}
          {/* Ask section only. Proof is a separate sidebar section. */}
          <section aria-label="Talk to Aletheia" className="boot" style={{ ['--d' as string]: '0ms' }}>
                        <div>
              {/* No avatar in the chat column: her one fox lives in the
                  right panel circle (bottom sheet on mobile). */}
              <div className="min-w-0">
                <p className="text-[13px] text-[var(--text-muted)]">{greetingForHour(hour)}</p>
                <h1 className="mt-1 text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] min-[560px]:text-[36px]">
                  Paste an answer. See exactly where proof breaks.
                </h1>
                <div className="agent-line-in mt-3 max-w-[62ch]" aria-live="polite">
                  <p className="text-[15.5px] leading-relaxed text-[var(--text-muted)]">
                    {agentNotice ?? 'I mark the exact words that outrun evidence, anchor quotes to fetched passages, and rewrite each claim to its support ceiling. Chat is here too, but audit comes first.'}
                  </p>
                </div>
                <details className="group mt-5">
                  <summary className="inline-flex min-h-[40px] cursor-pointer list-none items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] [&::-webkit-details-marker]:hidden">
                    Try a sample: spot the overclaim
                    <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <SpotTheBreach onTryOwn={() => focusAskBox('paste')} />
                </details>
                <div className="mt-4 flex flex-wrap gap-2" aria-label="Things you can say">
                  {[
                    { icon: FileText, label: 'Audit this text', action: () => { setAgentNotice('Hand it over. Paste the text and I will mark what holds and what does not.'); focusAskBox('paste'); } },
                    { icon: History, label: 'What do you remember?', action: () => {
                        setAgentNotice(threads.length === 0
                          ? 'Nothing yet. We have not talked. Ask me something and I will carry it in this conversation, deletable any time.'
                          : `I have ${threads.length} past ${threads.length === 1 ? 'conversation' : 'conversations'} saved in this browser, listed below. Open one and I pick up where we left off.`);
                        setMemoryOpen(true);
                      } },
                  ].map((chip) => (
                    <button key={chip.label} type="button" onClick={chip.action} className="inline-flex min-h-[40px] items-center gap-2 rounded-full px-3 text-[13.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]">
                      <chip.icon className="h-4 w-4" aria-hidden="true" />
                      {chip.label}
                    </button>
                  ))}
                </div>
                <div className="mt-5">
                  <ModeSwitch inputMode={inputMode} setInputMode={(mode) => { setInputMode(mode); setAgentNotice(mode === 'paste' ? 'Paste Audit. Hand me the document. Unsupported words get marked, not smoothed over.' : 'Ask or chat. Small talk stays chat. Facts get traced.'); }} />
                  <div className="mt-3">
                    <AskBox
                      variant="home"
                      selectedModel={selectedModel}
                      isStreaming={isStreaming}
                      onSubmit={(q) => submitQuestion(q)}
                      keySource={selectedKeySource}
                      onOpenKeySettings={() => setSettingsOpen(true)}
                      disabledReason={askDisabledReason}
                      fetchStatus={composerFetchStatus}
                      submitLabel={inputMode === 'paste' ? 'Audit claims' : 'Ask'}
                      rows={inputMode === 'paste' ? 6 : 2}
                      submitOnEnter={inputMode === 'ask'}
                      voiceOn={voiceOn}
                      onToggleVoice={toggleVoice}
                      onListeningChange={setListening}
                      onVoiceNote={setAgentNotice}
                      placeholder={inputMode === 'paste' ? 'Paste any AI answer, brief, or claim. I will diff it against primary evidence.' : 'Ask, or just say hi...'}
                    />
                  </div>
                  {inputMode === 'paste' && (
                    <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">Up to 12 claims. Deterministic gates veto the model score. Opinions stay unverifiable, never forced into a verdict.</p>
                  )}
                  {askDisabledReason && (
                    <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--warning)]">{askDisabledReason}</p>
                  )}
                </div>
              </div>
            </div>
          </section>

          {threads.length > 0 && (
            <section id="recent-threads" className="mt-12" aria-label="Past conversations">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-[13px] font-semibold text-[var(--text-muted)]">Past conversations</h2>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {threads.length} saved locally
                </span>
              </div>
              <div className="mt-1 divide-y divide-[var(--border)]">
                {threads.slice(0, 5).map((thread) => {
                  const lastTurn = thread.turns[thread.turns.length - 1];
                  const srcCount = lastTurn?.sources.length ?? 0;
                  return (
                    <div
                      key={thread.id}
                      className="flex items-center justify-between gap-3 py-3"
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
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-[var(--text-faint)] transition-colors hover:bg-[var(--danger-subtle)] hover:text-[var(--danger)]"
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
          <main className="mx-auto w-full max-w-[800px] flex-1 px-4 pt-8 pb-10 md:px-6">
            <div className="space-y-12">
              {activeThread.turns.map((turn, idx) => {
                const isLastTurn = idx === activeThread.turns.length - 1;
                return (
                  <article
                    key={turn.id}
                    className={
                      idx > 0 ? 'pt-2' : undefined
                    }
                  >
                    {/* Conversation first: you said, she answered. Proof below. */}
                    <div className="mb-5 space-y-6">
                      <div className="flex justify-end">
                        <div className="user-bubble max-w-[min(560px,88%)] px-4 py-3">
                          <p className="text-[15.5px] leading-relaxed text-[var(--text)]">
                            {turn.kind === 'paste'
                              ? `Here, check this document for me. (${turn.query.length.toLocaleString()} characters)`
                              : turn.query}
                          </p>
                          {turn.kind === 'paste' && (
                            <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-muted)]">{turn.query}</p>
                          )}
                        </div>
                      </div>
                      {/* No avatar in chat: her words align with the
                          premise, answer and proof below. The full fox
                          lives in the right panel. */}
                      <div>
                        <div className="agent-plain agent-line-in min-w-0" aria-live={isLastTurn ? 'polite' : undefined}>
                          <p className="text-[16px] leading-relaxed text-[var(--text)]">
                            {agentLineForTurn(
                              turn,
                              isLastTurn && turn.status === 'completed'
                                ? memoryLines(activeThread).filter((l) => !(activeThread.deletedMemoryIds ?? []).includes(l.id)).length
                                : 0
                            )}
                          </p>
                          {turn.status === 'completed' && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {turn.intent !== 'chat' && turn.intent !== 'ambiguous' && turn.mode !== 'chat' && (verdictCounts(turn).notFound > 0 || verdictCounts(turn).weak > 0) && turn.depth !== 'deep' && (
                                <button
                                  type="button"
                                  disabled={isStreaming}
                                  onClick={() => submitQuestion(turn.query, { kind: turn.kind ?? 'ask', depthOverride: 'deep' })}
                                  className="inline-flex min-h-[40px] items-center rounded-full bg-[var(--accent)] px-4 text-[13px] font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                                >
                                  Yes, dig deeper
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => speakLine(spokenLineForTurn(turn))}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                              >
                                <Volume2 className="h-4 w-4" aria-hidden="true" />
                                Hear it
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    {turn.intent !== 'chat' && turn.intent !== 'ambiguous' && turn.mode !== 'chat' && (
                      <PipelineStatus
                        turn={turn}
                        onOpenKeySettings={() => setSettingsOpen(true)}
                      />
                    )}

                    <AnswerView
                      turn={turn}
                      isLastTurn={isLastTurn}
                      onFeedback={(vote) =>
                        handleFeedback(activeThread.id, turn.id, vote)
                      }
                      onRunExtractive={(q) => submitQuestion(q, { forcedMode: 'extractive', kind: 'ask' })}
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

          <div className="composer-dock">
            <div className="mx-auto w-full max-w-[800px] px-4 pt-2 pb-4 md:px-6">
              <div className="mb-1.5 flex items-center">
                <ModeSwitch inputMode={inputMode} setInputMode={(mode) => { setInputMode(mode); setAgentNotice(mode === 'paste' ? 'Paste Audit. Hand me the document.' : 'Ask or chat. What next?'); }} />
              </div>
              <AskBox
                variant="followup"
                selectedModel={selectedModel}
                isStreaming={isStreaming}
                onSubmit={(q) => submitQuestion(q)}
                onStop={stopActiveStream}
                keySource={selectedKeySource}
                onOpenKeySettings={() => setSettingsOpen(true)}
                disabledReason={askDisabledReason}
                fetchStatus={composerFetchStatus}
                submitLabel={inputMode === 'paste' ? 'Audit claims' : 'Send'}
                voiceOn={voiceOn}
                onToggleVoice={toggleVoice}
                onListeningChange={setListening}
                onVoiceNote={setAgentNotice}
                rows={inputMode === 'paste' ? 5 : 1}
                submitOnEnter={inputMode === 'ask'}
                placeholder={inputMode === 'paste' ? 'Paste text for a precision audit...' : 'Ask a follow-up, or chat...'}
              />
            </div>
          </div>
        </div>
      )}

      </div>

      {/* Right panel: her portrait, live status, and the quiet sections.
          Desktop column, collapsible; mobile bottom sheet. */}
      <button
        type="button"
        aria-label="Close Aletheia panel"
        aria-hidden={!mobilePanelOpen}
        tabIndex={mobilePanelOpen ? 0 : -1}
        onClick={() => setMobilePanelOpen(false)}
        className={`right-panel-scrim fixed inset-0 z-[55] bg-[var(--overlay)] lg:hidden ${mobilePanelOpen ? 'right-panel-scrim-open' : ''}`}
      />
      <aside
        id="aletheia-right-panel"
        aria-label="Aletheia panel"
        data-open={panelOpen}
        data-mobile-open={mobilePanelOpen}
        className={`right-panel ${panelOpen ? 'right-panel-open' : 'right-panel-closed'} ${mobilePanelOpen ? 'right-panel-mobile-open' : ''}`}
      >
        <div className="right-panel-inner">
          <div className="flex items-center justify-end px-4 pt-3">
            {/* No panel title: her name sits under the fox below, and
                the wordmark is in the left sidebar. Close only. */}
            <button
              type="button"
              onClick={() => { if (window.matchMedia('(max-width: 1023px)').matches) setMobilePanelOpen(false); else togglePanel(); }}
              aria-label="Close Aletheia panel"
              title="Close panel"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col items-center px-5 pt-2 pb-5 text-center">
            {/* Avatar fox movement variants inside one warm circle. */}
            <div className="panel-fox-circle">
              <FoxVideoAvatar state={avatarState} size={68} onHoverChange={setFoxHovered} />
            </div>
            <h2 className="mt-2.5 text-[19px] leading-tight font-semibold tracking-[-0.02em]">Aletheia</h2>
            <p className="mt-1 inline-flex min-h-[20px] max-w-full items-center justify-center gap-1.5 text-center text-[13.5px] leading-snug text-[var(--text-muted)]" aria-live="polite" data-fox-status={statusText}>
              <statusMeta.Icon aria-hidden="true" className={`h-[15px] w-[15px] shrink-0 ${statusMeta.active ? 'state-tick' : ''}`} style={{ color: statusMeta.tone }} strokeWidth={2} />
              <span>{statusText}</span>
            </p>
            <p className="mt-1 text-[13px] text-[var(--text-faint)]">Clever, calm, honest.</p>
          </div>

          <div className="px-4">
            <div role="tablist" aria-label="Panel sections" className="flex rounded-full bg-[var(--surface-subtle)] p-1">
              {([
                ['overview', 'Overview'],
                ['proof', 'Proof'],
                ['tools', 'Tools'],
              ] as const).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={panelTab === tab}
                  onClick={() => setPanelTab(tab)}
                  className={`min-h-[36px] flex-1 rounded-full px-2 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${panelTab === tab ? 'bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-soft)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="right-panel-scroll min-h-0 flex-1 overflow-y-auto px-4 pt-5 pb-6">
            {panelTab === 'overview' && (
              <>
                {/* Recent trails live once, in the left sidebar.
                    Overview keeps the memory summary only. */}
                <section aria-label="Memory">
                  <h3 className="panel-section-title">Memory</h3>
                  {panelMemory.length === 0 ? (
                    <p className="panel-empty">Nothing carried yet in this conversation.</p>
                  ) : (
                    <>
                      <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                        Carrying {panelMemory.length} {panelMemory.length === 1 ? 'line' : 'lines'} from this conversation.
                      </p>
                      <ul className="mt-2 flex flex-col gap-2">
                        {panelMemory.slice(-3).map((line) => (
                          <li key={line.id} className="text-[13px] leading-relaxed text-[var(--text-soft)]">
                            <span className="font-semibold text-[var(--text-muted)]">{line.label}: </span>
                            <span className="line-clamp-2">{line.text}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <button type="button" onClick={() => { openMemory(); setMobilePanelOpen(false); }} className="panel-link">
                    Open memory
                  </button>
                </section>
              </>
            )}

            {panelTab === 'proof' && (
              <>
                <section aria-label="Proof summary">
                  <h3 className="panel-section-title">Proof summary</h3>
                  {!panelCounts ? (
                    <p className="panel-empty">No checked answer yet. Ask a question and the verdict lands here.</p>
                  ) : (
                    <>
                      {panelCounts.premise && (
                        <p className="mt-2 text-[13.5px] leading-relaxed font-medium text-[var(--accent)]">
                          False premise caught and corrected first.
                        </p>
                      )}
                      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-2xl bg-[var(--surface-subtle)] px-2 py-3">
                          <dt className="text-[11.5px] font-semibold text-[var(--text-muted)]">Verified</dt>
                          <dd className="mt-0.5 text-[20px] leading-none font-semibold text-[var(--verified)]">{panelCounts.verified}</dd>
                        </div>
                        <div className="rounded-2xl bg-[var(--surface-subtle)] px-2 py-3">
                          <dt className="text-[11.5px] font-semibold text-[var(--text-muted)]">Weak</dt>
                          <dd className="mt-0.5 text-[20px] leading-none font-semibold text-[var(--warning)]">{panelCounts.weak}</dd>
                        </div>
                        <div className="rounded-2xl bg-[var(--surface-subtle)] px-2 py-3">
                          <dt className="text-[11.5px] font-semibold text-[var(--text-muted)]">Not found</dt>
                          <dd className="mt-0.5 text-[20px] leading-none font-semibold text-[var(--danger)]">{panelCounts.notFound}</dd>
                        </div>
                      </dl>
                      <p className="mt-2 text-[12.5px] text-[var(--text-faint)]">of {panelCounts.total} claims checked in the last answer</p>
                    </>
                  )}
                  <button type="button" onClick={() => { openProof(); setMobilePanelOpen(false); }} className="panel-link">
                    How I prove it
                  </button>
                </section>

                <section aria-label="Sources" className="mt-7">
                  <h3 className="panel-section-title">Sources</h3>
                  {!lastTurn || lastTurn.sources.length === 0 ? (
                    <p className="panel-empty">No sources fetched yet.</p>
                  ) : (
                    <ul className="mt-1 flex flex-col">
                      {lastTurn.sources.map((source) => (
                        <li key={source.index}>
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noreferrer"
                            title={source.title || source.domain}
                            className="panel-row"
                          >
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[11px] font-semibold text-[var(--text-muted)]">{source.index}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-left">{source.title || source.domain}</span>
                              <span className="block truncate text-left text-[12px] text-[var(--text-faint)]">
                                {source.domain}{source.kind ? ` · ${source.kind}` : ''}
                              </span>
                            </span>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-faint)]" aria-hidden="true" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}

            {panelTab === 'tools' && (
              <section aria-label="Tools">
                <h3 className="panel-section-title">Tools</h3>
                <ul className="mt-1 flex flex-col">
                  {[
                    { label: 'Export trail', hint: activeThread ? 'Markdown, downloaded and copied' : 'Ask something first', Icon: Download, run: () => { void handleExportTrail(); setMobilePanelOpen(false); } },
                    { label: 'Search trails', hint: 'Ctrl K', Icon: Search, run: () => { setSearchQuery(''); setActiveOverlay('search'); setMobilePanelOpen(false); } },
                    { label: 'Memory', hint: 'What I am carrying', Icon: Brain, run: () => { openMemory(); setMobilePanelOpen(false); } },
                    { label: 'Keys', hint: hasFreeStack ? 'Free stack ready, yours optional' : 'Add your own free key', Icon: KeyRound, run: () => { setSettingsOpen(true); setMobilePanelOpen(false); } },
                    { label: 'How it works', hint: 'The proof, explained', Icon: CircleHelp, run: () => { openProof(); setMobilePanelOpen(false); } },
                    { label: 'Shortcuts', hint: '?', Icon: Keyboard, run: () => { setActiveOverlay('shortcuts'); setMobilePanelOpen(false); } },
                    { label: theme === 'dark' ? 'Light mode' : 'Dark mode', hint: 'Theme', Icon: theme === 'dark' ? Sun : Moon, run: () => toggleTheme() },
                  ].map(({ label, hint, Icon, run }) => (
                    <li key={label}>
                      <button type="button" onClick={run} className="panel-row">
                        <Icon className="h-[18px] w-[18px] shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-left">{label}</span>
                          <span className="block truncate text-left text-[12px] text-[var(--text-faint)]">{hint}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
