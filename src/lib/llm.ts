import { CLAIM_STATUS_LABELS, type ClaimCheck } from './check.ts';
import { ALETHEIA_SELF_KNOWLEDGE, parseModelIntent, type IntentResult } from './intent.ts';
import type { Depth, HistoryMessage, ModelOption, ModelsConfigResponse, PasteClaim, VerifiedSource } from './types';

const env = (name: string) => process.env[name]?.trim() || '';
const keyEnv = (prefix: string) => env(prefix + '_API_KEY');

/**
 * Free provider stack, checked 2026-12-15 against provider docs and the
 * awesome-free-ai-apis catalogue. Only free-tier model IDs are listed for
 * Groq, Gemini, OpenRouter, Cloudflare and Z.ai. Anthropic and Llama stay
 * BYO/optional paid-or-gated providers and never join server rotation.
 */
export const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-20b';
export const GROQ_MODELS = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'] as const;
export const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'] as const;
export const OPENROUTER_FREE_MODELS = ['openrouter/free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3-ultra-550b-a55b:free'] as const;
export const CLOUDFLARE_MODELS = ['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b', '@cf/google/gemma-4-26b-a4b-it'] as const;
export const ZAI_MODELS = ['glm-4.7-flash', 'glm-4.5-flash'] as const;
export const ANTHROPIC_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-4-5'] as const;
export const ANTHROPIC_ENDPOINT = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2023-06-01';
export const LLAMA_ENDPOINT = 'https://api.llama.com/compat/v1/chat/completions';
export const LLAMA_MODELS = ['Llama-4-Maverick-17B-128E-Instruct-FP8', 'Llama-4-Scout-8B-64E-Instruct-FP8', 'llama3.1-70b-instruct', 'llama3.1-8b-instruct'] as const;

export type FreeProvider = 'groq' | 'gemini' | 'zai' | 'cloudflare' | 'openrouter';
export const FREE_PROVIDER_ORDER: FreeProvider[] = ['groq', 'gemini', 'zai', 'cloudflare', 'openrouter'];
export const FREE_PROVIDER_NOTES: Record<FreeProvider, string> = {
  groq: 'Free tier. Fast, per-model daily caps.',
  gemini: 'Free tier in AI Studio. Limits shown per project. Free-tier prompts may be used to improve Google products outside EEA/UK/CH.',
  zai: 'GLM Flash listed free. Dynamic concurrency limits.',
  cloudflare: 'Free 10,000 Neurons/day per account, resets 00:00 UTC. Needs token plus account ID.',
  openrouter: 'Free models only. 20/min and 50/day until $10 lifetime credits bought.',
};

const FORBIDDEN_MODELS = new Set(['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-8b-27b']);

export interface ResolvedProvider {
  provider: FreeProvider | 'anthropic' | 'llama';
  kind: 'openai' | 'anthropic';
  model: string;
  endpoint: string;
  apiKey: string;
  headers: Record<string, string>;
  byo: boolean;
  free: boolean;
  maxOutputTokens: number;
}

export class ProviderError extends Error {
  status: number;
  constructor(provider: string, status: number, body: string) {
    super(`${provider} error (${status}): ${body.slice(0, 220)}`);
    this.status = status;
  }
}

function serverMaxOutputTokens(): number {
  const raw = Number(env('SERVER_KEY_MAX_OUTPUT_TOKENS'));
  return Number.isFinite(raw) && raw > 0 ? Math.min(4096, Math.floor(raw)) : 1200;
}
function configuredModel(envName: string, allowed: readonly string[], fallback: string): string {
  const value = env(envName);
  return value && allowed.includes(value) ? value : fallback;
}
const groqModel = () => { const v = env('GROQ_MODEL'); return v && !FORBIDDEN_MODELS.has(v) ? v : GROQ_DEFAULT_MODEL; };
const geminiModel = () => configuredModel('GEMINI_MODEL', GEMINI_MODELS, GEMINI_MODELS[0]);
const openRouterModel = () => { const v = env('OPENROUTER_MODEL'); return v === 'openrouter/free' || v.endsWith(':free') ? v : OPENROUTER_FREE_MODELS[0]; };
const cloudflareModel = () => configuredModel('CLOUDFLARE_MODEL', CLOUDFLARE_MODELS, CLOUDFLARE_MODELS[0]);
const zaiModel = () => configuredModel('ZAI_MODEL', ZAI_MODELS, ZAI_MODELS[0]);
const anthropicModel = () => configuredModel('ANTHROPIC_MODEL', ANTHROPIC_MODELS, ANTHROPIC_MODELS[0]);
const llamaModel = () => configuredModel('LLAMA_MODEL', LLAMA_MODELS, LLAMA_MODELS[0]);

export function serverFreeProviders(): FreeProvider[] {
  return FREE_PROVIDER_ORDER.filter((provider) => {
    if (provider === 'groq') return Boolean(keyEnv('GROQ'));
    if (provider === 'gemini') return Boolean(keyEnv('GEMINI'));
    if (provider === 'zai') return Boolean(keyEnv('ZAI'));
    if (provider === 'cloudflare') return Boolean(env('CLOUDFLARE_API_TOKEN') && env('CLOUDFLARE_ACCOUNT_ID'));
    return Boolean(keyEnv('OPENROUTER'));
  });
}

export function getModelsConfig(): ModelsConfigResponse {
  const hasGroqKey = Boolean(keyEnv('GROQ'));
  const hasGeminiKey = Boolean(keyEnv('GEMINI'));
  const hasOpenRouterKey = Boolean(keyEnv('OPENROUTER'));
  const hasCloudflareKey = Boolean(env('CLOUDFLARE_API_TOKEN') && env('CLOUDFLARE_ACCOUNT_ID'));
  const hasZaiKey = Boolean(keyEnv('ZAI'));
  const hasAnthropicKey = Boolean(keyEnv('ANTHROPIC'));
  const hasLlamaKey = Boolean(keyEnv('LLAMA'));
  const freeProviders = serverFreeProviders();
  const option = (provider: ModelOption['provider'], id: string, available: boolean, free = false, note?: string): ModelOption => ({
    id: `${provider}:${id}`, label: `${provider} / ${id}`, provider, available, free, note,
  });
  const models: ModelOption[] = [
    { id: 'free:auto', label: 'Free stack / auto rotation', provider: 'free', available: freeProviders.length > 0, free: true, note: 'Rotates server free providers. 429 or 5xx fails over. Extractive is final fallback.' },
    ...Array.from(new Set([groqModel(), ...GROQ_MODELS])).map((id) => option('groq', id, hasGroqKey, true, FREE_PROVIDER_NOTES.groq)),
    ...Array.from(new Set([geminiModel(), ...GEMINI_MODELS])).map((id) => option('gemini', id, hasGeminiKey, true, FREE_PROVIDER_NOTES.gemini)),
    ...Array.from(new Set([zaiModel(), ...ZAI_MODELS])).map((id) => option('zai', id, hasZaiKey, true, FREE_PROVIDER_NOTES.zai)),
    ...Array.from(new Set([cloudflareModel(), ...CLOUDFLARE_MODELS])).map((id) => option('cloudflare', id, hasCloudflareKey, true, FREE_PROVIDER_NOTES.cloudflare)),
    ...Array.from(new Set([openRouterModel(), ...OPENROUTER_FREE_MODELS])).map((id) => option('openrouter', id, hasOpenRouterKey, true, FREE_PROVIDER_NOTES.openrouter)),
    ...ANTHROPIC_MODELS.map((id) => option('anthropic', id, hasAnthropicKey)),
    ...LLAMA_MODELS.map((id) => option('llama', id, hasLlamaKey)),
    { id: 'extractive:live', label: 'Extractive (Live Web Sources, No LLM)', provider: 'extractive', available: true, note: 'No key needed. Final fallback.' },
  ];
  return {
    hasGroqKey, hasGeminiKey, hasOpenRouterKey, hasCloudflareKey, hasZaiKey, hasAnthropicKey, hasLlamaKey,
    hasTavilyKey: Boolean(keyEnv('TAVILY')),
    hasSerperKey: Boolean(keyEnv('SERPER')), hasBraveKey: Boolean(keyEnv('BRAVE')),
    freeProviders,
    searchProviders: [
      ...(keyEnv('TAVILY') ? ['Tavily (server)'] : []),
      ...(keyEnv('SERPER') ? ['Serper (server)'] : []),
      ...(keyEnv('BRAVE') ? ['Brave (server)'] : []),
      'Crossref/OpenAlex/PubMed/arXiv when relevant', 'DuckDuckGo fallback',
    ],
    defaultModel: freeProviders.length ? 'free:auto' : hasAnthropicKey ? `anthropic:${anthropicModel()}` : hasLlamaKey ? `llama:${llamaModel()}` : 'extractive:live',
    models,
  };
}

interface ResolveOptions { cloudflareAccountId?: string }
let rotationCursor = 0;

function makeOpenAi(provider: ResolvedProvider['provider'], model: string, endpoint: string, apiKey: string, byo: boolean, free: boolean, extra: Record<string,string> = {}): ResolvedProvider | null {
  if (!apiKey) return null;
  return { provider, kind: 'openai', model, endpoint, apiKey, byo, free,
    maxOutputTokens: byo ? 4096 : serverMaxOutputTokens(),
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...extra } };
}

function makeFree(provider: FreeProvider, modelName?: string, byoKey = '', accountId = ''): ResolvedProvider | null {
  const byo = Boolean(byoKey);
  if (provider === 'groq') return makeOpenAi(provider, modelName && !FORBIDDEN_MODELS.has(modelName) ? modelName : groqModel(), 'https://api.groq.com/openai/v1/chat/completions', byoKey || keyEnv('GROQ'), byo, true);
  if (provider === 'gemini') return makeOpenAi(provider, modelName && (GEMINI_MODELS as readonly string[]).includes(modelName) ? modelName : geminiModel(), 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', byoKey || keyEnv('GEMINI'), byo, true);
  if (provider === 'zai') return makeOpenAi(provider, modelName && (ZAI_MODELS as readonly string[]).includes(modelName) ? modelName : zaiModel(), 'https://api.z.ai/api/paas/v4/chat/completions', byoKey || keyEnv('ZAI'), byo, true);
  if (provider === 'cloudflare') {
    const token = byoKey || env('CLOUDFLARE_API_TOKEN');
    const account = (byo ? accountId.trim() : env('CLOUDFLARE_ACCOUNT_ID'));
    if (!token || !/^[A-Za-z0-9_-]{8,128}$/.test(account)) return null;
    return makeOpenAi(provider, modelName && (CLOUDFLARE_MODELS as readonly string[]).includes(modelName) ? modelName : cloudflareModel(), `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`, token, byo, true);
  }
  return makeOpenAi(provider, modelName === 'openrouter/free' || modelName?.endsWith(':free') ? modelName : openRouterModel(), 'https://openrouter.ai/api/v1/chat/completions', byoKey || keyEnv('OPENROUTER'), byo, true, { 'HTTP-Referer': env('APP_URL') || 'http://localhost:3000', 'X-Title': 'Aletheia' });
}

function makeAnthropic(modelName: string, byoKey = ''): ResolvedProvider | null {
  const apiKey = byoKey || keyEnv('ANTHROPIC'); if (!apiKey) return null;
  return { provider: 'anthropic', kind: 'anthropic', model: (ANTHROPIC_MODELS as readonly string[]).includes(modelName) ? modelName : anthropicModel(), endpoint: ANTHROPIC_ENDPOINT, apiKey, byo: Boolean(byoKey), free: false, maxOutputTokens: byoKey ? 4096 : serverMaxOutputTokens(), headers: { 'x-api-key': apiKey, 'anthropic-version': ANTHROPIC_VERSION, 'Content-Type': 'application/json' } };
}
function makeLlama(modelName: string, byoKey = ''): ResolvedProvider | null {
  return makeOpenAi('llama', (LLAMA_MODELS as readonly string[]).includes(modelName) ? modelName : llamaModel(), LLAMA_ENDPOINT, byoKey || keyEnv('LLAMA'), Boolean(byoKey), false);
}

export function resolveProvider(requestedModel?: string, byoKey?: string, options: ResolveOptions = {}): ResolvedProvider | null {
  const cleanByo = typeof byoKey === 'string' ? byoKey.trim() : '';
  const requested = requestedModel?.trim() || '';
  if (!requested || requested === 'free:auto') {
    const available = serverFreeProviders();
    if (!available.length) return makeAnthropic(anthropicModel()) ?? makeLlama(llamaModel());
    const provider = available[rotationCursor++ % available.length];
    return makeFree(provider);
  }
  const split = requested.indexOf(':');
  if (split < 1) return resolveProvider('free:auto');
  const provider = requested.slice(0, split);
  const modelName = requested.slice(split + 1);
  if ((FREE_PROVIDER_ORDER as string[]).includes(provider)) {
    return makeFree(provider as FreeProvider, modelName, cleanByo, options.cloudflareAccountId ?? '') ?? resolveProvider('free:auto');
  }
  if (provider === 'anthropic') return makeAnthropic(modelName, cleanByo) ?? resolveProvider('free:auto');
  if (provider === 'llama') return makeLlama(modelName, cleanByo) ?? resolveProvider('free:auto');
  return resolveProvider('free:auto');
}

export function getFallbackProviders(primary: ResolvedProvider): ResolvedProvider[] {
  if (primary.byo) return [];
  return serverFreeProviders().filter((p) => p !== primary.provider).map((p) => makeFree(p)).filter((p): p is ResolvedProvider => Boolean(p));
}
function shouldFailover(err: unknown): boolean {
  if (err instanceof ProviderError) return err.status === 429 || err.status >= 500;
  return err instanceof Error && /timeout|fetch failed|network|abort/i.test(err.message);
}

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

/**
 * Split an OpenAI-style message list into Anthropic's shape: a top-level
 * `system` string plus the remaining messages (system is not a message role
 * in the Messages API).
 */
function toAnthropicPayload(
  messages: ChatMessage[],
  model: string,
  maxTokens: number,
  stream: boolean
): Record<string, unknown> {
  const systemParts = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content);
  const rest = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }));
  // No temperature / top_p / top_k: Claude 5.5 models reject them on newer
  // API versions, and the default sampling is fine for grounded answers.
  return {
    model,
    max_tokens: maxTokens,
    ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
    messages: rest,
    stream,
  };
}

function extractAnthropicText(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const content = (data as { content?: unknown }).content;
  if (!Array.isArray(content)) return '';
  return content
    .filter(
      (block): block is { type: 'text'; text: string } =>
        !!block &&
        typeof block === 'object' &&
        (block as { type?: unknown }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string'
    )
    .map((block) => block.text)
    .join('')
    .trim();
}

async function chatCompleteJson(
  provider: ResolvedProvider,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens = 400
): Promise<string> {
  const attempt = async (target: ResolvedProvider): Promise<string> => {
    if (target.kind === 'anthropic') {
      const res = await fetch(target.endpoint, {
        method: 'POST',
        headers: target.headers,
        body: JSON.stringify(toAnthropicPayload(messages, target.model, Math.min(maxTokens, target.maxOutputTokens), false)),
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new ProviderError(target.provider, res.status, errBody);
      }

      const data = (await res.json()) as unknown;
      return extractAnthropicText(data);
    }

    const res = await fetch(target.endpoint, {
      method: 'POST',
      headers: target.headers,
      body: JSON.stringify({
        model: target.model,
        messages,
        temperature: 0.2,
        max_tokens: Math.min(maxTokens, target.maxOutputTokens),
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new ProviderError(target.provider, res.status, errBody);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() ?? '';
  };

  let lastError: unknown;
  for (const target of [provider, ...getFallbackProviders(provider)]) {
    try { return await attempt(target); } catch (err) {
      lastError = err;
      if (!shouldFailover(err)) throw err;
    }
  }
  throw lastError;
}


export interface EntailmentItem {
  claim: string;
  passage: string;
  check: ClaimCheck;
}

/**
 * Meaning gate for borderline claims. Deterministic checks run first.
 * The model may downgrade a Verified claim, or upgrade a Weak paraphrase
 * only when overlap is already decent. No provider means no override:
 * borderline stays Weak, never silently Verified.
 */
export async function judgeEntailment(
  provider: ResolvedProvider | null,
  items: EntailmentItem[]
): Promise<Record<string, ClaimCheck>> {
  if (!provider || items.length === 0) return {};
  const batch = items.slice(0, 8);
  const prompt = [
    'Judge whether each PASSAGE supports the CLAIM exactly as written.',
    'Verdicts: supports, weak, contradicts, scope-breach.',
    'scope-breach means passage is narrower in place, population, time, condition, or denominator than claim.',
    'Return only a JSON array: [{"i":0,"verdict":"supports","reason":"short plain reason"}]',
    '',
    ...batch.map((item, i) => `ITEM ${i}\nCLAIM: ${item.claim}\nPASSAGE: ${item.passage.slice(0, 900)}`),
  ].join('\n');
  try {
    const raw = await chatCompleteJson(provider, [
      { role: 'system', content: 'You are a strict entailment judge. When unsure, choose weak. Never use outside knowledge.' },
      { role: 'user', content: prompt },
    ], 700);
    const jsonText = raw.match(/\[[\s\S]*\]/)?.[0] ?? '[]';
    const parsed = JSON.parse(jsonText) as Array<{ i?: number; verdict?: string; reason?: string }>;
    const out: Record<string, ClaimCheck> = {};
    for (const row of parsed) {
      const item = typeof row.i === 'number' ? batch[row.i] : undefined;
      if (!item) continue;
      const verdict = row.verdict;
      const reason = `Meaning check: ${(row.reason ?? 'passage does not fully support the claim').slice(0, 180)}`;
      if (item.check.status === 'verified' && verdict !== 'supports') {
        const status = verdict === 'scope-breach' ? 'scope-breach' : verdict === 'contradicts' ? 'contradicted' : 'weak';
        out[item.claim] = { status, label: CLAIM_STATUS_LABELS[status], reason, overlap: item.check.overlap };
      } else if (item.check.status === 'weak' && verdict === 'supports' && item.check.overlap >= 0.35) {
        out[item.claim] = { status: 'verified', label: CLAIM_STATUS_LABELS.verified, reason, overlap: item.check.overlap };
      } else if (item.check.status === 'weak' && (verdict === 'scope-breach' || verdict === 'contradicts')) {
        const status = verdict === 'scope-breach' ? 'scope-breach' : 'contradicted';
        out[item.claim] = { status, label: CLAIM_STATUS_LABELS[status], reason, overlap: item.check.overlap };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function buildDeterministicQueries(
  query: string,
  history: HistoryMessage[] = []
): string[] {
  const cleaned = query.trim().replace(/\s+/g, ' ');
  if (!cleaned) return [];

  const queries: string[] = [];
  const lastUserTurn = [...history].reverse().find((m) => m.role === 'user')?.content?.trim();

  // If short follow-up with pronoun reference, combine with prior user question context
  const looksLikeFollowup =
    Boolean(lastUserTurn) &&
    cleaned.split(' ').length <= 8 &&
    /\b(it|they|them|this|that|these|those|compare|more|why|how does it)\b/i.test(cleaned);

  if (looksLikeFollowup && lastUserTurn) {
    const priorKeywords = lastUserTurn
      .replace(/[?!.,]/g, '')
      .split(/\s+/)
      .filter((w) => w.length > 3)
      .slice(0, 5)
      .join(' ');
    queries.push(`${cleaned.replace(/[?]+$/, '')} ${priorKeywords}`.trim());
  } else {
    queries.push(cleaned.replace(/[?]+$/, '').trim());
  }

  // Add a focused second angle for comparison queries
  const vsMatch = cleaned.match(/compare\s+(.+?)\s+(?:vs\.?|versus|and)\s+(.+?)(?:\s+for\s+(.+))?$/i);
  if (vsMatch) {
    const [, left, right, context] = vsMatch;
    const suffix = context ? ` ${context.replace(/[?]+$/, '')}` : '';
    queries.push(`${left.trim()} vs ${right.trim()} benchmark architecture${suffix}`.trim());
  }

  return Array.from(new Set(queries)).slice(0, 3);
}

export async function rewriteSearchQueries(
  query: string,
  history: HistoryMessage[],
  provider: ResolvedProvider | null
): Promise<string[]> {
  if (!provider) {
    return buildDeterministicQueries(query, history);
  }

  const historySnippet = history
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 260)}`)
    .join('\n');

  const prompt = [
    historySnippet ? `Conversation history:\n${historySnippet}\n` : '',
    `Current user question: ${query}`,
    'Return ONLY a JSON object with shape {"queries": ["query 1", "query 2"]} containing 1 to 3 concise, high-signal web search queries. No markdown fences or extra text.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const raw = await chatCompleteJson(
      provider,
      [
        {
          role: 'system',
          content:
            'You rewrite user questions into 1 to 3 focused, factual web search queries. Resolve pronouns using thread history. Output valid JSON only: {"queries": [...]}.',
        },
        { role: 'user', content: prompt },
      ],
      220
    );

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { queries?: unknown };
      if (Array.isArray(parsed.queries)) {
        const cleaned = parsed.queries
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .map((q) => q.trim())
          .slice(0, 3);
        if (cleaned.length > 0) return cleaned;
      }
    }
  } catch {
    // Fall back to deterministic rewrite
  }

  return buildDeterministicQueries(query, history);
}

export async function* streamSynthesizedAnswer(
  query: string,
  history: HistoryMessage[],
  sources: VerifiedSource[],
  provider: ResolvedProvider,
  depth: Depth = 'checked'
): AsyncGenerator<string> {
  if (sources.length === 0) {
    yield [
      '## Direct Answer',
      'I do not know. Live web search returned zero accessible sources for this query, so no answer can be checked.',
      '',
      '## Checked Steps',
      '01. Search returned no fetched sources, so no claim in this answer is verified. Try rephrasing the question with more specific terms or retrying in a moment.',
    ].join('\n');
    return;
  }

  const sourceContext = sources
    .map(
      (s) =>
        `[${s.index}] Title: ${s.title}\nDomain: ${s.domain}\nURL: ${s.url}\nExcerpt: ${s.excerpt}`
    )
    .join('\n\n');

  const systemPrompt = [
    'You are Aletheia, a smart human expert, not a generic AI assistant.',
    'BEHAVE LIKE A SMART HUMAN:',
    '1. NEVER agree with the user just to please them. If the user premise, claim, or assumption is wrong, say so plainly in the first line, explain why with evidence, then give the correct answer. Disagreeing with proof is more helpful than agreeing with a mistake.',
    '2. If the question is ambiguous or missing a key detail, do NOT guess silently. Start with one specific clarifying question, then give the most likely answer and say what would change it. Ask at most one question.',
    '3. If you do not know, say "I do not know" and say what would settle it. Never fill a gap with a confident guess.',
    '4. Give the direct answer FIRST, in one or two short sentences. Then the reasoning, steps, or detail below it.',
    '5. NEVER skip steps. For maths, code, how-to, and reasoning questions, show every step, numbered, in order, with the working shown. A skipped step is a wrong answer.',
    '6. Check every step as you write it. If a step does not follow from the previous step or the sources, remove it and say so.',
    '7. Keep it clean and readable. Short sentences, plain words, clear headings. No emojis, no filler, no praise, no long rambling intro.',
    'GROUNDING RULES YOU MUST FOLLOW WITHOUT EXCEPTION:',
    `8. Answer ONLY from the ${sources.length} fetched sources provided below (numbered [1] through [${sources.length}]).`,
    '9. Cite EVERY factual claim inline at the end of the clause or sentence using numeric brackets like [1] or [1][2].',
    `10. NEVER cite any number less than 1 or greater than ${sources.length}. NEVER invent a source, title, or URL.`,
    '11. If a detail is not supported by the provided sources, omit it or state clearly that the fetched sources do not cover it. Mark any claim you cannot verify as "Not verified by the fetched sources".',
    '12. Use EXACTLY this section structure, with these Markdown headings, in this order, and no other headings:',
    '## Premise Check',
    'Include this section ONLY when the question contains a false premise or wrong assumption. State plainly what is wrong and the correct fact, with [n] citations. If the premise is fine, omit this section completely. Never write "None" under it.',
    '## Direct Answer',
    'One or two short sentences that answer the question directly, with [n] citations. If you do not know, start with "I do not know" here and say what would settle it.',
    '## Checked Steps',
    'Numbered steps, one claim per step, in this exact form: "01. Claim text [1]" then "02. Claim text [2]", and so on. Show every step, never skip one. End each step with the [n] citations that support that exact step. If a step is not supported by the fetched sources, end it with "Not verified by the fetched sources" and no citation. A fenced code block or a small Markdown table may sit inside the step it belongs to.',
    '## What Would Change This Answer',
    'Include this section ONLY when a fetched source explicitly states a condition, threshold, date cutoff, or exception that would change the answer. Quote that condition in one or two sentences with [n] citations. If no fetched source states such a condition, omit this section completely. Never write generic lines like "this could change if new data appears".',
    depth === 'quick'
      ? '14. QUICK depth: keep it concise. Direct Answer plus at most 4 checked steps. Still cite every step.'
      : depth === 'deep'
        ? '14. DEEP depth: be thorough. Cover edge cases and exceptions the sources support, with a checked step for each. Still cite every step.'
        : '14. CHECKED depth: the standard full audit. Cite every step.',
    '15. Do not add a trailing "References" or "Sources" bibliography section. Sources are shown in the UI as evidence under each step.',
  ].join('\n');

  const recentHistory = history.slice(-6).map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: m.content.slice(0, 900),
  }));

  const userPrompt = [
    `Question: ${query}`,
    '',
    'Fetched & verified web sources:',
    sourceContext,
    '',
    'Write the answer in the exact Premise Check (only if needed), Direct Answer, Checked Steps structure from the system prompt, strictly grounded in the sources above with inline [n] citations on every step.',
    'Remember the conversation history: use it to understand what the user already knows, correct any wrong claim they made earlier, and do not repeat basics they already covered. If the user is wrong about something in the history, correct it now.',
  ].join('\n');

  const runStream = async (target: ResolvedProvider): Promise<Response> => {
    const allMessages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...recentHistory,
      { role: 'user', content: userPrompt },
    ];
    const body =
      target.kind === 'anthropic'
        ? toAnthropicPayload(allMessages, target.model, target.maxOutputTokens, true)
        : {
            model: target.model,
            messages: allMessages,
            temperature: 0.2,
            max_tokens: target.maxOutputTokens,
            stream: true,
          };
    const res = await fetch(target.endpoint, {
      method: 'POST',
      headers: target.headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new ProviderError(target.provider, res.status, errBody);
    }
    return res;
  };

  let response: Response | null = null;
  let activeProvider = provider;
  let lastError: unknown;
  for (const target of [provider, ...getFallbackProviders(provider)]) {
    try { response = await runStream(target); activeProvider = target; break; } catch (err) {
      lastError = err;
      if (!shouldFailover(err)) throw err;
    }
  }
  if (!response) throw lastError;

  if (!response.body) {
    throw new Error('Upstream LLM returned an empty response stream.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;

        try {
          const parsed = JSON.parse(payload) as Record<string, unknown>;
          if (activeProvider.kind === 'anthropic') {
            // Messages API SSE: content_block_delta events carry text deltas.
            if (parsed.type !== 'content_block_delta') continue;
            const delta = parsed.delta as { type?: unknown; text?: unknown } | undefined;
            if (delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text) {
              yield delta.text;
            }
            continue;
          }
          const token = (
            parsed as { choices?: Array<{ delta?: { content?: string } }> }
          ).choices?.[0]?.delta?.content;
          if (token) {
            yield token;
          }
        } catch {
          // Ignore malformed partial SSE frames
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 35 && s.length <= 360);
}

function scoreSentenceRelevance(sentence: string, keywords: string[]): number {
  const lower = sentence.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    if (lower.includes(kw)) score += 2;
  }
  if (/\d/.test(sentence)) score += 1; // factual figures often answer questions directly
  return score;
}

/**
 * Honest extractive fallback used only when explicitly requested or when no LLM key is set.
 * Clearly labelled as extractive (not LLM synthesis), with every line traced directly to its fetched source.
 */
export function buildExtractiveAnswer(query: string, sources: VerifiedSource[]): string {
  if (sources.length === 0) {
    return (
      '> **Unsourced notice (extractive mode):** Live web search returned zero accessible sources for this query. ' +
      'No citations or claims were invented. Please try rephrasing your query.'
    );
  }

  const stopWords = new Set([
    'what', 'when', 'where', 'which', 'about', 'their', 'there', 'these', 'those',
    'would', 'could', 'should', 'does', 'with', 'from', 'into', 'over', 'current',
    'latest', 'major', 'compare', 'between', 'for', 'the', 'and', 'how', 'why',
  ]);

  const keywords = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  const lines: string[] = [
    '> **Extractive mode (no LLM synthesis):** No LLM synthesis in this run. Findings are extracted directly from live pages fetched for your query, linked to fetched sources. Values are shown as sources state them, so an approximate figure stays approximate.',
    '',
    '## Key Extracted Findings',
    '',
  ];

  const topSources = sources.slice(0, 6);
  for (const source of topSources) {
    const sentences = splitSentences(source.excerpt);
    let chosen = source.snippet;

    if (sentences.length > 0) {
      const ranked = sentences
        .map((s) => ({ s, score: scoreSentenceRelevance(s, keywords) }))
        .sort((a, b) => b.score - a.score);

      const best = ranked.slice(0, 2).map((r) => r.s).join(' ');
      if (best.length >= 45) {
        chosen = best;
      }
    }

    const cleanPassage = chosen.replace(/\s+/g, ' ').trim();
    const ended = /[.!?]$/.test(cleanPassage) ? cleanPassage : `${cleanPassage}.`;
    lines.push(`- **${source.title}** — ${ended} [${source.index}]`);
  }

  if (sources.length > topSources.length) {
    lines.push('');
    lines.push('## Additional Fetched Sources');
    lines.push('');
    for (const source of sources.slice(topSources.length)) {
      const cleanSnippet = source.snippet.replace(/\s+/g, ' ').trim();
      const ended = /[.!?]$/.test(cleanSnippet) ? cleanSnippet : `${cleanSnippet}.`;
      lines.push(`- **${source.title}** — ${ended} [${source.index}]`);
    }
  }

  return lines.join('\n');
}

/** Cap on claims checked in one Paste and Check run. Stated in the UI. */
export const MAX_PASTE_CLAIMS = 12;

const OPINION_PATTERNS = [
  /\b(i think|i believe|i feel|in my opinion|personally|probably the best|the best|the worst|beautiful|amazing|terrible|wonderful|should|must try|i recommend|i love|i hate)\b/i,
  /^(hi|hello|hey|thanks|thank you|dear|regards|best wishes)\b/i,
];

export function isCheckableSentence(sentence: string): boolean {
  const text = sentence.trim();
  if (text.length < 18) return false;
  if (text.endsWith('?')) return false;
  if (OPINION_PATTERNS.some((re) => re.test(text))) return false;
  // Factual shape: a number, a named entity, or a plain assertion verb.
  return (
    /\d/.test(text) ||
    /\b[A-Z][a-z]{2,}\b/.test(text.slice(1)) ||
    /\b(is|are|was|were|has|have|had|causes?|caused|contains?|shows?|found|reported|increased?|decreased?|reached?|costs?|weighs?|boils?|freezes?|discovered|invented|founded|born|died)\b/i.test(text)
  );
}

/** Sentence split with no LLM. Used in extractive Paste and Check. */
export function splitPasteClaimsExtractive(text: string): PasteClaim[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 8);
  return sentences.map((sentence) => ({
    text: sentence,
    checkable: isCheckableSentence(sentence),
    citations: [],
  }));
}

/**
 * Split pasted text into factual claims. With a provider, the model only
 * splits and labels; it never judges truth. Without one, or on any model
 * failure, the extractive sentence split is used.
 */
export async function splitPasteClaims(
  text: string,
  provider: ResolvedProvider | null
): Promise<PasteClaim[]> {
  if (!provider) return splitPasteClaimsExtractive(text);
  try {
    const raw = await chatCompleteJson(
      provider,
      [
        {
          role: 'system',
          content:
            'Split the pasted text into atomic claims. Output valid JSON only: {"claims": [{"text": "...", "checkable": true}]}. One factual claim per item, keeping numbers, names, and dates exactly as written. Mark opinions, greetings, questions, and advice as checkable false. Do not judge whether any claim is true. Do not add claims that are not in the text.',
        },
        { role: 'user', content: text.slice(0, 8000) },
      ],
      1200
    );
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { claims?: unknown };
      if (Array.isArray(parsed.claims)) {
        const claims = parsed.claims
          .filter(
            (c): c is { text: string; checkable?: unknown } =>
              Boolean(c) &&
              typeof c === 'object' &&
              typeof (c as { text?: unknown }).text === 'string' &&
              (c as { text: string }).text.trim().length >= 8
          )
          .map((c) => ({
            text: c.text.trim().slice(0, 500),
            checkable: c.checkable !== false,
            citations: [] as number[],
          }));
        if (claims.length > 0) return claims;
      }
    }
  } catch {
    // Fall through to extractive split. A rejected key still fails loudly
    // earlier in the request when LLM answer mode was requested; claim
    // splitting alone never hides an auth error behind a fake audit.
    if (provider.byo) throw new Error('The model key was rejected while splitting claims. Check the key in Keys settings, or switch to Extractive mode to check without a model.');
    return splitPasteClaimsExtractive(text);
  }
  return splitPasteClaimsExtractive(text);
}

/**
 * Model intent classifier, only for messages deterministic rules in
 * intent.ts could not decide. Runs on the already-resolved provider
 * (free stack rotation or the user own key), one cheap JSON call.
 * Clear chat and clear research never pay for this. Any failure on a
 * server provider falls back to ambiguous, so she asks one clarifying
 * question instead of researching on a guess. A rejected BYO key
 * fails loudly, same as everywhere else.
 */
export const INTENT_CLASSIFIER_MAX_TOKENS = 360;

export async function classifyIntentWithModel(
  query: string,
  history: HistoryMessage[],
  provider: ResolvedProvider | null,
  fallback: IntentResult
): Promise<IntentResult> {
  if (!provider) return fallback;
  const historySnippet = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Aletheia'}: ${m.content.slice(0, 240)}`)
    .join('\n');
  const prompt = [
    'Classify the latest user message for Aletheia, a verification agent who can also chat.',
    'chat: greetings, small talk, feelings, opinions, jokes, creative writing, advice, planning, coding or language tasks, and anything about Aletheia herself (who she is, what she can do, help, features, how she works, her voice, keys or memory). Chat needs no web search.',
    'research: factual, current, external or claim-like messages that need live sources to answer or verify, including follow-ups that continue a factual thread.',
    'ambiguous: truly unclear even with history; she should ask one clarifying question.',
    'Examples: "what can u do" is chat. "who are you" is chat. "tell me a joke" is chat. "latest news on elections" is research. "is the earth flat" is research. "that thing" with no context is ambiguous.',
    historySnippet ? `Conversation history:\n${historySnippet}` : '',
    `Latest user message: ${query.slice(0, 1000)}`,
    'Return only JSON: {"intent":"chat|research|ambiguous","reason":"short reason"}',
  ].filter(Boolean).join('\n');
  try {
    const raw = await chatCompleteJson(
      provider,
      [
        { role: 'system', content: 'You classify message intent. Output valid JSON only. When the message is about Aletheia herself or is small talk, choose chat, never research.' },
        { role: 'user', content: prompt },
      ],
      INTENT_CLASSIFIER_MAX_TOKENS
    );
    return parseModelIntent(raw) ?? fallback;
  } catch (err) {
    if (provider.byo) throw err;
    return fallback;
  }
}

export const CHAT_MAX_TOKENS = 1800;

/** True when a chat reply ends on a complete sentence, not mid-thought. */
export function isCompleteChatReply(text: string): boolean {
  const t = text.trim().replace(/["'”’)]+$/, '');
  return /[.!?…]$/.test(t);
}

/**
 * Complete-sentence guard: a reply cut off by the token budget must
 * never reach the user mid sentence. Keep every complete sentence,
 * drop the dangling fragment; no complete sentence means no reply.
 */
export function trimToCompleteSentences(text: string): string {
  const t = text.trim();
  if (!t || isCompleteChatReply(t)) return t;
  const cut = Math.max(t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('? '), t.lastIndexOf('… '));
  return cut > 0 ? t.slice(0, cut + 1).trim() : '';
}

/**
 * Conversational reply for chat and ambiguous intent. No web search
 * has run, so she must not claim sources, proof or current facts.
 * Ambiguous messages get exactly one clarifying question with an
 * offer to verify. Falls back to the canned reply on any failure
 * for server providers; a rejected BYO key fails loudly.
 */
export async function generateChatReply(
  query: string,
  history: HistoryMessage[],
  provider: ResolvedProvider | null,
  intent: 'chat' | 'ambiguous',
  canned: string
): Promise<string> {
  if (!provider) return canned;
  const system = [
    'You are Aletheia, a clever, calm, honest fox verification agent.',
    ALETHEIA_SELF_KNOWLEDGE,
    'Questions about yourself, your capabilities, features, help, voice, keys or memory are answered only from the self knowledge above. Never describe other products, systems or software that share the name Aletheia, and never invent capabilities.',
    'This message is conversation, not a fact-check. Reply conversationally, warm and brief, plain words first.',
    'No web search has run. Never claim you searched, verified, or cite sources. Do not present current or factual claims as proven; if a fact matters, offer to verify it against live sources.',
    'Opinions are labelled as taste, never proof. Creative writing is welcome.',
    intent === 'ambiguous'
      ? 'The message is ambiguous. Ask exactly one short clarifying question, and offer to verify if there is a claim.'
      : 'Keep it natural. One short reply, at most a few sentences unless they asked for a poem or story.',
    'No emojis. No headings. No proof ledger language. Always finish your last sentence.',
  ].join(' ');
  try {
    const raw = await chatCompleteJson(
      provider,
      [
        { role: 'system', content: system },
        ...history.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 1000) })),
        { role: 'user', content: query.slice(0, 2000) },
      ],
      CHAT_MAX_TOKENS
    );
    let reply = raw.trim();
    if (reply && !isCompleteChatReply(reply)) {
      // Token budget cut her off mid sentence: ask once for the ending,
      // then guard whatever remains so no fragment is ever shown.
      try {
        const tail = await chatCompleteJson(
          provider,
          [
            { role: 'system', content: system },
            { role: 'user', content: query.slice(0, 2000) },
            { role: 'assistant', content: reply },
            { role: 'user', content: 'Continue from exactly where you stopped and finish the thought in one or two complete sentences. Do not repeat what you already said.' },
          ],
          CHAT_MAX_TOKENS
        );
        if (tail.trim()) reply = `${reply} ${tail.trim()}`;
      } catch { /* guard below still applies */ }
      reply = trimToCompleteSentences(reply);
    }
    return reply || canned;
  } catch (err) {
    if (provider.byo) throw err;
    return canned;
  }
}

export interface PrecisionEntailmentItem {
  claim: string;
  passage: string;
}

export interface PrecisionEntailmentResult {
  support: number;
  contradict: number;
  ceiling: string | null;
  modelId: string;
}

/**
 * Free-model entailment estimate for the precision kernel.
 * Scores are shrunk toward 0.5 and labelled unvalidated. This is not
 * DeBERTa, FactCG, MiniCheck, or a calibrated NLI cross-encoder.
 * Deterministic gates still veto SUPPORTED.
 */
export async function judgePrecisionEntailment(
  provider: ResolvedProvider | null,
  items: PrecisionEntailmentItem[]
): Promise<Record<string, PrecisionEntailmentResult>> {
  if (!provider || items.length === 0) return {};
  const batch = items.slice(0, 8);
  const prompt = [
    'Estimate whether each PASSAGE supports the CLAIM exactly as written.',
    'Use only the passage. Penalize wider place, population, time, condition, quantifier, causal strength, numbers, units, and dropped exceptions.',
    'Return only a JSON array: [{"i":0,"support":0.0,"contradict":0.0,"ceiling":"strongest statement the passage proves, or null"}]',
    'support and contradict are probabilities from 0 to 1. When unsure, keep support below 0.7.',
    '',
    ...batch.map((item, i) => `ITEM ${i}\nCLAIM: ${item.claim}\nPASSAGE: ${item.passage.slice(0, 1100)}`),
  ].join('\n');
  try {
    const raw = await chatCompleteJson(provider, [
      { role: 'system', content: 'You estimate entailment strictly from the passage. Never use outside knowledge. Output JSON only.' },
      { role: 'user', content: prompt },
    ], 900);
    const jsonText = raw.match(/\[[\s\S]*\]/)?.[0] ?? '[]';
    const parsed = JSON.parse(jsonText) as Array<{
      i?: number;
      support?: number;
      contradict?: number;
      ceiling?: string | null;
    }>;
    const shrink = (value: unknown) => {
      const n = typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
      return Math.min(0.97, Math.max(0.03, 0.5 + (n - 0.5) * 0.8));
    };
    const out: Record<string, PrecisionEntailmentResult> = {};
    for (const row of parsed) {
      const item = typeof row.i === 'number' ? batch[row.i] : undefined;
      if (!item) continue;
      out[item.claim] = {
        support: shrink(row.support),
        contradict: shrink(row.contradict),
        ceiling: typeof row.ceiling === 'string' && row.ceiling.trim().length >= 12
          ? row.ceiling.trim().slice(0, 420)
          : null,
        modelId: `${provider.provider}:${provider.model}`,
      };
    }
    return out;
  } catch {
    return {};
  }
}
