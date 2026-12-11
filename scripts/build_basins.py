"""River basins for the rain totals: everything that drains past a chosen point.

Source: HydroBASINS v1c level 7, Europe (Lehner & Grill 2013, HydroSHEDS), in data/raw/hydrobasins/.
For each outlet, take the level-7 unit containing the point and every unit whose NEXT_DOWN chain
reaches it. Output public/data/basins.json: name, outlet, area (km²), simplified outer rings, and the
list of member unit ids (used by build_imerg.py to rasterise the same basins).
"""
import json, pathlib
import shapefile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHP = ROOT / "data/raw/hydrobasins/hybas_eu_lev07_v1c.shp"
OUT = ROOT / "public/data/basins.json"

OUTLETS = [  # name, river label, outlet point (lon, lat)
    ("Mondego basin", "Mondego", (-8.4305, 40.206)),          # unit holding the Ponte Santa Clara gauge (lev 7 does not split the Mondego)
    ("Tejo above Almourol", "Tejo", (-8.384, 39.4619)),        # Almourol gauge
    ("Lis basin", "Lis", (-8.807, 39.744)),                    # Leiria city
]


def rings_of(shape):
    pts, parts = shape.points, list(shape.parts) + [len(shape.points)]
    return [pts[parts[i]:parts[i + 1]] for i in range(len(parts) - 1)]


def signed_area(r):
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1])) / 2


def inside(pt, ring):
    x, y = pt; c = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
            c = not c
    return c


def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    dx, dy = x1 - x0, y1 - y0; n = (dx * dx + dy * dy) ** 0.5 or 1e-12
    dmax, idx = 0, 0
    for i in range(1, len(pts) - 1):
        d = abs(dy * pts[i][0] - dx * pts[i][1] + x1 * y0 - y1 * x0) / n
        if d > dmax:
            dmax, idx = d, i
    if dmax <= eps:
        return [pts[0], pts[-1]]
    return rdp(pts[:idx + 1], eps)[:-1] + rdp(pts[idx:], eps)


def main():
    sf = shapefile.Reader(str(SHP))
    fields = [f[0] for f in sf.fields[1:]]
    recs, shapes = {}, {}
    for sr in sf.iterShapeRecords():
        b = sr.shape.bbox
        if b[2] < -10 or b[0] > 0 or b[3] < 36 or b[1] > 44.5:   # Iberia only
            continue
        r = dict(zip(fields, sr.record))
        recs[r["HYBAS_ID"]] = r; shapes[r["HYBAS_ID"]] = sr.shape
    up = {}
    for hid, r in recs.items():
        up.setdefault(r["NEXT_DOWN"], []).append(hid)

    basins = []
    for name, river, pt in OUTLETS:
        start = next(h for h, s in shapes.items()
                     if s.bbox[0] <= pt[0] <= s.bbox[2] and s.bbox[1] <= pt[1] <= s.bbox[3]
                     and any(inside(pt, ring) for ring in rings_of(s)))
        members, stack = [], [start]
        while stack:
            h = stack.pop(); members.append(h); stack += up.get(h, [])
        area = sum(recs[h]["SUB_AREA"] for h in members)
        rings = []
        for h in members:
            for ring in rings_of(shapes[h]):
                if signed_area(ring) < 0:      # shapefile outer rings are clockwise
                    s = rdp(ring, 0.004)
                    if len(s) >= 4:
                        rings.append([[round(x, 4), round(y, 4)] for x, y in s])
        print(f"{name}: {len(members)} units, {area:,.0f} km²")
        basins.append({"name": name, "river": river, "outlet": pt, "areaKm2": round(area),
                       "units": members, "rings": rings})
    OUT.write_text(json.dumps({"source": "HydroBASINS v1c level 7 (Lehner & Grill 2013, HydroSHEDS)",
                               "basins": basins}, separators=(",", ":")))
    print("wrote", OUT, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
