# AI Christmas Card Generator

Pick one of 6 designer Christmas templates, add a personal detail only you two know, get 3 AI-written greeting options, and share a beautiful card page or PNG.

**Live:** https://ai-christmas-card-generator.netlify.app

Built for Merry Shipmas (Open build + Nebius Power-Up).

## How it works
- Static frontend (`index.html`, `styles.css`, `app.js`) — 6 templates (Minimal / Warm / Vintage / Playful / Premium / Snowy Night), bilingual UI (中文/English), live card preview, canvas PNG export, shuffle wording, and shareable `/c/<payload>` card links (no backend storage; older `?view=share` links still work). The recipient can tap “做一张我的” to make their own card.
- AI copy: Netlify Function `netlify/functions/generate.mjs` generates 3 greeting options weaving in the sender's personal detail into all 3. It supports multiple OpenAI-compatible providers, picked by whichever key is set, in this priority: **Inception Mercury 3** (`INCEPTION_API_KEY`, model `mercury-3` — what the live deployment currently uses), **Nebius Token Factory** (`NEBIUS_API_KEY`, `https://api.tokenfactory.nebius.com/v1/chat/completions`, default model `Qwen/Qwen3-30B-A3B-Instruct-2507`), Groq (`GROQ_API_KEY`), and Gemini (`GEMINI_API_KEY`). Keys are read from environment variables only, never in code.
- Abuse guard: the function rate-limits per IP (6 requests / 10 minutes) with a daily per-instance circuit breaker (300/day). On any failure or limit, the frontend falls back to a local wording pool, so the card flow never breaks.

## Run
Deploy the folder to Netlify (publish `.`, functions `netlify/functions`) and set one provider key, e.g. `INCEPTION_API_KEY` or `NEBIUS_API_KEY`. Optional model overrides: `INCEPTION_MODEL`, `NEBIUS_MODEL`, `NEBIUS_BASE_URL`, `GROQ_MODEL`, `GEMINI_MODEL`.
