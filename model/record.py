"""Grade the picks the site showed (from an earlier data.json) against actual results."""
import json, math, sys
import numpy as np
from scipy.stats import poisson

def grid(l, h, a):
    ah, dh = l['teams'][h]; aa, da = l['teams'][a]
    L0 = l.get('lev', 0); lh = math.exp(L0 + l['home'] + ah - da); la = math.exp(L0 + aa - dh); r = l['rho']
    g = np.outer(poisson.pmf(range(11), lh), poisson.pmf(range(11), la))
    g[0, 0] *= 1 - lh * la * r; g[0, 1] *= 1 + lh * r; g[1, 0] *= 1 + la * r; g[1, 1] *= 1 - r
    return g / g.sum()

def S(g, fn):
    return float(sum(g[x, y] for x in range(11) for y in range(11) if fn(x, y)))

def picks(l, f):
    """Mirror of the page's analyse(): returns main, goals, also, top correct score as (label, p, test)."""
    h, a = f['h'], f['a']; g = grid(l, h, a)
    H = S(g, lambda x, y: x > y); D = S(g, lambda x, y: x == y); A = 1 - H - D
    fav = 'h' if H >= A else 'a'; fn = h if fav == 'h' else a; dn = a if fav == 'h' else h; pf = H if fav == 'h' else A
    win = (lambda x, y: x > y) if fav == 'h' else (lambda x, y: y > x)
    mar = (lambda x, y: x - y) if fav == 'h' else (lambda x, y: y - x)
    favg = (lambda x, y: x) if fav == 'h' else (lambda x, y: y)
    if pf >= .5: main = (f"{fn} to win", pf, win)
    elif D >= .3 and abs(H - A) < .1: main = ("Draw", D, lambda x, y: x == y)
    else: main = (f"{fn} or draw", pf + D, lambda x, y: win(x, y) or x == y)
    G = [("Over 1.5 goals", lambda x, y: x + y >= 2), ("Over 2.5 goals", lambda x, y: x + y >= 3), ("Under 2.5 goals", lambda x, y: x + y <= 2),
         ("Under 3.5 goals", lambda x, y: x + y <= 3), ("Both teams score", lambda x, y: x > 0 and y > 0), ("Not both teams score", lambda x, y: not (x > 0 and y > 0)),
         (f"{fn} over 1.5 goals", lambda x, y: favg(x, y) >= 2)]
    G = [(n, S(g, t), t) for n, t in G]
    sc = lambda t: t[1] - (.12 if 1 / t[1] < 1.3 else 0) - (.04 if t[0].startswith("Under 3.5") or t[0].startswith("Over 1.5") else 0)
    goals = sorted(G, key=sc, reverse=True)[0]
    C = [(f"{fn} -1.5 handicap", lambda x, y: mar(x, y) >= 2), (f"{fn} win & over 1.5", lambda x, y: win(x, y) and x + y >= 2),
         (f"{fn} win & BTTS", lambda x, y: win(x, y) and x > 0 and y > 0), (f"{fn} draw no bet", None), (f"{fn} win to nil", lambda x, y: win(x, y) and (y if fav == 'h' else x) == 0),
         (f"{fn} or draw", lambda x, y: win(x, y) or x == y), ("Over 2.5 goals", lambda x, y: x + y >= 3), ("Under 3.5 goals", lambda x, y: x + y <= 3)]
    C2 = []
    for n, t in C:
        p = pf / (1 - D) if t is None else S(g, t)
        if t is None: t = lambda x, y: win(x, y) if x != y else None
        if n != main[0] and n != goals[0] and 1 / p >= 1.35 and p >= .45: C2.append((n, p, t))
    also = sorted(C2, key=lambda t: -t[1])[0] if C2 else (f"{fn} or draw", pf + D, lambda x, y: win(x, y) or x == y)
    cs = max(((x, y) for x in range(7) for y in range(7)), key=lambda t: g[t])
    return main, goals, also, cs

def grade(old_data, results):
    LG = {l['id']: l for l in old_data['leagues']}; out = []
    for f in old_data['fixtures']:
        k = (f['lg'], f['h'], f['a'])
        if k not in results: continue
        hg, ag = results[k]; main, goals, also, cs = picks(LG[f['lg']], f)
        row = {"date": f['date'], "lg": f['lg'], "h": f['h'], "a": f['a'], "s": [hg, ag], "p": []}
        for kind, (n, p, t) in (("Prediction", main), ("Goals", goals), ("Also good", also)):
            r = t(hg, ag); row["p"].append([kind, n, round(p, 3), None if r is None else bool(r)])
        row["cs"] = [cs[0], cs[1], cs == (hg, ag)]
        out.append(row)
    return out
