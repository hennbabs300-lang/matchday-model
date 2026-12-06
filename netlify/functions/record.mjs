// GET /api/record  → scorecard page (add ?json for raw numbers)
import { gradeAll, summarise } from "../lib/record.mjs";

export default async (req) => {
  let S; try { S = summarise(await gradeAll()); } catch (e) { return new Response("Scorecard unavailable: " + e.message, { status: 500 }); }
  if (new URL(req.url).searchParams.has("json")) return Response.json(S);
  const pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
  const naira = x => (x >= 0 ? "+" : "−") + "₦" + Math.round(Math.abs(x) * 1000).toLocaleString("en-GB");
  const rows = o => Object.entries(o).map(([k, a]) => `<tr><td>${k}</td><td>${a.won}/${a.n - a.void}</td><td>${pct(a.won, a.n - a.void)}</td><td>${pct(a.exp, a.n)}</td><td>${naira(a.profit)}</td></tr>`).join("");
  const html = `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CT Tips record</title>
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#141414;background:#fff}header{background:#d71920;color:#fff;padding:22px 16px}h1{margin:0;font-size:32px}
main{max-width:760px;margin:0 auto;padding:16px}.big{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:8px 0 18px}
.big div{border:1px solid #eee;border-radius:10px;padding:10px 12px}.big b{display:block;font-size:26px}.big span{font-size:13px;color:#666}
table{width:100%;border-collapse:collapse;font-size:15px;margin-bottom:18px}th,td{padding:7px 6px;border-bottom:1px solid #eee;text-align:right}th:first-child,td:first-child{text-align:left}th{font-size:13px;color:#666}
p.n{font-size:13.5px;color:#666}</style>
<header><h1>CT Tips record</h1><div>Every pick the bot has sent, graded from SportyBet results</div></header><main>
${S.legs ? `<div class="big"><div><b>${S.won}/${S.legs}</b><span>Picks won (${pct(S.won, S.legs)})</span></div><div><b>${pct(S.expected, S.legs)}</b><span>Model expected</span></div><div><b>${naira(S.profit)}</b><span>₦1,000 flat on every pick</span></div>${S.slips ? `<div><b>${S.slipsWon}/${S.slips}</b><span>Slips landed (expected ${S.slipsExpected.toFixed(1)})</span></div>` : ""}</div>
<h2>By market</h2><table><tr><th>Market</th><th>Won</th><th>Hit</th><th>Expected</th><th>Profit</th></tr>${rows(S.byMarket)}</table>
<h2>By odds</h2><table><tr><th>Odds</th><th>Won</th><th>Hit</th><th>Expected</th><th>Profit</th></tr>${rows(S.byOdds)}</table>` : "<p>No graded picks yet. Results appear once games the bot picked have finished.</p>"}
${S.pending ? `<p class="n">${S.pending} slip(s) waiting for results.</p>` : ""}
<p class="n">Each pick counts once even if it appeared in several slips. "Expected" is the model's own average chance for those picks: if hit rate keeps beating it, the model is underselling itself; if it keeps falling short, it's overconfident.</p></main></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
};
