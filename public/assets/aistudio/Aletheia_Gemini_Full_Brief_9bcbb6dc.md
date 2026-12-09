# Aletheia - Full Brief for Gemini

## What we are making

Aletheia is an AI answer engine, a rebuild of Perplexity's answer pipeline, built from scratch after reverse-engineering it.

- Repo: https://github.com/KARTIKEYSINGH009/aletheia (public, main branch)
- Name meaning: Aletheia, Greek for unconcealed truth
- Tagline: every claim traced to its source
- Stack: Next.js (App Router) + TypeScript + Tailwind CSS
- Models: free tiers only, Groq and OpenRouter `:free`
- Rules: no login, no token limits in the UI, no API key in code

Work in the existing `aletheia` folder on main branch. Do not delete or rewrite `PERPLEXITY_PLAN.md` or `rea-evidence/`. They are the Phase 1 evidence.

## Phase 1 - DONE and verified

Phase 1 reverse-engineered perplexity.ai live, logged out, with REA in Antigravity. Three real searches were observed. Full findings are in `PERPLEXITY_PLAN.md` on main, and in `README.md`.

Key findings, all observed, not guessed:

- Perplexity is a Vite + Rolldown SPA, not Next.js.
- App and APIs on `https://www.perplexity.ai`, Cloudflare, `us-east-1`. Static JS/CSS chunks on `pplx-next-static-public.perplexity.ai`.
- State: TanStack React Query for REST, Zustand for stream state, Lexical rich-text composer.
- Routes: `/` home composer, `/search/new/<uuid>` optimistic target on submit, `/session/<uuid>` active thread, `/search/:slug` thread route, sidebar `/library`, `/automations`, `/artifacts`, `/plugins`.
- Bootstrap REST calls on load: `GET /rest/user/info`, `GET /rest/models/config/v2`, `GET /rest/visitor/information`, `GET /rest/billing/asi-access-decision`, `GET /rest/sources`.
- Typing autosuggest: `POST /rest/autosuggest/list-autosuggest`.
- Submit: client builds an optimistic placeholder entry with status `PENDING`, then opens `POST https://www.perplexity.ai/rest/sse/perplexity_ask`, fetch-based SSE, not native EventSource.
- Streaming: streamed JSON entries applied as RFC 6902 JSON Patch in `diff_block`, with `blocks` keyed by `intended_usage`.
- Completion: final payload sets `status: COMPLETED`, `final: true`, `final_sse_message: true`, `reconnectable: false`, with 5 follow-up questions in `related_queries` and a sources list.
- Reconnect: `GET /rest/sse/perplexity_ask/reconnect/{uuid}?cursor={cursor}&reconnectInitialSnapshot=true`, exponential backoff 1s to 64s, max 6 attempts, jitter 0.85 to 1.15, client rate limit 20/min, 120/hr.
- Citations: inline domain pills at the end of claims, for example `trc.nist`, with a non-breaking spacer before the pill. When several sources support one claim, collapse to primary domain plus `+N`, for example `sciencelearn.org +1`, `iaea +2`. Hover popover, sidebar cross-highlighting. Favicons via Google's favicon service: `https://www.google.com/s2/favicons?sz=128&domain=<hostname>`.
- Sources: 10 sources for a factual question, 25 sources for a news question. Ordered by backend retrieval rank / first citation reference.
- Answer tabs: `Answer | Links | Images`.
- Anonymous quota: 2 searches work, the 3rd asks you to sign in, with a mandatory blocking modal "Sign in to continue using Perplexity".
- Session URLs are bound to the browser cookie. Reopening one in a clean profile returns 4xx / empty shell.
- Cloudflare JS detection runs on load. Restricted assets return 403 when logged out.

Searches observed in Phase 1:
1. Factual: "What is the boiling point of liquid nitrogen in Kelvin?" Completed, 10 sources, 5 follow-ups.
2. Recent news: "Latest major developments in fusion energy 2026" Completed, 25 sources, structured headings, comparison table with inline cell citations, 5 follow-ups.
3. Comparison: "Compare PostgreSQL vs DuckDB for analytical workloads" Triggered the ask endpoint, then hit the sign-in modal.

## Phase 2 - THE BUILD, NOT STARTED YET

Build exactly per `PERPLEXITY_PLAN.md` section 10. Do not start any other feature first. Do the work piece by piece, in order below, and confirm after each piece.

### 1. Project scaffold

- Next.js App Router + TypeScript + Tailwind CSS, in the repo root.
- Add `.gitignore` entries for `.env.local`, `node_modules`, `.next`.
- `npm run build` must pass with zero errors at the end, and after each major piece if possible.
- No package.json existed before Phase 2, so scaffold a clean one. Do not add paid dependencies. Do not add a database. Do not add login or auth.

### 2. Backend: POST /api/ask, SSE

Create `POST /api/ask`. It accepts JSON `{ query: string, threadId?: string, history?: { role: string, content: string }[] }` and returns `text/event-stream`.

Stream events in this exact order, one event type at a time:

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

Emit the rewritten queries visibly in the UI step accordion. Emit sources before any answer text, so citations can map to them.

### 3. Query rewriting - LLM

- Use Groq first, OpenRouter `:free` as fallback.
- Groq default model: `openai/gpt-oss-20b`.
- Groq alternates: `openai/gpt-oss-120b`, `qwen/qwen3-8b-27b`.
- Do NOT use `llama-3.3-70b-versatile` as default. It returned `model_not_found` in this Groq account. Do not use `llama-3.1-8b-instant` either unless you first prove it exists in the account.
- OpenRouter: only models ending in `:free`.
- Keys: read from `.env.local` only, as `GROQ_API_KEY` and `OPENROUTER_API_KEY`. Never hardcode a key. Never write a key into code, a comment, a test file, or a commit. Never print a key in logs.
- If no key is set, fail closed with a clear error message in the UI, do not invent an answer.

### 4. Real web search and extraction

- Primary: DuckDuckGo HTML / Lite, no key required. Run the rewritten queries, fetch real results, then fetch each result page to verify the URL opens and to extract a real title and snippet.
- Only use Tavily, Serper, or Brave if a key is provided in `.env.local`. No such key is provided now, so do not require one.
- Keep only sources that actually opened and returned usable text. Record for each source: index starting at 1, full URL, domain, title, snippet.
- If search returns zero usable sources, do not fabricate citations. Emit an explicit unsourced warning in the answer instead.

### 5. Streamed cited synthesis - LLM

- Use the same Groq / OpenRouter setup as section 3.
- System prompt must include: answer only from the fetched sources provided in this run, cite every factual claim with `[n]` where n is the source index, do not cite a source that was not fetched, do not invent URLs, keep the answer structured with headings, lists, code blocks, and comparison tables where they help.
- Stream Markdown tokens over `delta` events.
- Inline markers in the text are numeric `[1]`, `[2]`, mapped in real time to fetched sources.
- The frontend converts `[n]` into a domain pill, for example `trc.nist` or `sciencelearn.org +1` when several sources support one claim.
- Favicons: `https://www.google.com/s2/favicons?sz=128&domain=<host>`, with a clean domain text fallback if the favicon fails.

### 6. Strict grounding rule

This is the core rule of the whole project. Follow it exactly:

- Every citation must map to a source fetched in that run.
- A citation number must never point to a source that was not in the `sources` event.
- A URL in a citation must be the exact URL fetched, not a guessed or reconstructed URL.
- If a claim has no fetched source, either drop the claim or mark it clearly as unsourced.
- Never invent a source, a title, a URL, or a citation to make an answer look complete.

### 7. Frontend

- Home: large ask box, centred, with a model selector (Groq Llama / OpenRouter `:free` models configured via `.env.local` only) and a submit button.
- Pipeline status bar, visible and collapsible: `Rewriting query` to `Searching N queries` to `Reading M sources` to `Finished X.Xs`. Show the rewritten queries in the accordion.
- Answer view: streamed Markdown, headings, lists, code blocks, comparison tables.
- Citations: inline domain pills at the end of claims, `domain.com` or `domain.com +N`, hover preview popover showing title, domain, snippet, and link, click to open the source in a new tab. Clicking a pill highlights the matching source in the Sources sidebar.
- Tabs: `Answer | Sources`.
- Sources sidebar, collapsible on the right: numbered list, favicon, domain, title, snippet, URL. Highlight state synced with citation clicks.
- Follow-ups: list of 4 to 5 clickable questions below the answer action bar. Clicking one asks it as a follow-up in the same thread.
- Ask a follow-up: persistent sticky input at the bottom, preserving thread context and history.
- Local search history: persist in `localStorage`, show recent questions, click to reopen. No login, no server history.
- Action bar under the answer: Copy, Helpful, Not helpful, Sources count.

### 8. UI rules - professional only

- No gradients.
- No glassmorphism, no glow, no neon.
- No emojis in the UI.
- Dense, flat, professional research-tool layout.
- Sharp or subtle 4 to 6px radii only.
- Font: Inter or system sans for body, monospace for citation pills.
- Single muted accent color only.
- Light, clean, readable. No hero theatrics, no rainbow badges.

### 9. File structure to create

Suggested structure, adjust only if Next.js requires it:

```
package.json
tsconfig.json
next.config.ts
tailwind.config.ts
postcss.config.js
.env.local.example
.gitignore
src/app/layout.tsx
src/app/page.tsx
src/app/globals.css
src/app/api/ask/route.ts
src/lib/search.ts
src/lib/llm.ts
src/lib/citations.ts
src/components/AskBox.tsx
src/components/PipelineStatus.tsx
src/components/AnswerView.tsx
src/components/CitationPill.tsx
src/components/SourcesSidebar.tsx
src/components/FollowUps.tsx
```

Add `.env.local.example` with empty keys only, no real values:
```
GROQ_API_KEY=
OPENROUTER_API_KEY=
```

### 10. Verification plan - must do before calling it done

1. `npm run build` passes with zero errors.
2. `npm run dev` starts, home page loads, ask box works.
3. Test with these 5 real questions, one at a time, and report a table for each:
   - What is the boiling point of liquid nitrogen in Kelvin?
   - Latest major developments in fusion energy 2026
   - Compare PostgreSQL vs DuckDB for analytical workloads
   - What is the current population of India?
   - How does a lithium-ion battery degrade over time?
4. For each question, record: time to first token, sources fetched, citations shown, and verify every citation URL actually opens in a browser.
5. Check every citation maps to a fetched source. If any citation fails that check, fix it and retest, do not hide it.
6. Check the UI rules in section 8. If any gradient, glow, neon, or emoji is present, remove it.

Report format for the test:
```
Question | Time to first token | Sources fetched | Citations shown | All citation URLs open? Yes/No
```

### 11. What NOT to do

- Do not push, commit, deploy, or publish anything without an explicit yes from Kartikey.
- Do not copy Perplexity code, assets, or branding. This is a clean rebuild from observed behaviour, not a clone of their code.
- Do not invent sources, citations, test results, or build results.
- Do not put any API key in code, in git, or in chat.
- Do not add login, signup, payments, or a database.
- Do not change `PERPLEXITY_PLAN.md` or `rea-evidence/`.

## How to work with Gemini

You are the code-generation model for Phase 2. Work piece by piece, in the order in section 10 above.

First message to Gemini, paste exactly:
```
Read PERPLEXITY_PLAN.md section 10 and README.md in this folder. Summarize Phase 2 in your own words: stack, POST /api/ask SSE events in order, strict grounding rule, and UI rules. Do not create or edit any files yet. Just confirm you understand and are ready, and list what you will build first.
```

Only after that confirmation, ask for piece 1, the scaffold, then piece 2, the backend, then piece 3, the frontend, then piece 4, the verification test. One piece at a time, check it before moving on.

## Current status, 2026-12-07

- Phase 1: done, verified, on main.
- Phase 2: not in the repo yet. No package.json, no source, no /api/ask.
- A local build was started by Ellie on 2026-12-07 in ~/workspace/aletheia, with Kartikey's explicit go-ahead. If you are building on a laptop in parallel, tell Kartikey first so the two builds do not overwrite each other. Use a separate branch or folder if you build in parallel.
- Gemini CLI on Windows failed with 400 INVALID_ARGUMENT on every request, including "hi", even after setting model to gemini-2.5-flash. Google sign-in also fails for individuals, with a message to migrate to Antigravity. Antigravity CLI, binary `agy`, is the working replacement on Windows, install with `irm https://antigravity.google/cli/install.ps1 | iex` in PowerShell, then run `agy` in the aletheia folder and sign in with Google.
- AI Studio said not to use API keys. That means: do not put a Gemini API key into Aletheia code, and do not use an API key to run Gemini CLI if you prefer Antigravity sign-in. Groq / OpenRouter keys for Aletheia itself are still read only from `.env.local`, never in code.
