import { NextRequest } from 'next/server';
import { parseAuditAnswer } from '@/lib/audit';
import { checkClaim, claimSourceScore } from '@/lib/check';
import {
  buildExtractiveAnswer,
  classifyIntentWithModel,
  generateChatReply,
  judgeEntailment,
  judgePrecisionEntailment,
  MAX_PASTE_CLAIMS,
  resolveProvider,
  rewriteSearchQueries,
  splitPasteClaims,
  streamSynthesizedAnswer,
} from '@/lib/llm';
import { searchAndVerifySources, searchAndVerifySourcesWithStatus } from '@/lib/search';
import { checkServerKeyUse, clientIp } from '@/lib/rateLimit';
import { cannedChatReply, classifyIntent } from '@/lib/intent';
import { buildDisconfirmQueries, buildVerificationReport, type PrecisionClaimInput } from '@/lib/precision';
import { lookupProvenanceForSources } from '@/lib/precisionProvenance';
import type {
  AskRequestBody,
  Depth,
  HistoryMessage,
  PasteClaim,
  PipelineDetail,
  PipelineStage,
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
    return Response.json({ error: 'Invalid JSON request body.', status: 'error', sourcesUsed: 0, followups: [] }, { status: 400 });
  }

  const kind = body.kind === 'paste' ? 'paste' : 'ask';
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  const maxLength = kind === 'paste' ? 8000 : 2000;
  if (!query) {
    return Response.json(
      { error: kind === 'paste' ? 'Paste some text to check.' : 'A non-empty query is required.', status: 'error', sourcesUsed: 0, followups: [] },
      { status: 400 }
    );
  }
  if (query.length > maxLength) {
    return Response.json(
      { error: `Input exceeds maximum length of ${maxLength} characters.`, status: 'error', sourcesUsed: 0, followups: [] },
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

  const byoCloudflareAccountId = typeof body.byoCloudflareAccountId === 'string' ? body.byoCloudflareAccountId.trim().slice(0, 128) : '';
  let intentResult = classifyIntent(query, kind);
  let provider = wantsExtractive ? null : resolveProvider(requestedModel, byoKey, { cloudflareAccountId: byoCloudflareAccountId });

  // Server free provider stack powers visitors with no own key.
  // Visitor BYO key always overrides inside resolveProvider and skips these
  // shared-key protections. Server key itself is env-only, never sent out.
  if (provider && !provider.byo) {
    const check = checkServerKeyUse({
      ip: clientIp(request),
      kind,
      depth: intentResult.intent === 'research' ? depth : 'checked',
      queryLength: query.length,
    });
    if (!check.ok) {
      return Response.json(
        { error: check.error, code: check.code, canUseOwnKey: true, status: 'error', sourcesUsed: 0, followups: [] },
        { status: check.status }
      );
    }
  }

  // Deterministic rules first. Only a genuinely ambiguous ask pays
  // for one cheap model classification on the free stack / own key.
  // Clear chat (including "what can u do") and clear research never do.
  if (kind === 'ask' && intentResult.needsModel && provider) {
    intentResult = await classifyIntentWithModel(query, history, provider, intentResult);
    // A model upgrade to research must not bypass the Deep own-key
    // gate. The deep branch returns before counters move, so this
    // second check never double-counts shared usage.
    if (intentResult.intent === 'research' && depth === 'deep' && !provider.byo) {
      const deepCheck = checkServerKeyUse({ ip: clientIp(request), kind, depth, queryLength: query.length });
      if (!deepCheck.ok) {
        return Response.json(
          { error: deepCheck.error, code: deepCheck.code, canUseOwnKey: true, status: 'error', sourcesUsed: 0, followups: [] },
          { status: deepCheck.status }
        );
      }
    }
  }
  const intent = intentResult.intent;

  // No provider key is not an error: Ask and Paste both finish in clearly labelled extractive mode.

  const encoder = new TextEncoder();
  const searchOptions = { depth, filters };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(formatSseEvent(event, data)));
      };

      // Real pipeline counts for the UI guard and live fetching steps.
      // sourcesUsed only ever counts sources actually fetched+verified.
      let sourcesUsed = 0;
      let queryCount = 0;
      let candidateCount = 0;
      const sendPipeline = (
        stage: PipelineStage,
        message: string,
        extra: { candidates?: number; claimCount?: number; providersTried?: string[]; detail?: PipelineDetail } = {}
      ) => {
        if (typeof extra.candidates === 'number') candidateCount = extra.candidates;
        send('pipeline', {
          stage,
          ...(extra.detail ? { detail: extra.detail } : {}),
          message,
          queryCount,
          candidates: candidateCount,
          sourcesUsed,
          verified: sourcesUsed,
          ...(extra.claimCount !== undefined ? { claimCount: extra.claimCount } : {}),
          ...(extra.providersTried ? { providersTried: extra.providersTried } : {}),
        });
      };

      try {
        if (kind === 'paste') {
          await runPasteCheck();
        } else if (intent !== 'research') {
          await runChat();
        } else {
          await runAsk();
        }
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'An unexpected error occurred while processing the request.';
        sendPipeline('error', message);
        // Guard contract: on error followups are always empty, whatever
        // was fetched before the failure.
        send('error', { message, error: message, status: 'error', sourcesUsed, followups: [] });
      } finally {
        controller.close();
      }

      async function runChat() {
        // Chat and ambiguous intent: no search, no proof, no sources,
        // no research follow-ups. One conversational reply only.
        send('intent', { intent, reason: intentResult.reason, sourcesUsed: 0, followups: [] });
        sendPipeline('writing', intent === 'ambiguous' ? 'One quick question first.' : 'Just talking. No search needed.');
        const chatIntent = intent === 'ambiguous' ? 'ambiguous' : 'chat';
        const canned = cannedChatReply(query, chatIntent);
        const reply = await generateChatReply(query, history, provider, chatIntent, canned);
        for (let i = 0; i < reply.length; i += 48) send('delta', { text: reply.slice(i, i + 48) });
        sendPipeline('done', 'Done. No sources needed for that one.');
        send('done', {
          final: true,
          status: 'completed',
          error: null,
          mode: 'chat',
          intent,
          model: provider ? `${provider.provider}:${provider.model}` : 'chat:canned',
          unsourcedWarning: false,
          sourcesUsed: 0,
        });
      }

      async function runAsk() {
        send('intent', { intent, reason: intentResult.reason, sourcesUsed: 0, followups: [] });
        sendPipeline('rewriting', 'Breaking the question into searchable claims.', { detail: 'rewriting-query' });
        const rewrittenQueries = await rewriteSearchQueries(query, history, provider);
        const queries = rewrittenQueries.length > 0 ? rewrittenQueries : [query];
        queryCount = queries.length;
        send('query_rewrite', { queries, queryCount, sourcesUsed: 0, stage: 'searching' });
        // The search function's onProgress emits the 'searching' pipeline
        // event with real provider counts; no duplicate emit here.

        const searchResult = await searchAndVerifySourcesWithStatus(
          queries,
          byoTavilyKey,
          {
            ...searchOptions,
            onProgress: (p) => {
              sourcesUsed = p.sourcesUsed;
              sendPipeline(p.stage, p.message, {
                candidates: p.candidates,
                providersTried: p.providersTried,
                detail: p.stage === 'reading' ? 'fetching-pages' : 'searching-live',
              });
            },
          }
        );
        let verifiedSources = searchResult.sources;
        sourcesUsed = verifiedSources.length;
        candidateCount = searchResult.status.candidates;
        send('search_status', {
          searchStatus: searchResult.status,
          sourcesUsed,
          candidates: candidateCount,
          verified: sourcesUsed,
        });
        send('status', { message: searchResult.status.note, sourcesUsed });
        send('sources', { sources: publicSources(verifiedSources), sourcesUsed });
        sendPipeline(
          'cross-checking',
          sourcesUsed > 0
            ? `Tracing claims to passages in ${sourcesUsed} fetched ${sourcesUsed === 1 ? 'source' : 'sources'}.`
            : 'No fetched sources to trace claims against.',
          { detail: 'tracing-claims' }
        );

        let fullAnswer = '';
        const unsourcedWarning = verifiedSources.length === 0;
        sendPipeline(
          'writing',
          provider
            ? `Writing the checked answer from ${sourcesUsed} fetched ${sourcesUsed === 1 ? 'source' : 'sources'}.`
            : sourcesUsed > 0
              ? `Extracting findings directly from ${sourcesUsed} fetched ${sourcesUsed === 1 ? 'source' : 'sources'} (no LLM).`
              : 'No sources fetched, so the extractive answer can only say so.',
          { detail: 'building-proof' }
        );

        try {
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
              sourcesUsed,
            });
            sendPipeline('searching', `Deep second pass: searching again for ${weakSteps.length} weak or missing ${weakSteps.length === 1 ? 'step' : 'steps'}.`, { claimCount: weakSteps.length, detail: 'searching-live' });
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
            sourcesUsed = verifiedSources.length;
            if (verifiedSources.length > before) {
              send('sources', { sources: publicSources(verifiedSources), sourcesUsed });
              sendPipeline('cross-checking', `Tracing claims against all ${sourcesUsed} fetched sources after the deep second pass.`, { detail: 'tracing-claims' });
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
        } catch (err) {
          if (!provider || provider.byo || fullAnswer.trim()) throw err;
          send('status', { message: 'Every free provider failed or hit its limit. Falling back to extractive mode from fetched sources.', sourcesUsed });
          provider = null;
          const extractiveMarkdown = buildExtractiveAnswer(query, verifiedSources);
          fullAnswer = extractiveMarkdown;
          for (let i = 0; i < extractiveMarkdown.length; i += 48) send('delta', { text: extractiveMarkdown.slice(i, i + 48) });
        }

        if (provider && fullAnswer && verifiedSources.length > 0) {
          sendPipeline('cross-checking', 'Checking numbers, dates and quoted values in the draft against fetched passages.', { detail: 'checking-numbers' });
          const auditNow = parseAuditAnswer(fullAnswer, publicSources(verifiedSources));
          const borderline = [
            ...(auditNow.direct && auditNow.directCheck ? [{ claim: auditNow.direct, citations: auditNow.directCitations, check: auditNow.directCheck }] : []),
            ...auditNow.steps.map((step) => ({ claim: step.text, citations: step.citations, check: step.check })),
          ].filter((item) => item.citations.length > 0 && (item.check.status === 'weak' || (item.check.status === 'verified' && item.check.overlap < 0.8)));
          if (borderline.length > 0) {
            send('status', { message: 'Meaning check on borderline claims. Code checks already ran first.', sourcesUsed });
            sendPipeline('cross-checking', `Comparing ${borderline.length} borderline ${borderline.length === 1 ? 'claim' : 'claims'} with fetched passages.`, { claimCount: borderline.length, detail: 'comparing-sources' });
            const overrides = await judgeEntailment(provider, borderline.map((item) => ({
              claim: item.claim,
              check: item.check,
              passage: item.citations.map((n) => verifiedSources.find((src) => src.index === n)).filter(Boolean).map((src) => `${src!.title}. ${src!.excerpt}`).join(' '),
            })));
            if (Object.keys(overrides).length > 0) send('checks', { checkOverrides: overrides, sourcesUsed });
          }
        }

        sourcesUsed = verifiedSources.length;
        sendPipeline('done', `Finished with ${sourcesUsed} fetched ${sourcesUsed === 1 ? 'source' : 'sources'}.`);
        send('done', {
          final: true,
          status: 'completed',
          error: null,
          mode: provider ? 'llm' : 'extractive',
          intent,
          model: provider ? `${provider.provider}:${provider.model}` : 'extractive:live',
          unsourcedWarning: sourcesUsed === 0,
          sourcesUsed,
          searchStatus: {
            ...searchResult.status,
            candidates: candidateCount,
            verified: sourcesUsed,
            sourcesUsed,
          },
        });
      }

      async function runPasteCheck() {
        sendPipeline('rewriting', 'Reading the pasted text and splitting it into checkable claims.', { detail: 'splitting-claims' });
        send('query_rewrite', { queries: [], queryCount: 0, sourcesUsed: 0, stage: 'searching' });
        send('status', {
          message: provider
            ? 'Splitting the pasted text into claims. The model only splits; code checks.'
            : 'Splitting the pasted text into claims without a model.',
        });

        const allClaims = await splitPasteClaims(query, provider);
        const claimsCapped = allClaims.length > MAX_PASTE_CLAIMS;
        const claims: PasteClaim[] = allClaims.slice(0, MAX_PASTE_CLAIMS);
        const checkable = claims.filter((c) => c.checkable);

        queryCount = checkable.length;
        send('status', {
          message: `Checking ${checkable.length} factual ${checkable.length === 1 ? 'claim' : 'claims'} against live sources${claimsCapped ? ` (first ${MAX_PASTE_CLAIMS} claims only)` : ''}.`,
          sourcesUsed: 0,
        });
        sendPipeline('searching', depth === 'quick' ? `Searching live sources for ${checkable.length} factual ${checkable.length === 1 ? 'claim' : 'claims'}.` : `Searching live sources and hunting disconfirming evidence for ${checkable.length} factual ${checkable.length === 1 ? 'claim' : 'claims'}.`, { claimCount: checkable.length, detail: depth === 'quick' ? 'searching-live' : 'hunting-disconfirming' });

        // Search per claim, three claims at a time, sources merged globally.
        let verifiedSources: VerifiedSource[] = [];
        const perClaimSources = new Map<PasteClaim, VerifiedSource[]>();
        const sourcesPerClaim = depth === 'quick' ? 2 : 3;

        const pasteSearch: { status: SearchStatus | null } = { status: null };
        const searchClaim = async (claim: PasteClaim) => {
          const disconfirmQueries = buildDisconfirmQueries(claim.text);
          const disconfirmQuery = disconfirmQueries[2] ?? disconfirmQueries[0];
          const [result, disconfirm] = await Promise.all([
            searchAndVerifySourcesWithStatus(
              [claim.text.slice(0, 180)],
              byoTavilyKey,
              {
                depth, filters, maxSources: sourcesPerClaim, maxQueries: 1,
                onProgress: (progress) => {
                  if (progress.stage === 'reading') {
                    sendPipeline('reading', progress.message, {
                      candidates: progress.candidates,
                      claimCount: checkable.length,
                      detail: 'fetching-pages',
                    });
                  }
                },
              }
            ),
            depth === 'quick'
              ? Promise.resolve(null)
              : searchAndVerifySourcesWithStatus(
                  [disconfirmQuery.slice(0, 220)],
                  byoTavilyKey,
                  { depth: 'checked', filters, maxSources: 2, maxQueries: 1 }
                ).catch(() => null),
          ]);
          if (!pasteSearch.status) pasteSearch.status = result.status;
          candidateCount += result.status.candidates + (disconfirm?.status.candidates ?? 0);
          const merged = [...result.sources];
          for (const source of disconfirm?.sources ?? []) {
            if (!merged.some((item) => item.url === source.url)) merged.push(source);
          }
          return merged;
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
          sourcesUsed = verifiedSources.length;
          sendPipeline('reading', `Fetched ${sourcesUsed} verified ${sourcesUsed === 1 ? 'source' : 'sources'} for ${Math.min(i + 3, checkable.length)} of ${checkable.length} claims so far.`, { claimCount: checkable.length, detail: 'fetching-pages' });
        }
        sendPipeline('cross-checking', `Tracing ${checkable.length} ${checkable.length === 1 ? 'claim' : 'claims'} to passages in ${sourcesUsed} fetched ${sourcesUsed === 1 ? 'source' : 'sources'}.`, { claimCount: checkable.length, detail: 'tracing-claims' });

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
              sourcesUsed,
            });
            sendPipeline('searching', `Deep second pass: searching again for ${weakClaims.length} unverified ${weakClaims.length === 1 ? 'claim' : 'claims'}.`, { claimCount: weakClaims.length, detail: 'searching-live' });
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
            sourcesUsed = verifiedSources.length;
            sendPipeline('cross-checking', `Tracing claims again against ${sourcesUsed} fetched sources after the deep second pass.`, { claimCount: checkable.length, detail: 'tracing-claims' });
          }
        }

        sendPipeline('cross-checking', `Comparing ${checkable.length} ${checkable.length === 1 ? 'claim' : 'claims'} with cited passages and checking provenance.`, { claimCount: checkable.length, detail: 'comparing-sources' });
        const precisionEntailment = provider
          ? await judgePrecisionEntailment(provider, checkable.map((claim) => {
              const cited = claim.citations.map((n) => verifiedSources.find((src) => src.index === n)).filter((src): src is VerifiedSource => Boolean(src));
              return {
                claim: claim.text,
                passage: cited.map((src) => `${src.title}. ${src.excerpt}`).join(' '),
              };
            }).filter((item) => item.passage.trim().length > 0))
          : {};
        const provenanceByKey = await lookupProvenanceForSources(
          checkable.map((claim) => claim.text),
          publicSources(verifiedSources)
        ).catch(() => ({}));
        const precisionClaims: PrecisionClaimInput[] = claims.map((claim) => {
          const estimate = precisionEntailment[claim.text];
          return {
            text: claim.text,
            checkable: claim.checkable,
            citations: claim.citations,
            ceilingCandidate: estimate?.ceiling ?? null,
            ...(estimate ? {
              entailment: {
                model_id: estimate.modelId,
                calibrated_support_prob: estimate.support,
                calibrated_contradict_prob: estimate.contradict,
                method: 'free-model-estimate-shrink-0.8-unvalidated' as const,
              },
            } : {}),
          };
        });
        sendPipeline('cross-checking', 'Checking numbers, units, dates, scope and exact quotes through deterministic gates.', { claimCount: checkable.length, detail: 'checking-numbers' });
        const precisionReport = buildVerificationReport(
          query,
          precisionClaims,
          publicSources(verifiedSources),
          { provenanceByKey }
        );
        // Legacy counts, avatar mood, and panel summary follow precision verdicts.
        claims.forEach((claim, idx) => {
          const reportClaim = precisionReport.claims[idx];
          if (!claim.checkable || !reportClaim) return;
          const status = reportClaim.verdict === 'SUPPORTED' ? 'verified'
            : reportClaim.verdict === 'REFUTED' ? 'contradicted'
            : reportClaim.verdict === 'PARTIAL_OVERCLAIM' ? 'scope-breach'
            : reportClaim.abstention_reason === 'NO_PRIMARY_FOUND' ? 'not-found'
            : 'weak';
          claim.checkOverride = {
            status,
            label: reportClaim.verdict.replace(/_/g, ' ').toLowerCase(),
            reason: reportClaim.gate_results.find((g) => g.status === 'VETO')?.detail ??
              reportClaim.resolution_action ??
              'Precision gates and entailment estimate agree.',
            overlap: reportClaim.nli_scores.calibrated_support_prob,
          };
        });
        sourcesUsed = verifiedSources.length;
        if (pasteSearch.status) {
          send('search_status', {
            searchStatus: { ...pasteSearch.status, verified: sourcesUsed, sourcesUsed },
            sourcesUsed,
            verified: sourcesUsed,
          });
          send('status', { message: pasteSearch.status.note, sourcesUsed });
        }
        send('sources', { sources: publicSources(verifiedSources), sourcesUsed });
        send('claims', { claims, claimsCapped, sourcesUsed, precisionReport });
        send('precision', { precisionReport, sourcesUsed });

        const precisionCounts = {
          supported: precisionReport.claims.filter((c) => c.verdict === 'SUPPORTED').length,
          partial: precisionReport.claims.filter((c) => c.verdict === 'PARTIAL_OVERCLAIM').length,
          refuted: precisionReport.claims.filter((c) => c.verdict === 'REFUTED').length,
          conflicting: precisionReport.claims.filter((c) => c.verdict === 'CONFLICTING_PRIMARIES').length,
          unverifiable: precisionReport.claims.filter((c) => c.verdict === 'UNVERIFIABLE' && claims[precisionReport.claims.indexOf(c)]?.checkable).length,
        };
        const notCheckable = claims.length - checkable.length;
        const summary = [
          '## Direct Answer',
          `Precision audit checked ${checkable.length} factual ${checkable.length === 1 ? 'claim' : 'claims'}: ${precisionCounts.supported} supported, ${precisionCounts.partial} partial overclaim, ${precisionCounts.refuted} refuted, ${precisionCounts.conflicting} conflicting primaries, ${precisionCounts.unverifiable} unverifiable${notCheckable > 0 ? `, ${notCheckable} not checkable` : ''}. Deterministic gates veto the model score.`,
          '',
          '## Checked Steps',
          ...claims.map(
            (claim, idx) =>
              `${String(idx + 1).padStart(2, '0')}. ${claim.text}${claim.citations.map((n) => ` [${n}]`).join('')}`
          ),
        ].join('\n');
        sendPipeline('writing', `Building the claim-by-claim proof from ${sourcesUsed} fetched ${sourcesUsed === 1 ? 'source' : 'sources'}.`, { claimCount: checkable.length, detail: 'building-proof' });
        send('delta', { text: summary });
        sendPipeline('done', `Finished checking ${checkable.length} ${checkable.length === 1 ? 'claim' : 'claims'} with ${sourcesUsed} fetched ${sourcesUsed === 1 ? 'source' : 'sources'}.`, { claimCount: checkable.length });
        send('done', {
          final: true,
          status: 'completed',
          error: null,
          mode: provider ? 'llm' : 'extractive',
          intent,
          model: provider ? `${provider.provider}:${provider.model}` : 'extractive:live',
          unsourcedWarning: sourcesUsed === 0,
          sourcesUsed,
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
