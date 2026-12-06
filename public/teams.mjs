// Map bookmaker team names to the model's team names (per league).
const strip = s => s.replace(/[\u00b4`\u2019]/g, "'").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9' ]+/g, " ").replace(/\b(fc|afc|cf|sc|ac|ssc|us|cd|rcd|sv|vfb|vfl|tsg|bsc|fk|ad|ud|sd|calcio|1907|sad|futebol|football|club|de|da|do|del|the)\b/g, " ")
  .replace(/\s+/g, " ").trim();
const ALIAS = {
  "man utd": "man united", "manchester united": "man united", "manchester city": "man city", "nottingham forest": "nott'm forest",
  "wolverhampton": "wolves", "sheffield united": "sheffield united", "queens park rangers": "qpr", "west bromwich albion": "west brom",
  "athletic bilbao": "ath bilbao", "atletico madrid": "ath madrid", "real sociedad": "sociedad", "rayo vallecano": "vallecano",
  "racing santander": "santander", "deportivo coruna": "la coruna", "rc deportivo a coruna": "la coruna", "deportivo a coruna": "la coruna", "rc a coruna": "la coruna",
  "celta": "celta", "celta vigo": "celta", "espanyol": "espanol", "malaga": "malaga", "betis": "betis", "real betis": "betis",
  "parma": "parma", "inter": "inter", "milan": "milan", "venezia": "venezia", "como": "como", "roma": "roma",
  "borussia dortmund": "dortmund", "dortmund": "dortmund", "borussia m'gladbach": "m'gladbach", "borussia monchengladbach": "m'gladbach", "monchengladbach": "m'gladbach",
  "eintracht frankfurt": "ein frankfurt", "cologne": "fc koln", "koln": "fc koln", "1 koln": "fc koln", "hamburger": "hamburg", "hamburg": "hamburg",
  "bayer leverkusen": "leverkusen", "werder bremen": "werder bremen", "schalke": "schalke 04", "schalke 04": "schalke 04", "07 elversberg": "elversberg", "elversberg": "elversberg",
  "mainz": "mainz", "mainz 05": "mainz", "rb leipzig": "rb leipzig", "union berlin": "union berlin", "hoffenheim": "hoffenheim", "paderborn": "paderborn", "paderborn 07": "paderborn",
  "psg": "paris sg", "paris saint germain": "paris sg", "paris": "paris fc", "auxerre": "auxerre", "aj auxerre": "auxerre", "estac troyes": "troyes", "le mans": "le mans", "brest": "brest", "stade brestois": "brest",
  "utrecht": "utrecht", "fortuna sittard": "for sittard", "heerenveen": "heerenveen", "go ahead eagles": "go ahead eagles", "pec zwolle": "zwolle", "excelsior rotterdam": "excelsior", "excelsior": "excelsior",
  "psv eindhoven": "psv eindhoven", "psv": "psv eindhoven", "telstar": "telstar", "groningen": "groningen", "feyenoord": "feyenoord", "willem ii tilburg": "willem ii", "willem ii": "willem ii",
  "ado den haag": "den haag", "den haag": "den haag", "alkmaar": "az alkmaar", "az": "az alkmaar", "az alkmaar": "az alkmaar", "nec nijmegen": "nijmegen", "nec": "nijmegen", "ajax": "ajax", "cambuur": "cambuur",
  "estrela amadora": "estrela", "gil vicente barcelos": "gil vicente", "gil vicente": "gil vicente", "rio ave": "rio ave", "casa pia lisbon": "casa pia", "casa pia": "casa pia",
  "estoril praia": "estoril", "vitoria guimaraes": "guimaraes", "vitoria sc guimaraes": "guimaraes", "famalicao": "famalicao", "academico viseu": "academico viseu",
  "alverca": "alverca", "moreirense": "moreirense", "arouca": "arouca", "santa clara azores": "santa clara", "santa clara": "santa clara", "maritimo madeira": "maritimo", "maritimo": "maritimo",
  "sporting": "sp lisbon", "sporting cp": "sp lisbon", "sporting lisbon": "sp lisbon", "braga": "sp braga", "sporting braga": "sp braga", "benfica": "benfica", "porto": "porto", "nacional": "nacional",
};
const key = s => { const k = strip(s); return ALIAS[k] || k; };
const GENERIC = /\b(city|town|athletic|rovers|wanderers|albion|county|united|north|end|amadora|madeira|azores|lisbon|barcelos|tilburg|rotterdam)\b/g;
const core = k => k.replace(GENERIC, " ").replace(/\s+/g, " ").trim() || k;

export function makeMatcher(teamNames) {
  const ours = teamNames.map(n => ({ n, k: key(n), c: core(key(n)), toks: new Set(core(key(n)).split(" ").filter(w => w.length > 2)) }));
  const cache = {};
  return name => {
    if (name in cache) return cache[name];
    const k = key(name);
    let hit = ours.find(o => o.k === k) || ours.find(o => o.k === strip(name)) || ours.find(o => o.c === core(k));
    if (!hit) {
      const toks = core(k).split(" ").filter(w => w.length > 2);
      let best = null, bs = 0;
      for (const o of ours) { const s = toks.filter(t => o.toks.has(t) || [...o.toks].some(u => u.startsWith(t) || t.startsWith(u))).length / Math.max(toks.length, o.toks.size);
        if (s > bs) { bs = s; best = o; } }
      if (bs >= 0.5) hit = best;
    }
    return (cache[name] = hit ? hit.n : null);
  };
}
