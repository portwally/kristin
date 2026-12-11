import cdsapi
c = cdsapi.Client(quiet=True)
c.retrieve("reanalysis-cerra-single-levels", {
    "variable": ["10m_wind_speed", "mean_sea_level_pressure"],
    "level_type": "surface_or_atmosphere",
    "data_type": ["reanalysis"],
    "product_type": "analysis",
    "year": ["2026"], "month": ["01"], "day": ["28"],
    "time": ["06:00"],
    "data_format": "grib",
}, "cerra_20260128_06.grib")
print("downloaded")
