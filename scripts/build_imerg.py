"""Pack IMERG half-hourly rain for the viewer: map frames + basin-mean totals.

Input: data/raw/imerg/<YYYYMMDD>/<HHMM>.nc4 (fetch_imerg.py), IMERG Late v07 'precipitation' in mm/h,
each file the mean rate over the half hour starting at HHMM UTC.
Basins: public/data/basins.json (build_basins.py) + the HydroBASINS shapes for exact masks.

Output:
- public/data/imerg/rain.bin  uint8 [frame][row][col], row 0 = north; value = round(sqrt(mm/h) * 40), 255 = missing
- public/data/imerg/meta.json grid, frame start times (hours since 2026-01-26 00Z), source,
  basins: name, areaKm2, cumulative basin-mean rain (mm) at the END of each half hour, and the
  max half-hour basin rate.
"""
import datetime as dt, json, pathlib, sys
import numpy as np, netCDF4, shapefile

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/imerg"
OUT = ROOT / "public/data/imerg"
SHP = ROOT / "data/raw/hydrobasins/hybas_eu_lev07_v1c.shp"
T0 = dt.datetime(2026, 1, 26)
VIEW = (-10.6, 36.9, -6.0, 42.3)   # map frames: mainland Portugal (W, S, E, N)


def frames():
    out = []
    for d in sorted(RAW.iterdir()):
        if not d.is_dir():
            continue
        for f in sorted(d.glob("*.nc4")):
            start = dt.datetime.strptime(d.name + f.stem, "%Y%m%d%H%M")
            out.append(((start - T0).total_seconds() / 3600, f))
    return out


def inside_mask(lons, lats, shapes):
    """Cell-centre point-in-polygon for all outer rings (holes ignored; HydroBASINS units have none that matter)."""
    LON, LAT = np.meshgrid(lons, lats)
    m = np.zeros(LON.shape, bool)
    for s in shapes:
        pts, parts = s.points, list(s.parts) + [len(s.points)]
        for i in range(len(parts) - 1):
            ring = np.array(pts[parts[i]:parts[i + 1]])
            x0, y0 = ring[:-1, 0], ring[:-1, 1]; x1, y1 = ring[1:, 0], ring[1:, 1]
            b = (LON >= ring[:, 0].min()) & (LON <= ring[:, 0].max()) & (LAT >= ring[:, 1].min()) & (LAT <= ring[:, 1].max())
            if not b.any():
                continue
            px, py = LON[b][:, None], LAT[b][:, None]
            cross = ((y0 > py) != (y1 > py)) & (px < x0 + (py - y0) * (x1 - x0) / np.where(y1 == y0, 1e-12, y1 - y0))
            m[b] ^= (cross.sum(1) % 2).astype(bool)
    return m


def main():
    fr = frames()
    if not fr:
        print(f"No IMERG files in {RAW}; run scripts/fetch_imerg.py first."); raise SystemExit(0)
    with netCDF4.Dataset(fr[0][1]) as d:
        lons = np.asarray(d["lon"][:], float); lats = np.asarray(d["lat"][:], float)
    # expected: full half-hour series with no holes
    ts = np.array([t for t, _ in fr])
    gaps = np.where(np.diff(ts) > 0.51)[0]
    for g in gaps:
        print(f"gap after t={ts[g]:.1f}h ({(ts[g+1]-ts[g])*2-1:.0f} half-hours missing)")
    rate = np.full((len(fr), len(lats), len(lons)), np.nan, np.float32)   # [t][lat][lon], lat ascending
    for k, (_, f) in enumerate(fr):
        with netCDF4.Dataset(f) as d:
            p = d["precipitation"][0]          # [lon][lat], masked where missing
            rate[k] = np.ma.filled(p.astype(np.float32), np.nan).T
    print(f"{len(fr)} half-hours, t {ts[0]:.1f} .. {ts[-1]:.1f} h; grid {len(lats)}x{len(lons)}; "
          f"max {np.nanmax(rate):.1f} mm/h; missing {np.isnan(rate).mean()*100:.2f} %")

    # --- basin means (area-weighted by cos(lat))
    sf = shapefile.Reader(str(SHP))
    by_id = {}
    for sr in sf.iterShapeRecords():
        b = sr.shape.bbox
        if b[2] < -10 or b[0] > 0 or b[3] < 36 or b[1] > 44.5:
            continue
        by_id[sr.record["HYBAS_ID"]] = sr.shape
    bj = json.loads((ROOT / "public/data/basins.json").read_text())
    w = np.cos(np.radians(lats))[:, None] * np.ones((1, len(lons)))
    basins = []
    for b in bj["basins"]:
        m = inside_mask(lons, lats, [by_id[h] for h in b["units"]])
        cells = int(m.sum())
        ww = np.where(m, w, 0.0)
        r = np.nansum(rate * ww, axis=(1, 2)) / ww.sum()           # basin-mean mm/h per half hour
        cum = np.cumsum(r * 0.5)
        k_start = int(np.searchsorted(ts, 0.0))
        print(f"{b['name']}: {cells} cells; {cum[-1]:.0f} mm since {fr[0][1].parent.name}, "
              f"{cum[-1]-(cum[k_start-1] if k_start else 0):.0f} mm from 26 Jan; max {r.max():.1f} mm/h at t={ts[r.argmax()]:.1f}")
        basins.append({"name": b["name"], "river": b["river"], "areaKm2": b["areaKm2"], "cells": cells,
                       "cumMm": [round(float(v), 1) for v in cum], "maxRate": round(float(r.max()), 2)})

    # --- map frames over mainland Portugal, north row first
    W_, S_, E_, N_ = VIEW
    ci = np.where((lons >= W_) & (lons <= E_))[0]; ri = np.where((lats >= S_) & (lats <= N_))[0][::-1]
    sub = rate[:, ri][:, :, ci]
    q = np.where(np.isnan(sub), 255, np.clip(np.round(np.sqrt(np.maximum(sub, 0)) * 40), 0, 254)).astype(np.uint8)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "rain.bin").write_bytes(q.tobytes())
    meta = {
        "source": "NASA GPM IMERG Late Run v07, half-hourly 0.1° (GES DISC, GPM_3IMERGHHL); satellite-only, "
                  "climatologically calibrated: not corrected with this month's rain gauges",
        "t": [round(float(t), 2) for t in ts], "step": 0.5,
        "nx": len(ci), "ny": len(ri), "lon0": float(lons[ci[0]]), "lat0": float(lats[ri[0]]), "dlon": 0.1, "dlat": -0.1,
        "encoding": "mm/h = (v/40)^2, 255 missing",
        "basins": basins,
    }
    (OUT / "meta.json").write_text(json.dumps(meta, separators=(",", ":")))
    print("wrote", OUT / "rain.bin", (OUT / "rain.bin").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    sys.exit(main())
