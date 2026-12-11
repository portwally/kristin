"""Fetch Global Forest Watch DIST-ALERT tiles (umd_glad_dist_alerts, public PNG tiles) over the EMSN233 area.

Cached in data/raw/gfw_dist/z12/<x>_<y>.png. Encoding (checked in build_forest.py): day = R*255 + G counted from
2020-12-31; B = confidence (255 high, 155 low).
"""
import math, pathlib, time, urllib.request
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data/raw/gfw_dist/z12"; OUT.mkdir(parents=True, exist_ok=True)
W, S, E, N, Z = -9.20, 39.50, -8.02, 39.95, 12
def tx(lon): return int((lon + 180) / 360 * 2 ** Z)
def ty(lat):
    s = math.sin(math.radians(lat)); return int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * 2 ** Z)
n = 0
for x in range(tx(W), tx(E) + 1):
    for y in range(ty(N), ty(S) + 1):
        f = OUT / f"{x}_{y}.png"
        if f.exists(): continue
        req = urllib.request.Request(f"https://tiles.globalforestwatch.org/umd_glad_dist_alerts/latest/dynamic/{Z}/{x}/{y}.png",
                                     headers={"User-Agent": "geo-research-script/1.0"})
        f.write_bytes(urllib.request.urlopen(req, timeout=60).read()); n += 1; time.sleep(0.2)
print(n, "tiles fetched,", len(list(OUT.glob("*.png"))), "cached")
