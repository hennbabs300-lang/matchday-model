"""
Fit the model for every league and write site/data.json for the web page.

Sources:
  data/football.json/<season>/<league>.json   past seasons + this season to 20 Sep (openfootball)
  fd/<CODE>.csv + fd/map_<CODE>.json          this season since Oct (football-data.co.uk) + name map
  recent_results.csv                          Premier League since Oct (EPL short codes)
  fd/fixtures_market.csv                      upcoming fixtures with bookie win % (where available)
"""
import csv, json, math, os, sys
from datetime import date, timedelta
import importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("p", os.path.join(HERE, "predict.py"))
P = importlib.util.module_from_spec(spec); spec.loader.exec_module(P)
sys.path.insert(0, HERE)
import model2 as M2
DIV = {"en.1": 1, "en.2": 2, "es.1": 1, "es.2": 2, "it.1": 1, "it.2": 2, "de.1": 1, "de.2": 2, "fr.1": 1, "fr.2": 2, "nl.1": 1, "pt.1": 1}
FDDIV = {"E1": 2, "SP1": 1, "I1": 1, "D1": 1, "F1": 1, "N1": 1, "P1": 1}
CFG = dict(half_life=180, levels=True, ridge=2.0)

OF = os.environ.get("MATCHDAY_DATA", "/home/claude/data/football.json")
SITE = os.environ.get("MATCHDAY_SITE", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public"))
from zoneinfo import ZoneInfo
from datetime import datetime
TODAY = date.fromisoformat(os.environ["MATCHDAY_TODAY"]) if os.environ.get("MATCHDAY_TODAY") else datetime.now(ZoneInfo("Europe/London")).date()
START = TODAY
WINDOW_END = TODAY + timedelta(days=10)

EPL_NICE = {"ARS": "Arsenal", "AVL": "Aston Villa", "BOU": "Bournemouth", "BRE": "Brentford", "BRI": "Brighton",
            "CFC": "Chelsea", "COV": "Coventry", "CRY": "Crystal Palace", "EVE": "Everton", "FUL": "Fulham",
            "HUL": "Hull", "IPS": "Ipswich", "LEE": "Leeds", "LFC": "Liverpool", "MCI": "Man City",
            "MUN": "Man United", "NEW": "Newcastle", "NFO": "Nott'm Forest", "SUN": "Sunderland", "TOT": "Tottenham"}
CODE2OF = {v: k for k, v in P.NAME.items()}          # EPL code -> openfootball name

# group: (files to fit on, [(tab id, tab name, openfootball current file, fd code)])
GROUPS = [
    (["2024-25/en.1", "2025-26/en.1", "2026-27/en.1", "2024-25/en.2", "2025-26/en.2", "2026-27/en.2"],
     [("EPL", "Premier League", "en.1", None), ("CH", "Championship", "en.2", "E1")]),
    (["2024-25/es.1", "2025-26/es.1", "2026-27/es.1", "2025-26/es.2"], [("ESP", "La Liga", "es.1", "SP1")]),
    (["2024-25/it.1", "2025-26/it.1", "2026-27/it.1", "2025-26/it.2"], [("ITA", "Serie A", "it.1", "I1")]),
    (["2024-25/de.1", "2025-26/de.1", "2026-27/de.1", "2025-26/de.2"], [("GER", "Bundesliga", "de.1", "D1")]),
    (["2024-25/fr.1", "2025-26/fr.1", "2026-27/fr.1", "2025-26/fr.2"], [("FRA", "Ligue 1", "fr.1", "F1")]),
    (["2024-25/nl.1", "2025-26/nl.1", "2026-27/nl.1"], [("NED", "Eredivisie", "nl.1", "N1")]),
    (["2024-25/pt.1", "2025-26/pt.1", "2026-27/pt.1"], [("POR", "Primeira Liga", "pt.1", "P1")]),
]
FD_TAB = {"SP1": "ESP", "I1": "ITA", "D1": "GER", "F1": "FRA"}


def of_matches(path):
    out = []
    f = f"{OF}/{path}.json"
    if not os.path.exists(f):
        return out
    for m in json.load(open(f))["matches"]:
        s = m.get("score")
        ft = s.get("ft") if isinstance(s, dict) else s
        if ft:
            out.append((date.fromisoformat(m["date"]), m["team1"], m["team2"], ft[0], ft[1], DIV[path.split("/")[1]]))
    return out


def fd_matches(code):
    mp = json.load(open(f"{HERE}/fd/map_{code}.json"))
    out = []
    for d, h, a, hg, ag in csv.reader(open(f"{HERE}/fd/{code}.csv")):
        dd, mm, yy = d.split("/")
        out.append((date(int(yy), int(mm), int(dd)), mp[h], mp[a], int(hg), int(ag), FDDIV[code]))
    return out, {v: k for k, v in mp.items()}


def dedupe(rows):
    """one row per (season, home, away): the same game can arrive from several sources with dates a day apart"""
    seen, out = set(), []
    for r in sorted(rows):
        k = (r[0].year if r[0].month >= 7 else r[0].year - 1, r[1], r[2])
        if k not in seen:
            seen.add(k); out.append(r)
    return out


def sb_results():
    p = f"{HERE}/sb_results.csv"
    return list(csv.DictReader(open(p))) if os.path.exists(p) else []


def sb_fixtures():
    p = f"{HERE}/sb_fixtures.json"
    return json.load(open(p)) if os.path.exists(p) else None


def backtest(rows, cur_teams, start=date(2026, 10, 9)):
    test = [m for m in rows if m[0] >= start and m[1] in cur_teams]
    hits = 0; ll = 0.0
    wk = start
    while wk <= TODAY:
        nxt = wk + timedelta(days=7)
        batch = [m for m in test if wk <= m[0] < nxt]
        if batch:
            model = M2.fit([m for m in rows if m[0] < wk], wk, **CFG)
            for m in batch:
                if m[1] not in model["teams"] or m[2] not in model["teams"]: continue
                H, D, A, *_ = M2.probs(model, m[1], m[2], m[5]); p = {"H": H, "D": D, "A": A}
                r = "H" if m[3] > m[4] else "D" if m[3] == m[4] else "A"
                hits += max("HDA", key=lambda k: p[k]) == r
                ll += -math.log(p[r])
        wk = nxt
    return {"n": len(test), "acc": round(hits / max(1, len(test)), 3), "ll": round(ll / max(1, len(test)), 3)}



def table_for(rows, cur_teams, disp):
    st = {t: [0, 0, 0, 0, 0, 0] for t in cur_teams}   # P W D L GF GA
    for d, h, a, hg, ag, *_ in rows:
        if d < date(2026, 7, 1) or h not in st or a not in st:
            continue
        for t, gf, ga in ((h, hg, ag), (a, ag, hg)):
            r = st[t]; r[0] += 1; r[4] += gf; r[5] += ga
            r[1 if gf > ga else 2 if gf == ga else 3] += 1
    out = []
    for t, (P_, W, D_, L, GF, GA) in st.items():
        out.append([disp.get(t, t), P_, W, D_, L, GF, GA, GF - GA, 3 * W + D_])
    out.sort(key=lambda r: (-r[8], -r[7], -r[5], r[0]))
    return out


def stats_for(rows, cur_teams, disp):
    """season home/away splits + goal patterns: [hP,hW,hD,hL,hGF,hGA, aP,aW,aD,aL,aGF,aGA, btts,o15,o25,o35,cs,fts]"""
    st = {t: [0] * 18 for t in cur_teams}
    for d, h, a, hg, ag, *_ in rows:
        if d < date(2026, 7, 1) or h not in st or a not in st:
            continue
        for t, gf, ga, o in ((h, hg, ag, 0), (a, ag, hg, 6)):
            r = st[t]; r[o] += 1; r[o + 4] += gf; r[o + 5] += ga
            r[o + 1 if gf > ga else o + 2 if gf == ga else o + 3] += 1
            tot = gf + ga
            r[12] += gf > 0 and ga > 0; r[13] += tot > 1.5; r[14] += tot > 2.5; r[15] += tot > 3.5
            r[16] += ga == 0; r[17] += gf == 0
    return {disp.get(t, t): v for t, v in st.items()}


def form_for(rows, team, disp, n=10):
    games = [r for r in rows if team in (r[1], r[2])][-n:]
    out = []
    for d, h, a, hg, ag, *_ in games:
        home = h == team
        out.append([d.isoformat(), disp.get(a if home else h, a if home else h), "H" if home else "A",
                    hg if home else ag, ag if home else hg])
    return out[::-1]


def h2h_for(rows, h, a, disp, n=8):
    games = [r for r in rows if {r[1], r[2]} == {h, a}][-n:]
    return [[d.isoformat(), disp.get(x, x), disp.get(y, y), hg, ag] for d, x, y, hg, ag, *_ in games][::-1]


SB_RESULTS = sb_results()
SB_FIX = sb_fixtures()


def update_record():
    """grade the picks the site was showing against results we now have; keep the last 7 days"""
    import record as REC
    prev_p = f"{SITE}/data.json"
    if not os.path.exists(prev_p) or not SB_RESULTS: return
    prev = json.load(open(prev_p))
    R = {(r["lg"], r["home"], r["away"]): (int(r["hg"]), int(r["ag"])) for r in SB_RESULTS}
    new = REC.grade(prev, R)
    old = json.load(open(f"{HERE}/record.json")) if os.path.exists(f"{HERE}/record.json") else []
    keyf = lambda r: (r["lg"], r["h"], r["a"], r["date"])
    merged = {keyf(r): r for r in old}
    for r in new: merged[keyf(r)] = r
    rows = sorted(merged.values(), key=lambda r: r["date"])
    if rows:
        last = rows[-1]["date"]; cut = (date.fromisoformat(last) - timedelta(days=6)).isoformat()
        rows = [r for r in rows if r["date"] >= cut]
    json.dump(rows, open(f"{HERE}/record.json", "w"), separators=(",", ":"))
    print("record:", len(rows), "graded matches")


def main():
    update_record()
    fixtimes = list(csv.DictReader(open(f"{HERE}/fd/fixtures_times.csv")))
    leagues, fixtures = [], []
    for files, tabs in GROUPS:
        rows = []
        for f in files:
            rows += of_matches(f)
        disp = {}
        for tab, name, cur, code in tabs:
            if code:
                r, inv = fd_matches(code); rows += r; disp.update(inv)
        if any(t[0] == "EPL" for t in tabs):
            disp.update({CODE2OF[c]: n for c, n in EPL_NICE.items()})
        back_all = {v: k for k, v in disp.items()}
        for r in SB_RESULTS:
            if r["lg"] in [t[0] for t in tabs]:
                rows.append((date.fromisoformat(r["date"]), back_all.get(r["home"], r["home"]), back_all.get(r["away"], r["away"]),
                             int(r["hg"]), int(r["ag"]), 2 if r["lg"] == "CH" else 1))
        if any(t[0] == "EPL" for t in tabs):
            for r in csv.DictReader(open(f"{HERE}/recent_results.csv")):
                rows.append((date.fromisoformat(r["date"]), CODE2OF[r["home"]], CODE2OF[r["away"]], int(r["hg"]), int(r["ag"]), 1))
            disp.update({CODE2OF[c]: n for c, n in EPL_NICE.items()})
        rows = dedupe(rows)
        model = M2.fit(rows, TODAY, **CFG)
        for tab, name, cur, code in tabs:
            sched = json.load(open(f"{OF}/2026-27/{cur}.json"))["matches"]
            cur_teams = sorted({m["team1"] for m in sched})
            nm = lambda t: disp.get(t, t)
            back = {nm(t): t for t in cur_teams}
            teams = {nm(t): [round(float(model["att"][model["teams"][t]]), 4),
                             round(float(model["dfn"][model["teams"][t]]), 4)] for t in cur_teams}
            fx = []
            listed = [f for f in fixtimes if f["lg"] == tab]
            if SB_FIX is not None:
                for f in SB_FIX:
                    if f["lg"] == tab and START.isoformat() <= f["date"] <= WINDOW_END.isoformat() and f["h"] in teams and f["a"] in teams:
                        fx.append((f["date"], f["time"], f["h"], f["a"], f["mk"]))
            elif listed:
                for f in listed:
                    fx.append((f["date"], f["time"], f["home"], f["away"], [float(f["mh"]), float(f["md"]), float(f["ma"])]))
            else:
                for m in sched:
                    d = date.fromisoformat(m["date"])
                    if START <= d <= WINDOW_END and not m.get("score"):
                        t = m.get("time") or ""
                        if t and tab == "NED":
                            hh, mm = t.split(":"); t = f"{int(hh) - 1:02d}:{mm}"
                        fx.append((m["date"], t, nm(m["team1"]), nm(m["team2"]), None))
            for d, t, h, a, mk in fx:
                assert h in teams and a in teams, (tab, h, a)
                fixtures.append({"lg": tab, "date": d, "time": t, "h": h, "a": a, "mk": mk,
                                 "fh": form_for(rows, back[h], disp), "fa": form_for(rows, back[a], disp),
                                 "h2h": h2h_for(rows, back[h], back[a], disp)})
            bt = backtest(rows, set(cur_teams))
            div = 2 if tab == "CH" else 1
            leagues.append({"id": tab, "name": name, "home": round(float(model["home"]), 4), "lev": round(float(model["lev"].get(div, 0.0)), 4),
                            "rho": round(float(model["rho"]), 4), "teams": teams,
                            "table": table_for(rows, set(cur_teams), disp),
                            "st": stats_for(rows, set(cur_teams), disp), "bt": bt})
            print(f"{name:15} teams={len(teams):2} fixtures={len(fx):2} backtest n={bt['n']} acc={bt['acc']:.0%}")
    fixtures.sort(key=lambda f: (f["date"], f["time"] or "99", f["lg"]))
    os.makedirs(SITE, exist_ok=True)
    rec = json.load(open(f"{HERE}/record.json")) if os.path.exists(f"{HERE}/record.json") else []
    json.dump({"updated": TODAY.isoformat(), "leagues": leagues, "fixtures": fixtures, "record": rec},
              open(f"{SITE}/data.json", "w"), separators=(",", ":"), ensure_ascii=False)
    print("fixtures total", len(fixtures))


if __name__ == "__main__":
    main()
