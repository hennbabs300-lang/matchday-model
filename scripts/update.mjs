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

// SportyBet rate-limits bursts: one request at a time, ~2.5s apart, patient back-off on "rate limit"
let lastCall = 0;
async function get(p) {
  const waits = [20000, 45000, 90000];
  for (let i = 0; ; i++) {
    const gap = Date.now() - lastCall; if (gap < 2500) await sleep(2500 - gap);
    lastCall = Date.now();
    const r = await fetch(BASE + p + (p.includes("?") ? "&" : "?") + "_t=" + Date.now(), { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (j.bizCode === 10000) return j.data;
    const msg = j.innerMsg || j.message || String(r.status);
    if (/rate/i.test(msg) && i < waits.length) { console.log(`rate limited, waiting ${waits[i] / 1000}s`); await sleep(waits[i]); continue; }
    throw new Error(`SportyBet ${p.split("?")[0]}: ${msg}`);
  }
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
let resultsOk = true;
try {
for (let d = from.getTime(); d < today0 + 86400000; d += 86400000) {
  const found = new Set();
  for (let page = 1; page <= 4; page++) {
    const r = await get(`/factsCenter/eventResultList?pageNum=${page}&pageSize=100&sportId=sr%3Asport%3A1&startTime=${d}&endTime=${d + 86399000}`);
    for (const T of r.tournaments || []) {
      const lg = TOURN[(T.id || "").split(":")[2]]; if (!lg) continue;
      found.add(lg);
      for (const e of T.events || []) {
        if (!/ended/i.test(e.matchStatus || "") || !e.setScore) continue;
        const h = name(lg, e.homeTeamName), a = name(lg, e.awayTeamName); if (!h || !a) continue;
        const [hg, ag] = e.setScore.split(":").map(Number);
        const date = LDN.format(new Date(e.estimateStartTime));
        const key = [date, lg, h, a].join(",");
        if (seen.has(key)) continue; seen.add(key); added.push(`${key},${hg},${ag}`);
      }
    }
    // our leagues are listed near the top; stop once the page has none of them left to find
    if (!r.tournaments || page * 100 >= (r.totalNum || 0)) break;
    if (!(r.tournaments || []).some(T => TOURN[(T.id || "").split(":")[2]]) && found.size) break;
  }
}
} catch (e) { resultsOk = false; console.log("results step stopped early:", e.message); }
const rows = ["date,lg,home,away,hg,ag", ...have, ...added].join("\n") + "\n";
fs.writeFileSync(RESULTS, rows);
console.log(`results: +${added.length} (total ${have.length + added.length})`);

// ---------- fixtures ----------
const fixtures = []; let fixturesOk = true;
for (const [t, lg] of Object.entries(TOURN)) {
  let r; try { r = await get(`/factsCenter/pcUpcomingEvents?sportId=sr%3Asport%3A1&marketId=1&pageSize=100&pageNum=1&tournamentId=sr%3Atournament%3A${t}`); } catch (e) { fixturesOk = false; console.log(`fixtures ${lg} failed: ${e.message}`); continue; }
  for (const T of r.tournaments || []) for (const e of T.events || []) {
    if (e.status !== 0) continue;
    const h = name(lg, e.homeTeamName), a = name(lg, e.awayTeamName); if (!h || !a) continue;
    const m = (e.markets || []).find(m => m.id == "1"); let mk = null;
    if (m) { const o = {}; for (const x of m.outcomes || []) o[x.desc.toLowerCase()] = 1 / parseFloat(x.odds);
      if (o.home && o.draw && o.away) { const s = o.home + o.draw + o.away; mk = [o.home, o.draw, o.away].map(v => Math.round(v / s * 1000) / 10); } }
    const d = new Date(e.estimateStartTime);
    fixtures.push({ lg, date: LDN.format(d), time: LDN_T.format(d), h, a, mk, eventId: e.eventId });
  }
}
// only replace the fixture file if every league came through (otherwise keep yesterday's)
if (fixturesOk && fixtures.length) { fs.writeFileSync(FIXTURES, JSON.stringify(fixtures, null, 0)); console.log(`fixtures: ${fixtures.length}`); }
else console.log(`fixtures: kept previous file (${fixtures.length} fetched, some leagues failed)`);
if (!resultsOk && !fixturesOk) { console.log("SportyBet unreachable this run; nothing updated."); }
if (unmatched.size) console.log("UNMATCHED TEAM NAMES (add to public/teams.mjs ALIAS):\n  " + [...unmatched].join("\n  "));
