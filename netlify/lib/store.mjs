// Storage used by the bot (odds cache + scorecard log), so the same code runs on Netlify and Vercel.
// Adapter: { all(ns, prefix) -> [{key, value}], set(ns, key, value), cacheGet(key), cacheSet(key, value) }
let adapter = null;
export function useStore(a) { adapter = a; }
export async function store() {
  if (adapter) return adapter;
  const { getStore } = await import("@netlify/blobs");     // default: Netlify Blobs
  adapter = {
    async all(ns, prefix) { const s = getStore(ns), { blobs } = await s.list({ prefix }), out = [];
      for (const b of blobs) { const v = await s.get(b.key, { type: "json" }); if (v) out.push({ key: b.key, value: v }); } return out; },
    set: (ns, key, value) => getStore(ns).setJSON(key, value),
    cacheGet: key => getStore("cache").get(key, { type: "json" }),
    cacheSet: (key, value) => getStore("cache").setJSON(key, value),
  };
  return adapter;
}
