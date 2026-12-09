import type {
  HistoryMessage,
  ModelOption,
  ModelsConfigResponse,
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

const FORBIDDEN_MODELS = new Set([
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'qwen/qwen3-8b-27b',
]);

interface ResolvedProvider {
  provider: 'groq' | 'openrouter';
  model: string;
  endpoint: string;
  apiKey: string;
  headers: Record<string, string>;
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

export function getModelsConfig(): ModelsConfigResponse {
  const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasOpenRouterKey = Boolean(process.env.OPENROUTER_API_KEY?.trim());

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
      : `groq:${groqDefault}`;

  return {
    hasGroqKey,
    hasOpenRouterKey,
    defaultModel,
    models,
  };
}

export function resolveProvider(requestedModel?: string): ResolvedProvider | null {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  const makeGroq = (modelName: string): ResolvedProvider | null => {
    if (!groqKey) return null;
    const safeModel = FORBIDDEN_MODELS.has(modelName) ? GROQ_DEFAULT_MODEL : modelName;
    return {
      provider: 'groq',
      model: safeModel,
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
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
      model: safeModel,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'Aletheia',
      },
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

  // Default precedence: Groq first, OpenRouter :free fallback
  return makeGroq(getConfiguredGroqModel()) ?? makeOpenRouter(getConfiguredOpenRouterModel());
}

function getFallbackProvider(primary: ResolvedProvider): ResolvedProvider | null {
  if (primary.provider === 'groq') {
    const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!openRouterKey) return null;
    return {
      provider: 'openrouter',
      model: getConfiguredOpenRouterModel(),
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'Aletheia',
      },
    };
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey) return null;
  return {
    provider: 'groq',
    model: getConfiguredGroqModel(),
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    apiKey: groqKey,
    headers: {
      Authorization: `Bearer ${groqKey}`,
      'Content-Type': 'application/json',
    },
  };
}

async function chatCompleteJson(
  provider: ResolvedProvider,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens = 400
): Promise<string> {
  const attempt = async (target: ResolvedProvider): Promise<string> => {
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
  provider: ResolvedProvider
): AsyncGenerator<string> {
  if (sources.length === 0) {
    yield (
      '**Unsourced notice:** Live web search returned zero accessible sources for this query. ' +
      'Per Aletheia’s strict grounding rule, no citations or unverified claims have been generated. ' +
      'Try rephrasing the question with more specific terms or retrying in a moment.'
    );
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
    '12. Structure the answer cleanly with Markdown headings (##), concise bullet lists, fenced code blocks when helpful, and Markdown comparison tables (with inline [n] citations inside table cells) for comparison questions.',
    '13. Do not add a trailing "References" or "Sources" bibliography section because sources are displayed in the UI sidebar.',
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
    'Write a thorough, well-structured Markdown answer strictly grounded in the sources above with inline [n] citations.',
    'Remember the conversation history: use it to understand what the user already knows, correct any wrong claim they made earlier, and do not repeat basics they already covered. If the user is wrong about something in the history, correct it now.',
  ].join('\n');

  const runStream = async (target: ResolvedProvider): Promise<Response> => {
    const res = await fetch(target.endpoint, {
      method: 'POST',
      headers: target.headers,
      body: JSON.stringify({
        model: target.model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...recentHistory,
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.2,
        stream: true,
      }),
      signal: AbortSignal.timeout(45_000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`${target.provider} synthesis error (${res.status}): ${errBody.slice(0, 240)}`);
    }
    return res;
  };

  let response: Response;
  try {
    response = await runStream(provider);
  } catch (err) {
    const fallback = getFallbackProvider(provider);
    if (!fallback) throw err;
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
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const token = parsed.choices?.[0]?.delta?.content;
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
    '> **Extractive mode (no LLM synthesis):** No `GROQ_API_KEY` or `OPENROUTER_API_KEY` is active for this run. The findings below are extracted directly from the live web pages fetched for your query, with every statement linked to its verified source.',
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
