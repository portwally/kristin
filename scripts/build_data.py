"""Turn the raw downloads in data/raw into compact files under public/data for the viewer.

Run with the project venv:  .venv/bin/python -I scripts/build_data.py
"""
import csv, json, math, pathlib, re, zipfile, datetime as dt

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw"
OUT = ROOT / "public/data"
OUT.mkdir(parents=True, exist_ok=True)

T0 = dt.datetime(2026, 1, 26, 0)  # time axis origin (UTC = WET)


def hours(t: dt.datetime) -> float:
    return (t - T0).total_seconds() / 3600


def dump(name, obj):
    p = OUT / name
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    print(f"{name:28} {p.stat().st_size/1024:8.1f} KB")


# ---------------------------------------------------------------- places
PLACES = {}
for line in (RAW / "osm/places.jsonl").read_text().splitlines():
    d = json.loads(line)
    if "lat" in d:
        PLACES[d["name"]] = (d["lon"], d["lat"])
PLACES["Monte Real"] = (-8.8873, 39.8312)  # METAR station position (LPMR)
PLACES["Almourol"] = (-8.384, 39.4619)
PLACES["Casais"] = (-8.4795, 40.2285)  # approx.: A1 crossing of the Mondego right bank north of Coimbra
PLACES["A1 km 189"] = (-8.4795, 40.2285)
PLACES["Açude"] = (-8.4412, 40.2149)
PLACES["Cabo Mondego"] = (-8.905, 40.19)
PLACES["Penacova"] = (-8.2768, 40.2727)

ALIASES = [  # substring in event place -> place key, first match wins
    ("Monte Real", "Monte Real"), ("Casais", "Casais"), ("A1 km 189", "A1 km 189"), ("A1 km 191", "A1 km 189"),
    ("Açude", "Açude"), ("Almourol", "Almourol"), ("Cabo Mondego", "Cabo Mondego"),
    ("Degracias", "Degracias"), ("Marinha Grande", "Marinha Grande"), ("Figueira", "Figueira da Foz"),
    ("Pombal", "Pombal"), ("Sintra", "Sintra"), ("Vila Franca", "Vila Franca de Xira"),
    ("Alcácer", "Alcácer do Sal"), ("Silves", "Silves"), ("Fátima", "Fátima"), ("Montemor", "Montemor-o-Velho"),
    ("Salvaterra", "Salvaterra de Magos"), ("Granja do Ulmeiro", "Granja do Ulmeiro"), ("Soure", "Degracias"),
    ("Castelo Branco", "Castelo Branco"), ("Torres Novas", "Torres Novas"), ("Miranda do Corvo", "Miranda do Corvo"),
    ("Penacova", "Penacova"), ("Coimbra", "Coimbra"), ("Leiria", "Leiria"), ("Ceira", "Coimbra"), ("Peniche", "Peniche"),
]


def locate(place: str):
    m = re.search(r"\((-?\d+\.\d+)\s+(-?\d+\.\d+)\)", place)
    if m:
        return float(m.group(1)), float(m.group(2)), "exact"
    for key, name in ALIASES:
        if key in place and name in PLACES:
            lon, lat = PLACES[name]
            return lon, lat, "town"
    return None


# ---------------------------------------------------------------- events
events = []
for r in csv.DictReader(open(ROOT / "data/events.csv", encoding="utf-8")):
    t = r["time_wet"]
    exact = "T" in t
    when = dt.datetime.fromisoformat(t if exact else t + "T12:00")
    loc = locate(r["place"])
    events.append({
        "t": round(hours(when), 3), "timeKnown": exact, "place": re.sub(r"\s*\(-?\d.*?\)", "", r["place"]),
        "text": r["event"], **({"textPt": r["event_pt"]} if r.get("event_pt") else {}), "cat": r["category"], "conf": r["confidence"], "src": r["source"],
        "lon": loc[0] if loc else None, "lat": loc[1] if loc else None, "where": loc[2] if loc else None,
    })
events.sort(key=lambda e: e["t"])
dump("events.json", {"t0": T0.isoformat() + "Z", "events": events})

# ---------------------------------------------------------------- stations (gust peaks)
peaks = []
for e in events:
    m = re.search(r"Gust (\d+(?:\.\d+)?) km/h", e["text"])
    if e["cat"] == "wind" and m and e["lon"] is not None:
        peaks.append({"t": e["t"], "kmh": float(m.group(1)), "name": e["place"].split(",")[0],
                      "lon": e["lon"], "lat": e["lat"], "official": "not IPMA" not in e["text"]})
dump("gust_peaks.json", peaks)

# ---------------------------------------------------------------- METAR
metar = {}
for r in csv.DictReader(open(RAW / "metar/metar_26jan_16feb.csv")):
    t = dt.datetime.fromisoformat(r["valid"])
    def num(k):
        v = r[k]
        return None if v in ("M", "") else float(v)
    s = metar.setdefault(r["station"], {"lon": float(r["lon"]), "lat": float(r["lat"]), "obs": []})
    mslp = num("mslp")
    if mslp is None:  # fall back to the QNH group in the raw report (e.g. Q0983; LPMR's "NQ0977" is non-standard)
        q = re.search(r"\sN?Q(\d{4})\b", r["metar"])
        mslp = float(q.group(1)) if q else None
    s["obs"].append([round(hours(t), 3), num("sknt"), num("gust"), num("drct"), mslp])
dump("metar.json", metar)

# ---------------------------------------------------------------- rivers and reservoirs
coords = json.loads((RAW / "snirh/station_coords.json").read_text())
GAUGES = [  # file, site id, display name, river, kind, lon, lat (OSM bridge/dam/hamlet)
    ("ponte_santa_clara_1843_raw.csv", 1627759222, "Ponte Santa Clara (Coimbra)", "Mondego", "level", -8.4305, 40.2060),
    ("mondego_ponte_penacova_raw.csv", 1627759162, "Ponte Penacova", "Mondego", "level", -8.2768, 40.2727),
    ("ceira_ponte_conraria_raw.csv", 1627759068, "Ponte Conraria", "Ceira", "level", -8.3961, 40.1761),
    ("ceira_ponte_cabouco_raw.csv", 1627759030, "Ponte Cabouco", "Ceira", "level", -8.3700, 40.1764),
    ("tejo_almourol_raw.csv", 1627743414, "Almourol", "Tejo", "level", -8.3840, 39.4619),
    ("res_aguieira_raw.csv", 1627743384, "Aguieira", "Mondego", "volume", -8.1973, 40.3407),
    ("res_raiva_raw.csv", 1627759328, "Raiva", "Mondego", "volume", -8.2488, 40.3095),
    ("res_fronhas_raw.csv", 1627758668, "Fronhas", "Alva", "volume", -8.1647, 40.2460),
    ("res_castelo_de_bode_raw.csv", 1627743896, "Castelo de Bode", "Zêzere", "volume", -8.3190, 39.5427),
]
rivers = []
for fname, sid, name, river, kind, lon, lat in GAUGES:
    rows = []
    for r in csv.reader(open(RAW / "snirh" / fname, encoding="cp1252")):
        if r and len(r) > 1 and r[0][:2].isdigit() and r[1].strip():
            t = dt.datetime.strptime(r[0], "%d/%m/%Y %H:%M")
            v = float(r[1])
            rows.append([round(hours(t), 3), round(v / 1000, 2) if kind == "volume" else v])
    rivers.append({"id": sid, "name": name, "river": river, "kind": kind,
                   "unit": "hm³" if kind == "volume" else "m", "lon": lon, "lat": lat, "series": rows})
dump("rivers.json", rivers)

# ---------------------------------------------------------------- power (press snapshots)
power = []
for e in events:
    m = re.search(r"(\d[\d ]*\d)\s*(?:E-REDES )?customers without power|^(?:About )?(\d+) without power|(\d+)\s+without power", e["text"])
    m2 = re.search(r"about (1000000|\d{5,7})", e["text"], re.I)
    val = None
    for g in (m.groups() if m else []):
        if g:
            val = int(g.replace(" ", ""))
    if val is None and e["cat"] == "power" and m2:
        val = int(m2.group(1))
    if e["cat"] == "power" and val:
        power.append([e["t"], val, e["src"]])
dump("power.json", power)

# ---------------------------------------------------------------- flood extents (Copernicus EMS)
PRODUCTS = [  # zip, AOI label, sensor, acquisition (UTC)
    ("EMSR861_AOI05_DEL_PRODUCT_v1", "Coimbra", "Sentinel-1", "2026-02-01T18:34"),
    ("EMSR864_AOI05_DEL_PRODUCT_v2", "Coimbra", "RADARSAT-2", "2026-02-07T06:27"),
    ("EMSR864_AOI05_DEL_MONIT01_v1", "Coimbra", "Sentinel-1", "2026-02-08T06:35"),
    ("EMSR864_AOI05_DEL_MONIT02_v1", "Coimbra", "COSMO-SkyMed SG", "2026-02-10T18:22"),
    ("EMSR864_AOI05_DEL_MONIT03_v1", "Coimbra", "COSMO-SkyMed", "2026-02-12T18:22"),
    ("EMSR864_AOI05_DEL_MONIT04_v1", "Coimbra", "ICEYE", "2026-02-14T23:12"),
    ("EMSR864_AOI04_DEL_PRODUCT_v1", "Leiria", "ICEYE", "2026-02-06T01:40"),
    ("EMSR864_AOI04_DEL_MONIT01_v1", "Leiria", "Sentinel-1", "2026-02-08T06:34"),
    ("EMSR864_AOI04_DEL_MONIT02_v1", "Leiria", "PAZ", "2026-02-10T18:41"),
    ("EMSR864_AOI03_DEL_PRODUCT_v1", "Salvaterra de Magos", "ICEYE", "2026-02-06T23:08"),
    ("EMSR864_AOI03_DEL_MONIT01_v2", "Salvaterra de Magos", "Sentinel-1", "2026-02-07T18:35"),
    ("EMSR864_AOI03_DEL_MONIT02_v1", "Salvaterra de Magos", "Sentinel-1", "2026-02-08T06:35"),
]


def rnd(coords):
    if isinstance(coords[0], (int, float)):
        return [round(coords[0], 5), round(coords[1], 5)]
    return [rnd(c) for c in coords]


from PIL import Image, ImageDraw

R_EARTH = 6378137.0


def merc(lon, lat):
    return R_EARTH * math.radians(lon), R_EARTH * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def rings(geom):
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    return polys


flood_dir = OUT / "flood"
flood_dir.mkdir(exist_ok=True)
passes = []
PX = 12.0  # metres (Web Mercator) per pixel
for zname, aoi, sensor, acq in PRODUCTS:
    with zipfile.ZipFile(RAW / "cems" / f"{zname}.zip") as z:
        def layer(kind):
            n = next((x for x in z.namelist() if f"_{kind}_" in x and x.endswith(".json")), None)
            return json.loads(z.read(n)) if n else {"features": []}
        aoi_f = layer("areaOfInterestA")["features"][0]
        pts = [p for poly in rings(aoi_f["geometry"]) for ring in poly for p in ring]
        W_, E_ = min(p[0] for p in pts), max(p[0] for p in pts)
        S_, N_ = min(p[1] for p in pts), max(p[1] for p in pts)
        x0, y0 = merc(W_, S_); x1, y1 = merc(E_, N_)
        scale = max((x1 - x0) / PX, (y1 - y0) / PX) / 2048
        px = PX * max(1.0, scale)
        w, h = math.ceil((x1 - x0) / px), math.ceil((y1 - y0) / px)
        mask = Image.new("L", (w, h), 0)
        d = ImageDraw.Draw(mask)

        def to_px(lon, lat):
            x, y = merc(lon, lat)
            return ((x - x0) / px, (y1 - y) / px)

        n_poly = 0
        for f in layer("observedEventA")["features"]:
            for poly in rings(f["geometry"]):
                d.polygon([to_px(*p[:2]) for p in poly[0]], fill=255)
                for hole in poly[1:]:
                    d.polygon([to_px(*p[:2]) for p in hole], fill=0)
                n_poly += 1
        outline = Image.new("L", (w, h), 0)
        for poly in rings(aoi_f["geometry"]):
            ImageDraw.Draw(outline).polygon([to_px(*p[:2]) for p in poly[0]], fill=255)
        rgba = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        rgba.paste((30, 110, 255, 200), mask=mask)
        name = f"{zname}.png"
        rgba.save(flood_dir / name, optimize=True)
        outline.convert("1").save(flood_dir / f"{zname}_aoi.png", optimize=True)
        t = round(hours(dt.datetime.fromisoformat(acq)), 3)
        passes.append({"aoi": aoi, "t": t, "sensor": sensor, "acq": acq + "Z", "product": zname,
                       "image": f"data/flood/{name}", "polygons": n_poly,
                       "coords": [[W_, N_], [E_, N_], [E_, S_], [W_, S_]],
                       "outline": [[round(p[0], 5), round(p[1], 5)] for p in rings(aoi_f["geometry"])[0][0]]})
        print(f"  {zname}: {w}x{h}px, {n_poly} polygons, {(flood_dir / name).stat().st_size/1024:.0f} KB")
for old in OUT.glob("floods.geojson"):
    old.unlink()
dump("flood_passes.json", passes)

# ---------------------------------------------------------------- satellite frames
sat_dir = RAW / "sat"
frames_out = OUT / "sat"
frames_out.mkdir(exist_ok=True)
frames = []
from PIL import Image
import numpy as np


def sat_alpha(img):
    """Transparency for one IR frame: warm, cloud-free pixels (dark) let the map through, cold cloud tops
    (bright) stay; the outer 18 % fades out so the frame has no hard box edge. Grey values are unchanged."""
    v = np.asarray(img, np.float32)
    k = np.clip((v - 45) / 110, 0, 1)
    cloud = k * k * (3 - 2 * k)
    h, w = v.shape
    yy, xx = np.mgrid[0:h, 0:w]
    e = np.minimum.reduce([xx / w, (w - 1 - xx) / w, yy / h, (h - 1 - yy) / h]) / 0.18
    e = np.clip(e, 0, 1); edge = e * e * (3 - 2 * e)
    return (cloud * edge * 255).astype(np.uint8)


for old in frames_out.glob("ir_*.jpg"):   # earlier builds shipped plain JPEGs
    old.unlink()
for p in sorted(sat_dir.glob("ir_*.jpg")):
    t = dt.datetime.strptime(p.stem[3:], "%Y%m%dT%H%M")
    target = frames_out / (p.stem + ".webp")
    if not target.exists():
        g = Image.open(p).convert("L")
        Image.merge("LA", (g, Image.fromarray(sat_alpha(g)))).convert("RGBA").save(target, "WEBP", quality=55, alpha_quality=70, method=4)
    frames.append([round(hours(t), 3), f"data/sat/{target.name}"])
W, S, E, N = -16.0, 36.0, -5.0, 44.0
dump("sat.json", {"bounds": [W, S, E, N], "credit": "MTG IR 10.5 µm © EUMETSAT", "frames": frames})
