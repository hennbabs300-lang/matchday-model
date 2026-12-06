// Scorecard: log every slip / pick list the bot sends, grade them from SportyBet results.
// Storage: Netlify Blobs (store "picks"). Each entry is keyed by time + booking code.
import { getStore } from "@netlify/blobs";
import { loadRaw } from "./sporty.mjs";

const store = () => getStore("picks");

export async function logEntry(kind, code, query, legs, totalOdds, p) {
  if (!code) return;
  const ts = Date.now();
  await store().setJSON(`e/${ts}-${code}`, {
    kind, code, query, ts, totalOdds, p,
    legs: legs.map(l => ({ eventId: l.eventId, key: l.key, label: l.label, h: l.h, a: l.a, lg: l.lg, odds: l.odds, p: l.p, start: l.start })),
    graded: false,
  });
}

// settle one selection from a final score
export function settle(key, hg, ag) {
  const t = hg + ag;
  if (key == "1") return hg > ag ? "won" : "lost";
  if (key == "X") return hg == ag ? "won" : "lost";
  if (key == "2") return ag > hg ? "won" : "lost";
  if (key == "1X") return hg >= ag ? "won" : "lost";
  if (key == "X2") return ag >= hg ? "won" : "lost";
  if (key == "12") return hg != ag ? "won" : "lost";
  if (key == "DNB1") return hg == ag ? "void" : hg > ag ? "won" : "lost";
  if (key == "DNB2") return hg == ag ? "void" : ag > hg ? "won" : "lost";
  if (key == "BTTSY") return hg > 0 && ag > 0 ? "won" : "lost";
  if (key == "BTTSN") return hg > 0 && ag > 0 ? "lost" : "won";
  const m = /^([OU])(\d+\.5)$/.exec(key || "");
  if (m) { const L = parseFloat(m[2]); return (m[1] == "O" ? t > L : t < L) ? "won" : "lost"; }
  return null;
}

// grade every entry whose games should be over (start + 2h30)
export async function gradeAll() {
  const s = store(); const { blobs } = await s.list({ prefix: "e/" });
  const entries = [];
  for (const b of blobs) {
    const e = await s.get(b.key, { type: "json" }); if (!e) continue;
    if (!e.graded && e.legs.every(l => Date.now() > l.start + 150 * 60 * 1000)) {
      try {
        const raw = await loadRaw(e.code);
        const score = {}; for (const o of raw.outcomes || []) if (/ended/i.test(o.matchStatus || "") && o.setScore) score[o.eventId] = o.setScore.split(":").map(Number);
        let done = true;
        for (const l of e.legs) {
          if (l.result) continue;
          const sc = score[l.eventId];
          if (!sc) { if (Date.now() > l.start + 48 * 3600 * 1000) l.result = "unknown"; else done = false; continue; }
          l.score = sc; l.result = settle(l.key, sc[0], sc[1]) || "unknown";
        }
        if (done) { e.graded = true; e.won = e.legs.every(l => l.result == "won" || l.result == "void"); }
        await s.setJSON(b.key, e);
      } catch (err) { /* code may have expired; leave for next time */ }
    }
    entries.push(e);
  }
  return entries;
}

const band = o => o < 1.4 ? "under 1.40" : o < 1.8 ? "1.40–1.79" : o < 2.5 ? "1.80–2.49" : "2.50+";
const group = k => /^[OU]/.test(k) ? "Over/Under" : /^BTTS/.test(k) ? "Both teams to score" : /^(1X|X2|12)$/.test(k) ? "Double chance" : /^DNB/.test(k) ? "Draw no bet" : "1X2";

export function summarise(entries) {
  const legs = [], seen = new Set();
  for (const e of entries) for (const l of e.legs) {
    if (!l.result || l.result == "unknown") continue;
    const id = l.eventId + "|" + l.key; if (seen.has(id)) continue; seen.add(id); // count each pick once
    legs.push(l);
  }
  const agg = by => { const out = {};
    for (const l of legs) { const k = by(l), a = out[k] || (out[k] = { n: 0, won: 0, void: 0, exp: 0, profit: 0 });
      a.n++; if (l.result == "won") { a.won++; a.profit += l.odds - 1; } else if (l.result == "void") a.void++; else a.profit -= 1; a.exp += l.p || 0; }
    return out; };
  const slips = entries.filter(e => e.kind == "slip" && e.graded);
  return {
    legs: legs.length, won: legs.filter(l => l.result == "won").length,
    expected: legs.reduce((t, l) => t + (l.p || 0), 0),
    profit: legs.reduce((t, l) => t + (l.result == "won" ? l.odds - 1 : l.result == "void" ? 0 : -1), 0),
    byMarket: agg(l => group(l.key)), byOdds: agg(l => band(l.odds)),
    slips: slips.length, slipsWon: slips.filter(e => e.won).length, slipsExpected: slips.reduce((t, e) => t + (e.p || 0), 0),
    pending: entries.filter(e => !e.graded).length,
  };
}

export function recordText(S) {
  if (!S.legs) return `📊 CT Tips record\nNo graded picks yet. Results show here once games the bot picked have finished.${S.pending ? `\n${S.pending} slip(s) waiting for results.` : ""}`;
  const pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
  const lines = [`📊 CT Tips record`, `Picks graded: ${S.legs} · won ${S.won} (${pct(S.won, S.legs)}) · model expected ${pct(S.expected, S.legs)}`,
    `Flat ₦1,000 on every pick at SportyBet odds: ${S.profit >= 0 ? "+" : "−"}₦${Math.round(Math.abs(S.profit) * 1000).toLocaleString("en-GB")}`];
  if (S.slips) lines.push(`Slips: ${S.slipsWon} of ${S.slips} landed (model expected about ${S.slipsExpected.toFixed(1)})`);
  lines.push("", "By market:");
  for (const [k, a] of Object.entries(S.byMarket)) lines.push(`• ${k}: ${a.won}/${a.n - a.void} (${pct(a.won, a.n - a.void)})`);
  lines.push("", "By odds:");
  for (const [k, a] of Object.entries(S.byOdds)) lines.push(`• ${k}: ${a.won}/${a.n - a.void} (${pct(a.won, a.n - a.void)})`);
  if (S.pending) lines.push("", `${S.pending} slip(s) still waiting for results.`);
  return lines.join("\n");
}
