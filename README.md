# Aletheia - AI answer engine, every claim traced to its source

Aletheia (Greek: *unconcealed truth*) is an AI answer engine rebuilt from a
reverse-engineering of Perplexity's answer pipeline: ask a question, get a
streamed answer where every claim links to a source that was actually
fetched in that run.


## What Phase 1 found (all observed, logged-out)

**Architecture** — Vite + Rolldown SPA (not Next.js). TanStack React Query
for data, Zustand for stream state, Lexical rich-text composer. App + APIs
on `perplexity.ai` (Cloudflare, `us-east-1`); JS/CSS chunks on
`pplx-next-static-public.perplexity.ai`; feature flags via Eppo.

**Ask pipeline** — Bootstrap REST (`/rest/user/info`,
`/rest/models/config/v2`, `/rest/visitor/information`,
`/rest/billing/asi-access-decision`) → optimistic placeholder entry →
`POST /rest/sse/perplexity_ask` (fetch-based SSE, not `EventSource`) →
streamed JSON entries applied as **RFC 6902 JSON Patch** (`diff_block`)
→ `status: COMPLETED` with 5 follow-ups and a sources list. Reconnect:
`GET /rest/sse/perplexity_ask/reconnect/{uuid}?cursor=…` with
exponential backoff (1s → 64s, max 6 attempts).

**Citations** — Inline domain pills at the end of claims (`trc.nist`),
`+N` grouping when several sources back one sentence, hover popovers,
Google favicon service for source icons, sidebar cross-highlighting.

**Sources** — 10 sources for a factual question, 25 for a news question,
ordered by retrieval rank; answer tabs are `Answer | Links | Images`.

**Limits (observed, not guessed)** — Anonymous quota: 2 searches
succeeded, the 3rd hit a mandatory *"Sign in to continue using
Perplexity"* modal. Session URLs are bound to the browser cookie —
reopening one in a clean profile returns 4xx/empty. Cloudflare JS
detection runs on load; restricted assets return 403 logged-out.

## Phase 2 plan (details in `PERPLEXITY_PLAN.md` §10)

Next.js + TypeScript. `POST /api/ask` → SSE with events
`query_rewrite → sources → delta → followups → done`. Query rewriting
plus real web search, then streamed cited synthesis. Free-tier models
only (Groq, OpenRouter `:free`); keys in `.env.local`, never in code.
**Strict grounding rule:** every citation must map to a source fetched
in that run — if search returns nothing usable, the UI says so instead
of fabricating citations. Professional UI only: no gradients,
glassmorphism, glow, neon, or emojis.

## Phase 2 built

Next.js 16 + TypeScript + Tailwind, in `src/`. `POST /api/ask` streams
`query_rewrite → sources → delta → followups → done`. Search is
DuckDuckGo Lite first, with optional Tavily, Serper, or Brave if keys
are set. Default model is Groq `openai/gpt-oss-20b`. No Gemini, no
login, no database.

## Run locally

1. `npm install`
2. Copy `.env.example` to `.env.local` and set `GROQ_API_KEY` to your
   free Groq key from console.groq.com/keys. `GROQ_MODEL` is
   `openai/gpt-oss-20b`. OpenRouter, Tavily, Serper, and Brave keys
   are optional, leave them blank if you do not have them.
3. `npm run dev`

## Repo layout

- `PERPLEXITY_PLAN.md` — full Phase 1 findings + Phase 2 blueprint
- `rea-evidence/` — REA evidence bundles, DOM/accessibility captures,
  decoded REST payloads, shipped JS
- `src/` — Next.js app, `POST /api/ask`, search, LLM, citations
- `README.md` — this file
