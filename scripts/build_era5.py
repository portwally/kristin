"""Pack the hourly ERA5 fields into byte grids for the viewer.

Each variable becomes public/data/era5/<var>.bin: uint8, layout [time][lat (north→south)][lon (west→east)],
decoded as value = offset + scale * byte. meta.json describes the grid and time axis.
"""
import json, os, pathlib, datetime as dt
import numpy as np
import xarray as xr

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = pathlib.Path(os.environ.get("ERA5_RAW", ROOT / "data/raw/era5"))  # override to test with a sample
OUT = ROOT / "public/data/era5"
OUT.mkdir(parents=True, exist_ok=True)
T0 = np.datetime64("2026-01-26T00:00")

# name: (netcdf variable, stepType file, offset, scale, transform to display units)
VARS = {
    "u": ("u10", "instant", -50.0, 100 / 255, lambda a: a),                 # m/s
    "v": ("v10", "instant", -50.0, 100 / 255, lambda a: a),                 # m/s
    "gust": ("fg10", "max", 0.0, 250 / 255, lambda a: a * 3.6),             # km/h, max in previous hour
    "msl": ("msl", "instant", 950.0, 90 / 255, lambda a: a / 100),          # hPa
    "rain": ("tp", "accum", 0.0, 0.05, lambda a: a * 1000),                 # mm in previous hour
}


def load(step):
    parts = [xr.open_dataset(f) for f in sorted(RAW.glob(f"2026*/data_stream-oper_stepType-{step}.nc"))]
    return xr.concat(parts, dim="valid_time").sortby("valid_time")


if not list(RAW.glob("2026*/data_stream-oper_stepType-*.nc")):
    print(f"No ERA5 files in {RAW} yet; keeping the existing public/data/era5 (Open-Meteo stand-in if present).")
    raise SystemExit(0)

cache = {}
meta = None
for name, (var, step, off, scale, fn) in VARS.items():
    ds = cache.setdefault(step, load(step))
    da = ds[var]
    arr = fn(da.values.astype("float64"))
    q = np.clip(np.round((arr - off) / scale), 0, 255).astype(np.uint8)
    (OUT / f"{name}.bin").write_bytes(q.tobytes())
    if meta is None:
        lat = ds["latitude"].values; lon = ds["longitude"].values
        t = ds["valid_time"].values
        meta = {"t0": "2026-01-26T00:00Z", "tStart": float((t[0] - T0) / np.timedelta64(1, "h")),
                "nt": int(len(t)), "ny": int(len(lat)), "nx": int(len(lon)),
                "lat0": float(lat[0]), "lon0": float(lon[0]),
                "dlat": float(lat[1] - lat[0]), "dlon": float(lon[1] - lon[0]), "vars": {}}
        steps = np.diff(t) / np.timedelta64(1, "h")
        assert (steps == 1).all(), "time axis must be hourly without gaps"
    meta["vars"][name] = {"offset": off, "scale": scale, "max": float(np.nanmax(arr)), "min": float(np.nanmin(arr))}
    print(f"{name:5} {q.nbytes/1024:7.0f} KB  range {np.nanmin(arr):.1f}..{np.nanmax(arr):.1f}")
(OUT / "meta.json").write_text(json.dumps(meta, indent=1))
print(meta["nt"], "hours from", meta["tStart"], "grid", meta["ny"], "x", meta["nx"])
