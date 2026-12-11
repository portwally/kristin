import cdsapi
c = cdsapi.Client(quiet=True)
c.retrieve("reanalysis-era5-single-levels", {
    "product_type": ["reanalysis"],
    "variable": ["10m_u_component_of_wind", "10m_v_component_of_wind",
                 "10m_wind_gust_since_previous_post_processing",
                 "mean_sea_level_pressure", "total_precipitation"],
    "year": ["2026"], "month": ["01"], "day": ["28"],
    "time": [f"{h:02d}:00" for h in range(0, 12)],
    "area": [41, -10, 38.5, -7],
    "data_format": "netcdf", "download_format": "unarchived",
}, "era5_20260128.nc")
print("downloaded")
