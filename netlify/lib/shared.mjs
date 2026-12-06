import { prepare, reply } from "../../public/engine.mjs";

let cache = null, cachedAt = 0;
export async function engine(req) {
  if (cache && Date.now() - cachedAt < 10 * 60 * 1000) return cache;
  const base = process.env.URL || new URL(req.url).origin;
  const r = await fetch(`${base}/data.json`);
  if (!r.ok) throw new Error("data.json not reachable");
  cache = prepare(await r.json()); cachedAt = Date.now();
  return cache;
}
export function todayLondon() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export { reply };
export function nowLondon() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
