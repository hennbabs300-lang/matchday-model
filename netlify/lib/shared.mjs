import { prepare, reply, rateCode } from "../../public/engine.mjs";
import { upcoming, loadCode, bookCode } from "./sporty.mjs";

let data = null, dataAt = 0, events = null, eventsAt = 0, liveError = null;

export function todayLondon() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function nowLondon() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

async function load(req) {
  if (!data || Date.now() - dataAt > 30 * 60 * 1000) {
    const base = process.env.URL || new URL(req.url).origin;
    const r = await fetch(`${base}/data.json`);
    if (!r.ok) throw new Error("data.json not reachable");
    data = await r.json(); dataAt = Date.now();
  }
  if (!events || Date.now() - eventsAt > 5 * 60 * 1000) {
    try { events = await upcoming(); eventsAt = Date.now(); liveError = events.length ? null : "no events"; }
    catch (e) { liveError = String(e.message || e); events = events || []; }
  }
  return prepare(data, events);
}

// one entry point for the website and Telegram
export async function answer(req, text) {
  const E = await load(req);
  const r = reply(E, String(text).slice(0, 300), todayLondon(), nowLondon());
  if (r.q.kind === "code") {
    try { return { text: rateCode(E, await loadCode(r.q.code)), live: E.live }; }
    catch (e) { return { text: `Couldn't load code ${r.q.code} from SportyBet (${e.message}). Check the code and try again.`, live: E.live }; }
  }
  let text2 = r.text;
  if (r.slip && E.live) {
    try {
      const code = await bookCode(r.slip.legs.map(l => ({ eventId: l.f.eventId, ...l.x.sb })));
      text2 += `\n\n📋 SportyBet booking code: ${code}\nLoad it on SportyBet → Betslip → Booking Code. Check the odds before you stake.`;
    } catch (e) { text2 += `\n\n(Couldn't create a SportyBet code right now: ${e.message})`; }
  }
  if (!E.live) text2 += `\n\n(SportyBet odds unavailable right now, so these are model prices only${liveError ? `: ${liveError}` : ""}.)`;
  return { text: text2, live: E.live };
}
