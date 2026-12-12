// Matchday engine: model maths + request parser + slip builder.
// Runs in the browser (website chat) and in Netlify Functions (Telegram bot).
// Input: the data.json object. No dependencies.

const fact = n => { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; };
const pois = (k, l) => Math.exp(-l) * l ** k / fact(k);
export const pc = p => p < 0.01 ? (p * 100).toFixed(1) + "%" : Math.round(p * 100) + "%";
export const fo = o => o >= 100 ? Math.round(o).toString() : o >= 10 ? o.toFixed(1) : o.toFixed(2);

export const LEAGUE_WORDS = [
  ["EPL", ["premier league", "epl", "england", "english", "prem"]],
  ["CH", ["championship", "efl"]],
  ["ESP", ["la liga", "laliga", "spain", "spanish"]],
  ["ITA", ["serie a", "seriea", "italy", "italian"]],
  ["GER", ["bundesliga", "germany", "german"]],
  ["FRA", ["ligue 1", "ligue1", "france", "french"]],
  ["NED", ["eredivisie", "dutch", "holland", "netherlands"]],
  ["POR", ["primeira", "portugal", "portuguese", "liga portugal"]],
];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const norm = s => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9.' ]+/g, " ").replace(/\s+/g, " ").trim();

import { makeMatcher } from "./teams.mjs";
const LDN_D = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
const LDN_T = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false });

// turn SportyBet events into engine fixtures (only teams the model knows)
function liveFixtures(data, events) {
  const H = {}; for (const f of data.fixtures) H[f.lg + "|" + f.h + "|" + f.a] = f;
  const M = {}; for (const l of data.leagues) M[l.id] = makeMatcher(Object.keys(l.teams));
  const out = [];
  for (const e of events) {
    if (!M[e.lg]) continue;
    const h = M[e.lg](e.h), a = M[e.lg](e.a); if (!h || !a || h === a) continue;
    const d = new Date(e.start);
    const o = e.odds, mk = (o["1"] && o["X"] && o["2"]) ? (() => { const i = [o["1"], o["X"], o["2"]].map(x => 1 / x.odds), t = i[0] + i[1] + i[2]; return i.map(x => x / t * 100); })() : null;
    out.push({ lg: e.lg, date: LDN_D.format(d), time: LDN_T.format(d), start: e.start, h, a, sh: e.h, sa: e.a, eventId: e.eventId, sb: o, mk,
      fh: (H[e.lg + "|" + h + "|" + a] || {}).fh, fa: (H[e.lg + "|" + h + "|" + a] || {}).fa, h2h: (H[e.lg + "|" + h + "|" + a] || {}).h2h });
  }
  return out.sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
}

// SportyBet's implied probabilities with the bookie margin removed, per market
const W_MODEL = 0.4;
function marketProbs(sb) {
  const P = {}, inv = k => sb[k] ? 1 / sb[k].odds : null;
  const norm = keys => { const v = keys.map(inv); if (v.some(x => x == null)) return; const t = v.reduce((a, b) => a + b, 0); keys.forEach((k, i) => P[k] = v[i] / t); };
  norm(["1", "X", "2"]);
  if (P["1"] != null) { P["1X"] = P["1"] + P["X"]; P["X2"] = P["X"] + P["2"]; P["12"] = P["1"] + P["2"]; P["DNB1"] = P["1"] / (P["1"] + P["2"]); P["DNB2"] = P["2"] / (P["1"] + P["2"]); }
  for (const L of ["0.5", "1.5", "2.5", "3.5", "4.5"]) norm(["O" + L, "U" + L]);
  norm(["BTTSY", "BTTSN"]);
  return P;
}

// ---------- model ----------
function grid(l, h, a) {
  const [ah, dh] = l.teams[h], [aa, da] = l.teams[a];
  const L0 = l.lev || 0, lh = Math.exp(L0 + l.home + ah - da), la = Math.exp(L0 + aa - dh), r = l.rho, N = 10, g = [];
  let s = 0;
  for (let x = 0; x <= N; x++) { g[x] = []; for (let y = 0; y <= N; y++) {
    let p = pois(x, lh) * pois(y, la);
    if (x == 0 && y == 0) p *= 1 - lh * la * r; else if (x == 0 && y == 1) p *= 1 + lh * r;
    else if (x == 1 && y == 0) p *= 1 + la * r; else if (x == 1 && y == 1) p *= 1 - r;
    g[x][y] = p; s += p; } }
  for (let x = 0; x <= N; x++) for (let y = 0; y <= N; y++) g[x][y] /= s;
  return { lh, la, g };
}
const sum = (g, fn) => { let t = 0; for (let x = 0; x <= 10; x++) for (let y = 0; y <= 10; y++) if (fn(x, y)) t += g[x][y]; return t; };

// every selection the engine can pick, with model probability and fair odds
function selections(f, m) {
  const { g } = m, h = f.h, a = f.a, out = [];
  const add = (key, grp, label, p, odds) => out.push({ key, grp, label, p, o: odds || 1 / p });
  const H = sum(g, (x, y) => x > y), D = sum(g, (x, y) => x == y), A = 1 - H - D;
  add("1", "1x2", `${h} to win`, H); add("X", "1x2", "Draw", D); add("2", "1x2", `${a} to win`, A);
  add("1X", "dc", `${h} or draw`, H + D); add("X2", "dc", `${a} or draw`, D + A); add("12", "dc", "Either team wins", H + A);
  add("DNB1", "dnb", `${h} draw no bet`, H / (H + A), (H + A) / H); add("DNB2", "dnb", `${a} draw no bet`, A / (H + A), (H + A) / A);
  for (const L of [0.5, 1.5, 2.5, 3.5, 4.5]) {
    const u = sum(g, (x, y) => x + y <= L);
    add(`O${L}`, "goals", `Over ${L} goals`, 1 - u); add(`U${L}`, "goals", `Under ${L} goals`, u);
  }
  const bt = sum(g, (x, y) => x > 0 && y > 0);
  add("BTTSY", "btts", "Both teams to score", bt); add("BTTSN", "btts", "Not both teams to score", 1 - bt);
  add("H1.5", "team", `${h} over 1.5 goals`, sum(g, (x) => x >= 2)); add("A1.5", "team", `${a} over 1.5 goals`, sum(g, (x, y) => y >= 2));
  add("H0.5", "team", `${h} to score`, sum(g, (x) => x >= 1)); add("A0.5", "team", `${a} to score`, sum(g, (x, y) => y >= 1));
  return { list: out, H, D, A, bt };
}

export function prepare(data, events = null) {
  const LG = {}; for (const l of data.leagues) LG[l.id] = l;
  const live = !!(events && events.length);
  const fixtures = live ? liveFixtures(data, events) : data.fixtures;
  const fx = fixtures.map((f, i) => {
    const m = grid(LG[f.lg], f.h, f.a), s = selections(f, m);
    const MKT = live ? marketProbs(f.sb) : {};
    // bookie agreement for result markets
    for (const x of s.list) {
      x.q = x.p - 0.02; x.ok = true;
      if (f.mk && (x.grp == "1x2" || x.grp == "dc")) {
        const [mh, md, ma] = f.mk.map(v => v / 100);
        const b = { "1": mh, "X": md, "2": ma, "1X": mh + md, "X2": md + ma, "12": mh + ma }[x.key];
        x.bk = b; if (Math.abs(x.p - b) > 0.08) x.ok = false; x.q = (x.p + b) / 2 + 0.02;
      }
      if (x.key == "12") x.q -= 0.06;
      if (live) {
        x.sb = f.sb[x.key] || null; x.bo = x.sb ? x.sb.odds : null;
        const pm = MKT[x.key];
        if (pm != null) {                       // blend model with SportyBet's own (margin-free) price
          // backtest: the model's 80%+ unders landed ~71%, so trust the market more on those
          const w = /^U/.test(x.key) && x.p >= 0.78 ? W_MODEL / 2 : W_MODEL;
          x.pModel = x.p; x.pm = pm; x.p = w * x.p + (1 - w) * pm; x.o = 1 / x.p; x.ok = true;
          x.q = x.p - 0.02 - (x.key == "12" ? 0.06 : 0);
        }
        if (x.sb) { x.v = x.p * x.bo; x.q += 0.6 * (x.v - 1); }
      }
    }
    return { i, f, m, ...s, lg: LG[f.lg] };
  });
  return { data, LG, fx, live };
}

// ---------- parsing ----------
export function parse(text, today, now = "00:00") {
  const t = " " + norm(text) + " ";
  const q = { today, now, raw: text, kind: "help", target: null, legs: null, mode: "normal", groups: null, keys: null, leagues: null, exclude: [], days: null, team: null, n: null };
  const num = t.match(/(\d+(?:\.\d+)?)\s*(?:odds|odd|x)\b/) || t.match(/\bodds\s*(?:of\s*)?(\d+(?:\.\d+)?)/);
  if (num) { q.target = parseFloat(num[1]); q.kind = "slip"; }
  const legs = t.match(/\b(\d{1,2})\s*(?:games|game|legs|leg|matches|match|selections|folds?)\b/);
  if (legs) q.legs = parseInt(legs[1]);
  if (/\b(safe|safest|sure|banker|bankers|secure|low risk)\b/.test(t)) q.mode = "safe";
  if (/\b(risky|bold|big|high risk|crazy)\b/.test(t)) q.mode = "risky";
  // markets
  const G = new Set(), K = new Set();
  const ou = [...t.matchAll(/\b(over|under|o|u)\s*(\d)\.5\b/g)];
  for (const m of ou) K.add((m[1][0] == "o" ? "O" : "U") + m[2] + ".5");
  if (/\bgoals?\b/.test(t) && !ou.length) { G.add("goals"); G.add("team"); }
  if (/\b(btts|gg|ng|both teams)\b/.test(t)) G.add("btts");
  if (/\b(double chance|dc)\b/.test(t)) G.add("dc");
  if (/\b(dnb|draw no bet)\b/.test(t)) G.add("dnb");
  if (/\b(wins?|winners?|1x2|straight)\b/.test(t)) G.add("1x2");
  if (/\bdraws?\b/.test(t) && !/\bdraw no bet\b/.test(t) && !/\bor draw\b/.test(t)) K.add("X");
  if (G.size) q.groups = [...G]; if (K.size) q.keys = [...K];
  if (/\b(no|without|not|exclude|skip) unders?\b/.test(t)) q.noUnder = true;
  if (/\b(no|without|not|exclude|skip) overs?\b/.test(t)) q.noOver = true;
  if (/\bovers? only\b|\bonly overs?\b/.test(t)) { q.groups = ["goals", "team", "btts"]; q.noUnder = true; }
  if (/\bunders? only\b|\bonly unders?\b/.test(t)) { q.groups = ["goals"]; q.noOver = true; }
  // leagues
  const inc = [];
  for (const [id, words] of LEAGUE_WORDS) for (const w of words) {
    const re = new RegExp(`\\b(no|not|except|without|exclude|minus|skip)\\s+(?:the\\s+)?${w}\\b`);
    if (re.test(t)) { q.exclude.push(id); break; }
    if (new RegExp(`\\b${w}\\b`).test(t)) { inc.push(id); break; }
  }
  if (inc.length) q.leagues = inc;
  // days
  const d0 = new Date(today + "T12:00:00");
  const iso = d => { const z = new Date(d0); z.setDate(z.getDate() + d); return z.toISOString().slice(0, 10); };
  const ds = [];
  if (/\btoday|tonight\b/.test(t)) ds.push(iso(0));
  if (/\btomorrow|tmrw|tmr\b/.test(t)) ds.push(iso(1));
  if (/\bweekend\b/.test(t)) for (let k = 0; k < 7; k++) { const z = new Date(d0); z.setDate(z.getDate() + k); if ([0, 6].includes(z.getDay())) ds.push(iso(k)); }
  DAYS.forEach((name, wd) => { if (new RegExp(`\\b${name}|\\b${name.slice(0, 3)}\\b`).test(t)) for (let k = 0; k < 7; k++) { const z = new Date(d0); z.setDate(z.getDate() + k); if (z.getDay() == wd) { ds.push(iso(k)); break; } } });
  if (ds.length) q.days = [...new Set(ds)];
  // booking code: "check code ABC123" or just "ABC123"
  const cm = text.match(/\b(?:code|booking|check|load)\b[^A-Za-z0-9]*([A-Za-z0-9]{5,8})\b/i) || text.trim().match(/^([A-Za-z0-9]{5,8})$/);
  // split a code: "first 8 UNAA4G", "UNAA4G last 5", "split UNAA4G into 3"
  const sp = t.match(/\b(first|earliest|last|latest)\s+(\d{1,2})\b/), into = t.match(/\bsplit\b/) && (t.match(/\binto\s+(\d{1,2})\b/) || t.match(/\b(\d{1,2})\s*(?:parts?|codes?|slips?|ways?)\b/));
  if ((sp || /\bsplit\b/.test(t)) && !q.target) {
    const sc2 = text.match(/\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])([A-Za-z0-9]{5,8})\b/);
    if (sc2) { q.kind = "splitcode"; q.code = sc2[1].toUpperCase();
      if (sp) { q.take = /first|earliest/.test(sp[1]) ? "first" : "last"; q.n = parseInt(sp[2]); } else q.parts = into ? Math.max(2, Math.min(10, parseInt(into[1]))) : 2;
      return q; }
  }
  if (cm && /\d/.test(cm[1]) && /[A-Za-z]/.test(cm[1])) { q.kind = q.target ? "editcode" : "code"; q.code = cm[1].toUpperCase(); return q; }
  // "edit UNAA4G to 29 odds" / "UNAA4G 29 odds": a code anywhere plus a target
  const em = q.target && text.match(/\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])([A-Za-z0-9]{5,8})\b/);
  if (em && !/^\d+(odds?|x)$/i.test(em[1])) { q.kind = "editcode"; q.code = em[1].toUpperCase(); return q; }
  // the 10-step weekend shortlist
  const sl = t.match(/\b(shortlist|short list|deep analysis|full analysis|analy[sz]e (?:the )?(?:weekend|all|fixtures|everything)|weekend analysis|step by step)\b/);
  if (sl && !q.target) { q.kind = "shortlist"; const n = t.match(/\b(\d{1,2})\b/); q.n = n ? Math.min(25, Math.max(5, parseInt(n[1]))) : 20; return q; }
  // kinds without a target
  const vs = text.match(/(?:check|analy[sz]e|predict|what about)?\s*([A-Za-z' .-]{3,}?)\s+(?:v|vs|versus|against)\.?\s+([A-Za-z' .-]{3,})/i);
  if (!q.target && vs) { q.kind = "check"; q.team = [vs[1].replace(/^(check|analy[sz]e|predict|what about)\s+/i, "").trim(), vs[2].trim()]; return q; }
  const top = t.match(/\b(?:top|best)\s*(\d{1,2})\b/);
  if (!q.target && (top || /\b(picks?|tips?|best bets?|predictions?|sure games?|bankers?)\b/.test(t))) { q.kind = "picks"; q.n = top ? parseInt(top[1]) : 8; }
  if (!q.target && q.kind == "help" && (q.groups || q.keys || q.leagues || q.days)) { q.kind = "picks"; q.n = 8; }
  if (/\b(help|commands|what can you do|start)\b/.test(t) && q.kind == "help") q.kind = "help";
  return q;
}

// ---------- filtering ----------
function pool(E, q) {
  // no day named: prefer the next 3 days; the slip builder widens this if it can't reach the target
  const soon = !q.days && !q.wide ? (() => { const d = new Date(q.today + "T12:00:00"); d.setDate(d.getDate() + 2); return d.toISOString().slice(0, 10); })() : null;
  return E.fx.filter(F => (!soon || F.f.date <= soon) && (F.f.date > q.today || (F.f.date == q.today && (!F.f.time || F.f.time > q.now))) && (!q.days || q.days.includes(F.f.date)) && (!q.leagues || q.leagues.includes(F.f.lg)) && !q.exclude.includes(F.f.lg));
}
function allowed(x, q) {
  if (q.noUnder && (/^U/.test(x.key) || x.key == "BTTSN")) return false;
  if (q.noOver && (/^O/.test(x.key) || x.key == "BTTSY" || x.grp == "team")) return false;
  if (/^[OU](0|4)\.5$/.test(x.key) && !(q.keys || []).includes(x.key)) return false;
  if (q.keys && q.keys.includes(x.key)) return true;
  if (q.keys && !q.groups) return false;
  const gs = q.groups || ["1x2", "dc", "goals", "btts", "dnb", "team"];
  if (!q.groups && x.grp == "dnb") return false;
  return gs.includes(x.grp);
}

// ---------- slip builder ----------
export function buildSlip(E, q) {
  const T = q.target, P = pool(E, q);
  const cands = [];
  for (const F of P) for (const x of F.list) {
    if (!x.ok || !allowed(x, q)) continue;
    if (q.excludeIds && q.excludeIds.includes(F.f.eventId)) continue;
    if (E.live) { if (!x.sb || x.p < 0.45 || x.bo < 1.15 || x.v < 0.93) continue; cands.push({ F, x: { ...x, o: x.bo } }); continue; }
    if (x.p < 0.45 || x.o < 1.2) continue;
    cands.push({ F, x });
  }
  if (!cands.length) return { error: "No games match that. Try another day or league." };
  const per = { safe: 1.45, normal: 1.8, risky: 2.6 }[q.mode];
  let k0 = q.legs || Math.max(1, Math.round(Math.log(T) / Math.log(per)));
  const tries = q.legs ? [q.legs] : [k0, k0 + 1, k0 - 1, k0 + 2, k0 - 2, k0 + 3, k0 + 4].filter(k => k >= 1 && k <= 25);
  const L = Math.log(T); let best = null;
  for (const k of tries) {
    const o = T ** (1 / k), lo = o / 1.28, hi = o * 1.28;
    const band = cands.filter(c => c.x.o >= lo && c.x.o <= hi);
    const perM = {}; for (const c of band) if (!perM[c.F.i] || c.x.q > perM[c.F.i].x.q) perM[c.F.i] = c;
    const sel = Object.values(perM).sort((a, b) => b.x.q - a.x.q).slice(0, k);
    if (sel.length < k) continue;
    const lp = () => sel.reduce((t, c) => t + Math.log(c.x.o), 0);
    for (let n = 0; n < 120; n++) {
      const cur = Math.abs(lp() - L); if (cur < Math.log(1.05)) break;
      let sw = null;
      for (let j = 0; j < sel.length; j++) for (const c of band) {
        if (c.F.i !== sel[j].F.i && sel.some(s => s.F.i === c.F.i)) continue;
        if (c === sel[j]) continue;
        const d = Math.abs(lp() - Math.log(sel[j].x.o) + Math.log(c.x.o) - L); if (d >= cur - 1e-9) continue;
        const sc = (cur - d) * 1.2 + (c.x.q - sel[j].x.q) - Math.abs(Math.log(c.x.o / o)) * 0.3; if (!sw || sc > sw.sc) sw = { j, c, sc };
      }
      if (!sw) break; sel[sw.j] = sw.c;
    }
    const prod = Math.exp(lp());
    if (prod < T * 0.9 || prod > T * 1.3) continue;
    const score = Math.min(...sel.map(c => c.x.q)) - 0.05 * Math.abs(k - k0);
    if (!best || score > best.score) best = { sel: [...sel], prod, score };
    if (q.legs) break;
  }
  if (!best && !q.days && !q.wide) return buildSlip(E, { ...q, wide: true });
  if (!best) return { error: `Couldn't reach ${T} odds from these games. Try more games ("12 games"), more days, or more markets.` };
  best.sel.sort((a, b) => (a.F.f.date + (a.F.f.time || "")).localeCompare(b.F.f.date + (b.F.f.time || "")));
  const pAll = best.sel.reduce((t, c) => t * c.x.p, 1);
  return { legs: best.sel.map(c => ({ f: c.F.f, x: c.x })), odds: best.prod, p: E.live ? pAll : 1 / best.prod };
}

export function topPicks(E, q) {
  let P = pool(E, q); if (P.length < 6 && !q.days) P = pool(E, { ...q, wide: true });
  const out = [];
  for (const F of P) {
    const c = F.list.filter(x => x.ok && allowed(x, q) && x.p >= 0.5 && (E.live ? (x.sb && x.bo >= 1.2 && x.v >= 0.95) : x.o >= 1.25)).sort((a, b) => b.q - a.q)[0];
    if (c) out.push({ f: F.f, x: c });
  }
  return out.sort((a, b) => b.x.q - a.x.q).slice(0, q.n || 8);
}

// ---------- 10-step shortlist ----------
// Factor scores are 0-100 (50 = neutral) for how strongly each factor backs a pick.
export const WEIGHTS = { form: 0.30, venue: 0.20, h2h: 0.15, table: 0.15, goals: 0.15, avail: 0.05 };
const sc = x => Math.round(50 + 50 * Math.tanh(0.6 * x));
const avg = a => a.length ? a.reduce((t, v) => t + v, 0) / a.length : 0;
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);
function teamForm(L = []) {
  const g = L.map(r => ({ gf: r[3], ga: r[4], pts: r[3] > r[4] ? 3 : r[3] == r[4] ? 1 : 0, v: r[2], d: r[0] }));
  return { n: g.length, g, ppg: avg(g.map(x => x.pts)), gd: avg(g.map(x => x.gf - x.ga)), tot: avg(g.map(x => x.gf + x.ga)),
    tot5: avg(g.slice(0, 5).map(x => x.gf + x.ga)), scored: avg(g.map(x => x.gf > 0 ? 1 : 0)), conceded: avg(g.map(x => x.ga > 0 ? 1 : 0)),
    btts: avg(g.map(x => x.gf > 0 && x.ga > 0 ? 1 : 0)), over: L => avg(g.map(x => x.gf + x.ga > L ? 1 : 0)), last: g[0] && g[0].d };
}
function venue(st, home) {                     // season record at this venue
  if (!st) return null; const o = home ? 0 : 6, P = st[o]; if (P < 2) return null;
  return { P, ppg: (3 * st[o + 1] + st[o + 2]) / P, gf: st[o + 4] / P, ga: st[o + 5] / P };
}
const RESULT_SIDE = { "1": ["h", -0.25], "1X": ["h", 0.35], "2": ["a", -0.25], "X2": ["a", 0.35] };
const SHORT_KEYS = ["1", "2", "1X", "X2", "O1.5", "O2.5", "O3.5", "U2.5", "U3.5", "BTTSY", "BTTSN"];

function factorScores(F, x) {
  const f = F.f, l = F.lg, notes = [];
  const fH = teamForm(f.fh), fA = teamForm(f.fa);
  const stH = l.st && l.st[f.h], stA = l.st && l.st[f.a];
  const vH = venue(stH, true), vA = venue(stA, false);
  const T = l.table || [], pos = t => T.findIndex(r => r[0] == t) + 1, row = t => T.find(r => r[0] == t);
  const rH = row(f.h), rA = row(f.a);
  const H2 = (f.h2h || []).map(r => { const hs = r[1] == f.h ? r[3] : r[4], as = r[1] == f.h ? r[4] : r[3]; return { hs, as }; });
  const restH = fH.last ? daysBetween(fH.last, f.date) : 7, restA = fA.last ? daysBetween(fA.last, f.date) : 7;
  const S = {};
  const side = RESULT_SIDE[x.key];
  if (side) {
    const [s0, off] = side, sg = s0 == "h" ? 1 : -1;
    const fav = s0 == "h" ? fH : fA, opp = s0 == "h" ? fA : fH;
    S.form = sc((fav.ppg - opp.ppg) / 1.2 + (fav.gd - opp.gd) / 3 + off);
    S.venue = vH && vA ? sc(sg * ((vH.ppg - vA.ppg) / 1.2 + ((vH.gf - vH.ga) - (vA.gf - vA.ga)) / 3) + off) : 50;
    if (H2.length >= 2) { const w = H2.filter(r => sg * (r.hs - r.as) > 0).length, lo = H2.filter(r => sg * (r.hs - r.as) < 0).length;
      S.h2h = sc(1.5 * (w - lo) / H2.length + off); } else { S.h2h = 50; notes.push("little head-to-head history"); }
    if (rH && rA && rH[1] && rA[1]) { const n = T.length / 2, pd = (pos(f.a) - pos(f.h)) / n, gd = rH[7] / rH[1] - rA[7] / rA[1];
      S.table = sc(sg * (pd + gd / 1.5) + off); } else S.table = 50;
    S.goals = sc((fav.scored + opp.conceded - 1.4) * 2 + off / 2);
    S.avail = sc(sg * (restH - restA) / 4);
  } else {
    const isB = /^BTTS/.test(x.key), dir = /^U|BTTSN/.test(x.key) ? -1 : 1, L = isB ? null : parseFloat(x.key.slice(1));
    const rate = fm => isB ? fm.btts : fm.over(L);
    S.form = sc(dir * (isB ? (fH.scored * fA.scored - 0.5) * 3 : (avg([fH.tot5, fA.tot5]) - L) / 1.1));
    S.venue = vH && vA ? sc(dir * (isB ? (Math.min(vH.gf, vA.ga) + Math.min(vA.gf, vH.ga) - 2) : ((vH.gf + vH.ga + vA.gf + vA.ga) / 2 - L) / 1.1)) : 50;
    if (H2.length >= 2) S.h2h = sc(dir * (isB ? (avg(H2.map(r => r.hs > 0 && r.as > 0 ? 1 : 0)) - 0.5) * 3 : (avg(H2.map(r => r.hs + r.as)) - L) / 1.1));
    else { S.h2h = 50; notes.push("little head-to-head history"); }
    if (stH && stA && stH[0] + stH[6] && stA[0] + stA[6]) { const P = t => t[0] + t[6], idx = isB ? 12 : { 1.5: 13, 2.5: 14, 3.5: 15 }[L];
      S.table = sc(dir * ((stH[idx] / P(stH) + stA[idx] / P(stA)) / 2 - 0.5) * 3); } else S.table = 50;
    S.goals = sc(dir * ((rate(fH) + rate(fA)) / 2 - 0.5) * 3);
    S.avail = 50;
  }
  // risks for the final check
  for (const [t, r] of [[f.h, restH], [f.a, restA]]) if (r <= 3) notes.push(`${t} played ${r} day${r == 1 ? "" : "s"} ago`);
  if (fH.n < 5 || fA.n < 5) notes.push("small sample");
  const n = T.length;
  for (const t of [f.h, f.a]) { const p = pos(t); if (!p || !n) continue;
    if (p <= 2) notes.push(`${t} chasing the title (${p}${p == 1 ? "st" : "nd"})`);
    else if (p > n - 3) notes.push(`${t} fighting relegation`); }
  for (const k of ["h2h", "venue", "form"]) if (S[k] < 40) notes.push(`${{ h2h: "head to head", venue: "home/away record", form: "recent form" }[k]} points the other way`);
  const total = Object.entries(WEIGHTS).reduce((t, [k, w]) => t + w * S[k], 0);
  return { S, total: Math.round(total), notes };
}

export function shortlist(E, q) {
  // step 1: the weekend's fixtures (Fri-Mon), or the days asked for
  let days = q.days;
  if (!days) { days = []; const d0 = new Date(q.today + "T12:00:00");
    for (let k = 0; k < 7 && days.length < 4; k++) { const z = new Date(d0); z.setDate(z.getDate() + k); if ([5, 6, 0, 1].includes(z.getDay())) days.push(z.toISOString().slice(0, 10)); else if (days.length) break; } }
  const P = pool(E, { ...q, days });
  // steps 2-7 per fixture, per candidate pick; keep the pick the factors back most
  const scored = [];
  for (const F of P) {
    let best = null;
    for (const x of F.list) {
      if (!SHORT_KEYS.includes(x.key) || !x.ok || !allowed(x, { ...q, groups: null, keys: null })) continue;
      if (x.p < 0.6) continue;
      const odds = E.live ? x.bo : x.o; if (!odds || odds < 1.2) continue;
      const fs = factorScores(F, x);
      const rank = fs.total + 20 * (x.p - 0.6);
      if (!best || rank > best.rank) best = { F, x, odds, ...fs, rank };
    }
    if (best) scored.push(best);
  }
  // step 8: narrow down  -> step 9: rank by weighted score
  const passed = scored.filter(c => c.total >= 55).sort((a, b) => b.rank - a.rank).slice(0, 40);
  // step 10: check against the odds and drop the bad prices
  const final = passed.filter(c => !E.live || (c.x.v ?? 1) >= 0.93).slice(0, q.n || 20);
  return { fixtures: P.length, candidates: scored.length, passed: passed.length, final, days };
}

const ALIAS = { "spurs": "tottenham", "man utd": "man united", "manchester united": "man united", "united": "man united", "man city": "man city", "manchester city": "man city", "city": "man city", "forest": "nott'm forest", "nottingham": "nott'm forest", "villa": "aston villa", "palace": "crystal palace", "wolves": "wolves", "brighton": "brighton", "barca": "barcelona", "real": "real madrid", "atletico": "ath madrid", "athletic": "ath bilbao", "bilbao": "ath bilbao", "sociedad": "sociedad", "betis": "betis", "bayern": "bayern munich", "dortmund": "dortmund", "leipzig": "rb leipzig", "gladbach": "m'gladbach", "frankfurt": "ein frankfurt", "koln": "fc koln", "cologne": "fc koln", "psg": "paris sg", "paris saint germain": "paris sg", "inter milan": "inter", "ac milan": "milan", "juve": "juventus", "sporting": "sp lisbon", "braga": "sp braga", "psv": "psv eindhoven", "az": "az alkmaar" };
export function findMatch(E, a, b) {
  const s = v => { let n = norm(v).replace(/\b(fc|afc|cf|ac|sc|the)\b/g, "").trim(); return ALIAS[n] || n; };
  const A = s(a), B = s(b);
  const hit = (name, x) => { const n = s(name); return n.includes(x) || x.includes(n) || n.split(" ").some(w => w.length > 3 && x.includes(w)); };
  return E.fx.find(F => (hit(F.f.h, A) && hit(F.f.a, B)) || (hit(F.f.h, B) && hit(F.f.a, A)));
}

// ---------- replies (plain text for Telegram, same text in the web chat) ----------
const when = f => { const d = new Date(f.date + "T12:00:00"); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }) + (f.time ? " " + f.time : ""); };
export const HELP = `I build slips and picks from the Matchday Model. Try:
• "best 100 odds"
• "safest 5 odds today"
• "10 odds goals only, no Championship"
• "10 odds no unders" / "overs only"
• "3 odds Premier League tomorrow"
• "over 2.5 picks this weekend"
• "top 10 picks Serie A"
• "check Arsenal v Spurs"
• Paste a SportyBet code to rate it
• "UNAA4G 29 odds" to edit a code up/down to 29 odds
• "first 8 UNAA4G" / "split UNAA4G into 3" to split a code by kick-off
• "shortlist" for the full 10-step weekend analysis (top 20)
• "record" to see how the picks have done
Prices are the model's fair odds. SportyBet will usually show a bit less.`;

export function reply(E, text, today, now) {
  const q = parse(text, today, now);
  if (q.kind == "help") return { text: HELP, q };
  if (q.kind == "check") {
    const F = findMatch(E, q.team[0], q.team[1]);
    if (!F) return { text: `I couldn't find ${q.team[0]} v ${q.team[1]} in this week's fixtures.`, q };
    const g = F.m.g, cs = []; for (let x = 0; x <= 5; x++) for (let y = 0; y <= 5; y++) cs.push([x, y, g[x][y]]); cs.sort((a, b) => b[2] - a[2]);
    const pick = k => F.list.find(x => x.key == k);
    const lines = [`${F.f.h} v ${F.f.a} · ${when(F.f)} · ${F.lg.name}`, `Expected goals ${F.m.lh.toFixed(1)}–${F.m.la.toFixed(1)}`, "",
      `1X2: ${pc(F.H)} / ${pc(F.D)} / ${pc(F.A)}  (fair ${fo(1 / F.H)} / ${fo(1 / F.D)} / ${fo(1 / F.A)})`,
      `Double chance: 1X ${pc(F.H + F.D)} · X2 ${pc(F.D + F.A)}`,
      `Over 1.5 ${pc(pick("O1.5").p)} · Over 2.5 ${pc(pick("O2.5").p)} · Under 3.5 ${pc(pick("U3.5").p)}`,
      `Both teams to score ${pc(F.bt)}`,
      `Correct score: ${cs.slice(0, 3).map(([x, y, p]) => `${x}-${y} (${pc(p)})`).join(", ")}`];
    if (F.f.mk) lines.push(`Bookies: ${Math.round(F.f.mk[0])}% / ${Math.round(F.f.mk[1])}% / ${Math.round(F.f.mk[2])}%`);
    const best = F.list.filter(x => x.ok && x.o >= 1.25 && x.p >= 0.55 && !/^[OU](0|4)/.test(x.key)).sort((a, b) => b.q - a.q)[0];
    if (best) lines.push("", `Best pick: ${best.label} · ${pc(best.p)} · fair ${fo(best.o)}`);
    return { text: lines.join("\n"), q, match: F };
  }
  if (q.kind == "code") return { text: "", q };
  if (q.kind == "shortlist") {
    const R = shortlist(E, q);
    if (!R.final.length) return { text: "No fixtures passed the checks for those days. Try \"shortlist\" closer to the weekend.", q };
    const lines = [`🔎 Shortlist ${R.days.map(d => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })).join(", ")}`,
      `${R.fixtures} fixtures checked → ${R.passed} passed → top ${R.final.length}`,
      `Score = form 30 · home/away 20 · H2H 15 · table 15 · goals 15 · availability 5`, ""];
    R.final.forEach((c, n) => {
      const v = E.live && c.x.v != null ? (c.x.v >= 1.03 ? " ✅ value" : " ➖ fair price") : "";
      const vs = E.live && c.x.pm != null ? ` (SportyBet thinks ${pc(c.x.pm)})` : "";
      lines.push(`${n + 1}. ${c.F.f.h} v ${c.F.f.a} · ${when(c.F.f)} · ${c.F.lg.name}`,
        `   ${c.x.label} @ ${fo(c.odds)} · ${pc(c.x.p)}${vs}${v}`,
        `   ${c.total}/100 · F${c.S.form} HA${c.S.venue} H2H${c.S.h2h} T${c.S.table} G${c.S.goals} A${c.S.avail}`);
      if (c.notes.length) lines.push(`   ⚠️ ${c.notes.slice(0, 2).join("; ")}`);
    });
    const allP = R.final.reduce((t, c) => t * c.x.p, 1);
    lines.push("", `Each pick lands about ${pc(avg(R.final.map(c => c.x.p)))} of the time on average. Even the best ones lose. All ${R.final.length} together would land about ${pc(allP)}: don't put them all in one slip.`,
      `Team news isn't in the data (injuries, suspensions). Check line-ups before you stake; availability here only uses rest days.`);
    return { text: lines.join("\n"), q, short: R };
  }
  if (q.kind == "picks") {
    const P = topPicks(E, q);
    if (!P.length) return { text: "No strong picks for that filter. Try another day or league.", q };
    const price = x => E.live ? `SportyBet ${fo(x.bo)} (fair ${fo(x.o)})` : `fair ${fo(x.o)}`;
    return { text: [`Top ${P.length} picks:`, ...P.map((c, n) => `${n + 1}. ${c.f.h} v ${c.f.a} (${when(c.f)})\n   ${c.x.label} · ${pc(c.x.p)} · ${price(c.x)}`)].join("\n"), q, picks: P };
  }
  const S = buildSlip(E, q);
  if (S.error) return { text: S.error, q };
  const one = Math.round(1 / S.p);
  const head = `🎯 ${fo(S.odds)} ${E.live ? "SportyBet " : ""}odds · ${S.legs.length} game${S.legs.length > 1 ? "s" : ""} · lands about 1 in ${one} (${pc(S.p)})`;
  const body = S.legs.map((l, n) => `${n + 1}. ${l.f.h} v ${l.f.a} (${when(l.f)})\n   ${l.x.label} @ ${fo(l.x.o)} · ${pc(l.x.p)}`);
  const warn = S.odds >= 30 ? `\n⚠️ Big odds = long shot. Stake only what you'd happily lose.` : "";
  const foot = E.live ? `Odds are SportyBet's live prices. % blends the model with SportyBet's own prices.${warn}` : `Fair odds from the model. SportyBet will usually pay a little less.${warn}`;
  return { text: [head, ...body, "", foot].join("\n"), q, slip: S };
}

// edit a loaded code towards a target: keep good legs, drop started/poor ones, top up with model picks
export function editCode(E, loaded, q) {
  const T = q.target, byId = {}; for (const F of E.fx) if (F.f.eventId) byId[F.f.eventId] = F;
  const kept = [], dropped = [];
  for (const l of loaded.legs) {
    const started = /ended|live|started|progress|half/i.test(l.status || "") && !/not start/i.test(l.status || "");
    if (started) { dropped.push({ l, why: "already started" }); continue; }
    const F = byId[l.eventId], x = F && l.key ? F.list.find(s => s.key == l.key) : null;
    if (x) { const v = x.p * l.odds;
      if (v < 0.93) { dropped.push({ l, why: `model ${pc(x.p)}, worth ${fo(1 / x.p)} not ${fo(l.odds)}` }); continue; }
      kept.push({ l, p: x.p, rated: true, q: x.p + 0.6 * (v - 1) });
    } else kept.push({ l, p: 0.93 / l.odds, rated: false, q: 0.93 / l.odds - 0.1 });   // unrated: assume bookie price minus margin
  }
  // too much odds already: drop the weakest kept legs
  kept.sort((a, b) => b.q - a.q);
  let ko = kept.reduce((t, k) => t * k.l.odds, 1);
  while (kept.length && ko > T * 1.3) { const k = kept.pop(); ko /= k.l.odds; dropped.push({ l: k.l, why: "too much odds for your target" }); }
  let added = [], note = "";
  const R = T / ko;
  if (R >= 1.15) {
    const S = buildSlip(E, { ...q, kind: "slip", target: R, legs: null, excludeIds: [...kept.map(k => k.l.eventId), ...loaded.legs.map(l => l.eventId)] });
    if (S.error) note = `Couldn't top up to ${fo(T)} from the remaining games (${S.error})`; else added = S.legs;
  }
  const odds = ko * added.reduce((t, a) => t * a.x.o, 1);
  const p = kept.reduce((t, k) => t * k.p, 1) * added.reduce((t, a) => t * a.x.p, 1);
  return { kept, dropped, added, odds, p, note, unrated: kept.filter(k => !k.rated).length };
}
export function editText(E, loaded, R, T) {
  const lines = [`✏️ Code ${loaded.code} → aiming for ${fo(T)} odds`, ""];
  if (R.kept.length) { lines.push(`Kept ${R.kept.length}:`); R.kept.forEach(k => lines.push(`• ${k.l.h} v ${k.l.a}: ${k.l.outcome}${k.l.specifier ? " " + k.l.specifier.replace("total=", "") : ""} @ ${fo(k.l.odds)}${k.rated ? ` · ${pc(k.p)}` : " · not rated"}`)); }
  if (R.dropped.length) { lines.push("", `Removed ${R.dropped.length}:`); R.dropped.forEach(d => lines.push(`• ${d.l.h} v ${d.l.a}: ${d.l.outcome} @ ${fo(d.l.odds)} (${d.why})`)); }
  if (R.added.length) { lines.push("", `Added ${R.added.length}:`); R.added.forEach(a => lines.push(`• ${a.f.h} v ${a.f.a} (${when(a.f)}): ${a.x.label} @ ${fo(a.x.o)} · ${pc(a.x.p)}`)); }
  if (R.note) lines.push("", R.note);
  lines.push("", `New total ${fo(R.odds)} odds · ${R.kept.length + R.added.length} games · lands about 1 in ${Math.max(1, Math.round(1 / R.p))} (${pc(R.p)})`);
  if (R.unrated) lines.push(`${R.unrated} kept leg${R.unrated > 1 ? "s are" : " is"} a market or league the model doesn't cover, so its chance is a guess from SportyBet's price.`);
  if (R.odds >= 30) lines.push("⚠️ Big odds = long shot. Stake only what you'd happily lose.");
  return lines.join("\n");
}

// split a loaded code by kick-off time (games already started are left out)
export function splitCode(loaded, q) {
  const now = Date.now(), byGame = {};
  for (const l of loaded.legs) (byGame[l.eventId] = byGame[l.eventId] || []).push(l);
  const games = Object.values(byGame).sort((a, b) => (a[0].start || 0) - (b[0].start || 0));
  const live = games.filter(g => !(g[0].start && g[0].start < now) && !(/ended|live|progress|half/i.test(g[0].status || "") && !/not start/i.test(g[0].status || "")));
  const skipped = games.length - live.length;
  let parts;
  if (q.take) parts = [q.take == "first" ? live.slice(0, q.n) : live.slice(-q.n)];
  else { const k = Math.min(q.parts, live.length), size = Math.ceil(live.length / k); parts = []; for (let i = 0; i < live.length; i += size) parts.push(live.slice(i, i + size)); }
  return { parts: parts.filter(p => p.length).map(p => ({ games: p, legs: p.flat(), odds: p.flat().reduce((t, l) => t * (l.odds || 1), 1) })), skipped, total: games.length };
}
export function splitText(loaded, S, q) {
  const tm = ms => ms ? new Date(ms).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const lines = [`✂️ Code ${loaded.code}: ${S.total} games` + (q.take ? ` → ${q.take} ${q.n} by kick-off` : ` → ${S.parts.length} codes by kick-off`)];
  if (S.skipped) lines.push(`${S.skipped} game${S.skipped > 1 ? "s have" : " has"} already started and ${S.skipped > 1 ? "were" : "was"} left out.`);
  if (q.take && S.parts[0] && S.parts[0].games.length < q.n) lines.push(`Only ${S.parts[0].games.length} games left to take.`);
  return lines;
}

// rate a loaded SportyBet booking code against the model
export function rateCode(E, loaded) {
  const byId = {}; for (const F of E.fx) if (F.f.eventId) byId[F.f.eventId] = F;
  const lines = [`📋 Code ${loaded.code} · ${loaded.legs.length} selection${loaded.legs.length == 1 ? "" : "s"}`];
  let odds = 1, p = 1, rated = 0, bad = 0;
  loaded.legs.forEach((l, n) => {
    odds *= l.odds || 1;
    const F = byId[l.eventId];
    const x = F && l.key ? F.list.find(s => s.key == l.key) : null;
    const pick = `${l.market}${l.specifier ? " " + l.specifier.replace("total=", "") : ""}: ${l.outcome} @ ${fo(l.odds)}`;
    let verdict;
    if (/ended|live|started/i.test(l.status || "") && !/not start/i.test(l.status || "")) verdict = `(${l.status})`;
    else if (!x) verdict = l.lg ? "not rated (market the model doesn't cover)" : "not rated (league not covered)";
    else { rated++; p *= x.p; const v = x.p * l.odds;
      verdict = v >= 1.03 ? `✅ value · model ${pc(x.p)}, fair ${fo(x.o)}` : v >= 0.93 ? `➖ fair · model ${pc(x.p)}, fair ${fo(x.o)}` : `❌ avoid · model ${pc(x.p)}, fair ${fo(x.o)}`;
      if (v < 0.93) bad++; }
    lines.push(`${n + 1}. ${l.h} v ${l.a}\n   ${pick}\n   ${verdict}`);
  });
  lines.push("", `Total ${fo(odds)} odds.` + (rated == loaded.legs.length && rated ? ` Model chance it lands: ${pc(p)} (about 1 in ${Math.round(1 / p)}).` : ` ${rated} of ${loaded.legs.length} legs rated.`));
  if (bad) lines.push(`${bad} leg${bad > 1 ? "s are" : " is"} priced worse than the model thinks. Consider swapping ${bad > 1 ? "them" : "it"} out.`);
  if (loaded.unavailable) lines.push(`${loaded.unavailable} selection(s) in this code are no longer available.`);
  return lines.join("\n");
}
