# Aletheia - Revised Implementation Plan

## What changed from the previous plan

This is a corrected version. Do not use the previous plan.

1. Stack corrected: Next.js App Router + TypeScript + Tailwind CSS. Not React + Vite + Express. The previous plan used Vite + Express, which does not match the spec in PERPLEXITY_PLAN.md section 10, and does not match the code already built locally.
2. Gemini removed: No built-in Gemini fallback model, and no Gemini Google Search grounding fallback. Providers are Groq and OpenRouter `:free` only, as in the original brief. Kartikey did not confirm a Gemini fallback, and he was told not to use the Gemini API for this project.
3. Model ID fixed: `qwen/qwen3.8-27b`, with a dot. The previous plan wrote `qwen/qwen3-8b-27b`, which does not exist and will fail.
4. Visual direction corrected: Professional, flat, dense research-tool UI only. No "Pro Vibe Coded" UI, no motion/react choreography, no shared-element transitions, no shimmer bars, no hero theatrics. Fonts are Inter / system sans for body, monospace for citation pills, as in the original spec.
5. Verification made concrete: the 5-question test from PERPLEXITY_PLAN.md section 10, with time to first token, sources, citations, and a check that every citation URL opens.

## What Aletheia is

Aletheia is an AI answer engine, a rebuild of Perplexity's answer pipeline, built from scratch after reverse-engineering it.

- Repo: https://github.com/KARTIKEYSINGH009/aletheia (public, main branch)
- Name meaning: Aletheia, Greek for unconcealed truth
- Tagline: every claim traced to its source
- Ask a question, get a streamed answer where every claim links to a source actually fetched in that run.
- No login, no database, no token limits in the UI.

## Phase 1 - DONE and verified

Phase 1 reverse-engineered perplexity.ai live, logged out, with REA in Antigravity. Three real searches. Full findings are in `PERPLEXITY_PLAN.md` on main.

- Perplexity is a Vite + Rolldown SPA, not Next.js. Aletheia itself is Next.js, do not confuse the two.
- Ask flow: bootstrap REST calls, autosuggest, then `POST /rest/sse/perplexity_ask`, fetch-based SSE, streamed entries applied as RFC 6902 JSON Patch.
- Completion: `status: COMPLETED`, `final: true`, 5 follow-up questions, sources list.
- Reconnect: backoff 1s to 64s, max 6 attempts.
- Citations: inline domain pills at the end of claims, `+N` grouping when several sources support one claim, favicons via Google's favicon service.
- Sources: 10 for a factual question, 25 for a news question.
- Anonymous quota: 2 searches work, the 3rd asks you to sign in.

## Phase 2 - The build

Build exactly per `PERPLEXITY_PLAN.md` section 10, piece by piece, in the order below.

### 1. Stack and scaffold

- Next.js App Router + TypeScript + Tailwind CSS, in the repo root.
- React 18, Tailwind 3.4, TypeScript.
- Add `.gitignore` entries for `node_modules`, `.next`, `.env.local`.
- Add `.env.local.example` with empty keys only, no real values.
- `npm run build` must pass with zero errors.
- No database. No login or auth. No paid dependencies.

### 2. Backend: POST /api/ask, SSE

Create `POST /api/ask`. It accepts JSON `{ query: string, threadId?: string, history?: { role: string, content: string }[] }` and returns `text/event-stream`.

Stream events in this exact order:

1. `event: query_rewrite`
   Data: `{ queries: string[] }`, 1 to 3 focused web search queries rewritten from the user question, plus thread history for follow-ups.
2. `event: sources`
   Data: `{ sources: { index: number, url: string, domain: string, title: string, snippet: string }[] }`
3. `event: delta`
   Data: `{ text: string }`, streamed Markdown tokens, many deltas, in order.
4. `event: followups`
   Data: `{ followups: string[] }`, 4 to 5 contextual follow-up questions.
5. `event: done`
   Data: `{ final: true }`, then close the stream.

Emit sources before any answer text, so citations can map to them. Emit rewritten queries visibly in the UI step accordion.

### 3. Query rewriting and synthesis - LLM

- Use Groq first, OpenRouter `:free` as fallback.
- Groq default model: `openai/gpt-oss-20b`.
- Groq alternates: `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`.
- Do NOT use `llama-3.3-70b-versatile`. It returned `model_not_found` in this Groq account. Do NOT use `llama-3.1-8b-instant` unless you first prove it exists in the account.
- Do NOT use `qwen/qwen3-8b-27b`. That ID is wrong. The correct ID is `qwen/qwen3.8-27b`.
- OpenRouter: only models ending in `:free`.
- No Gemini model. No Gemini fallback. No Gemini API key in Aletheia code.
- Keys: read from `.env.local` only, as `GROQ_API_KEY` and `OPENROUTER_API_KEY`. Never hardcode a key. Never write a key into code, a comment, a test file, or a commit. Never print a key in logs.
- If no key is set, fail closed with a clear error message in the UI, and offer an honest extractive fallback only if it is clearly labelled as extractive, not LLM synthesis. Do not invent an answer.

### 4. Real web search and extraction

- Primary: DuckDuckGo Lite first, with HTML as fallback. No key required.
- Why Lite first: DuckDuckGo HTML returned a 202 block page with 0 results in testing on 2026-12-07, while Lite still returned real results.
- Run the rewritten queries, fetch real results, then fetch each result page to verify the URL opens and to extract a real title and snippet.
- Only use Tavily, Serper, or Brave if a key is provided in `.env.local`. No such key is provided now, so do not require one.
- No Gemini Google Search grounding fallback.
- Keep only sources that actually opened and returned usable text. Record for each source: index starting at 1, full URL, domain, title, snippet.
- If search returns zero usable sources, do not fabricate citations. Emit an explicit unsourced warning in the answer instead.

### 5. Strict grounding rule

This is the core rule of the whole project.

- Every citation must map to a source fetched in that run.
- A citation number must never point to a source that was not in the `sources` event.
- A URL in a citation must be the exact URL fetched, not a guessed or reconstructed URL.
- If a claim has no fetched source, either drop the claim or mark it clearly as unsourced.
- Never invent a source, a title, a URL, or a citation to make an answer look complete.
- In code, strip any `[n]` marker where n is outside the fetched source range before rendering.

### 6. Frontend

- Home: large ask box, centred, with a model selector (Groq and OpenRouter `:free` models configured via `.env.local` only) and a submit button.
- Pipeline status bar, visible and collapsible: `Rewriting query` to `Searching N queries` to `Reading M sources` to `Finished X.Xs`. Show the rewritten queries in the accordion.
- Answer view: streamed Markdown, headings, lists, code blocks with copy, comparison tables.
- Citations: inline domain pills at the end of claims, `domain.com` or `domain.com +N`, hover preview popover showing title, domain, snippet, and link, click to open the source in a new tab or highlight the matching source in the Sources sidebar.
- Tabs: `Answer | Sources`.
- Sources sidebar, collapsible on the right: numbered list, favicon via `https://www.google.com/s2/favicons?sz=128&domain=<host>` with clean domain fallback, domain, title, snippet, URL. Highlight state synced with citation clicks.
- Follow-ups: list of 4 to 5 clickable questions below the answer action bar. Clicking one asks it as a follow-up in the same thread.
- Ask a follow-up: persistent sticky input at the bottom, preserving thread context and history.
- Local search history: persist in `localStorage` only. Show recent threads on the home screen. Allow reopen and delete. No login, no server history.
- Action bar under the answer: Copy, Helpful, Not helpful, Sources count toggle.
- No left history rail is required. A simple recent list on home is enough. Do not add a left rail unless Kartikey asks for it.

### 7. UI rules - professional only

- No gradients.
- No glassmorphism, no glow, no neon.
- No emojis in the UI.
- No motion/react, no shared-element transitions, no shimmer bars, no spring choreography, no hero theatrics.
- Dense, flat, professional research-tool layout.
- Sharp or subtle 4 to 6px radii only.
- Font: Inter or system sans for body and headings, monospace for citation pills, pipeline timings, and source indices.
- Single muted accent color only, reserved for active focus, submit CTA, active tabs, and citation-source cross-links.
- Light, clean, readable. Semantic colours only with text: green for verified completion, amber for unsourced warning, red for fail-closed error.
- Respect `prefers-reduced-motion`. Keep any motion to simple opacity or fade only, if used at all.

### 8. File structure

```
package.json
package-lock.json
tsconfig.json
next.config.js
tailwind.config.js
postcss.config.js
next-env.d.ts
.gitignore
.env.local.example
src/app/layout.tsx
src/app/page.tsx
src/app/globals.css
src/app/api/ask/route.ts
src/lib/search.ts
src/lib/llm.ts
src/lib/citations.ts
src/lib/markdown.tsx
src/lib/types.ts
src/components/AskBox.tsx
src/components/PipelineStatus.tsx
src/components/AnswerView.tsx
src/components/CitationPill.tsx
src/components/SourcesSidebar.tsx
src/components/FollowUps.tsx
```

Add `.env.local.example` with empty keys only:
```
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b
OPENROUTER_API_KEY=
OPENROUTER_MODEL=
```

### 9. Security safeguards

- Server-only secrets: all API keys are read exclusively on the server from environment variables. Zero API-key inputs in the UI.
- Safe outbound fetching: validate every candidate URL before fetching, restrict schemes to `http:` and `https:`, block loopback, private-network, and link-local IP ranges, enforce fetch timeouts and response byte limits.
- Safe rendering: render Markdown and scraped titles/snippets through React components, never raw HTML injection. Escape HTML in Markdown.
- Link hygiene: all external citation links validate `http(s):` URLs, with `rel="noopener noreferrer"` and `target="_blank"`.

### 10. Verification plan - must do before calling it done

1. `npm run build` passes with zero errors.
2. `npm run dev` starts, home page loads, ask box works.
3. Test with these 5 real questions, one at a time, and report a table for each:
   - What is the boiling point of liquid nitrogen in Kelvin?
   - Latest major developments in fusion energy 2026
   - Compare PostgreSQL vs DuckDB for analytical workloads
   - What is the current population of India?
   - How does a lithium-ion battery degrade over time?
4. For each question, record: time to first token, total time, sources fetched, sources verified, citations shown, bad citations, follow-ups, and verify every citation URL actually opens.
5. Check every citation maps to a fetched source. If any citation fails that check, fix it and retest, do not hide it.
6. Check the UI rules in section 7. If any gradient, glow, neon, emoji, or motion choreography is present, remove it.

Report format:
```
Question | Time to first token | Sources fetched | Citations shown | All citation URLs open? Yes/No
```

### 11. What NOT to do

- Do not push, commit, deploy, or publish anything without an explicit yes from Kartikey.
- Do not change the stack to Vite + Express, or to any other stack, without his explicit yes.
- Do not add Gemini, or any other LLM provider, without his explicit yes.
- Do not copy Perplexity code, assets, or branding. This is a clean rebuild from observed behaviour, not a clone of their code.
- Do not invent sources, citations, test results, or build results.
- Do not put any API key in code, in git, or in chat.
- Do not add login, signup, payments, or a database.
- Do not change `PERPLEXITY_PLAN.md` or `rea-evidence/`.

## Current status, 2026-12-09

- Phase 1: done, verified, on main.
- Phase 2: already built locally in Next.js on 2026-12-07, in `~/workspace/aletheia`. `npm run build` passes with zero errors. 5/5 questions tested in extractive mode, all citations verified opening, SSE order correct.
- Bug fixed during that build: DuckDuckGo HTML returned a 202 block, switched to Lite-first.
- Not pushed, not committed, not deployed. Nothing is live yet.
- Blocker: LLM mode is implemented but not tested end-to-end, because there is no `GROQ_API_KEY` in `.env.local` in that VM. Kartikey must place his Groq key on his laptop, via Antigravity, after the code is pushed or zipped to him, then run `npm install && npm run dev` and ask the same 5 questions.
- This revised plan is the spec to follow if rebuilding, or to check the existing local build against. Do not start a second build in a different stack in parallel without telling Kartikey first.
