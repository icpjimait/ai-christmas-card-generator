# AI Christmas Card Generator

Pick a designer Christmas template, add a personal detail only you two know, get 3 AI-written greeting options, and share a beautiful card page or PNG.

**Live:** https://ai-christmas-card-generator.netlify.app

Built for Merry Shipmas (Open build + Nebius Power-Up).

## How it works
- Static frontend (`index.html`, `styles.css`, `app.js`) — template picker, bilingual UI (中文/English), live card preview, canvas PNG export, shareable card link, shuffle wording.
- AI copy: Netlify Function `netlify/functions/generate.mjs` calls **Nebius Token Factory** (`https://api.tokenfactory.nebius.com/v1/chat/completions`, OpenAI-compatible) with model `Qwen/Qwen3-30B-A3B-Instruct-2507` to generate 3 greeting options weaving in the sender's personal detail. Key is read from `NEBIUS_API_KEY` env var (never in code); on any failure the frontend falls back to a local wording pool.

## Run
Deploy the folder to Netlify (publish `.`, functions `netlify/functions`) and set `NEBIUS_API_KEY`.
