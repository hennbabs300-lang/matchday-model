"""Model v2: Dixon-Coles with per-season, per-division goal levels + configurable memory."""
import math, numpy as np
from datetime import date
from scipy.optimize import minimize
from scipy.stats import poisson

def season_of(d):  # season label from date
    y = d.year if d.month >= 7 else d.year - 1
    return y

def fit(matches, as_of, half_life=180, levels=True, ridge=0.01, home_by_div=False):
    """matches: (date, home, away, hg, ag, div)"""
    teams = sorted({m[1] for m in matches} | {m[2] for m in matches}); idx = {t: i for i, t in enumerate(teams)}; n = len(teams)
    keys = sorted({(season_of(m[0]), m[5]) for m in matches}) if levels else [(0, 0)]
    kidx = {k: i for i, k in enumerate(keys)}; nk = len(keys)
    H = np.array([idx[m[1]] for m in matches]); A = np.array([idx[m[2]] for m in matches])
    K = np.array([kidx[(season_of(m[0]), m[5])] if levels else 0 for m in matches])
    hg = np.array([m[3] for m in matches]); ag = np.array([m[4] for m in matches])
    w = 0.5 ** (np.array([(as_of - m[0]).days for m in matches]) / half_life)
    lg_h = poisson.logpmf  # alias
    def unpack(p):
        return p[:n], p[n:2*n], p[2*n:2*n+nk], p[2*n+nk], p[2*n+nk+1]
    def nll(p):
        att, dfn, lev, home, rho = unpack(p)
        lh = np.exp(lev[K] + home + att[H] - dfn[A]); la = np.exp(lev[K] + att[A] - dfn[H])
        ll = poisson.logpmf(hg, lh) + poisson.logpmf(ag, la)
        t = np.ones_like(lh)
        m00 = (hg == 0) & (ag == 0); m01 = (hg == 0) & (ag == 1); m10 = (hg == 1) & (ag == 0); m11 = (hg == 1) & (ag == 1)
        t[m00] = 1 - lh[m00] * la[m00] * rho; t[m01] = 1 + lh[m01] * rho; t[m10] = 1 + la[m10] * rho; t[m11] = 1 - rho
        ll += np.log(np.clip(t, 1e-10, None))
        return -(w * ll).sum() + ridge * ((att ** 2).sum() + (dfn ** 2).sum())
    p0 = np.concatenate([np.zeros(2 * n), np.full(nk, 0.3), [0.25, -0.05]])
    cons = [{"type": "eq", "fun": lambda p: p[:n].mean()}, {"type": "eq", "fun": lambda p: p[n:2*n].mean()}]
    bounds = [(None, None)] * (2 * n + nk) + [(None, None), (-0.3, 0.3)]
    res = minimize(nll, p0, method="SLSQP", constraints=cons, bounds=bounds, options={"maxiter": 600})
    att, dfn, lev, home, rho = unpack(res.x)
    # level used for predictions: latest season of each division present
    cur = {}
    for (s, dv), i in kidx.items():
        if dv not in cur or s > cur[dv][0]: cur[dv] = (s, float(lev[i]))
    return {"teams": idx, "att": att, "dfn": dfn, "lev": {dv: v for dv, (s, v) in cur.items()}, "home": float(home), "rho": float(rho)}

def probs(model, h, a, div):
    i, j = model["teams"][h], model["teams"][a]; L = model["lev"].get(div, 0.0)
    lh = math.exp(L + model["home"] + model["att"][i] - model["dfn"][j]); la = math.exp(L + model["att"][j] - model["dfn"][i])
    g = np.outer(poisson.pmf(np.arange(11), lh), poisson.pmf(np.arange(11), la)); r = model["rho"]
    g[0,0] *= 1 - lh*la*r; g[0,1] *= 1 + lh*r; g[1,0] *= 1 + la*r; g[1,1] *= 1 - r; g /= g.sum()
    H = np.tril(g, -1).sum(); D = np.trace(g); A = 1 - H - D
    o25 = sum(g[x, y] for x in range(11) for y in range(11) if x + y > 2)
    return H, D, A, o25, lh, la
