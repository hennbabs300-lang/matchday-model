// Vercel entry: same handler as netlify/functions/telegram.mjs, with Vercel Blob storage.
import { useStore } from "../netlify/lib/store.mjs";
import { vercelStore } from "../netlify/lib/vercel-store.mjs";
import handler from "../netlify/functions/telegram.mjs";
useStore(vercelStore());
export const GET = req => handler(req);
export const POST = req => handler(req);
