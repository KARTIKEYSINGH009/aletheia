export interface SourceItem {
  index: number;
  url: string;
  domain: string;
  title: string;
  snippet: string;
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
}

export type ModelProvider = 'groq' | 'openrouter' | 'extractive';

export interface ModelOption {
  id: string;
  label: string;
  provider: ModelProvider;
  available: boolean;
}

export interface ModelsConfigResponse {
  hasGroqKey: boolean;
  hasOpenRouterKey: boolean;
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
