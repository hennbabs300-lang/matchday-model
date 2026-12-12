// Open https://YOUR-SITE.netlify.app/api/setup once to connect the Telegram bot.
// Uses TELEGRAM_BOT_TOKEN and TELEGRAM_SECRET from Netlify; never shows them.
export default async (req) => {
  const token = process.env.TELEGRAM_BOT_TOKEN, secret = process.env.TELEGRAM_SECRET;
  const site = new URL(req.url).origin;   // the address this page was opened on (Netlify or Vercel)
  const page = (title, body, ok) => new Response(`<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><title>CT Tips setup</title>
<body style="font:17px/1.5 system-ui;max-width:560px;margin:40px auto;padding:0 16px"><h1 style="color:${ok ? "#15803d" : "#d71920"}">${title}</h1>${body}</body>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  if (!token) return page("Bot token missing", "<p>Add a key called <b>TELEGRAM_BOT_TOKEN</b> in your host's environment variables (Netlify: Manage → Keys and secrets · Vercel: Settings → Environment Variables), redeploy, then open this page again.</p>");
  if (!secret) return page("Secret missing", "<p>Add a key called <b>TELEGRAM_SECRET</b> in your host's environment variables (Netlify: Manage → Keys and secrets · Vercel: Settings → Environment Variables), redeploy, then open this page again.</p>");
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) return page("Secret has odd characters", "<p>TELEGRAM_SECRET can only use letters, numbers, _ and -. Change it, redeploy, and open this page again.</p>");
  const api = m => `https://api.telegram.org/bot${token}/${m}`;
  if (new URL(req.url).searchParams.has("check")) {
    try {
      const w = (await (await fetch(api("getWebhookInfo"))).json()).result || {};
      const err = w.last_error_message ? `<p style="color:#d71920"><b>Last error from Telegram:</b> ${String(w.last_error_message).replace(/</g, "&lt;")}<br>at ${new Date((w.last_error_date || 0) * 1000).toLocaleString("en-GB")}</p>` : "<p>No delivery errors reported.</p>";
      return page("Bot status", `<p>Webhook: ${String(w.url || "not set").replace(/</g, "&lt;")}</p><p>Messages waiting to be delivered: <b>${w.pending_update_count ?? "?"}</b></p>${err}`, !w.last_error_message);
    } catch (e) { return page("Couldn't check", `<p>${String(e.message).replace(/</g, "&lt;")}</p>`); }
  }
  try {
    const me = await (await fetch(api("getMe"))).json();
    if (!me.ok) return page("Token not accepted", "<p>Telegram rejected the token. Copy it again from @BotFather → /mybots → your bot → API Token, update TELEGRAM_BOT_TOKEN, redeploy, and try again.</p>");
    const set = await (await fetch(api("setWebhook"), { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: `${site}/api/telegram`, secret_token: secret, allowed_updates: ["message", "edited_message"] }) })).json();
    if (!set.ok) return page("Couldn't connect", `<p>Telegram said: ${String(set.description).replace(/</g, "&lt;")}</p>`);
    await fetch(api("setMyCommands"), { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ commands: [{ command: "start", description: "What CT Tips can do" }, { command: "help", description: "Example requests" }] }) });
    return page("✅ Bot connected", `<p><b>@${me.result.username}</b> is now linked to this site.</p><p>Open it in Telegram, tap <b>Start</b>, then try <i>best 10 odds</i>.</p><p><a href="https://t.me/${me.result.username}">Open @${me.result.username}</a></p>`, true);
  } catch (e) {
    const c = e.cause || {};
    const why = [e.message, c.code, c.message, c.hostname].filter(Boolean).join(" · ");
    // second probe: can this server reach the internet at all?
    let probe = "";
    for (const u of ["https://api.telegram.org", "https://www.google.com", "https://www.sportybet.com/ng/"]) {
      try { const r = await fetch(u, { method: "HEAD" }); probe += `<li>${u} → ${r.status}</li>`; }
      catch (x) { probe += `<li>${u} → failed (${(x.cause && (x.cause.code || x.cause.message)) || x.message})</li>`; }
    }
    const tokenShape = /^\d+:[A-Za-z0-9_-]{30,}$/.test(token) ? "looks right" : `looks wrong (length ${token.length}${/\s/.test(token) ? ", has spaces or line breaks" : ""})`;
    return page("Something went wrong", `<p>${why.replace(/</g, "&lt;")}</p><p>Token format: ${tokenShape}</p><p>Connection test:</p><ul>${probe}</ul>`);
  }
};
