import { fo, prepare, reply, rateCode, editCode, editText, splitCode, splitText } from "../../public/engine.mjs";
import { upcoming, loadCode, bookCode } from "./sporty.mjs";
import { logEntry, gradeAll, summarise, recordText } from "./record.mjs";
import { store } from "./store.mjs";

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
    // GitHub copy first: the daily action commits there and no Netlify deploy is needed
    let r = await fetch("https://raw.githubusercontent.com/hennbabs300-lang/matchday-model/main/public/data.json").catch(() => null);
    if (!r || !r.ok) r = await fetch(`${base}/data.json`);
    if (!r.ok) throw new Error("data.json not reachable");
    data = await r.json(); dataAt = Date.now();
  }
  if (!events || Date.now() - eventsAt > 10 * 60 * 1000) {
    // shared cache across all function instances (Netlify Blobs), refreshed every 10 minutes
    const cache = await store();
    const c = await cache.cacheGet("events").catch(() => null);
    if (c && Date.now() - c.at < 10 * 60 * 1000 && c.events.length) { events = c.events; eventsAt = c.at; liveError = null; }
    else {
      try { const ev = await upcoming(); if (ev.length) { events = ev; eventsAt = Date.now(); liveError = null; await cache.cacheSet("events", { at: eventsAt, events }).catch(() => {}); } else liveError = "no events"; }
      catch (e) { liveError = String(e.message || e); if (c && c.events.length) { events = c.events; eventsAt = Date.now(); } else events = events || []; }
    }
  }
  return prepare(data, events);
}

// one entry point for the website and Telegram
export async function answer(req, text) {
  if (/^\s*\/?(record|stats|results|track ?record|scorecard)\b/i.test(text)) {
    try { return { text: recordText(summarise(await gradeAll())), live: true }; }
    catch (e) { return { text: "Couldn't load the record right now.", live: false }; }
  }
  const E = await load(req);
  const r = reply(E, String(text).slice(0, 300), todayLondon(), nowLondon());
  const legOf = (f, x) => ({ eventId: f.eventId, key: x.key, label: x.label, h: f.h, a: f.a, lg: f.lg, odds: x.bo ?? x.o, p: x.p, start: f.start });
  if (r.q.kind === "code") {
    try { return { text: rateCode(E, await loadCode(r.q.code)), live: E.live }; }
    catch (e) { return { text: `Couldn't load code ${r.q.code} from SportyBet (${e.message}). Check the code and try again.`, live: E.live }; }
  }
  if (r.q.kind === "splitcode") {
    let loaded; try { loaded = await loadCode(r.q.code); }
    catch (e) { return { text: `Couldn't load code ${r.q.code} from SportyBet (${e.message}). Check the code and try again.`, live: E.live }; }
    const S = splitCode(loaded, r.q), lines = splitText(loaded, S, r.q);
    const tm = ms => ms ? new Date(ms).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
    if (!S.parts.length) return { text: lines.concat("No games left to split.").join("\n"), live: E.live };
    for (const [i, P] of S.parts.entries()) {
      let code = null;
      try { code = await bookCode(P.legs.map(l => ({ eventId: l.eventId, marketId: l.marketId, specifier: l.specifier, outcomeId: l.outcomeId }))); } catch (e) {}
      lines.push("", `${S.parts.length > 1 ? `Part ${i + 1}` : "New code"}: ${code ? `📋 ${code}` : "(couldn't book)"} · ${P.games.length} games · ${fo(P.odds)} odds · ${tm(P.games[0][0].start)} → ${tm(P.games[P.games.length - 1][0].start)}`);
      for (const g of P.games) lines.push(`• ${tm(g[0].start)} ${g[0].h} v ${g[0].a}: ${g.map(l => `${l.outcome}${l.specifier ? " " + l.specifier.replace("total=", "") : ""} @ ${fo(l.odds)}`).join(", ")}`);
    }
    lines.push("", "Load the new code on SportyBet → Betslip → Booking Code. Your original code isn't changed.");
    return { text: lines.join("\n"), live: E.live };
  }
  if (r.q.kind === "editcode") {
    let loaded; try { loaded = await loadCode(r.q.code); }
    catch (e) { return { text: `Couldn't load code ${r.q.code} from SportyBet (${e.message}). Check the code and try again.`, live: E.live }; }
    if (!E.live) return { text: "SportyBet odds are unavailable right now, so I can't rebuild the code. Try again in a few minutes.", live: false };
    const R = editCode(E, loaded, r.q);
    let t = editText(E, loaded, R, r.q.target);
    const sels = [...R.kept.map(k => ({ eventId: k.l.eventId, marketId: k.l.marketId, specifier: k.l.specifier, outcomeId: k.l.outcomeId })),
                  ...R.added.map(a => ({ eventId: a.f.eventId, ...a.x.sb }))];
    if (sels.length) {
      try { const code = await bookCode(sels);
        t += `\n\n📋 New SportyBet booking code: ${code}\nLoad it on SportyBet → Betslip → Booking Code. Check the odds before you stake.`;
        await logEntry("slip", code, text, [...R.kept.filter(k => k.l.key).map(k => ({ eventId: k.l.eventId, key: k.l.key, label: k.l.outcome, h: k.l.h, a: k.l.a, lg: k.l.lg, odds: k.l.odds, p: k.p, start: k.l.start })),
          ...R.added.map(a => legOf(a.f, a.x))], R.odds, R.p).catch(() => {});
      } catch (e) { t += `\n\n(Couldn't create the new code: ${e.message})`; }
    }
    return { text: t, live: true };
  }
  let text2 = r.text;
  if (r.slip && E.live) {
    try {
      const code = await bookCode(r.slip.legs.map(l => ({ eventId: l.f.eventId, ...l.x.sb })));
      text2 += `\n\n📋 SportyBet booking code: ${code}\nLoad it on SportyBet → Betslip → Booking Code. Check the odds before you stake.`;
      await logEntry("slip", code, text, r.slip.legs.map(l => legOf(l.f, l.x)), r.slip.odds, r.slip.p).catch(() => {});
    } catch (e) { text2 += `\n\n(Couldn't create a SportyBet code right now: ${e.message})`; }
  }
  if (r.picks && E.live && r.picks.every(c => c.x.sb)) {
    try { const code = await bookCode(r.picks.map(c => ({ eventId: c.f.eventId, ...c.x.sb })));
      await logEntry("picks", code, text, r.picks.map(c => legOf(c.f, c.x)), null, null); } catch (e) {}
  }
  if (r.short && E.live && r.short.final.every(c => c.x.sb)) {
    try { const code = await bookCode(r.short.final.map(c => ({ eventId: c.F.f.eventId, ...c.x.sb })));
      await logEntry("shortlist", code, text, r.short.final.map(c => legOf(c.F.f, c.x)), null, null); } catch (e) {}
  }
  if (!E.live) text2 += `\n\n(SportyBet odds unavailable right now, so these are model prices only${liveError ? `: ${liveError}` : ""}.)`;
  return { text: text2, live: E.live };
}
