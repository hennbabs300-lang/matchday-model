// Vercel Blob adapter. Needs a Blob store connected to the project (sets BLOB_READ_WRITE_TOKEN).
// Without it the bot still works; the scorecard just isn't kept.
import { put, list } from "@vercel/blob";
export const vercelStore = () => {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { all: async () => [], set: async () => {}, cacheGet: async () => null, cacheSet: async () => {}, none: true };
  return {
    async all(ns, prefix) {
      const out = []; let cursor;
      do { const r = await list({ prefix: `${ns}/${prefix}`, cursor, limit: 1000 }); cursor = r.cursor;
        for (const b of r.blobs) { const res = await fetch(`${b.url}?v=${Date.parse(b.uploadedAt) || Date.now()}`).catch(() => null);
          if (res && res.ok) out.push({ key: b.pathname.slice(ns.length + 1), value: await res.json() }); }
      } while (cursor);
      return out;
    },
    set: (ns, key, value) => put(`${ns}/${key}`, JSON.stringify(value), { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60 }),
    cacheGet: async () => null, cacheSet: async () => {},   // odds cache stays in memory on Vercel (saves Blob operations)
  };
};
