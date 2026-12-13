import { NextRequest } from 'next/server';
import {
  buildExtractiveAnswer,
  generateFollowups,
  resolveProvider,
  rewriteSearchQueries,
  streamSynthesizedAnswer,
} from '@/lib/llm';
import { searchAndVerifySources } from '@/lib/search';
import type { AskRequestBody, HistoryMessage, SourceItem } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function sanitizeHistory(raw: unknown): HistoryMessage[] {
  if (!Array.isArray(raw)) return [];
  const clean: HistoryMessage[] = [];
  for (const item of raw.slice(-10)) {
    if (
      item &&
      typeof item === 'object' &&
      'role' in item &&
      'content' in item &&
      (item.role === 'user' || item.role === 'assistant') &&
      typeof item.content === 'string' &&
      item.content.trim().length > 0
    ) {
      clean.push({
        role: item.role,
        content: item.content.trim().slice(0, 2000),
      });
    }
  }
  return clean;
}

export async function POST(request: NextRequest) {
  let body: AskRequestBody;
  try {
    body = (await request.json()) as AskRequestBody;
  } catch {
    return Response.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (!query) {
    return Response.json(
      { error: 'A non-empty query is required.' },
      { status: 400 }
    );
  }
  if (query.length > 2000) {
    return Response.json(
      { error: 'Query exceeds maximum length of 2000 characters.' },
      { status: 400 }
    );
  }

  const history = sanitizeHistory(body.history);
  const requestedModel = typeof body.model === 'string' ? body.model.trim() : undefined;
  const wantsExtractive =
    body.mode === 'extractive' || requestedModel === 'extractive:live';

  // Bring-your-own key from the browser. Never logged, never stored.
  // Takes precedence over the matching server env key for this request only.
  const byoKey =
    typeof body.byoKey === 'string' ? body.byoKey.trim().slice(0, 512) : '';

  // Bring-your-own Tavily search key. Same handling: request only, never stored.
  const byoTavilyKey =
    typeof body.byoTavilyKey === 'string'
      ? body.byoTavilyKey.trim().slice(0, 512)
      : '';

  const provider = wantsExtractive ? null : resolveProvider(requestedModel, byoKey);

  // Fail closed when LLM mode is requested and no key is available anywhere
  if (!wantsExtractive && !provider) {
    return Response.json(
      {
        error:
          'No LLM API key is available. Aletheia runs on your own keys — add one in the "Your API key" settings (Groq, OpenRouter, Anthropic, or Llama API) — or run clearly labelled extractive mode using live web sources.',
        code: 'MISSING_API_KEY',
        canUseExtractive: true,
      },
      { status: 503 }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(formatSseEvent(event, data)));
      };

      try {
        // 1. event: query_rewrite
        const rewrittenQueries = await rewriteSearchQueries(query, history, provider);
        const queries = rewrittenQueries.length > 0 ? rewrittenQueries : [query];
        send('query_rewrite', { queries });

        // 2. event: sources (Tavily with your key, then Serper/Brave env keys,
        //    then DuckDuckGo Lite -> HTML search + page verification)
        const verifiedSources = await searchAndVerifySources(queries, byoTavilyKey);
        const publicSources: SourceItem[] = verifiedSources.map((s) => ({
          index: s.index,
          url: s.url,
          domain: s.domain,
          title: s.title,
          snippet: s.snippet,
          // Fetched passage for the inline evidence drawer, capped.
          excerpt: s.excerpt.slice(0, 1400),
        }));
        send('sources', { sources: publicSources });

        // 3. event: delta (streamed Markdown tokens, emitted strictly after sources)
        let fullAnswer = '';
        const unsourcedWarning = verifiedSources.length === 0;

        if (provider) {
          for await (const token of streamSynthesizedAnswer(
            query,
            history,
            verifiedSources,
            provider
          )) {
            fullAnswer += token;
            send('delta', { text: token });
          }
        } else {
          // Honest, explicitly labelled extractive fallback (no LLM synthesis)
          const extractiveMarkdown = buildExtractiveAnswer(query, verifiedSources);
          fullAnswer = extractiveMarkdown;
          const chunkSize = 48;
          for (let i = 0; i < extractiveMarkdown.length; i += chunkSize) {
            const slice = extractiveMarkdown.slice(i, i + chunkSize);
            send('delta', { text: slice });
          }
        }

        // 4. event: followups
        const followups = await generateFollowups(
          query,
          fullAnswer,
          verifiedSources,
          provider
        );
        send('followups', { followups });

        // 5. event: done
        send('done', {
          final: true,
          mode: provider ? 'llm' : 'extractive',
          model: provider ? `${provider.provider}:${provider.model}` : 'extractive:live',
          unsourcedWarning,
        });
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'An unexpected error occurred while processing the request.';
        send('error', { message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
