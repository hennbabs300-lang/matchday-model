# Matchday Model / CT Tips — notes for Claude

Owner: Eniola (hennbabs300-lang). Site: https://matchday-model.netlify.app · Telegram bot: @CT_Tips_bot.

## How data flows
- `.github/workflows/daily-update.yml` runs daily (and on demand): `node scripts/update.mjs` pulls finished results and
  upcoming fixtures for 8 leagues from SportyBet (unofficial endpoints, see `netlify/lib/sporty.mjs`), then
  `python model/build.py` refits the model (model/model2.py) and writes `public/data.json`. The site and bot read data.json from raw.githubusercontent.com, and netlify.toml `ignore`
  skips deploys for data-only commits (Netlify free credits ran out in Dec 2026 from daily deploys).
- History: openfootball (cloned in the workflow) + `model/fd/*.csv` (football-data, Oct–Dec 2026) + `model/sb_results.csv`.
- Team names: SportyBet → site names via `public/teams.mjs` (ALIAS). update.mjs prints UNMATCHED names; add them there.
- Live bot: `netlify/functions/{ask,telegram}.mjs` → `netlify/lib/shared.mjs`. Live odds cached 10 min in Netlify Blobs.
  Probabilities blend model 40% / SportyBet margin-free 60% (`W_MODEL` in public/engine.mjs); for model unders ≥78% the
  model weight is halved (backtest: model 80%+ unders landed ~71%). Overall unders are slightly UNDER-predicted (U3.5 62.9% vs 64.7%).
- "shortlist" = the owner's 10-step process (engine.mjs `shortlist`): weekend Fri–Mon fixtures → best pick per game
  (p ≥ 60%, odds ≥ 1.2) → factor scores 0–100 weighted form 30 / home-away 20 / H2H 15 / table 15 / goals 15 /
  availability 5 (rest days only; no injury feed) → keep ≥55, top 40 → drop poor SportyBet value → top 20.
  Data for it: `fh`/`fa` last 10, `h2h` last 8, per-league `st` (home/away splits, BTTS/over rates) from build.py.
- Scorecard: every slip/picks reply is booked as a SportyBet code and logged (Blobs store "picks"); graded on view at /api/record.

## Hosting
- Netlify (original, out of free credits until Jan 2027) and Vercel (Hobby, from 12 Dec 2026). Same code: Vercel entry
  points in `api/*.mjs` wrap `netlify/functions/*.mjs`; storage goes through `netlify/lib/store.mjs` (Netlify Blobs by
  default, Vercel Blob via `vercel-store.mjs` when BLOB_READ_WRITE_TOKEN is set; odds cache is in-memory on Vercel).
  The Telegram webhook points at whichever host last ran /api/setup.

## Model
Dixon-Coles Poisson, time-decay half-life 180d, per-(season, division) goal level, ridge 2.0. Chosen by backtest
(model/exp.py): 1X2 log loss 0.992, O2.5 log loss 0.682 on 615 games Oct–Dec 2026. Re-run exp.py before changing it.

## Rules
- Be honest about odds: always show the chance a slip lands. No "sure" wins.
- SportyBet rate-limits bursts: fetch leagues sequentially with pauses.
