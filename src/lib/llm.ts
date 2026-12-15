import { CLAIM_STATUS_LABELS, type ClaimCheck } from './check.ts';
import type {
  Depth,
  HistoryMessage,
  ModelOption,
  ModelsConfigResponse,
  PasteClaim,
  VerifiedSource,
} from './types';

export const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-20b';

export const GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
] as const;

export const OPENROUTER_FREE_MODELS = [
  'openrouter/free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'qwen/qwen3-32b:free',
  'mistralai/mistral-small-3.1-24b-instruct:free',
] as const;

/**
 * Anthropic Messages API models, verified against Anthropic's deprecation
 * schedule on 2026-12-10. Do NOT use claude-sonnet-4-5 (retired 30 Nov 2026)
 * or claude-opus-4-5 (retires 22 Jan 2027). claude-haiku-4-5 is still active
 * with no retirement announced. The 5.5 generation rejects temperature /
 * top_p / top_k on API version 2026-10-21, so Anthropic requests here never
 * send sampling parameters.
 */
export const ANTHROPIC_MODELS = [
  'claude-sonnet-5-5',
  'claude-opus-5-5',
  'claude-haiku-4-5',
] as const;

export const ANTHROPIC_ENDPOINT = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2023-06-01';

/**
 * Meta Llama API, OpenAI-compatible surface. Base URL and model IDs verified
 * against Meta's Llama API docs and official client examples on 2026-12-10:
 * https://api.llama.com/compat/v1/chat/completions. The native
 * https://api.llama.com/v1 surface is NOT OpenAI-compatible and is not used.
 * Note: the Llama API launched as a limited free preview; access may be
 * gated per account. A rejected key surfaces as a clean auth error, not a crash.
 */
export const LLAMA_ENDPOINT = 'https://api.llama.com/compat/v1/chat/completions';

export const LLAMA_MODELS = [
  'Llama-4-Maverick-17B-128E-Instruct-FP8',
  'Llama-4-Scout-8B-64E-Instruct-FP8',
  'llama3.1-70b-instruct',
  'llama3.1-8b-instruct',
] as const;

const FORBIDDEN_MODELS = new Set([
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'qwen/qwen3-8b-27b',
]);

interface ResolvedProvider {
  provider: 'groq' | 'openrouter' | 'anthropic' | 'llama';
  /** 'openai' = OpenAI-compatible chat completions; 'anthropic' = Messages API. */
  kind: 'openai' | 'anthropic';
  model: string;
  endpoint: string;
  apiKey: string;
  headers: Record<string, string>;
  /** True when the key came from the user's browser (BYO), not the server env. */
  byo: boolean;
}

function getConfiguredGroqModel(): string {
  const envModel = process.env.GROQ_MODEL?.trim();
  if (envModel && !FORBIDDEN_MODELS.has(envModel)) {
    return envModel;
  }
  return GROQ_DEFAULT_MODEL;
}

function getConfiguredOpenRouterModel(): string {
  const envModel = process.env.OPENROUTER_MODEL?.trim();
  if (envModel && (envModel === 'openrouter/free' || envModel.endsWith(':free'))) {
    return envModel;
  }
  return OPENROUTER_FREE_MODELS[0];
}

function getConfiguredAnthropicModel(): string {
  const envModel = process.env.ANTHROPIC_MODEL?.trim();
  if (envModel && (ANTHROPIC_MODELS as readonly string[]).includes(envModel)) {
    return envModel;
  }
  return ANTHROPIC_MODELS[0];
}

function getConfiguredLlamaModel(): string {
  const envModel = process.env.LLAMA_MODEL?.trim();
  if (envModel && (LLAMA_MODELS as readonly string[]).includes(envModel)) {
    return envModel;
  }
  return LLAMA_MODELS[0];
}

export function getModelsConfig(): ModelsConfigResponse {
  const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasOpenRouterKey = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const hasAnthropicKey = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const hasLlamaKey = Boolean(process.env.LLAMA_API_KEY?.trim());
  const hasTavilyKey = Boolean(process.env.TAVILY_API_KEY?.trim());

  const groqDefault = getConfiguredGroqModel();
  const groqSet = Array.from(new Set([groqDefault, ...GROQ_MODELS]));

  const openRouterDefault = getConfiguredOpenRouterModel();
  const openRouterSet = Array.from(new Set([openRouterDefault, ...OPENROUTER_FREE_MODELS]));

  const models: ModelOption[] = [
    ...groqSet.map((id) => ({
      id: `groq:${id}`,
      label: `Groq / ${id}`,
      provider: 'groq' as const,
      available: hasGroqKey,
    })),
    ...openRouterSet.map((id) => ({
      id: `openrouter:${id}`,
      label: `OpenRouter / ${id}`,
      provider: 'openrouter' as const,
      available: hasOpenRouterKey,
    })),
    ...ANTHROPIC_MODELS.map((id) => ({
      id: `anthropic:${id}`,
      label: `Anthropic / ${id}`,
      provider: 'anthropic' as const,
      available: hasAnthropicKey,
    })),
    ...LLAMA_MODELS.map((id) => ({
      id: `llama:${id}`,
      label: `Llama API / ${id}`,
      provider: 'llama' as const,
      available: hasLlamaKey,
    })),
    {
      id: 'extractive:live',
      label: 'Extractive (Live Web Sources, No LLM)',
      provider: 'extractive' as const,
      available: true,
    },
  ];

  const defaultModel = hasGroqKey
    ? `groq:${groqDefault}`
    : hasOpenRouterKey
      ? `openrouter:${openRouterDefault}`
      : hasAnthropicKey
        ? `anthropic:${getConfiguredAnthropicModel()}`
        : hasLlamaKey
          ? `llama:${getConfiguredLlamaModel()}`
          : `groq:${groqDefault}`;

  return {
    hasGroqKey,
    hasOpenRouterKey,
    hasAnthropicKey,
    hasLlamaKey,
    hasTavilyKey,
    hasSerperKey: Boolean(process.env.SERPER_API_KEY?.trim()),
    hasBraveKey: Boolean(process.env.BRAVE_API_KEY?.trim()),
    searchProviders: [
      ...(hasTavilyKey ? ['Tavily (server)'] : []),
      ...(process.env.SERPER_API_KEY?.trim() ? ['Serper (server)'] : []),
      ...(process.env.BRAVE_API_KEY?.trim() ? ['Brave (server)'] : []),
      'Crossref/OpenAlex/PubMed/arXiv when relevant',
      'DuckDuckGo fallback',
    ],
    defaultModel,
    models,
  };
}

/**
 * Resolve the provider for a request. A bring-your-own key sent by the
 * browser takes precedence over the matching server env key. The key is
 * never logged and never stored. `byoKey` is only used for the provider
 * named in `requestedModel` (or the default provider when none is named).
 */
export function resolveProvider(
  requestedModel?: string,
  byoKey?: string
): ResolvedProvider | null {
  const cleanByo = typeof byoKey === 'string' ? byoKey.trim() : '';
  const groqKey = cleanByo && requestedModel?.startsWith('groq:')
    ? cleanByo
    : process.env.GROQ_API_KEY?.trim();
  const openRouterKey = cleanByo && requestedModel?.startsWith('openrouter:')
    ? cleanByo
    : process.env.OPENROUTER_API_KEY?.trim();
  const anthropicKey = cleanByo && requestedModel?.startsWith('anthropic:')
    ? cleanByo
    : process.env.ANTHROPIC_API_KEY?.trim();
  const llamaKey = cleanByo && requestedModel?.startsWith('llama:')
    ? cleanByo
    : process.env.LLAMA_API_KEY?.trim();

  const makeGroq = (modelName: string): ResolvedProvider | null => {
    if (!groqKey) return null;
    const safeModel = FORBIDDEN_MODELS.has(modelName) ? GROQ_DEFAULT_MODEL : modelName;
    return {
      provider: 'groq',
      kind: 'openai',
      model: safeModel,
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      byo: groqKey === cleanByo && cleanByo.length > 0,
    };
  };

  const makeOpenRouter = (modelName: string): ResolvedProvider | null => {
    if (!openRouterKey) return null;
    const safeModel =
      modelName === 'openrouter/free' || modelName.endsWith(':free')
        ? modelName
        : getConfiguredOpenRouterModel();
    return {
      provider: 'openrouter',
      kind: 'openai',
      model: safeModel,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'Aletheia',
      },
      byo: openRouterKey === cleanByo && cleanByo.length > 0,
    };
  };

  const makeAnthropic = (modelName: string): ResolvedProvider | null => {
    if (!anthropicKey) return null;
    const safeModel = (ANTHROPIC_MODELS as readonly string[]).includes(modelName)
      ? modelName
      : getConfiguredAnthropicModel();
    return {
      provider: 'anthropic',
      kind: 'anthropic',
      model: safeModel,
      endpoint: ANTHROPIC_ENDPOINT,
      apiKey: anthropicKey,
      headers: {
        'x-api-key': anthropicKey,
        'anthropic-version': ANTHROPIC_VERSION,
        'Content-Type': 'application/json',
      },
      byo: anthropicKey === cleanByo && cleanByo.length > 0,
    };
  };

  const makeLlama = (modelName: string): ResolvedProvider | null => {
    if (!llamaKey) return null;
    const safeModel = (LLAMA_MODELS as readonly string[]).includes(modelName)
      ? modelName
      : getConfiguredLlamaModel();
    return {
      provider: 'llama',
      kind: 'openai',
      model: safeModel,
      endpoint: LLAMA_ENDPOINT,
      apiKey: llamaKey,
      headers: {
        Authorization: `Bearer ${llamaKey}`,
        'Content-Type': 'application/json',
      },
      byo: llamaKey === cleanByo && cleanByo.length > 0,
    };
  };

  if (requestedModel && requestedModel.startsWith('groq:')) {
    const modelName = requestedModel.slice('groq:'.length);
    return makeGroq(modelName) ?? makeOpenRouter(getConfiguredOpenRouterModel());
  }

  if (requestedModel && requestedModel.startsWith('openrouter:')) {
    const modelName = requestedModel.slice('openrouter:'.length);
    return makeOpenRouter(modelName) ?? makeGroq(getConfiguredGroqModel());
  }

  if (requestedModel && requestedModel.startsWith('anthropic:')) {
    const modelName = requestedModel.slice('anthropic:'.length);
    return (
      makeAnthropic(modelName) ??
      makeGroq(getConfiguredGroqModel()) ??
      makeOpenRouter(getConfiguredOpenRouterModel())
    );
  }

  if (requestedModel && requestedModel.startsWith('llama:')) {
    const modelName = requestedModel.slice('llama:'.length);
    return (
      makeLlama(modelName) ??
      makeGroq(getConfiguredGroqModel()) ??
      makeOpenRouter(getConfiguredOpenRouterModel())
    );
  }

  // Default precedence: Groq first, OpenRouter :free fallback
  return makeGroq(getConfiguredGroqModel()) ?? makeOpenRouter(getConfiguredOpenRouterModel());
}

function getFallbackProvider(primary: ResolvedProvider): ResolvedProvider | null {
  // A bring-your-own key must fail loudly: if the user's own key is rejected,
  // silently answering from another provider would hide the problem and
  // spend someone else's quota. Only env-key providers fall back.
  if (primary.byo) return null;

  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  const envGroq = (): ResolvedProvider | null => {
    if (!groqKey || primary.provider === 'groq') return null;
    return {
      provider: 'groq',
      kind: 'openai',
      model: getConfiguredGroqModel(),
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      byo: false,
    };
  };

  const envOpenRouter = (): ResolvedProvider | null => {
    if (!openRouterKey || primary.provider === 'openrouter') return null;
    return {
      provider: 'openrouter',
      kind: 'openai',
      model: getConfiguredOpenRouterModel(),
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'Aletheia',
      },
      byo: false,
    };
  };

  return envGroq() ?? envOpenRouter();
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
        body: JSON.stringify(toAnthropicPayload(messages, target.model, maxTokens, false)),
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`${target.provider} error (${res.status}): ${errBody.slice(0, 220)}`);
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
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`${target.provider} error (${res.status}): ${errBody.slice(0, 220)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() ?? '';
  };

  try {
    return await attempt(provider);
  } catch (err) {
    const fallback = getFallbackProvider(provider);
    if (fallback) {
      return attempt(fallback);
    }
    throw err;
  }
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
    `8. Answer ONLY from the ${sources.length} verified sources provided below (numbered [1] through [${sources.length}]).`,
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
        ? toAnthropicPayload(allMessages, target.model, 4096, true)
        : {
            model: target.model,
            messages: allMessages,
            temperature: 0.2,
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
      throw new Error(`${target.provider} synthesis error (${res.status}): ${errBody.slice(0, 240)}`);
    }
    return res;
  };

  let response: Response;
  let activeProvider = provider;
  try {
    response = await runStream(provider);
  } catch (err) {
    const fallback = getFallbackProvider(provider);
    if (!fallback) throw err;
    activeProvider = fallback;
    response = await runStream(fallback);
  }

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
    '> **Extractive mode (no LLM synthesis):** No LLM key is set for this run. Aletheia runs on your own keys — add one in the "Your API key" settings to use LLM synthesis. The findings below are extracted directly from the live web pages fetched for your query, with every statement linked to its verified source.',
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
    lines.push('## Additional Verified Sources');
    lines.push('');
    for (const source of sources.slice(topSources.length)) {
      const cleanSnippet = source.snippet.replace(/\s+/g, ' ').trim();
      const ended = /[.!?]$/.test(cleanSnippet) ? cleanSnippet : `${cleanSnippet}.`;
      lines.push(`- **${source.title}** — ${ended} [${source.index}]`);
    }
  }

  return lines.join('\n');
}

export function buildDeterministicFollowups(
  query: string,
  sources: VerifiedSource[]
): string[] {
  const cleanQuery = query.trim().replace(/[?]+$/, '');
  const lower = cleanQuery.toLowerCase();

  if (lower.includes('compare') || lower.includes(' vs ')) {
    return [
      `What are the main performance trade-offs in ${cleanQuery}?`,
      `When should teams choose one option over the other for production workloads?`,
      `How do memory usage and concurrency limits compare across these systems?`,
      `What migration or integration patterns work best between them?`,
      `Are there recent 2026 benchmarks evaluating both options?`,
    ];
  }

  const topDomain = sources[0]?.domain;
  const secondTitle = sources[1]?.title?.split(/[-|:—]/)[0]?.trim();

  const followups = [
    `What primary evidence or methodology backs the answer to "${cleanQuery}"?`,
    `What are the key edge cases or exceptions related to ${cleanQuery}?`,
    `How has understanding or data on ${cleanQuery} changed recently?`,
    secondTitle && secondTitle.length > 8 && secondTitle.length < 70
      ? `How does ${secondTitle} relate to ${cleanQuery}?`
      : `What practical implications follow from ${cleanQuery}?`,
    topDomain
      ? `Are there additional independent sources beyond ${topDomain} confirming these details?`
      : `What related topics should be examined next?`,
  ];

  return followups.slice(0, 5);
}

export async function generateFollowups(
  query: string,
  answer: string,
  sources: VerifiedSource[],
  provider: ResolvedProvider | null
): Promise<string[]> {
  if (!provider || sources.length === 0) {
    return buildDeterministicFollowups(query, sources);
  }

  try {
    const raw = await chatCompleteJson(
      provider,
      [
        {
          role: 'system',
          content:
            'Generate 5 concise, high-value follow-up research questions based on the user question and synthesized answer. Output valid JSON only: {"followups": ["...", "...", "...", "...", "..."]}. No emojis.',
        },
        {
          role: 'user',
          content: `Original question: ${query}\n\nAnswer summary:\n${answer.slice(0, 1400)}`,
        },
      ],
      280
    );

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { followups?: unknown };
      if (Array.isArray(parsed.followups)) {
        const items = parsed.followups
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 6)
          .map((item) => item.trim())
          .slice(0, 5);
        if (items.length >= 4) return items;
      }
    }
  } catch {
    // Fall back to deterministic follow-ups
  }

  return buildDeterministicFollowups(query, sources);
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
    throw new Error(
      'The model key was rejected while splitting claims. Check the key in Keys settings, or switch to Extractive mode to check without a model.'
    );
  }
  return splitPasteClaimsExtractive(text);
}
