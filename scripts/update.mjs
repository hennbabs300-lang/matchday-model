// Daily data refresh from SportyBet (run by GitHub Actions, or by hand: node scripts/update.mjs)
//  - appends finished results for our 8 leagues to model/sb_results.csv   (team names = site names)
//  - writes upcoming fixtures + SportyBet 1X2 odds to model/sb_fixtures.json
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { makeMatcher } from "../public/teams.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const RESULTS = path.join(ROOT, "model/sb_results.csv");
const FIXTURES = path.join(ROOT, "model/sb_fixtures.json");
const BASE = "https://www.sportybet.com/api/ng";
const TOURN = { "17": "EPL", "18": "CH", "8": "ESP", "23": "ITA", "35": "GER", "34": "FRA", "37": "NED", "238": "POR" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LDN = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
const LDN_T = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false });

async function get(p) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(BASE + p + (p.includes("?") ? "&" : "?") + "_t=" + Date.now(), { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (j.bizCode === 10000) return j.data;
    if (/rate/i.test(j.innerMsg || j.message || "")) { await sleep(3000 * (i + 1)); continue; }
    throw new Error(`SportyBet ${p.split("?")[0]}: ${j.innerMsg || j.message || r.status}`);
  }
  throw new Error("SportyBet rate limit");
}

const data = JSON.parse(fs.readFileSync(path.join(ROOT, "public/data.json"), "utf8"));
const match = {}; for (const l of data.leagues) match[l.id] = makeMatcher(Object.keys(l.teams));
const unmatched = new Set();
const name = (lg, n) => { const m = match[lg](n); if (!m) unmatched.add(`${lg}: ${n}`); return m; };

// ---------- results ----------
const have = fs.existsSync(RESULTS) ? fs.readFileSync(RESULTS, "utf8").trim().split("\n").slice(1) : [];
const seen = new Set(have.map(r => r.split(",").slice(0, 4).join(",")));
const lastDate = have.length ? have.map(r => r.split(",")[0]).sort().at(-1) : "2026-12-01";
const from = new Date(Date.parse(lastDate + "T00:00:00Z") - 86400000); // re-check the last day too
const today0 = Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const added = [];
for (let d = from.getTime(); d < today0 + 86400000; d += 86400000) {
  for (let page = 1; page <= 6; page++) {
    const r = await get(`/factsCenter/eventResultList?pageNum=${page}&pageSize=100&sportId=sr%3Asport%3A1&startTime=${d}&endTime=${d + 86399000}`);
    for (const T of r.tournaments || []) {
      const lg = TOURN[(T.id || "").split(":")[2]]; if (!lg) continue;
      for (const e of T.events || []) {
        if (!/ended/i.test(e.matchStatus || "") || !e.setScore) continue;
        const h = name(lg, e.homeTeamName), a = name(lg, e.awayTeamName); if (!h || !a) continue;
        const [hg, ag] = e.setScore.split(":").map(Number);
        const date = LDN.format(new Date(e.estimateStartTime));
        const key = [date, lg, h, a].join(",");
        if (seen.has(key)) continue; seen.add(key); added.push(`${key},${hg},${ag}`);
      }
    }
    if (!r.tournaments || page * 100 >= (r.totalNum || 0)) break;
    await sleep(400);
  }
  await sleep(400);
}
const rows = ["date,lg,home,away,hg,ag", ...have, ...added].join("\n") + "\n";
fs.writeFileSync(RESULTS, rows);
console.log(`results: +${added.length} (total ${have.length + added.length})`);

// ---------- fixtures ----------
const fixtures = [];
for (const [t, lg] of Object.entries(TOURN)) {
  const r = await get(`/factsCenter/pcUpcomingEvents?sportId=sr%3Asport%3A1&marketId=1&pageSize=100&pageNum=1&tournamentId=sr%3Atournament%3A${t}`);
  for (const T of r.tournaments || []) for (const e of T.events || []) {
    if (e.status !== 0) continue;
    const h = name(lg, e.homeTeamName), a = name(lg, e.awayTeamName); if (!h || !a) continue;
    const m = (e.markets || []).find(m => m.id == "1"); let mk = null;
    if (m) { const o = {}; for (const x of m.outcomes || []) o[x.desc.toLowerCase()] = 1 / parseFloat(x.odds);
      if (o.home && o.draw && o.away) { const s = o.home + o.draw + o.away; mk = [o.home, o.draw, o.away].map(v => Math.round(v / s * 1000) / 10); } }
    const d = new Date(e.estimateStartTime);
    fixtures.push({ lg, date: LDN.format(d), time: LDN_T.format(d), h, a, mk, eventId: e.eventId });
  }
  await sleep(400);
}
fs.writeFileSync(FIXTURES, JSON.stringify(fixtures, null, 0));
console.log(`fixtures: ${fixtures.length}`);
if (unmatched.size) console.log("UNMATCHED TEAM NAMES (add to public/teams.mjs ALIAS):\n  " + [...unmatched].join("\n  "));
