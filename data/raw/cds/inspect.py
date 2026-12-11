import sys, glob, xarray as xr, numpy as np
for f in sorted(glob.glob(sys.argv[1] + "/*.nc")):
    ds = xr.open_dataset(f)
    print("==", f.split("/")[-1], dict(ds.sizes))
    for v in ds.data_vars:
        print("  ", v, ds[v].attrs.get("units"), ds[v].attrs.get("long_name"))
    t = ds["valid_time"].values
    print("   time", str(t[0])[:16], "->", str(t[-1])[:16])
    sel = dict(latitude=39.75, longitude=-8.75)
    if "fg10" in ds:
        s = ds["fg10"].sel(**sel, method="nearest").values * 3.6
        print("   Leiria gust km/h by hour:", np.round(s, 0).tolist())
        print("   domain max gust km/h:", round(float(ds["fg10"].max()) * 3.6, 1))
    if "msl" in ds:
        p = ds["msl"].sel(**sel, method="nearest").values / 100
        print("   Leiria MSLP hPa:", np.round(p, 1).tolist())
        print("   domain min MSLP hPa:", round(float(ds["msl"].min()) / 100, 1))
    if "tp" in ds:
        print("   domain max hourly precip mm:", round(float(ds["tp"].max()) * 1000, 1))
