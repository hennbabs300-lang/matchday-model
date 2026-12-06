// Diagnostic: what does SportyBet answer to this server? GET /api/sbtest
export default async () => {
  const urls = [
    "https://www.sportybet.com/api/ng/factsCenter/pcUpcomingEvents?sportId=sr%3Asport%3A1&marketId=1&pageSize=5&pageNum=1&tournamentId=sr%3Atournament%3A17",
    "https://www.sportybet.com/ng/",
  ];
  const variants = {
    browser: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "accept": "application/json, text/plain, */*", "accept-language": "en-GB,en;q=0.9", "referer": "https://www.sportybet.com/ng/sport/football", "origin": "https://www.sportybet.com" },
    plain: {},
  };
  const out = [];
  let ip = "?"; try { ip = await (await fetch("https://api.ipify.org")).text(); } catch {}
  for (const u of urls) for (const [name, h] of Object.entries(variants)) {
    try {
      const r = await fetch(u, { headers: h, redirect: "manual" });
      const t = await r.text();
      out.push({ url: u.slice(0, 80), variant: name, status: r.status, location: r.headers.get("location"), server: r.headers.get("server"), cf: r.headers.get("cf-ray"), body: t.slice(0, 300) });
    } catch (e) { out.push({ url: u.slice(0, 80), variant: name, error: String((e.cause && (e.cause.code || e.cause.message)) || e.message) }); }
  }
  return Response.json({ serverIp: ip, region: process.env.AWS_REGION || null, results: out });
};
