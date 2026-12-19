"""Rebuild the Leiria comparison with rasterio, numpy and pyshp.

Contains modified Copernicus Sentinel data (2026), L2A true colour via
Earth Search. Both acquisitions use the same native UTM 29N window.
"""
from pathlib import Path
import numpy as np
import rasterio as rio
from rasterio.features import rasterize
from rasterio.windows import Window
import shapefile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/data/leiria"
OUT.mkdir(exist_ok=True, parents=True)
BOUNDS = (506100, 4400700, 514100, 4407700)
GRID = rio.transform.from_origin(BOUNDS[0], BOUNDS[3], 10, 10)

def write(name, bands):
    with rio.open(OUT / (name + ".png"), "w", driver="PNG", width=800,
                  height=700, count=len(bands), dtype="uint8") as dst:
        dst.write(bands)

def scenes():
    with rio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="SERIAL"):
        for month, scene in [(1,"S2C_29TNE_20260118_0_L2A"), (2,"S2B_29TNE_20260222_1_L2A")]:
            url = f"https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/29/T/NE/2026/{month}/{scene}/TCI.tif"
            with rio.open(url) as src:
                window = Window(612,9230,800,700)
                assert src.crs.to_epsg() == 32629 and src.window_transform(window) == GRID
                write(scene, src.read(window=window))

def damage():
    with shapefile.Reader(str(ROOT / "data/raw/emsn233/GDB_EMSN233/VectorPackage/P01_DGWFA_Damaged_Areas.shp")) as reader:
        polygons = (s.__geo_interface__ for s in reader.iterShapes(bbox=BOUNDS))
        mask = rasterize(polygons, out_shape=(700,800), transform=GRID, dtype="uint8")
    assert 0 < mask.sum() < mask.size
    write("emsn233", np.stack([mask*255,mask*181,mask*61,mask*135]))

if __name__ == "__main__":
    scenes()
    damage()
