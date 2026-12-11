"""Fetch hourly ERA5 single-level fields for the Kristin reconstruction window."""
import cdsapi, pathlib, zipfile
OUT = pathlib.Path(__file__).resolve().parent.parent / "data/raw/era5"
OUT.mkdir(parents=True, exist_ok=True)
VARS = ["10m_u_component_of_wind", "10m_v_component_of_wind",
        "10m_wind_gust_since_previous_post_processing",
        "mean_sea_level_pressure", "total_precipitation"]
AREA = [44, -16, 36, -5]  # N, W, S, E
JOBS = {"2026-01": [f"{d:02d}" for d in range(26, 32)],
        "2026-02": [f"{d:02d}" for d in range(1, 17)]}
c = cdsapi.Client(quiet=True)
for ym, days in JOBS.items():
    y, m = ym.split("-")
    target = OUT / f"era5_{y}{m}.zip"
    if target.exists():
        continue
    c.retrieve("reanalysis-era5-single-levels", {
        "product_type": ["reanalysis"], "variable": VARS,
        "year": [y], "month": [m], "day": days,
        "time": [f"{h:02d}:00" for h in range(24)],
        "area": AREA, "data_format": "netcdf", "download_format": "unarchived",
    }, str(target))
    with zipfile.ZipFile(target) as z:
        z.extractall(OUT / f"{y}{m}")
    print("done", ym)
