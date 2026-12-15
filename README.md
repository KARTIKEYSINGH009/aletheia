# Aletheia

AI answer engine where every claim is traced to its verified live web source.
Built by Kartikey Singh.

## How keys work

- **Default free stack:** set any subset of `GROQ_API_KEY`, `GEMINI_API_KEY`, `ZAI_API_KEY`, `CLOUDFLARE_API_TOKEN` plus `CLOUDFLARE_ACCOUNT_ID`, and `OPENROUTER_API_KEY` on the server. Aletheia rotates configured free providers, fails over on 429/5xx, and finishes in clearly labelled Extractive mode if every provider fails. Arena is not used.
- **Free models only:** Groq GPT-OSS/Qwen, Gemini Flash-Lite/Flash free tier, Z.ai GLM Flash, Cloudflare Workers AI models inside 10,000 Neurons/day, and OpenRouter `openrouter/free` or `:free` models. OpenRouter free is 20/min and 50/day until $10 lifetime credits are bought. Gemini free-tier prompts may be used to improve Google products outside EEA/UK/CH.
- **Your own key (optional):** visitors can add Groq, Gemini, Z.ai, Cloudflare token plus account ID, OpenRouter, Anthropic, or Llama keys in Keys. Browser-only storage, overrides server stack, lifts shared limits, unlocks Deep.
- **Shared protection:** per-IP minute/day caps, total daily cap, ask/paste input caps, output token cap, Deep requires BYO. Configure `SERVER_KEY_RATE_PER_MINUTE` (6), `SERVER_KEY_DAILY_PER_IP` (40), `SERVER_KEY_DAILY_TOTAL` (400), `SERVER_KEY_MAX_ASK_CHARS` (1000), `SERVER_KEY_MAX_PASTE_CHARS` (4000), `SERVER_KEY_MAX_OUTPUT_TOKENS` (1200). Counters are in-memory per instance and reset on redeploy, so they are protection, not a billing guarantee.
- **Search:** Tavily BYO unless server `TAVILY_API_KEY` is set. DuckDuckGo/Wikipedia fallback remains.

## Deploy on Vercel (owner setup)

1. Vercel project > **Settings > Environment Variables** > Production.
2. Add the free-stack variables you have: `GROQ_API_KEY`, `GEMINI_API_KEY`, `ZAI_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `OPENROUTER_API_KEY`. Optional model variables and `TAVILY_API_KEY` are in `.env.example`.
3. Never commit keys or paste them into chat.
4. Redeploy latest deployment.
5. Verify `/api/models`: `freeProviders` lists configured providers, `defaultModel` is `free:auto`, and no key value appears.

## Run locally

**Prerequisites:** Node.js

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env.local` and set any free provider keys you have. With none, Extractive mode still runs.
3. Run the app: `npm run dev`

## Search and checking

Search order: primary-source APIs when relevant (Crossref, OpenAlex, PubMed, arXiv), Tavily (visitor key first, then server `TAVILY_API_KEY`), Serper, Brave, then DuckDuckGo fallback. Providers retry on temporary failures, results are cached briefly, and each answer shows the search chain used. Finance and official questions prefer SEC and official domains through search ranking; there is no keyless SEC full-text integration yet.

Checking order: deterministic numbers, years, units, names, terms, negation, and scope guard (place, population, time, condition, denominator), then a meaning gate on borderline claims when a model key is available. Without a model, borderline claims stay Weak.

Checker eval: `node --experimental-strip-types scripts/eval-checker.mjs` runs 200 labelled synthetic cases and prints citation recall, precision, and false-Verified rate. The Proof section shows the same computed numbers and labels the set synthetic.

## Precision Paste Audit

Paste Audit is the front surface. Ask and chat support it.

Each pasted claim gets a verification-report record with input span, protected slots, five-axis scope envelope, deterministic gate results, unsupported spans, quote anchors, independent evidence count, typed verdict or abstention, disconfirm-first queries, and a support-ceiling rewrite rechecked through the same gates.

Deterministic TypeScript gates veto the model score: exact quote in the fetched excerpt, protected values (`%` vs percentage points/bps, units, scale, dates, qualifiers, median vs mean), negation and quantifier parity, provenance and superseding events, and scope envelope. Crossref `updated-by` and OpenAlex `is_retracted` are checked for DOI claims and sources.

Honest limits: this is not DeBERTa, FactCG, MiniCheck, or a Python FastAPI kernel. Entailment is a free-model estimate shrunk toward 0.5 and labelled unvalidated, or a capped deterministic lexical proxy when no model is available. Exact-quote claims can be Supported deterministically. Quote SHA-256 covers the normalized fetched excerpt held by Aletheia, not the full original document. Secondary-only evidence cannot carry Supported.

Precision tests: `node --experimental-strip-types scripts/test-precision.mjs`
