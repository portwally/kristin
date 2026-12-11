"""River stretches and reservoir outlines for Act 2, from data/raw/osm/rivers_overpass.json.

Each river way is cut into stretches, each driven by one SNIRH gauge (or none: drawn dim as context).
OSM draws waterways in flow direction, so vertex order is also the direction the streaks move.
Writes public/data/river_net.json.
"""
import json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/osm/rivers_overpass.json"
OUT = ROOT / "public/data/river_net.json"

SC, PEN, CON, CAB, ALM = "Ponte Santa Clara (Coimbra)", "Ponte Penacova", "Ponte Conraria", "Ponte Cabouco", "Almourol"


def gauge_for(river: str, lon: float, lat: float):
    if river == "Mondego":
        if lon <= -8.43: return SC          # Coimbra to the sea (Baixo Mondego)
        if lon <= -8.25: return PEN         # Raiva dam to Coimbra
        return None                          # above the dams: no gauge in our set
    if river == "Ceira":
        if lon <= -8.385: return CON        # lower Ceira to the confluence
        if lon <= -8.15: return CAB
        return None
    if river == "Tejo":
        if -9.0 < lon <= -8.15 and lat > 38.85: return ALM   # Abrantes to Vila Franca
        return None
    return None

# Approximate total capacities (hm³), used only to say how full a reservoir is.
CAPACITY = {"Aguieira": 423, "Raiva": 24, "Fronhas": 62, "Castelo de Bode": 1095}


def rdp(pts, eps):
    if len(pts) < 3: return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    n = (dx * dx + dy * dy) ** 0.5 or 1e-12
    i, dmax = 0, 0.0
    for k in range(1, len(pts) - 1):
        d = abs(dy * pts[k][0] - dx * pts[k][1] + x2 * y1 - y2 * x1) / n
        if d > dmax: i, dmax = k, d
    if dmax <= eps: return [pts[0], pts[-1]]
    return rdp(pts[:i + 1], eps)[:-1] + rdp(pts[i:], eps)


def river_name(tags):
    n = tags.get("name", "")
    return n[4:] if n.startswith("Rio ") else n


def join_rings(parts):
    """Join open member ways into closed rings by matching endpoints."""
    parts = [p[:] for p in parts if len(p) > 1]
    rings = []
    while parts:
        ring = parts.pop(0)
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, p in enumerate(parts):
                if p[0] == ring[-1]: ring += p[1:]
                elif p[-1] == ring[-1]: ring += p[::-1][1:]
                elif p[-1] == ring[0]: ring = p[:-1] + ring
                elif p[0] == ring[0]: ring = p[::-1][:-1] + ring
                else: continue
                parts.pop(i); changed = True; break
        if ring[0] == ring[-1] and len(ring) > 3: rings.append(ring)
    return rings


d = json.loads(RAW.read_text())
stretches, reservoirs = [], []
for e in d["elements"]:
    tags = e.get("tags", {})
    if tags.get("waterway") == "river":
        river = river_name(tags)
        pts = [(round(g["lon"], 5), round(g["lat"], 5)) for g in e["geometry"]]
        # cut into runs that share a gauge; keep the shared vertex so runs stay joined
        run, cur = [pts[0]], gauge_for(river, *pts[0])
        for p in pts[1:]:
            g = gauge_for(river, *p)
            run.append(p)
            if g != cur:
                stretches.append({"river": river, "gauge": cur, "coords": run}); run, cur = [p], g
        if len(run) > 1: stretches.append({"river": river, "gauge": cur, "coords": run})
    elif tags.get("natural") == "water":
        name = next(k for k in CAPACITY if k.replace(" de ", " d") in tags["name"].replace(" de ", " d").replace(" do ", " d"))
        if e["type"] == "way":
            rings = [[(round(g["lon"], 5), round(g["lat"], 5)) for g in e["geometry"]]]
        else:
            rings = join_rings([[(round(g["lon"], 5), round(g["lat"], 5)) for g in m["geometry"]]
                                for m in e["members"] if m.get("role") == "outer" and m.get("geometry")])
        # a closed ring has equal ends, which RDP would collapse: simplify the two halves separately
        rings = [rdp(r[:len(r) // 2 + 1], 0.0002)[:-1] + rdp(r[len(r) // 2:], 0.0002) for r in rings if len(r) > 3]
        reservoirs.append({"name": name, "gauge": name, "capacity": CAPACITY[name], "rings": [r for r in rings if len(r) > 3]})

for s in stretches:
    s["coords"] = [list(p) for p in rdp(s["coords"], 0.0003)]
OUT.write_text(json.dumps({"stretches": stretches, "reservoirs": reservoirs}, separators=(",", ":")))
from collections import Counter
print(Counter((s["river"], s["gauge"]) for s in stretches))
print([(r["name"], len(r["rings"]), sum(len(x) for x in r["rings"])) for r in reservoirs])
print(f"{OUT.stat().st_size / 1024:.0f} KB")
