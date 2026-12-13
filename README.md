# Aletheia

AI answer engine where every claim is traced to its verified live web source.
Built by Kartikey Singh.

## How keys work

- **Default:** the owner's Groq key, set as the server environment variable
  `GROQ_API_KEY`, powers visitors who have no key of their own. The key lives
  only on the server, is never sent to the browser, and is never logged.
  `/api/models` reports only whether it is present.
- **Your own key (optional):** visitors can add their own Groq, OpenRouter,
  Anthropic, or Llama API key in the Keys panel. It is stored only in their
  browser, always overrides the default, lifts the shared limits, and
  unlocks Deep depth.
- **Shared-key protection:** per-IP rate limit, daily caps, question length
  caps, and Deep depth requires an own key. Limits are configurable:
  `SERVER_KEY_RATE_PER_MINUTE` (6), `SERVER_KEY_DAILY_PER_IP` (40),
  `SERVER_KEY_DAILY_TOTAL` (400), `SERVER_KEY_MAX_ASK_CHARS` (1000),
  `SERVER_KEY_MAX_PASTE_CHARS` (4000). Counters are in-memory per server
  instance and reset on redeploy.
- **Search:** Tavily is bring-your-own-key unless the server sets
  `TAVILY_API_KEY`. DuckDuckGo fallback remains when no Tavily key exists.

## Deploy on Vercel (owner setup)

1. Open the Vercel dashboard and select the Aletheia project.
2. Go to **Settings → Environment Variables**.
3. Add `GROQ_API_KEY` with your Groq key as the value, for the
   **Production** environment (add Preview too if you want previews to work).
   Never commit the key to GitHub or paste it into chat.
4. Optionally add the `SERVER_KEY_*` limit variables above, and
   `TAVILY_API_KEY` if you want server-side Tavily search.
5. Go to **Deployments**, open the latest deployment menu, and choose
   **Redeploy** so the new variables take effect.
6. Verify: open `/api/models` on the live site. Groq models should show
   `"available": true` and `hasGroqKey: true`, with no key value anywhere.

## Run locally

**Prerequisites:** Node.js

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env.local` and set `GROQ_API_KEY` to your Groq
   key from console.groq.com/keys. `GROQ_MODEL` is `openai/gpt-oss-20b`.
   Other provider and search keys are optional.
3. Run the app: `npm run dev`
