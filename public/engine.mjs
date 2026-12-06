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

// ---------- model ----------
function grid(l, h, a) {
  const [ah, dh] = l.teams[h], [aa, da] = l.teams[a];
  const lh = Math.exp(l.home + ah - da), la = Math.exp(aa - dh), r = l.rho, N = 10, g = [];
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

export function prepare(data) {
  const LG = {}; for (const l of data.leagues) LG[l.id] = l;
  const fx = data.fixtures.map((f, i) => {
    const m = grid(LG[f.lg], f.h, f.a), s = selections(f, m);
    // bookie agreement for result markets
    for (const x of s.list) {
      x.q = x.p - 0.02; x.ok = true;
      if (f.mk && (x.grp == "1x2" || x.grp == "dc")) {
        const [mh, md, ma] = f.mk.map(v => v / 100);
        const b = { "1": mh, "X": md, "2": ma, "1X": mh + md, "X2": md + ma, "12": mh + ma }[x.key];
        x.bk = b; if (Math.abs(x.p - b) > 0.08) x.ok = false; x.q = (x.p + b) / 2 + 0.02;
      }
      if (x.key == "12") x.q -= 0.06;
    }
    return { i, f, m, ...s, lg: LG[f.lg] };
  });
  return { data, LG, fx };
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
  return E.fx.filter(F => (F.f.date > q.today || (F.f.date == q.today && (!F.f.time || F.f.time > q.now))) && (!q.days || q.days.includes(F.f.date)) && (!q.leagues || q.leagues.includes(F.f.lg)) && !q.exclude.includes(F.f.lg));
}
function allowed(x, q) {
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
  if (!best) return { error: `Couldn't reach ${T} odds from these games. Try more games ("12 games"), more days, or more markets.` };
  best.sel.sort((a, b) => (a.F.f.date + (a.F.f.time || "")).localeCompare(b.F.f.date + (b.F.f.time || "")));
  return { legs: best.sel.map(c => ({ f: c.F.f, x: c.x })), odds: best.prod, p: 1 / best.prod };
}

export function topPicks(E, q) {
  const P = pool(E, q), out = [];
  for (const F of P) {
    const c = F.list.filter(x => x.ok && allowed(x, q) && x.o >= 1.25 && x.p >= 0.5).sort((a, b) => b.q - a.q)[0];
    if (c) out.push({ f: F.f, x: c });
  }
  return out.sort((a, b) => b.x.q - a.x.q).slice(0, q.n || 8);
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
• "3 odds Premier League tomorrow"
• "over 2.5 picks this weekend"
• "top 10 picks Serie A"
• "check Arsenal v Spurs"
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
  if (q.kind == "picks") {
    const P = topPicks(E, q);
    if (!P.length) return { text: "No strong picks for that filter. Try another day or league.", q };
    return { text: [`Top ${P.length} picks:`, ...P.map((c, n) => `${n + 1}. ${c.f.h} v ${c.f.a} (${when(c.f)})\n   ${c.x.label} · ${pc(c.x.p)} · fair ${fo(c.x.o)}`)].join("\n"), q, picks: P };
  }
  const S = buildSlip(E, q);
  if (S.error) return { text: S.error, q };
  const one = Math.round(1 / S.p);
  const head = `🎯 ${fo(S.odds)} odds · ${S.legs.length} game${S.legs.length > 1 ? "s" : ""} · lands about 1 in ${one} (${pc(S.p)})`;
  const body = S.legs.map((l, n) => `${n + 1}. ${l.f.h} v ${l.f.a} (${when(l.f)})\n   ${l.x.label} @ ${fo(l.x.o)} · ${pc(l.x.p)}`);
  const warn = S.odds >= 30 ? `\n⚠️ Big odds = long shot. Stake only what you'd happily lose.` : "";
  return { text: [head, ...body, "", `Fair odds from the model. SportyBet will usually pay a little less.${warn}`].join("\n"), q, slip: S };
}
