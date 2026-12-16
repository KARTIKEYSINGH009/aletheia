import type { SourceKind } from './sourceKind';
import type { ClaimCheck } from './check';
import type { VerificationReport } from './precision';

export type { SourceKind };

export interface SearchStatus {
  provider: string;
  providersTried: string[];
  cached: boolean;
  retries: number;
  candidates: number;
  verified: number;
  /** Same count as `verified`, named for the UI memory/follow-up guard. */
  sourcesUsed: number;
  route: string | null;
  note: string;
}

/**
 * Live pipeline stages emitted by POST /api/ask as SSE `pipeline` events.
 * Every count is real server state at emit time, never an estimate:
 * `queryCount` queries actually run, `candidates` candidate URLs found,
 * `sourcesUsed`/`verified` sources actually fetched and verified so far.
 */
export type PipelineStage =
  | 'rewriting'
  | 'searching'
  | 'reading'
  | 'cross-checking'
  | 'writing'
  | 'done'
  | 'error';

/** Detailed live work, emitted only when that work actually starts. */
export type PipelineDetail =
  | 'rewriting-query'
  | 'splitting-claims'
  | 'searching-live'
  | 'fetching-pages'
  | 'hunting-disconfirming'
  | 'tracing-claims'
  | 'comparing-sources'
  | 'checking-numbers'
  | 'building-proof';

export interface PipelineEvent {
  stage: PipelineStage;
  detail?: PipelineDetail;
  message: string;
  queryCount: number;
  candidates: number;
  sourcesUsed: number;
  verified: number;
  providersTried?: string[];
  /** Paste mode: factual claims being checked, when known. */
  claimCount?: number;
}

export interface SourceItem {
  index: number;
  url: string;
  domain: string;
  title: string;
  snippet: string;
  /** Fetched passage shown in the evidence drawer. Capped server-side. */
  excerpt?: string;
  kind?: SourceKind;
  provider?: string;
}

export interface VerifiedSource extends SourceItem {
  excerpt: string;
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type AskMode = 'auto' | 'extractive';

/** Answer depth by stakes. Checked is the default full audit. */
export type Depth = 'quick' | 'checked' | 'deep';

export interface SearchFilters {
  officialOnly: boolean;
  pastYear: boolean;
}

export type TurnKind = 'ask' | 'paste';

/** One claim from Paste and Check, with its assigned fetched sources. */
export interface PasteClaim {
  text: string;
  checkable: boolean;
  citations: number[];
  checkOverride?: ClaimCheck;
}

export interface AskRequestBody {
  query: string;
  threadId?: string;
  history?: HistoryMessage[];
  model?: string;
  mode?: AskMode;
  kind?: TurnKind;
  depth?: Depth;
  filters?: SearchFilters;
  /**
   * Bring-your-own API key, supplied by the browser for the provider named
   * in `model`. Stored in browser localStorage only, never logged, never
   * persisted server-side. Takes precedence over the matching env key.
   */
  byoKey?: string;
  /** Cloudflare account ID paired with a BYO Workers AI token. Browser-only. */
  byoCloudflareAccountId?: string;
  /**
   * Bring-your-own Tavily search key, supplied by the browser. Stored in
   * browser localStorage only, never logged, never persisted server-side.
   * Takes precedence over the server TAVILY_API_KEY for this request only.
   */
  byoTavilyKey?: string;
}

export type ModelProvider = 'free' | 'groq' | 'gemini' | 'openrouter' | 'cloudflare' | 'zai' | 'anthropic' | 'llama' | 'extractive';

/** Providers a user can bring their own key for. */
export type ByoProvider = 'groq' | 'gemini' | 'openrouter' | 'cloudflare' | 'zai' | 'anthropic' | 'llama';

export const BYO_PROVIDERS: ByoProvider[] = ['groq', 'gemini', 'openrouter', 'cloudflare', 'zai', 'anthropic', 'llama'];

export interface ModelOption {
  id: string;
  label: string;
  provider: ModelProvider;
  available: boolean;
  free?: boolean;
  note?: string;
}

export interface ModelsConfigResponse {
  hasGroqKey: boolean;
  hasGeminiKey: boolean;
  hasOpenRouterKey: boolean;
  hasCloudflareKey: boolean;
  hasZaiKey: boolean;
  freeProviders?: string[];
  hasAnthropicKey: boolean;
  hasLlamaKey: boolean;
  /** Server-side Tavily search key (env). User BYO Tavily key is separate. */
  hasTavilyKey: boolean;
  hasSerperKey?: boolean;
  hasBraveKey?: boolean;
  searchProviders?: string[];
  /** Shared (server env) Groq key present. Alias of hasGroqKey, spelled out
   *  so the UI never confuses it with a visitor's own BYO key. */
  hasSharedGroqKey?: boolean;
  sharedGroqAvailable?: boolean;
  /** Any server LLM key present. */
  hasAnyServerLlmKey?: boolean;
  /** Extractive mode needs no key and is always available. */
  keylessExtractiveAvailable?: boolean;
  /** Keyless search (DuckDuckGo + Wikipedia fallback) is always attempted. */
  keylessSearchAvailable?: boolean;
  defaultModel: string;
  models: ModelOption[];
}

export type TurnStatus =
  | 'rewriting'
  | 'searching'
  | 'reading'
  | 'streaming'
  | 'completed'
  | 'error';

export type FeedbackVote = 'helpful' | 'not_helpful' | null;

export interface Turn {
  id: string;
  query: string;
  kind?: TurnKind;
  depth?: Depth;
  filters?: SearchFilters;
  claims?: PasteClaim[];
  /** Precision report for Paste Audit. Deterministic gates veto model scores. */
  precisionReport?: VerificationReport;
  /** Honest pipeline note, for example a Deep second search pass. */
  statusNote?: string;
  searchStatus?: SearchStatus;
  /** Verified sources actually used this turn (from SSE done/sources).
   *  Memory/follow-up guard: 0 or status 'error' means no follow-ups. */
  sourcesUsed?: number;
  /** Latest SSE `pipeline` event, for live fetching steps with real counts. */
  pipeline?: PipelineEvent;
  checkOverrides?: Record<string, ClaimCheck>;
  claimsCapped?: boolean;
  status: TurnStatus;
  rewrittenQueries: string[];
  sources: SourceItem[];
  answer: string;
  followups: string[];
  mode: 'llm' | 'extractive' | 'chat';
  /** Intent routing: chat and ambiguous never search or prove. */
  intent?: 'chat' | 'research' | 'ambiguous';
  modelUsed?: string;
  unsourcedWarning?: boolean;
  errorMessage?: string;
  needsKeyFallback?: boolean;
  firstTokenMs?: number;
  elapsedMs?: number;
  feedback: FeedbackVote;
  createdAt: number;
}

export interface Thread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  model: string;
  turns: Turn[];
  /** Memory ledger lines the user deleted; excluded from history sent. */
  deletedMemoryIds?: string[];
}
