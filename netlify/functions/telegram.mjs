// Telegram webhook. Env vars (Netlify → Project configuration → Environment variables):
//   TELEGRAM_BOT_TOKEN  from @BotFather
//   TELEGRAM_SECRET     any random string; also passed to setWebhook as secret_token
import { answer } from "../lib/shared.mjs";

const send = (chat, text) => fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
});

export default async (req) => {
  if (req.method !== "POST") return new Response("ok");
  if (process.env.TELEGRAM_SECRET && req.headers.get("x-telegram-bot-api-secret-token") !== process.env.TELEGRAM_SECRET)
    return new Response("forbidden", { status: 403 });
  const update = await req.json().catch(() => ({}));
  const msg = update.message || update.edited_message;
  if (!msg || !msg.text) return new Response("ok");
  try {
    const text = msg.text.replace(/^\/(start|help)\b.*/, "help").replace(/@\w+/g, "");
    const r = await answer(req, text);
    // Telegram caps a message at 4096 characters: split long replies on blank lines
    const parts = []; let cur = "";
    for (const block of r.text.split(/\n(?=\d+\. |\n)/)) {
      if ((cur + "\n" + block).length > 3800 && cur) { parts.push(cur); cur = block; } else cur = cur ? cur + "\n" + block : block;
    }
    if (cur) parts.push(cur);
    for (const p of parts) await send(msg.chat.id, p);
  } catch (e) {
    await send(msg.chat.id, "Sorry, I couldn't load today's predictions. Try again in a minute.");
  }
  return new Response("ok");
};
