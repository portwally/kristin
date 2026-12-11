"""Fetch MTG IR 10.5 frames from EUMETView WMS in Web Mercator (EPSG:3857)."""
import math, pathlib, urllib.request, urllib.parse, datetime as dt, time, subprocess
OUT = pathlib.Path(__file__).resolve().parent.parent / "data/raw/sat"
W, S, E, N = -16.0, 36.0, -5.0, 44.0
R = 6378137.0
def merc(lon, lat):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
x0, y0 = merc(W, S); x1, y1 = merc(E, N)
width = 900; height = round(width * (y1 - y0) / (x1 - x0))
t = dt.datetime(2026, 1, 27, 12); end = dt.datetime(2026, 1, 29, 0)
while t <= end:
    stamp = t.strftime("%Y%m%dT%H%M")
    png = OUT / f"ir_{stamp}.png"; jpg = OUT / f"ir_{stamp}.jpg"
    if not jpg.exists():
        q = urllib.parse.urlencode({"service": "WMS", "version": "1.3.0", "request": "GetMap",
            "layers": "mtg_fd:ir105_hrfi", "styles": "", "crs": "EPSG:3857",
            "bbox": f"{x0},{y0},{x1},{y1}", "width": width, "height": height,
            "format": "image/png", "time": t.strftime("%Y-%m-%dT%H:%M:00Z")})
        req = urllib.request.Request("https://view.eumetsat.int/geoserver/wms?" + q,
                                     headers={"User-Agent": "geo-research-script/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read(); ctype = r.headers.get("Content-Type", "")
        if "image" not in ctype:
            print("not an image", stamp, data[:200]); t += dt.timedelta(minutes=30); continue
        png.write_bytes(data)
        subprocess.run(["magick", str(png), "-colorspace", "Gray", "-quality", "78", str(jpg)], check=True)
        png.unlink()
        print("ok", stamp, jpg.stat().st_size)
        time.sleep(0.5)
    t += dt.timedelta(minutes=30)
print("bbox3857", x0, y0, x1, y1, "size", width, height)
