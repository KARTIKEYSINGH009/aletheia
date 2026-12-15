import { NextRequest } from 'next/server';
import { parseAuditAnswer } from '@/lib/audit';
import { checkClaim, claimSourceScore } from '@/lib/check';
import {
  buildExtractiveAnswer,
  generateFollowups,
  judgeEntailment,
  MAX_PASTE_CLAIMS,
  resolveProvider,
  rewriteSearchQueries,
  splitPasteClaims,
  streamSynthesizedAnswer,
} from '@/lib/llm';
import { searchAndVerifySources, searchAndVerifySourcesWithStatus } from '@/lib/search';
import { checkServerKeyUse, clientIp } from '@/lib/rateLimit';
import type {
  AskRequestBody,
  Depth,
  HistoryMessage,
  PasteClaim,
  SearchFilters,
  SearchStatus,
  SourceItem,
  VerifiedSource,
} from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Deep mode: at most this many extra targeted searches in pass two. */
const MAX_DEEP_EXTRA_SEARCHES = 4;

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

function publicSources(sources: VerifiedSource[]): SourceItem[] {
  return sources.map((s) => ({
    index: s.index,
    url: s.url,
    domain: s.domain,
    title: s.title,
    snippet: s.snippet,
    excerpt: s.excerpt.slice(0, 1400),
    kind: s.kind,
    provider: s.provider,
  }));
}

/** Merge new sources in, dedupe by URL, keep existing indices stable. */
function mergeSources(
  existing: VerifiedSource[],
  incoming: VerifiedSource[]
): VerifiedSource[] {
  const seen = new Set(existing.map((s) => s.url));
  const merged = [...existing];
  for (const source of incoming) {
    if (seen.has(source.url)) continue;
    seen.add(source.url);
    merged.push({ ...source, index: merged.length + 1 });
  }
  return merged;
}

export async function POST(request: NextRequest) {
  let body: AskRequestBody;
  try {
    body = (await request.json()) as AskRequestBody;
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const kind = body.kind === 'paste' ? 'paste' : 'ask';
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  const maxLength = kind === 'paste' ? 8000 : 2000;
  if (!query) {
    return Response.json(
      { error: kind === 'paste' ? 'Paste some text to check.' : 'A non-empty query is required.' },
      { status: 400 }
    );
  }
  if (query.length > maxLength) {
    return Response.json(
      { error: `Input exceeds maximum length of ${maxLength} characters.` },
      { status: 400 }
    );
  }

  const depth: Depth =
    body.depth === 'quick' || body.depth === 'deep' ? body.depth : 'checked';
  const filters: SearchFilters = {
    officialOnly: Boolean(body.filters?.officialOnly),
    pastYear: Boolean(body.filters?.pastYear),
  };
  const history = sanitizeHistory(body.history);
  const requestedModel = typeof body.model === 'string' ? body.model.trim() : undefined;
  const wantsExtractive =
    body.mode === 'extractive' || requestedModel === 'extractive:live';

  // Bring-your-own keys from the browser. Never logged, never stored.
  const byoKey =
    typeof body.byoKey === 'string' ? body.byoKey.trim().slice(0, 512) : '';
  const byoTavilyKey =
    typeof body.byoTavilyKey === 'string'
      ? body.byoTavilyKey.trim().slice(0, 512)
      : '';

  const provider = wantsExtractive ? null : resolveProvider(requestedModel, byoKey);

  // Owner's server key (Groq by default) powers visitors with no own key.
  // Visitor BYO key always overrides inside resolveProvider and skips these
  // shared-key protections. Server key itself is env-only, never sent out.
  if (provider && !provider.byo) {
    const check = checkServerKeyUse({
      ip: clientIp(request),
      kind,
      depth,
      queryLength: query.length,
    });
    if (!check.ok) {
      return Response.json(
        { error: check.error, code: check.code, canUseOwnKey: true },
        { status: check.status }
      );
    }
  }

  // Paste and Check works without a model key (extractive claim split), so
  // the missing-key failure only applies to Ask mode.
  if (kind === 'ask' && !wantsExtractive && !provider) {
    return Response.json(
      {
        error:
          'No LLM API key is available right now. Add your own key in Keys (Groq, OpenRouter, Anthropic, or Llama API), or run clearly labelled extractive mode using live web sources.',
        code: 'MISSING_API_KEY',
        canUseExtractive: true,
      },
      { status: 503 }
    );
  }

  const encoder = new TextEncoder();
  const searchOptions = { depth, filters };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(formatSseEvent(event, data)));
      };

      try {
        if (kind === 'paste') {
          await runPasteCheck();
        } else {
          await runAsk();
        }
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'An unexpected error occurred while processing the request.';
        send('error', { message });
      } finally {
        controller.close();
      }

      async function runAsk() {
        const rewrittenQueries = await rewriteSearchQueries(query, history, provider);
        const queries = rewrittenQueries.length > 0 ? rewrittenQueries : [query];
        send('query_rewrite', { queries });

        const searchResult = await searchAndVerifySourcesWithStatus(
          queries,
          byoTavilyKey,
          searchOptions
        );
        let verifiedSources = searchResult.sources;
        send('search_status', { searchStatus: searchResult.status });
        send('status', { message: searchResult.status.note });
        send('sources', { sources: publicSources(verifiedSources) });

        let fullAnswer = '';
        const unsourcedWarning = verifiedSources.length === 0;

        if (provider && depth === 'deep' && verifiedSources.length > 0) {
          // Deep: draft first, audit the draft in code, then run a second
          // targeted search for weak or missing steps before final render.
          send('status', { message: 'Deep depth: drafting, then re-checking weak steps with a second search.' });
          let draft = '';
          for await (const token of streamSynthesizedAnswer(
            query,
            history,
            verifiedSources,
            provider,
            depth
          )) {
            draft += token;
          }
          const audit = parseAuditAnswer(draft, publicSources(verifiedSources));
          const weakSteps = audit.steps
            .filter((step) => step.check.status !== 'verified')
            .slice(0, MAX_DEEP_EXTRA_SEARCHES);
          if (weakSteps.length > 0) {
            send('status', {
              message: `Deep second pass: searching again for ${weakSteps.length} weak or missing ${weakSteps.length === 1 ? 'step' : 'steps'}.`,
            });
            const extraLists = await Promise.all(
              weakSteps.map((step) =>
                searchAndVerifySources([step.text.slice(0, 180)], byoTavilyKey, {
                  depth: 'checked',
                  filters,
                  maxSources: 3,
                  maxQueries: 1,
                })
              )
            );
            const before = verifiedSources.length;
            for (const list of extraLists) {
              verifiedSources = mergeSources(verifiedSources, list);
            }
            if (verifiedSources.length > before) {
              send('sources', { sources: publicSources(verifiedSources) });
              send('status', {
                message: `Deep second pass added ${verifiedSources.length - before} new ${verifiedSources.length - before === 1 ? 'source' : 'sources'}. Rewriting the answer against all fetched passages.`,
              });
              for await (const token of streamSynthesizedAnswer(
                query,
                history,
                verifiedSources,
                provider,
                depth
              )) {
                fullAnswer += token;
                send('delta', { text: token });
              }
            } else {
              send('status', {
                message: 'Deep second pass found no new sources. Showing the first checked draft.',
              });
              fullAnswer = draft;
              send('delta', { text: draft });
            }
          } else {
            fullAnswer = draft;
            send('delta', { text: draft });
          }
        } else if (provider) {
          for await (const token of streamSynthesizedAnswer(
            query,
            history,
            verifiedSources,
            provider,
            depth
          )) {
            fullAnswer += token;
            send('delta', { text: token });
          }
        } else {
          const extractiveMarkdown = buildExtractiveAnswer(query, verifiedSources);
          fullAnswer = extractiveMarkdown;
          const chunkSize = 48;
          for (let i = 0; i < extractiveMarkdown.length; i += chunkSize) {
            send('delta', { text: extractiveMarkdown.slice(i, i + chunkSize) });
          }
        }

        if (provider && fullAnswer && verifiedSources.length > 0) {
          const auditNow = parseAuditAnswer(fullAnswer, publicSources(verifiedSources));
          const borderline = [
            ...(auditNow.direct && auditNow.directCheck ? [{ claim: auditNow.direct, citations: auditNow.directCitations, check: auditNow.directCheck }] : []),
            ...auditNow.steps.map((step) => ({ claim: step.text, citations: step.citations, check: step.check })),
          ].filter((item) => item.citations.length > 0 && (item.check.status === 'weak' || (item.check.status === 'verified' && item.check.overlap < 0.8)));
          if (borderline.length > 0) {
            send('status', { message: 'Meaning check on borderline claims. Code checks already ran first.' });
            const overrides = await judgeEntailment(provider, borderline.map((item) => ({
              claim: item.claim,
              check: item.check,
              passage: item.citations.map((n) => verifiedSources.find((src) => src.index === n)).filter(Boolean).map((src) => `${src!.title}. ${src!.excerpt}`).join(' '),
            })));
            if (Object.keys(overrides).length > 0) send('checks', { checkOverrides: overrides });
          }
        }

        const followups = await generateFollowups(
          query,
          fullAnswer,
          verifiedSources,
          provider
        );
        send('followups', { followups });
        send('done', {
          final: true,
          mode: provider ? 'llm' : 'extractive',
          model: provider ? `${provider.provider}:${provider.model}` : 'extractive:live',
          unsourcedWarning,
        });
      }

      async function runPasteCheck() {
        send('query_rewrite', { queries: [] });
        send('status', {
          message: provider
            ? 'Splitting the pasted text into claims. The model only splits; code checks.'
            : 'Splitting the pasted text into claims without a model.',
        });

        const allClaims = await splitPasteClaims(query, provider);
        const claimsCapped = allClaims.length > MAX_PASTE_CLAIMS;
        const claims: PasteClaim[] = allClaims.slice(0, MAX_PASTE_CLAIMS);
        const checkable = claims.filter((c) => c.checkable);

        send('status', {
          message: `Checking ${checkable.length} factual ${checkable.length === 1 ? 'claim' : 'claims'} against live sources${claimsCapped ? ` (first ${MAX_PASTE_CLAIMS} claims only)` : ''}.`,
        });

        // Search per claim, three claims at a time, sources merged globally.
        let verifiedSources: VerifiedSource[] = [];
        const perClaimSources = new Map<PasteClaim, VerifiedSource[]>();
        const sourcesPerClaim = depth === 'quick' ? 2 : 3;

        const pasteSearch: { status: SearchStatus | null } = { status: null };
        const searchClaim = async (claim: PasteClaim) => {
          const result = await searchAndVerifySourcesWithStatus(
            [claim.text.slice(0, 180)],
            byoTavilyKey,
            { depth, filters, maxSources: sourcesPerClaim, maxQueries: 1 }
          );
          if (!pasteSearch.status) pasteSearch.status = result.status;
          return result.sources;
        };

        for (let i = 0; i < checkable.length; i += 3) {
          const batch = checkable.slice(i, i + 3);
          const lists = await Promise.all(batch.map(searchClaim));
          batch.forEach((claim, idx) => {
            const before = verifiedSources.length;
            verifiedSources = mergeSources(verifiedSources, lists[idx]);
            perClaimSources.set(claim, verifiedSources.slice(before));
            // Also consider sources already fetched for earlier claims.
            const already = verifiedSources.slice(0, before);
            perClaimSources.set(claim, [
              ...(perClaimSources.get(claim) ?? []),
              ...already,
            ]);
          });
        }

        const assignCitations = () => {
          for (const claim of checkable) {
            const candidates = perClaimSources.get(claim) ?? verifiedSources;
            const ranked = [...candidates]
              .map((source) => ({ source, score: claimSourceScore(claim.text, source) }))
              .sort((a, b) => b.score - a.score)
              .filter((entry) => entry.score > 0.15)
              .slice(0, 2);
            claim.citations = ranked.map((entry) => entry.source.index);
          }
        };
        assignCitations();

        // Deep: second targeted search for claims that did not verify.
        if (depth === 'deep') {
          const weakClaims = checkable
            .filter((claim) => {
              const cited = claim.citations
                .map((n) => verifiedSources.find((s) => s.index === n))
                .filter((s): s is VerifiedSource => Boolean(s));
              return checkClaim(claim.text, publicSources(cited)).status !== 'verified';
            })
            .slice(0, MAX_DEEP_EXTRA_SEARCHES);
          if (weakClaims.length > 0) {
            send('status', {
              message: `Deep second pass: searching again for ${weakClaims.length} unverified ${weakClaims.length === 1 ? 'claim' : 'claims'}.`,
            });
            for (const claim of weakClaims) {
              const found = await searchAndVerifySources(
                [`${claim.text.slice(0, 140)} official source`],
                byoTavilyKey,
                { depth: 'checked', filters, maxSources: 3, maxQueries: 1 }
              );
              const before = verifiedSources.length;
              verifiedSources = mergeSources(verifiedSources, found);
              perClaimSources.set(claim, [
                ...(perClaimSources.get(claim) ?? []),
                ...verifiedSources.slice(before),
              ]);
            }
            assignCitations();
          }
        }

        if (provider) {
          const borderline = checkable.map((claim) => {
            const cited = claim.citations.map((n) => verifiedSources.find((src) => src.index === n)).filter((src): src is VerifiedSource => Boolean(src));
            return { claim, cited, check: checkClaim(claim.text, publicSources(cited)) };
          }).filter((item) => item.cited.length > 0 && (item.check.status === 'weak' || (item.check.status === 'verified' && item.check.overlap < 0.8)));
          if (borderline.length > 0) {
            const overrides = await judgeEntailment(provider, borderline.map((item) => ({
              claim: item.claim.text, check: item.check,
              passage: item.cited.map((src) => `${src.title}. ${src.excerpt}`).join(' '),
            })));
            for (const claim of checkable) if (overrides[claim.text]) claim.checkOverride = overrides[claim.text];
          }
        }
        if (pasteSearch.status) {
          send('search_status', { searchStatus: { ...pasteSearch.status, verified: verifiedSources.length } });
          send('status', { message: pasteSearch.status.note });
        }
        send('sources', { sources: publicSources(verifiedSources) });
        send('claims', { claims, claimsCapped });

        let verified = 0;
        let failed = 0;
        let weak = 0;
        let notFound = 0;
        for (const claim of checkable) {
          const cited = claim.citations
            .map((n) => verifiedSources.find((s) => s.index === n))
            .filter((s): s is VerifiedSource => Boolean(s));
          const status = (claim.checkOverride ?? checkClaim(claim.text, publicSources(cited))).status;
          if (status === 'verified') verified += 1;
          else if (status === 'contradicted') failed += 1;
          else if (status === 'weak' || status === 'scope-breach') weak += 1;
          else notFound += 1;
        }
        const notCheckable = claims.length - checkable.length;
        const summary = [
          '## Direct Answer',
          `Checked ${checkable.length} factual ${checkable.length === 1 ? 'claim' : 'claims'} against live sources: ${verified} verified, ${weak} weak, ${failed} failed, ${notFound} not found${notCheckable > 0 ? `, ${notCheckable} not checkable` : ''}.`,
          '',
          '## Checked Steps',
          ...claims.map(
            (claim, idx) =>
              `${String(idx + 1).padStart(2, '0')}. ${claim.text}${claim.citations.map((n) => ` [${n}]`).join('')}`
          ),
        ].join('\n');
        send('delta', { text: summary });
        send('followups', { followups: [] });
        send('done', {
          final: true,
          mode: provider ? 'llm' : 'extractive',
          model: provider ? `${provider.provider}:${provider.model}` : 'extractive:live',
          unsourcedWarning: verifiedSources.length === 0,
        });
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
