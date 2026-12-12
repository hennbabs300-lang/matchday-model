// SportyBet Nigeria connector (unofficial endpoints used by sportybet.com itself).
//   odds:   GET  /api/ng/factsCenter/pcUpcomingEvents?...&tournamentId=sr:tournament:N
//   load:   GET  /api/ng/orders/share/CODE
//   book:   POST /api/ng/orders/share  {selections:[{eventId, marketId, specifier, outcomeId}]}
const BASE = "https://www.sportybet.com/api/ng";
const HEADERS = { "accept": "application/json", "content-type": "application/json" };
// Sportradar tournament ids → our league ids
export const TOURNAMENTS = { "17": "EPL", "18": "CH", "8": "ESP", "23": "ITA", "35": "GER", "34": "FRA", "37": "NED", "238": "POR" };

async function call(path, opts = {}) {
  const r = await fetch(BASE + path, { ...opts, headers: HEADERS });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { throw new Error(`SportyBet answered ${r.status} (not JSON)`); }
  if (j.bizCode !== 10000) throw new Error(`SportyBet: ${j.innerMsg || j.message || j.bizCode}`);
  return j.data;
}

// map a SportyBet market outcome to the engine's selection key
export function outcomeKey(marketId, specifier, desc) {
  const d = (desc || "").toLowerCase();
  if (marketId == "1") return { home: "1", draw: "X", away: "2" }[d];
  if (marketId == "10") return { "home or draw": "1X", "home or away": "12", "draw or away": "X2" }[d];
  if (marketId == "11") return { home: "DNB1", away: "DNB2" }[d];
  if (marketId == "29") return { yes: "BTTSY", no: "BTTSN" }[d];
  if (marketId == "18") { const m = /total=(\d+\.5)$/.exec(specifier || ""); if (!m) return null;
    return d.startsWith("over") ? "O" + m[1] : d.startsWith("under") ? "U" + m[1] : null; }
  return null;
}

function parseEvent(e, lg) {
  const odds = {};
  for (const m of e.markets || []) {
    if (m.status !== 0 && m.status !== undefined) continue;
    for (const o of m.outcomes || []) {
      if (o.isActive === 0) continue;
      const k = outcomeKey(m.id, m.specifier, o.desc);
      if (k) odds[k] = { odds: parseFloat(o.odds), marketId: m.id, specifier: m.specifier || null, outcomeId: o.id };
    }
  }
  return { eventId: e.eventId, lg, h: e.homeTeamName, a: e.awayTeamName, start: e.estimateStartTime, odds };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// fetch league by league (SportyBet rate-limits bursts); retry once on rate limit
export async function upcoming() {
  const out = []; const errors = [];
  for (const [t, lg] of Object.entries(TOURNAMENTS)) {
    const q = `?sportId=sr%3Asport%3A1&marketId=1%2C18%2C10%2C29%2C11&pageSize=100&pageNum=1&tournamentId=sr%3Atournament%3A${t}&_t=${Date.now()}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const d = await call("/factsCenter/pcUpcomingEvents" + q);
        for (const T of d.tournaments || []) for (const e of T.events || []) if (e.status === 0) out.push(parseEvent(e, lg));
        break;
      } catch (err) {
        if (attempt === 0 && /rate limit/i.test(err.message)) { await sleep(2500); continue; }
        errors.push(`${lg}: ${err.message}`); break;
      }
    }
    await sleep(350);
  }
  if (!out.length && errors.length) throw new Error(errors[0]);
  return out;
}

export async function loadCode(code) {
  const d = await call(`/orders/share/${encodeURIComponent(code)}?_t=${Date.now()}`);
  const legs = [];
  for (const e of d.outcomes || []) {
    const lg = TOURNAMENTS[(e.sport?.category?.tournament?.id || "").split(":")[2]] || null;
    for (const m of e.markets || []) for (const o of m.outcomes || []) {
      legs.push({ eventId: e.eventId, lg, h: e.homeTeamName, a: e.awayTeamName, start: e.estimateStartTime, status: e.matchStatus,
        market: m.desc, specifier: m.specifier || null, outcome: o.desc, odds: parseFloat(o.odds), key: outcomeKey(m.id, m.specifier, o.desc), marketId: m.id, outcomeId: o.id });
    }
  }
  return { code: d.shareCode, legs, unavailable: (d.unavailableOutcomes || []).length };
}

export async function bookCode(selections) {
  const body = { selections: selections.map(s => ({ eventId: s.eventId, marketId: s.marketId, specifier: s.specifier || null, outcomeId: s.outcomeId })) };
  const d = await call("/orders/share", { method: "POST", body: JSON.stringify(body) });
  return d.shareCode;
}

export async function loadRaw(code) {
  return call(`/orders/share/${encodeURIComponent(code)}?_t=${Date.now()}`);
}
