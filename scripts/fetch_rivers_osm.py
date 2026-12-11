"""Fetch river centrelines and reservoir outlines for Act 2 from OpenStreetMap (Overpass)."""
import json, pathlib, time, urllib.parse, urllib.request
OUT = pathlib.Path(__file__).resolve().parent.parent / "data/raw/osm/rivers_overpass.json"
Q = """[out:json][timeout:180];
(
  way["waterway"="river"]["name"~"^(Rio )?(Mondego|Ceira|Tejo|Alva|Zêzere|Lis|Sorraia|Arunca|Dão)$"](38.7,-9.2,40.6,-7.6);
  way["natural"="water"]["name"~"Aguieira|Castelo do Bode|Castelo de Bode|Raiva|Fronhas"](39.4,-8.6,40.5,-7.9);
  relation["natural"="water"]["name"~"Aguieira|Castelo do Bode|Castelo de Bode|Raiva|Fronhas"](39.4,-8.6,40.5,-7.9);
);
out geom;"""
for url in ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter"]:
    try:
        req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": Q}).encode(),
                                     headers={"User-Agent": "geo-research-script/1.0"})
        d = json.load(urllib.request.urlopen(req, timeout=200))
        OUT.write_text(json.dumps(d)); print(url, len(d["elements"]), "elements"); break
    except Exception as e:
        print(url, "failed:", e); time.sleep(5)
