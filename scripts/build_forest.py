"""Forest damage layer: when the forest fell (A) and when satellites saw it (B).

A  Copernicus EMS Risk & Recovery EMSN233, product P01 "Delineation and Grading of Wind-Damaged Forest Areas"
   (data/raw/emsn233/). The product has no time per polygon; each damaged cell is timed by the hour of the
   strongest ERA5 gust over it on the night of 27-28 Jan (ERA5 gust = max in the previous hour, so the peak is
   placed half an hour before the hour it is reported in, refined between hours). Modelled timing.
B  Global Forest Watch umd_glad_dist_alerts (OPERA/HLS-based vegetation disturbance), public tiles cached by
   scripts/fetch_gfw_dist.py. Date = first detection by satellite, not the date of damage. All alerts in the area
   from 28 Jan on are kept, inside or outside the Copernicus footprint (they also catch harvests, salvage logging).

Grid: Web Mercator zoom 12 (~29 m at 39.7°N); polygons rasterised at zoom 13 and reduced (max severity).
Output: public/data/forest.png (RGB: R = A time step of 10 min from 27 Jan 18:00, 255 none; G = severity 0-3;
B = B detection day from 28 Jan, 255 none) and public/data/forest.json (grid, cumulative hectares).
"""
import json, math, pathlib, datetime as dt
import numpy as np
import shapefile
from PIL import Image, ImageDraw
from pyproj import Transformer

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/emsn233/GDB_EMSN233/VectorPackage/P01_DGWFA_Damaged_Areas.shp"
GFW = ROOT / "data/raw/gfw_dist/z12"
PUB = ROOT / "public/data"
Z = 12
A_T0, A_STEP = 42.0, 1 / 6          # 27 Jan 18:00, 10-minute steps (hours since 26 Jan 00:00 UTC)
A_END = 62.0                         # 28 Jan 14:00
B_DAY0 = (dt.date(2026, 1, 28) - dt.date(2020, 12, 31)).days   # GFW day counter on 28 Jan
B_T0 = 48.0                          # 28 Jan 00:00
SEV = {"Low Severity": 1, "Moderate Severity": 2, "High Severity": 3}


def gx(lon, z): return (lon + 180) / 360 * 256 * 2 ** z
def gy(lat, z):
    s = math.sin(math.radians(lat))
    return (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * 256 * 2 ** z
def lon_of(x, z): return x / (256 * 2 ** z) * 360 - 180
def lat_of(y, z): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / (256 * 2 ** z)))))


r = shapefile.Reader(str(RAW))
utm = Transformer.from_crs("EPSG:32629", "EPSG:4326", always_xy=True)
w, s = utm.transform(r.bbox[0], r.bbox[1]); e, n = utm.transform(r.bbox[2], r.bbox[3])
w2, n2 = utm.transform(r.bbox[0], r.bbox[3]); e2, s2 = utm.transform(r.bbox[2], r.bbox[1])
W_, S_, E_, N_ = min(w, w2) - 0.01, min(s, s2) - 0.01, max(e, e2) + 0.01, max(n, n2) + 0.01
x0, y0 = int(gx(W_, Z)), int(gy(N_, Z))
x1, y1 = int(math.ceil(gx(E_, Z))), int(math.ceil(gy(S_, Z)))
Wd, Hd = x1 - x0, y1 - y0
print(f"grid {Wd}x{Hd} at z{Z}")

# ---------------------------------------------------------------- A: rasterise severity at z13
hi = Image.new("L", (Wd * 2, Hd * 2), 0)
draw = ImageDraw.Draw(hi)
recs = sorted(zip(r.iterShapes(), r.iterRecords()), key=lambda sr: SEV[sr[1]["Grading"]])   # high drawn last
for shp, rec in recs:
    v = SEV[rec["Grading"]]
    parts = list(shp.parts) + [len(shp.points)]
    for a, b in zip(parts, parts[1:]):
        pts = shp.points[a:b]
        if len(pts) < 3: continue
        lon, lat = utm.transform([p[0] for p in pts], [p[1] for p in pts])
        ring = [(gx(lo, Z + 1) - 2 * x0, gy(la, Z + 1) - 2 * y0) for lo, la in zip(lon, lat)]
        # shapefile rings: clockwise = outer, counter-clockwise = hole
        area2 = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(pts, pts[1:] + pts[:1]))
        draw.polygon(ring, fill=v if area2 < 0 else 0)
sev13 = np.asarray(hi)
rows13_lat = np.array([lat_of(2 * y0 + i + 0.5, Z + 1) for i in range(Hd * 2)])
cell13_ha = (40075016.7 / (256 * 2 ** (Z + 1)) * np.cos(np.radians(rows13_lat))) ** 2 / 1e4
tot = {k: float((cell13_ha[:, None] * (sev13 == v)).sum()) for k, v in SEV.items()}
print("damaged ha (rasterised):", {k: round(v) for k, v in tot.items()}, "total", round(sum(tot.values())))
sev = sev13.reshape(Hd, 2, Wd, 2).max(axis=(1, 3))
# true areas from the polygons (rasterising pads small patches); curves below are scaled to these
true = {k: 0.0 for k in SEV}
for rec in r.iterRecords(): true[rec["Grading"]] += rec["Shape_Area"] / 1e4
scale = sum(true.values()) / sum(tot.values())
print("polygon ha:", {k: round(v) for k, v in true.items()}, "total", round(sum(true.values())), f"(raster scale {scale:.3f})")

# ---------------------------------------------------------------- A: time of the strongest gust
meta = json.loads((PUB / "era5/meta.json").read_text())
gust = np.frombuffer((PUB / "era5/gust.bin").read_bytes(), np.uint8).reshape(meta["nt"], meta["ny"], meta["nx"])
gv = meta["vars"]["gust"]; gust = gv["offset"] + gv["scale"] * gust.astype("float64")
hours = np.arange(A_T0, A_END + 1)                                    # report hours
ks = (hours - meta["tStart"]).astype(int)
lons = np.array([lon_of(x0 + j + 0.5, Z) for j in range(Wd)])
fi_x = (lons - meta["lon0"]) / meta["dlon"]
ix = np.clip(np.floor(fi_x).astype(int), 0, meta["nx"] - 2); fx = fi_x - ix
tstep = np.full((Hd, Wd), 255, np.uint8)
for i in range(Hd):
    if not sev[i].any(): continue
    lat = lat_of(y0 + i + 0.5, Z)
    fi_y = (lat - meta["lat0"]) / meta["dlat"]; iy = min(max(int(math.floor(fi_y)), 0), meta["ny"] - 2); fy = fi_y - iy
    G = ((1 - fy) * ((1 - fx) * gust[ks][:, iy, ix] + fx * gust[ks][:, iy, ix + 1])
         + fy * ((1 - fx) * gust[ks][:, iy + 1, ix] + fx * gust[ks][:, iy + 1, ix + 1]))      # (hours, Wd)
    k = np.clip(G.argmax(axis=0), 1, len(hours) - 2)
    cols = np.arange(Wd)
    a, b, c = G[k - 1, cols], G[k, cols], G[k + 1, cols]
    den = a - 2 * b + c
    off = np.where(np.abs(den) > 1e-9, 0.5 * (a - c) / den, 0).clip(-0.5, 0.5)
    t_peak = hours[k] + off - 0.5                                     # gust = max over the previous hour
    st = np.clip(np.round((t_peak - A_T0) / A_STEP), 0, 250).astype(np.uint8)
    tstep[i] = np.where(sev[i] > 0, st, 255)

st13 = np.repeat(np.repeat(tstep, 2, 0), 2, 1)
dmg13 = sev13 > 0
nA = int(round((A_END - A_T0) / A_STEP)) + 1
cumA = [round(float((cell13_ha[:, None] * (dmg13 & (st13 <= k))).sum()) * scale) for k in range(nA)]
print("A: half the damage timed by", A_T0 + A_STEP * next(k for k, v in enumerate(cumA) if v >= cumA[-1] / 2), "h;",
      "range of timing", A_T0 + A_STEP * int(tstep[tstep < 255].min()), "-", A_T0 + A_STEP * int(tstep[tstep < 255].max()))

# ---------------------------------------------------------------- B: satellite detection day
bday = np.full((Hd, Wd), 255, np.uint8)
for ty in range(y0 // 256, (y1 - 1) // 256 + 1):
    for tx in range(x0 // 256, (x1 - 1) // 256 + 1):
        f = GFW / f"{tx}_{ty}.png"
        if not f.exists(): continue
        a = np.asarray(Image.open(f).convert("RGBA")).astype(int)
        d = np.where(a[..., 3] > 0, a[..., 0] * 255 + a[..., 1] - B_DAY0, -1)
        d = np.where((d >= 0) & (d <= 250), d, 255).astype(np.uint8)
        # paste the overlap of this tile into the grid
        gx0, gy0 = tx * 256 - x0, ty * 256 - y0
        sx0, sy0 = max(0, -gx0), max(0, -gy0)
        dx0, dy0 = max(0, gx0), max(0, gy0)
        wv, hv = min(256 - sx0, Wd - dx0), min(256 - sy0, Hd - dy0)
        if wv > 0 and hv > 0:
            bday[dy0:dy0 + hv, dx0:dx0 + wv] = d[sy0:sy0 + hv, sx0:sx0 + wv]
rows_lat = np.array([lat_of(y0 + i + 0.5, Z) for i in range(Hd)])
cell_ha = (40075016.7 / (256 * 2 ** Z) * np.cos(np.radians(rows_lat))) ** 2 / 1e4
inside = sev > 0
nB = 251
cumB_in = [round(float((cell_ha[:, None] * ((bday <= k) & inside)).sum())) for k in range(nB)]
cumB_out = [round(float((cell_ha[:, None] * ((bday <= k) & ~inside)).sum())) for k in range(nB)]
dmg_ha = float((cell_ha[:, None] * inside).sum())
print(f"B: alerts by 16 Feb {cumB_in[19] + cumB_out[19]} ha, by 30 Apr {cumB_in[92] + cumB_out[92]} ha "
      f"({cumB_in[92]} ha inside the Copernicus footprint = {cumB_in[92] / dmg_ha:.0%} of it at grid resolution)")

Image.fromarray(np.dstack([tstep, sev.astype(np.uint8), bday]), "RGB").save(PUB / "forest.png", optimize=True)
out = {
    "coords": [[lon_of(x0, Z), lat_of(y0, Z)], [lon_of(x1, Z), lat_of(y0, Z)], [lon_of(x1, Z), lat_of(y1, Z)], [lon_of(x0, Z), lat_of(y1, Z)]],
    "width": Wd, "height": Hd,
    "a": {"t0": A_T0, "step": A_STEP, "cumHa": cumA, "totalHa": {k.split()[0].lower(): round(v) for k, v in true.items()},
          "source": "Copernicus EMS EMSN233 (wind-damaged forest, graded), timed by the ERA5 gust peak: " + meta.get("source", "ERA5 (Copernicus Climate Data Store)")},
    "b": {"t0": B_T0, "stepH": 24, "cumHaInside": cumB_in, "cumHaOutside": cumB_out,
          "source": "Global Forest Watch umd_glad_dist_alerts (OPERA/HLS vegetation disturbance): date of first detection"},
}
(PUB / "forest.json").write_text(json.dumps(out, separators=(",", ":")))
print(f"forest.png {(PUB / 'forest.png').stat().st_size / 1024:.0f} KB")
