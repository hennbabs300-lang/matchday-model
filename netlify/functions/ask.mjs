// GET /api/ask?q=best+100+odds  or  POST /api/ask {"q": "..."}
import { engine, reply, todayLondon, nowLondon } from "../lib/shared.mjs";

export default async (req) => {
  try {
    const url = new URL(req.url);
    let q = url.searchParams.get("q");
    if (!q && req.method === "POST") q = (await req.json()).q;
    if (!q) return Response.json({ error: "Send a request in q" }, { status: 400 });
    const E = await engine(req);
    const r = reply(E, String(q).slice(0, 300), todayLondon(), nowLondon());
    return Response.json({ text: r.text, kind: r.q.kind });
  } catch (e) {
    return Response.json({ error: "Something went wrong" }, { status: 500 });
  }
};
