"""
Football match predictor - Dixon-Coles style Poisson model.

Each team gets an attack and a defence rating. Expected goals:
    home_xg = exp(home_adv + attack[home] - defence[away])
    away_xg = exp(attack[away] - defence[home])
Ratings are fitted by maximum likelihood on past results, with older
matches down-weighted (time decay), plus the Dixon-Coles low-score fix.

Usage:
    python3 predict.py            # predictions for fixtures.csv
    python3 predict.py backtest   # test on this season's games it hasn't seen
"""
import csv, json, sys, math
from datetime import date
import numpy as np
from scipy.optimize import minimize
from scipy.stats import poisson

DATA = "/home/claude/data/football.json"
HALF_LIFE_DAYS = 180          # a match 180 days old counts half as much
MAX_GOALS = 10

NAME = {
    "Arsenal FC": "ARS", "Aston Villa FC": "AVL", "AFC Bournemouth": "BOU",
    "Brentford FC": "BRE", "Brighton & Hove Albion FC": "BRI", "Chelsea FC": "CFC",
    "Coventry City FC": "COV", "Crystal Palace FC": "CRY", "Everton FC": "EVE",
    "Fulham FC": "FUL", "Hull City AFC": "HUL", "Ipswich Town FC": "IPS",
    "Leeds United FC": "LEE", "Liverpool FC": "LFC", "Manchester City FC": "MCI",
    "Manchester United FC": "MUN", "Newcastle United FC": "NEW",
    "Nottingham Forest FC": "NFO", "Sunderland AFC": "SUN", "Tottenham Hotspur FC": "TOT",
}


def load_matches():
    rows = []
    files = ["2024-25/en.1.json", "2025-26/en.1.json", "2025-26/en.2.json", "2026-27/en.1.json"]
    for f in files:
        for m in json.load(open(f"{DATA}/{f}"))["matches"]:
            s = m.get("score")
            ft = s.get("ft") if isinstance(s, dict) else s
            if not ft:
                continue
            h = NAME.get(m["team1"], m["team1"])
            a = NAME.get(m["team2"], m["team2"])
            rows.append((date.fromisoformat(m["date"]), h, a, ft[0], ft[1]))
    for r in csv.DictReader(open("/home/claude/model/recent_results.csv")):
        rows.append((date.fromisoformat(r["date"]), r["home"], r["away"], int(r["hg"]), int(r["ag"])))
    # de-duplicate on (date, home, away)
    seen, out = set(), []
    for r in sorted(rows):
        if r[:3] not in seen:
            seen.add(r[:3]); out.append(r)
    return out


def tau(x, y, lh, la, rho):
    if x == 0 and y == 0: return 1 - lh * la * rho
    if x == 0 and y == 1: return 1 + lh * rho
    if x == 1 and y == 0: return 1 + la * rho
    if x == 1 and y == 1: return 1 - rho
    return 1.0


def fit(matches, as_of):
    teams = sorted({m[1] for m in matches} | {m[2] for m in matches})
    idx = {t: i for i, t in enumerate(teams)}
    n = len(teams)
    H = np.array([idx[m[1]] for m in matches]); A = np.array([idx[m[2]] for m in matches])
    hg = np.array([m[3] for m in matches]); ag = np.array([m[4] for m in matches])
    age = np.array([(as_of - m[0]).days for m in matches])
    w = 0.5 ** (age / HALF_LIFE_DAYS)

    def nll(p):
        att, dfn = p[:n], p[n:2 * n]
        home, rho = p[2 * n], p[2 * n + 1]
        lh = np.exp(home + att[H] - dfn[A]); la = np.exp(att[A] - dfn[H])
        ll = poisson.logpmf(hg, lh) + poisson.logpmf(ag, la)
        t = np.ones_like(lh)
        m00 = (hg == 0) & (ag == 0); m01 = (hg == 0) & (ag == 1)
        m10 = (hg == 1) & (ag == 0); m11 = (hg == 1) & (ag == 1)
        t[m00] = 1 - lh[m00] * la[m00] * rho; t[m01] = 1 + lh[m01] * rho
        t[m10] = 1 + la[m10] * rho; t[m11] = 1 - rho
        ll += np.log(np.clip(t, 1e-10, None))
        return -(w * ll).sum() + 0.01 * (att ** 2).sum() + 0.01 * (dfn ** 2).sum()

    p0 = np.concatenate([np.zeros(2 * n), [0.25, -0.05]])
    cons = [{"type": "eq", "fun": lambda p: p[:n].mean()}]
    bounds = [(None, None)] * (2 * n) + [(None, None), (-0.3, 0.3)]
    res = minimize(nll, p0, method="SLSQP", constraints=cons, bounds=bounds,
                   options={"maxiter": 500})
    p = res.x
    return {"teams": idx, "att": p[:n], "dfn": p[n:2 * n], "home": p[2 * n], "rho": p[2 * n + 1]}


def predict(model, home, away):
    i, j = model["teams"][home], model["teams"][away]
    lh = math.exp(model["home"] + model["att"][i] - model["dfn"][j])
    la = math.exp(model["att"][j] - model["dfn"][i])
    g = np.arange(MAX_GOALS + 1)
    grid = np.outer(poisson.pmf(g, lh), poisson.pmf(g, la))
    for x in range(2):
        for y in range(2):
            grid[x, y] *= tau(x, y, lh, la, model["rho"])
    grid /= grid.sum()
    ph = np.tril(grid, -1).sum(); pd = np.trace(grid); pa = np.triu(grid, 1).sum()
    over25 = sum(grid[x, y] for x in g for y in g if x + y > 2)
    btts = grid[1:, 1:].sum()
    return {"xg_h": lh, "xg_a": la, "H": ph, "D": pd, "A": pa, "O2.5": over25, "BTTS": btts}


def backtest(all_matches, start=date(2026, 10, 10)):
    """Refit weekly using only past data, predict this season's games from `start`."""
    test = [m for m in all_matches if m[0] >= start]
    ll_model = ll_flat = 0.0; hits = 0; brier = 0.0
    weeks = sorted({m[0] - __import__("datetime").timedelta(days=m[0].weekday()) for m in test})
    for wk in weeks:
        train = [m for m in all_matches if m[0] < wk]
        model = fit(train, wk)
        for m in [t for t in test if wk <= t[0] < wk + __import__("datetime").timedelta(days=7)]:
            p = predict(model, m[1], m[2])
            res = "H" if m[3] > m[4] else "D" if m[3] == m[4] else "A"
            ll_model += -math.log(p[res]); ll_flat += -math.log({"H": .45, "D": .25, "A": .30}[res])
            hits += max(("H", "D", "A"), key=lambda k: p[k]) == res
            brier += sum((p[k] - (k == res)) ** 2 for k in "HDA")
    n = len(test)
    print(f"Backtest on {n} games this season (model never saw them in advance)")
    print(f"  Picked the right result: {hits}/{n} = {hits / n:.0%}")
    print(f"  Log loss  model {ll_model / n:.3f}  vs 'always 45/25/30' baseline {ll_flat / n:.3f}  (lower is better)")
    print(f"  Brier     model {brier / n:.3f}")


def main():
    matches = load_matches()
    if len(sys.argv) > 1 and sys.argv[1] == "backtest":
        return backtest(matches)
    today = date(2026, 12, 3)
    model = fit(matches, today)
    print(f"Fitted on {len(matches)} matches. Home advantage x{math.exp(model['home']):.2f}, rho {model['rho']:.3f}\n")
    rows = []
    for f in csv.DictReader(open("/home/claude/model/fixtures.csv")):
        p = predict(model, f["home"], f["away"])
        rows.append({**f, **p})
    hdr = f"{'Date':10} {'Match':10} {'xG':>9} | {'Home':>5} {'Draw':>5} {'Away':>5} | {'fair odds H/D/A':>17} | {'O2.5':>5} {'BTTS':>5} | market H/D/A"
    print(hdr); print("-" * len(hdr))
    for r in rows:
        fo = "/".join(f"{1 / r[k]:.2f}" for k in "HDA")
        print(f"{r['date']:10} {r['home']}-{r['away']:6} {r['xg_h']:4.2f}-{r['xg_a']:4.2f} | "
              f"{r['H']:5.0%} {r['D']:5.0%} {r['A']:5.0%} | {fo:>17} | {r['O2.5']:5.0%} {r['BTTS']:5.0%} | "
              f"{r['src_home']}/{r['src_draw']}/{r['src_away']}")
    json.dump(rows, open("/home/claude/model/predictions.json", "w"), indent=1, default=float)


if __name__ == "__main__":
    main()
