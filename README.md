# Aletheia

AI answer engine where every claim is traced to its verified live web source.

This contains everything you need to run your app locally.

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Copy `.env.example` to `.env.local` and set `GROQ_API_KEY` to your free Groq key from console.groq.com/keys. `GROQ_MODEL` is `openai/gpt-oss-20b`. OpenRouter, Tavily, Serper and Brave keys are optional, leave them blank if you do not have them.
3. Run the app:
   `npm run dev`
