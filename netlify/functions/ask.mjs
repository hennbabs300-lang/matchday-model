// GET /api/ask?q=best+100+odds  or  POST /api/ask {"q": "..."}
import { answer } from "../lib/shared.mjs";

export default async (req) => {
  try {
    const url = new URL(req.url);
    let q = url.searchParams.get("q");
    if (!q && req.method === "POST") q = (await req.json()).q;
    if (!q) return Response.json({ error: "Send a request in q" }, { status: 400 });
    return Response.json(await answer(req, q));
  } catch (e) {
    return Response.json({ error: "Something went wrong", detail: String(e.message || e) }, { status: 500 });
  }
};
