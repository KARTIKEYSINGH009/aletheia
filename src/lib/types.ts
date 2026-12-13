export interface SourceItem {
  index: number;
  url: string;
  domain: string;
  title: string;
  snippet: string;
  /** Fetched passage shown in the evidence drawer. Capped server-side. */
  excerpt?: string;
}

export interface VerifiedSource extends SourceItem {
  excerpt: string;
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type AskMode = 'auto' | 'extractive';

export interface AskRequestBody {
  query: string;
  threadId?: string;
  history?: HistoryMessage[];
  model?: string;
  mode?: AskMode;
  /**
   * Bring-your-own API key, supplied by the browser for the provider named
   * in `model`. Stored in browser localStorage only, never logged, never
   * persisted server-side. Takes precedence over the matching env key.
   */
  byoKey?: string;
  /**
   * Bring-your-own Tavily search key, supplied by the browser. Stored in
   * browser localStorage only, never logged, never persisted server-side.
   * Takes precedence over the server TAVILY_API_KEY for this request only.
   */
  byoTavilyKey?: string;
}

export type ModelProvider = 'groq' | 'openrouter' | 'anthropic' | 'llama' | 'extractive';

/** Providers a user can bring their own key for. */
export type ByoProvider = 'groq' | 'openrouter' | 'anthropic' | 'llama';

export const BYO_PROVIDERS: ByoProvider[] = ['groq', 'openrouter', 'anthropic', 'llama'];

export interface ModelOption {
  id: string;
  label: string;
  provider: ModelProvider;
  available: boolean;
}

export interface ModelsConfigResponse {
  hasGroqKey: boolean;
  hasOpenRouterKey: boolean;
  hasAnthropicKey: boolean;
  hasLlamaKey: boolean;
  /** Server-side Tavily search key (env). User BYO Tavily key is separate. */
  hasTavilyKey: boolean;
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
  status: TurnStatus;
  rewrittenQueries: string[];
  sources: SourceItem[];
  answer: string;
  followups: string[];
  mode: 'llm' | 'extractive';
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
}
