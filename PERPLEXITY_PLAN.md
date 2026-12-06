# PERPLEXITY_PLAN.md — Reverse-Engineering Findings & Aletheia Architecture Plan

> **Investigation target:** `https://www.perplexity.ai/` (logged-out anonymous mode)
> **Tooling:** REA (`capture_browser_scenario`, `export_evidence_bundle`, `export_web_scripts`, `analyze_javascript_application`, `inspect_analysis_view`)
> **Raw evidence directory:** `./rea-evidence/`

---

## 1. Evidence Ledger & Methodology

| Artifact / Run | Evidence ID / File | Scope & Outcome |
|---|---|---|
| Home load capture | `ev_f30fdbfdcee92045824d4db6474802f1dac09e83d250e7a70bc22a905369f15f` (`./rea-evidence/home-bundle.json`) | Loaded `https://www.perplexity.ai/` logged-out; captured DOM/accessibility and 174 initial script/API responses before 16 MiB event buffer limit. |
| Search 1 (Factual) | `ev_ce7df8cd62f3aecc31904155c9e34c3d4894e025af907a554ba1938ea7b1ce03` (`./rea-evidence/search1-factual-bundle.json`, `./rea-evidence/search1-dom.html`, `./rea-evidence/search1-accessibility.txt`) | Query: *"What is the boiling point of liquid nitrogen in Kelvin?"*. Completed logged-out at `/session/948b45e3-ac51-4889-a948-0bc5057d857a` with 10 sources, inline citations, and 5 follow-ups. |
| Search 2 (Recent news) | `ev_813fdbf93458070f4582afd29293e3857f0f201e6e31a758045c7918ebac9c68` (`./rea-evidence/all-searches-bundle.json`, `./rea-evidence/search2-dom.html`, `./rea-evidence/search2-accessibility.txt`) | Query: *"Latest major developments in fusion energy 2026"*. Completed logged-out at `/session/...` with 25 sources, structured headings, comparison table with inline cell citations, and 5 follow-ups. |
| Search 3 (Comparison) | `ev_3be1d19a4041467f3213882b0c5379266c1bda763b2b04ab44daba1dbe99b6e4` (`./rea-evidence/all-searches-bundle.json`, `./rea-evidence/search3-accessibility.txt`, `./rea-evidence/rest-transactions.txt`) | Query: *"Compare PostgreSQL vs DuckDB for analytical workloads"*. Triggered `POST /rest/sse/perplexity_ask` (`request-524`), navigated `/search/new/61b565d7-...` -> `/session/9040f42e-...`, and immediately hit mandatory blocking modal: `"Sign in to continue using Perplexity"`. |
| Reopen anonymous session in fresh browser | `ev_2c807e3e37e76a5ec9b585ed74d2733b5984cd9da1ee2c5c2a17bed8f6777031` | Opening Search 1's `/session/948b45e3-...` in an isolated clean browser profile returned 4xx/empty shell (`- document: - main`). |
| Shipped JS export & static analysis | `ev_0d5a1c29755bc5ebbbf64ade22a27616d6db695088db475c3b6bcfdbefcdd297`, `ev_5a8b8b8fff539598abc6fc8872bf1ea9484f375c66f12bcc9d2faa83795b1d4f` (`./rea-evidence/shipped-js/files/`) | Exported captured JS bundles (`pplx-stream__v2-B3e9lC1u.js`, `search__v2-CUbRw82f.js`, `SearchComponentsRoute__v2-Dv8s-x50.js`, `startSpa__v2-lO_qaDKV.js`, etc.); scripts > 65,536 bytes (`platform-core`, `vendors`, `spa-shell`, `ask-input`) hit REA's `body-size-limit` (`65536` bytes). |
| Decoded `/rest/` payloads | `./rea-evidence/rest-endpoints-decoded.json`, `./rea-evidence/models-config-v2.json` | Decoded captured JSON from `/rest/models/config/v2`, `/rest/user/info`, `/rest/billing/asi-access-decision`, `/rest/billing/ubb-config`, `/rest/academic/check-edu-institution`, `/rest/visitor/information`, and `/rest/autosuggest/list-autosuggest`. |

### Scope & Limitations (Observed vs Inferred)
- **Directly observed:** All DOM markup, accessibility trees, `/rest/*` URLs/methods/headers, bootstrap `/rest/*` JSON bodies, and client-side JS bundles (`<= 65536` bytes) including the complete stream/patch state machine (`pplx-stream__v2-B3e9lC1u.js`) and search route controller (`search__v2-CUbRw82f.js`).
- **Limitation on raw SSE wire bytes:** In Search 1 & Search 2 (`response_body: true`), Perplexity loaded ~168+ static JS chunks before submit, filling `capture_browser_scenario`'s `16 MiB` `max_total_event_allocation_bytes` cap before `POST /rest/sse/perplexity_ask` (`request-524` in Search 3). Thus raw wire SSE bytes were not retained in the browser capture; however, the exact SSE endpoint, reconnect URL, entry schema, and `diff_block` RFC-6902 JSON Patch protocol were directly verified in `pplx-stream__v2-B3e9lC1u.js`.

---

## 2. Page / App Architecture (Framework & Routing)

- **Build & Runtime Stack (Observed in DOM & `./rea-evidence/shipped-js/`):**
  - **Vite + Rolldown** single-page application (not Next.js). Entry chunk: `index.html__v2-CrU-s9ay.js` + `rolldown-runtime__v2-C0FnF6B9.js` + `vite__v2-CYtfOYgs.js` + `startSpa__v2-lO_qaDKV.js`.
  - **CDN & Origin Split:**
    - App HTML & REST/SSE APIs: `https://www.perplexity.ai` (`x-ppl-region: us-east-1`, behind Cloudflare).
    - Static SPA JS/CSS chunks: `https://pplx-next-static-public.perplexity.ai/_spa/assets/<Name>__v2-<hash>.js` (plus `style__v2-D0D8bmKR.css`).
    - Fonts: `https://frontend-cdn.perplexity.ai/_agi_assets/fonts/Curious-Sans-1.002-VF.woff2` and `Curious-Serif-1.002-VF.woff2` (`document.documentElement.dataset.answerFont = "serif"` default).
    - Feature flags & experimentation: `experimentation-cdn.perplexity.ai` + `fscdn.eppo.cloud` (`openfeature__v2`, `eppo-sdk__v2`).
    - Service Worker / PWA: `workbox-window.prod.es5__v2-DsELeUxu.js` (`x-ppl-sw` response header).
    - Telemetry: `browser-intake-datadoghq.com` (RUM), `count.perplexity.ai`, `edge.perplexity.ai`, `static.cloudflareinsights.com`, `/rest/event/analytics`.
- **State Management:**
  - **TanStack React Query** (`react-query__v2-DyY3Z3l7.js`) for thread/config/sidebar REST & GraphQL queries.
  - **Zustand** (`StreamStateContext` in `pplx-stream__v2-B3e9lC1u.js`) for active SSE streams, `threads[]`, `entries{}` (keyed by `backend_uuid`), `activeStreams[]`, `erroredStreams{}`, and `transientThreads{}` persisted to `window.sessionStorage["pplx:transient-threads"]`.
  - **Lexical** (`lexical__v2-B5FRz0KR.js`) rich-text `contenteditable` composer (`textbox "Ask anything…"` / `"Ask a follow-up"`).
  - **Base UI + Aether** (`base-ui__v2`, `aether-core__v2`) component primitives with Radix/Base-UI `data-state="closed|open"` popovers.
- **Client-Side Routing (Observed in `search__v2-CUbRw82f.js`, `SearchComponentsRoute__v2-Dv8s-x50.js`, `useGetRecentItemsWithActiveStreams__v2-CrpUorOi.js`, and live URL transitions):**
  - `/` — Home composer (`What do you want to know?`, `Search` vs `Computer` toggle, `Model` selector).
  - `/search/new` & `/search/new/<uuid>` — Immediate optimistic navigation target on submit (`Search 3` hit `/search/new/61b565d7-0098-4d65-a65a-477ac221f3ea` at `step=4`).
  - `/session/<uuid>` — Active unified session/thread route (`Search 1` -> `/session/948b45e3-ac51-4889-a948-0bc5057d857a`, `Search 2` -> `/session/9040f42e-...`).
  - `/search/:slug` — Thread/search route (`search__v2-CUbRw82f.js`).
  - `/computer/tasks/:slug` — Redirect target when `search_mode === "ASI"` or Computer-harness model is used.
  - Sidebar routes: `/library`, `/automations`, `/artifacts`, `/plugins`.

---

## 3. Full Ask Pipeline (Typing -> Search -> Answer)

1. **Bootstrap & Config Preload (`step=0` on `/`):**
   - `GET /rest/user/info?version=2.18&source=default` -> `{home_host, is_enterprise, is_gov, is_student}`
   - `GET /rest/models/config/v2?version=2.18&source=default` -> returns `default_models` (`search: "turbo"`, `research: "pplx_alpha"`, `agentic_research: "pplx_agentic_research"`, `study: "pplx_study"`, `asi: "pplx_asi"`), `models` catalog, and `search_config`.
   - `GET /rest/visitor/information?version=2.18&source=default` -> `{visitor_queries_past_day: 0}`.
   - `GET /rest/billing/asi-access-decision?version=2.18&source=default` -> checks Computer/ASI credit eligibility.
   - `GET /rest/sources?limit=40&group_by_family=true&product_surface=ask&supported_exec_envs=mcp%2Cnative_api&version=2.18&source=default`.
2. **Focus / Typing Autosuggest (`step=0` / `step=2`):**
   - Fires `POST /rest/autosuggest/list-autosuggest?version=2.18&source=default`
   - Observed request body (`request-171`):
     ```json
     {"query":"","sources":["web"],"attachments":[],"search_mode":"search"}
     ```
3. **Submit (`step=4`, pressing Enter in Lexical composer):**
   - Client immediately constructs an optimistic placeholder entry (`te(...)` in `pplx-stream__v2-B3e9lC1u.js`) with `status: "PENDING"`, `backend_uuid: "CLIENT_SEARCH_PLACEHOLDER"`, `frontend_uuid`, `frontend_context_uuid`, `mode: "CONCISE"` (or `"COPILOT"`/`"SEARCH"`), `search_focus: "internet"`, `sources: {sources: ["web"]}`, `display_model: "turbo"`, and `text: JSON.stringify([{step_type:"INITIAL_QUERY",content:{query:""},uuid:""}])` (when copilot/search steps enabled).
   - Router immediately replaces URL to `/search/new/<frontend_uuid>` and then `/session/<context_uuid>`.
   - Client opens `POST https://www.perplexity.ai/rest/sse/perplexity_ask` (`request-524`) with custom headers:
     `accept`, `content-type`, `x-request-id`, `x-perplexity-request-endpoint`, `x-perplexity-request-reason`, `x-perplexity-request-try-number`.
4. **Search & Synthesis Execution (Observed in DOM & `pplx-stream`):**
   - **Query rewriting & multi-step search:** The answer header displays a collapsible step summary button (`"Finished"` on Search 1; `"Finished 1s"` on Search 2). In `pplx-stream__v2-B3e9lC1u.js`, `blocks` are keyed by `intended_usage` (including `workflow_root` / `workflow_block` for multi-step/reasoning workflows, plus answer/markdown and web-result blocks).
   - **How many sources are fetched/used:**
     - Factual query (Search 1): **10 sources** surfaced (`"10 sources"` / `"Sources 10"`).
     - Recent-news query (Search 2): **25 sources** surfaced (`"25 sources"` / `"Sources 25"`), synthesized into prose + a 4-row Markdown comparison table.
     - *(Inferred: Perplexity's backend search fan-out retrieves ~10–25+ candidate web results depending on query breadth/recency, re-ranks them, and passes snippets to the synthesizer model.)*
5. **Completion:**
   - Final SSE payload sets `status: "COMPLETED"`, `final: true`, `final_sse_message: true`, `reconnectable: false`, and populates `related_queries` (5 follow-ups) and `sources_list` / `blocks`.

---

## 4. Exact Streaming Protocol & Message Shapes

### Transport & Endpoints (Verified in `pplx-stream__v2-B3e9lC1u.js` + `rest-transactions.txt`)
- **Primary stream:** `POST https://www.perplexity.ai/rest/sse/perplexity_ask` (`Pe.SSE(...)`, `fetch`-based SSE over HTTP/2 POST, not native `EventSource` which only supports GET).
- **Reconnect stream:** `GET /rest/sse/perplexity_ask/reconnect/{resume_entry_uuid}?cursor={cursor}&reconnectInitialSnapshot=true` (`Ne.SSE(...)`).
  - Exponential backoff (`qe = 1000ms`, cap `$e = 64000ms`, jitter `0.85–1.15`, max `et = 6` attempts, client rate limit `20/min`, `120/hr`).
  - Reconnect triggered automatically on `online`, `pageshow`, `visibilitychange`, and 1s polling loop (`yt()`) for any entry with `reconnectable === true`.
- **Terminal error codes (abort reconnect):** `VIEWER_TIER_RESTRICTED`, `FETCHER_SSE_APPLICATION_ERROR`, `FETCHER_CLOUDFLARE_403_ERROR`, `FETCHER_SSE_CLOUDFLARE_403_ERROR`, `FETCHER_SSE_TERMINAL_STATUS_ERROR`.

### Streamed Entry & Incremental Block Patch Model (Verified in `pplx-stream__v2-B3e9lC1u.js`)
Each SSE message yields a JSON entry payload ingested by `at(state, streamId, msg)` and `ot(state, msg)`:
```jsonc
{
  "context_uuid": "948b45e3-ac51-4889-a948-0bc5057d857a",
  "backend_uuid": "<server-entry-uuid>",
  "uuid": "<entry-uuid>",
  "frontend_uuid": "<client-uuid>",
  "frontend_context_uuid": "<client-context-uuid>",
  "thread_url_slug": "<slug>",
  "cursor": "<opaque-resume-cursor>",
  "status": "PENDING", // "PENDING" | "RESUMING" | "COMPLETED" | "FAILED"
  "reconnectable": true,
  "final": false,
  "final_sse_message": false,
  "query_str": "What is the boiling point of liquid nitrogen in Kelvin?",
  "mode": "CONCISE", // "CONCISE" | "COPILOT" | "SEARCH" | "RESEARCH" | "STUDY" | "AGENTIC_RESEARCH" | "ASI"
  "search_focus": "internet",
  "display_model": "turbo",
  "blocks": [
    {
      "intended_usage": "ask_text", // keyed map in we(existingBlocks, incomingBlocks)
      "diff_block": {
        "field": "markdown_block", // target property on the block
        "patches": [
          { "op": "replace", "path": "/chunks/0", "value": "Liquid nitrogen boils at **77.4 K**..." }
        ]
      }
    }
  ],
  "related_queries": ["What about liquid oxygen and helium", "..."],
  "sources_list": [],
  "media_items": [],
  "widget_data": [],
  "knowledge_cards": []
}
```
- **Incremental Patching (`we` & `Ce`):** Perplexity uses **RFC 6902 JSON Patch** (`add`, `remove`, `replace`, `move`, `copy`, `test` with `~0`/`~1` pointer escaping and `__proto__` guard). When `block.diff_block` is present, the client clones only the touched path in `existingBlock[block.diff_block.field]` and applies `diff_block.patches`; otherwise it replaces the entire block for `block.intended_usage`.

### Real Captured `/rest/` Request & Response Examples (`./rea-evidence/rest-endpoints-decoded.json`)
- **`GET /rest/visitor/information?version=2.18&source=default`** (`200 OK`):
  ```json
  {"visitor_queries_past_day": 0}
  ```
- **`GET /rest/user/info?version=2.18&source=default`** (`200 OK`):
  ```json
  {
    "has_non_public_email": false,
    "home_host": "https://www.perplexity.ai",
    "is_enterprise": false,
    "is_gov": false,
    "is_student": false,
    "student_country": null
  }
  ```
- **`GET /rest/billing/asi-access-decision?version=2.18&source=default`** (`200 OK`):
  ```json
  {
    "can_use_computer": false,
    "can_access_org_credits_page": false,
    "can_enable_topup": false,
    "requires_explicit_resume_after_credit_refill": false,
    "is_out_of_credits": true,
    "is_out_of_budget": true,
    "budget_type": null,
    "denial_reason": null,
    "evaluated_for_user": false
  }
  ```
- **`POST /rest/autosuggest/list-autosuggest?version=2.18&source=default`** (Request body):
  ```json
  {"query":"","sources":["web"],"attachments":[],"search_mode":"search"}
  ```

---

## 5. Citations Mapping (Sentences -> Inline Pills -> Sources)

Observed in `./rea-evidence/search1-dom.html` & `./rea-evidence/search2-dom.html` and chunk list in `SearchComponentsRoute__v2-Dv8s-x50.js`:
- **Inline Sentence Attachment:** Citations attach at the end of claims/sentences (and inside Markdown `<td>` table cells!) with a non-breaking spacer `<span class="citation-nbsp"></span>` followed by:
  ```html
  <span class="citation inline" data-pplx-citation="" data-pplx-citation-url="https://trc.nist.gov/cryogenics/aboutCryogenicsII.pdf">
    <span class="inline-flex" aria-label="Cryogenics∗ - Ray Radebaugh - National Institute of Standards and Technology" data-state="closed">
      <a rel="noopener" target="_blank" href="https://trc.nist.gov/cryogenics/aboutCryogenicsII.pdf">
        <!-- compact monospace pill: text-3xs font-mono tabular-nums bg-soft rounded-md -->
        <!-- optional trusted domain badge: data-testid="trusted-citation-check" (#pplx-icon-building-bank / #pplx-icon-custom-shield-check) -->
        <span>trc.nist</span>
      </a>
    </span>
  </span>
  ```
- **Grouped Multi-Source Citations:** When a sentence is backed by multiple sources, Perplexity collapses them into a single pill showing the primary domain + `+N` (e.g., `sciencelearn.org +1`, `iaea +2`, `iter +2`, `research-and-innovation.ec.europa +2`) with a hover/click trigger (`CitationPopover__v2`, `GroupedCitationContent__v2`).
- **Source Linking & Highlighting:** Each pill carries `data-pplx-citation-url` matching an entry in the thread's sources list (`sources_list` / `web_results`), allowing hover popovers and sidebar cross-highlighting (`useThreadInlineClaimRegistry`, `useCitationClickHandler`).

---

## 6. Sources Panel (Origin, Favicons, Ordering)

Observed in `search1-dom.html`, `search2-dom.html`, and `search1-accessibility.txt` / `search2-accessibility.txt`:
- **Surfaces:**
  1. **Top Thread Tabs:** `tablist "Answer mode tabs"` -> `Answer` (selected) | `Links` | `Images`.
  2. **Footer Source Pill:** `button "10 sources"` / `button "25 sources"` showing overlapping 14px circular favicons (`-ml-[5px]`).
  3. **Collapsible Sources Drawer / Sidebar Trigger:** `button "Sources 10"` / `button "Sources 25"` (`aria-expanded="false"`) with overlapping 16px circular favicons (`mask-image: radial-gradient(...)`, `margin-left: -0.25rem`).
- **Favicons:** Resolved via Google's favicon service:
  `https://www.google.com/s2/favicons?sz=128&domain=<hostname>` (e.g., `trc.nist.gov`, `sciencenotes.org`, `sciencelearn.org.nz`, `pmc.ncbi.nlm.nih.gov`, `iaea.org`, `research-and-innovation.ec.europa.eu`).
- **Ordering:** Sources are numbered/ordered by backend retrieval rank / first citation reference in the synthesized response, with `Links` tab and `Sources` drawer displaying domain, title, snippet (`WebResultSnippet__v2`, `LinkCard__v2`), and URL.

---

## 7. Follow-Up Questions

Observed in `search1-dom.html` & `search2-accessibility.txt`:
- **Suggested Follow-ups:** Rendered directly below the answer action bar (`Copy`, `Helpful`, `Not helpful`, `Fork`, `N sources`, `More actions`) inside a `border-t border-soft pt-5` list of **5 clickable rows**, each with a `#pplx-icon-corner-down-right` arrow and full-row `<button>`.
  - Search 1 examples: *"What about liquid oxygen and helium"*, *"How is liquid nitrogen produced"*, *"What is the freezing point of nitrogen"*, etc.
  - Search 2 examples: *"Tell me more about the EU Fusion Strategy"*, *"What are the latest updates on the ITER reactor"*, etc.
- **Custom Follow-up Input:** Sticky bottom Lexical composer (`textbox "Ask a follow-up"`) with `Submit` button, submitting into the same `context_uuid` / `parent_info` thread.

---

## 8. Logged-Out vs Account-Gated Features

| Capability | Logged-Out (Observed) | Requires Account / Paid Tier (Observed) |
|---|---|---|
| Home `/` & Model/Search UI | Works (`turbo` / `"Best"` default) | Specific Pro/Max models (`gpt6_2_astra`, `claude55opus`, `claudefable52`, etc. in `models-config-v2.json`) |
| `Search` mode queries | Works up to anonymous IP quota (Search 1 & 2 succeeded) | Unlimited / higher quota; Search 3 blocked |
| `Answer` / `Links` / `Images` tabs & inline citations | Works | — |
| Suggested follow-up questions | Rendered (5 per answer) | — |
| `Share` button | `[disabled]` | Requires account |
| `Computer` / ASI mode | Blocked (`can_use_computer: false`, `is_out_of_credits: true`) | Requires Pro/Max / credits |
| Persistent History / `Sessions` / `Projects` / `Teammates` / `Automations` | Empty; `"Sign in to save your history"` banner + modal | Requires sign-in |
| Reopening `/session/<uuid>` in a new browser | Fails (`4xx` / empty shell; bound to browser session cookie) | Persistent server-side thread URLs |

---

## 9. Rate Limits & Blocks Observed

1. **IP-Based Anonymous Search Limit (Hard Block on Search 3):**
   - Search 1 and Search 2 each ran in fresh ephemeral browser profiles and completed normally.
   - Search 3 (`"Compare PostgreSQL vs DuckDB for analytical workloads"`) from the same IP redirected to `/session/9040f42e-...` and immediately displayed a mandatory blocking modal: `dialog "Sign in to continue using Perplexity"` with `"Back home"` button, preventing any further logged-out answers.
2. **Bot / Integrity Signals:**
   - Cloudflare JS Detection runs on load: `GET /cdn-cgi/challenge-platform/scripts/jsd/main.js` -> `POST /cdn-cgi/challenge-platform/h/g/jsd/oneshot/...`.
   - Restricted asset loader `GET /_pplx-restricted-static-assets/_spa/assets/_restricted/restricted-feature-loader__v2-DqhVui90.js` returns HTTP `403` (`net::ERR_ABORTED`) when unauthenticated.
   - Client stream layer enforces terminal abort on `VIEWER_TIER_RESTRICTED`, `FETCHER_CLOUDFLARE_403_ERROR`, and `FETCHER_SSE_CLOUDFLARE_403_ERROR`.

---

## 10. Phase 2 Blueprint — Building Aletheia

*(Do NOT start until user replies `"go"`.)*

- **Stack:** Next.js (App Router) + TypeScript + Tailwind CSS (dense, flat, professional research-tool layout — no gradients, no glassmorphism/neon/glow, no emojis, sharp/subtle 4–6px radii, Inter/system sans + monospace citation pills, single muted accent color).
- **Backend Search & LLM Pipeline (`/api/ask`, POST -> SSE):**
  1. **Step 1 — Query Rewriting (`event: query_rewrite`):** Use Groq (`llama-3.3-70b-versatile` or `llama-3.1-8b-instant`) or OpenRouter `:free` model to decompose/rewrite the user question (and conversation history for follow-ups) into 1–3 focused web search queries. Emit rewritten queries visibly in the UI step accordion.
  2. **Step 2 — Real Web Search & Content Extraction (`event: sources`):** Run real web search (e.g., DuckDuckGo HTML/Lite or Tavily/Serper/Brave if key provided, falling back to real HTTP search + page snippet/text extraction) and fetch/verify actual source URLs, titles, domains, and snippets. **Strict grounding rule:** every citation MUST reference an index in the `sources` actually fetched in that run; if search returns zero usable sources, emit an explicit unsourced warning rather than fabricating citations.
  3. **Step 3 — Streamed Cited Synthesis (`event: delta`):** Stream Markdown answer tokens over `text/event-stream` with inline numeric/domain markers (`[1]`, `[2]`), mapped in real time to fetched `sources` (`https://www.google.com/s2/favicons?sz=128&domain=<host>` or clean domain fallback).
  4. **Step 4 — Follow-ups & Completion (`event: followups`, `event: done`):** Generate 4–5 contextual follow-up questions and close stream (`final: true`).
- **Frontend Features:**
  - Ask box + Mode/Model selector (Groq Llama / OpenRouter `:free` models configured via `.env.local` only).
  - Visible collapsible **Pipeline / Query Rewriting** status bar (`Rewriting query` -> `Searching N queries` -> `Reading M sources` -> `Finished X.Xs`).
  - Streamed Markdown answer (headings, lists, code blocks, comparison tables) with **inline domain citation pills** (`domain.com` / `domain.com +N`), hover preview popover, and **per-citation highlighting** synchronized with the **Sources sidebar**.
  - `Answer` | `Sources` tabs + collapsible right **Sources sidebar** with favicons, domain, title, snippet, and citation highlight state.
  - **Follow-up questions** list + persistent **"Ask a follow-up"** input preserving thread context.
  - **Local search history** persisted in `localStorage` (no login, no token limits).
- **Verification Plan (Phase 2):**
  - `npm run build` passes with zero errors.
  - End-to-end test with 5 real questions recording: time to first token, sources fetched, citations shown, and verifying every citation URL resolves to a real fetched page.
