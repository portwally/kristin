"""Stand-in for the Climate Data Store: build the same ERA5 byte grids from Open-Meteo's ERA5 archive.

Open-Meteo serves ERA5 point by point (no queue). We request every 0.25° grid point of the viewer's
domain in batches and pack them exactly like build_era5.py does, with "source" set in meta.json.
Run build_era5.py later to replace this with the Climate Data Store download.
"""
import json, math, pathlib, time, urllib.parse, urllib.request
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "data/raw/era5_openmeteo"
OUT = ROOT / "public/data/era5"
CACHE.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)

N, W, S, E = 44.0, -16.0, 36.0, -5.0
STEP = 0.25
START, END = "2026-01-26", "2026-02-16"
lats = [N - i * STEP for i in range(int(round((N - S) / STEP)) + 1)]   # north → south
lons = [W + j * STEP for j in range(int(round((E - W) / STEP)) + 1)]   # west → east
points = [(la, lo) for la in lats for lo in lons]
HOURLY = ["wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "pressure_msl", "precipitation"]
BATCH = 100

for b in range(0, len(points), BATCH):
    f = CACHE / f"batch_{b:05d}.json"
    if f.exists():
        continue
    chunk = points[b:b + BATCH]
    q = urllib.parse.urlencode({
        "latitude": ",".join(f"{la:.2f}" for la, _ in chunk),
        "longitude": ",".join(f"{lo:.2f}" for _, lo in chunk),
        "start_date": START, "end_date": END, "hourly": ",".join(HOURLY),
        "models": "era5", "wind_speed_unit": "ms", "timezone": "UTC",
    })
    for attempt in range(6):
        try:
            req = urllib.request.Request("https://archive-api.open-meteo.com/v1/archive?" + q,
                                         headers={"User-Agent": "geo-research-script/1.0"})
            data = urllib.request.urlopen(req, timeout=120).read()
            break
        except urllib.error.HTTPError as e:
            wait = 65 if e.code == 429 else 10 * (attempt + 1)
            print(f"  batch {b}: HTTP {e.code}, waiting {wait}s")
            time.sleep(wait)
    else:
        raise SystemExit(f"batch {b} failed")
    f.write_bytes(data)
    print(f"batch {b // BATCH + 1}/{math.ceil(len(points) / BATCH)} ok")
    time.sleep(15)  # stay well inside the free per-minute limit

# ---------------------------------------------------------------- assemble
rows = []
for b in range(0, len(points), BATCH):
    d = json.loads((CACHE / f"batch_{b:05d}.json").read_text())
    rows.extend(d if isinstance(d, list) else [d])
assert len(rows) == len(points), (len(rows), len(points))
times = rows[0]["hourly"]["time"]
nt, ny, nx = len(times), len(lats), len(lons)


def grid(var):
    a = np.array([[np.nan if v is None else v for v in r["hourly"][var]] for r in rows], dtype="float64")
    return a.T.reshape(nt, ny, nx)


spd, dirn = grid("wind_speed_10m"), np.radians(grid("wind_direction_10m"))
fields = {
    "u": (-spd * np.sin(dirn), -50.0, 100 / 255),
    "v": (-spd * np.cos(dirn), -50.0, 100 / 255),
    "gust": (grid("wind_gusts_10m") * 3.6, 0.0, 250 / 255),   # m/s → km/h, max in previous hour
    "msl": (grid("pressure_msl"), 950.0, 90 / 255),
    "rain": (grid("precipitation"), 0.0, 0.05),
}
t0 = np.datetime64("2026-01-26T00:00")
meta = {"source": "ERA5 via Open-Meteo archive (temporary stand-in for the Climate Data Store download)",
        "t0": "2026-01-26T00:00Z",
        "tStart": float((np.datetime64(times[0]) - t0) / np.timedelta64(1, "h")),
        "nt": nt, "ny": ny, "nx": nx, "lat0": lats[0], "lon0": lons[0], "dlat": -STEP, "dlon": STEP, "vars": {}}
for name, (arr, off, scale) in fields.items():
    arr = np.where(np.isnan(arr), off, arr)
    q = np.clip(np.round((arr - off) / scale), 0, 255).astype(np.uint8)
    (OUT / f"{name}.bin").write_bytes(q.tobytes())
    meta["vars"][name] = {"offset": off, "scale": scale, "max": float(arr.max()), "min": float(arr.min())}
    print(f"{name:5} {q.nbytes / 1024:7.0f} KB  range {arr.min():.1f}..{arr.max():.1f}")
(OUT / "meta.json").write_text(json.dumps(meta, indent=1))
print(nt, "hours, grid", ny, "x", nx)
