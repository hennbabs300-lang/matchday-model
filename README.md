# Matchday Model

Football predictions site + "Ask the model" assistant (website chat and Telegram bot).

## Layout
- `public/` – the website (index.html, engine.mjs, data.json)
- `netlify/functions/ask.mjs` – `GET /api/ask?q=best+100+odds`
- `netlify/functions/telegram.mjs` – Telegram webhook at `/api/telegram`
- `netlify/lib/shared.mjs` – loads data.json for the functions
- `model/` – Python model (fit + weekly build). Output goes to `public/data.json`.

## Deploy (once)
1. Push this folder to a GitHub repo.
2. Netlify → Add new project → Import from GitHub → pick the repo. Build command: (none). Publish directory: `public`.
3. Every push to GitHub redeploys the site.

## Telegram bot (once)
1. In Telegram, message @BotFather → `/newbot` → copy the token.
2. Netlify → Project configuration → Environment variables → add
   - `TELEGRAM_BOT_TOKEN` = the token
   - `TELEGRAM_SECRET` = any long random word you make up
3. Redeploy, then open this link in a browser once (fill in the three parts):
   `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<your-site>.netlify.app/api/telegram&secret_token=<TELEGRAM_SECRET>`
   It should reply `"ok":true`. Message your bot "help".

## SportyBet (live odds + booking codes)
`netlify/lib/sporty.mjs` calls the same endpoints sportybet.com uses (unofficial, may change):
- odds: `GET /api/ng/factsCenter/pcUpcomingEvents?...&tournamentId=sr:tournament:N`
- load a code: `GET /api/ng/orders/share/CODE`
- create a code: `POST /api/ng/orders/share` with `{selections:[{eventId,marketId,specifier,outcomeId}]}`

When SportyBet is reachable, slips use SportyBet's odds, probabilities are a 40/60 blend of the model
and SportyBet's margin-free prices, and every slip comes with a booking code. If SportyBet can't be reached,
the assistant falls back to model-only prices and says so.

## What the assistant understands
"best 100 odds", "safest 5 odds today", "10 odds goals only, no Championship",
"3 odds Premier League tomorrow", "over 2.5 picks this weekend", "top 10 picks Serie A",
"20 odds 6 games", "check Spurs v Arsenal", "check code AB12CD" (or just paste a code).
