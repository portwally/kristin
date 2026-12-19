"""Generate Explore profiles from DGT CAOP2025, IMERG and Copernicus EMS.
Usage: python scripts/build_municipalities.py [cached WFS GeoJSON]
Requires shapely >=2.1, numpy, pyproj and pyshp, and the original EMS packages.
"""
import json, sys, urllib.request, zipfile
from pathlib import Path
import numpy as np
import shapefile
import shapely as sh
from pyproj import Transformer

URL = "https://geo2.dgterritorio.gov.pt/geoserver/caop_continente/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=caop_continente:cont_municipios&outputFormat=application/json&srsName=EPSG:4326"
ROOT = Path(__file__).resolve().parents[1]
PUB, RAW = ROOT/'public/data', ROOT/'data/raw'
def read(name):
    return json.loads((PUB/name).read_text())

src = json.loads(Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(URL).read())
features = src['features']
assert len(features)==278
def project(geom, source=4326):
    return sh.transform(geom, Transformer.from_crs(source,32629,always_xy=True).transform, interleaved=False)
bounds = sh.make_valid(sh.from_geojson([json.dumps(f['geometry']) for f in features]), method='structure', keep_collapsed=False)
metric = sh.make_valid(project(bounds))
sh.prepare(metric)
tree = sh.STRtree(metric)
records = []
for f,g in zip(features,bounds):
    p=f['properties']
    records.append(dict(code=p['dtmn'],name=p['municipio'],district=p['distrito_ilha'],
                        center=list(g.representative_point().coords[0]),events=[],gauges=[],stations=[],floods=[]))

def assign(key, rows, ident):
    for row in rows:
        if row.get('lon') is None or row.get('lat') is None: continue
        hits=tree.query(project(sh.Point(row['lon'],row['lat'])),predicate='within')
        # Published coastal station coordinates fall just offshore in CAOP.
        if not len(hits) and row.get('name',row.get('place'))=='Cabo Carvoeiro Peniche':
            hits=[i for i,r in enumerate(records) if r['name']=='Peniche']
        if len(hits)==1: records[hits[0]][key].append(row[ident])

assign('gauges',read('rivers.json'),'id')
assign('stations',read('gust_peaks.json'),'name')
# Exclude district, multi-region and national reports pinned to a single town.
events=[e for e in read('events.json')['events'] if e['place'] not in {
    'Porto, Aveiro, Coimbra; all districts','Braga, Porto, Aveiro, Coimbra','Leiria district',
    'Leiria district coast','Coimbra and Castelo Branco AOIs','A1 Torres Novas-Pombal',
    'Vila Franca de Xira / Leiria','Mainland / Leiria','Leiria, Coimbra, Aveiro, Porto, Braga, Viana',
    'Soure / Montemor-o-Velho'}]
for e in events: e['key']=str(e['t']).removesuffix('.0')+'|'+e['place']
assign('events',events,'key')

# Mean depth over each municipality weighted by the intersected cell area.
m=read('imerg/meta.json')
grid=np.fromfile(PUB/'imerg/rain.bin',dtype='uint8').reshape(len(m['t']),-1)
ts=np.array(m['t'])
assert np.all(grid!=255) and np.allclose(np.diff(ts),m['step'])
x,y=np.meshgrid(m['lon0']+np.arange(m['nx'])*m['dlon'],m['lat0']+np.arange(m['ny'])*m['dlat'])
cells=project(sh.box(x.ravel()-.05,y.ravel()-.05,x.ravel()+.05,y.ravel()+.05))
a,b=tree.query(cells,predicate='intersects')
weights=sh.area(sh.intersection(cells[a],metric[b]))
areas=np.bincount(b,weights,minlength=len(records))
for start,end,key in [(-144,456,'rain'),(24,72,'stormRain')]:
    depth=((grid[(ts>=start)&(ts<end)]/40.)**2).sum(axis=0)*m['step']
    sums=np.bincount(b,depth[a]*weights,minlength=len(records))
    for i,r in enumerate(records):
        if areas[i]>=metric[i].area*.99: r[key]=round(sums[i]/areas[i])

def hectares(polygons):
    # Clip only polygons that cross a boundary.
    polygons=sh.make_valid(polygons)
    a,b=tree.query(polygons,predicate='intersects')
    inside=sh.contains(metric[b],polygons[a])
    area=sh.area(polygons[a])
    area[~inside]=sh.area(sh.intersection(metric[b[~inside]],polygons[a[~inside]]))
    return np.bincount(b,area/10000,minlength=len(records))

with shapefile.Reader(str(RAW/'emsn233/GDB_EMSN233/VectorPackage/P01_DGWFA_Damaged_Areas.shp')) as sf:
    damage=hectares(np.array([sh.geometry.shape(s.__geo_interface__) for s in sf.iterShapes()]))
print('Forest ha',sum(damage),flush=True)
for r,ha in zip(records,damage):
    if ha>0: r['forest']=round(ha,2)

for scan in read('flood_passes.json'):
    with zipfile.ZipFile(RAW/'cems'/(scan['product']+'.zip')) as z:
        def layer(kind):
            path=next(n for n in z.namelist() if '_'+kind+'_' in n and n.endswith('.json'))
            return project(sh.from_geojson([json.dumps(f['geometry']) for f in json.loads(z.read(path))['features']]))
        coverage=hectares(layer('areaOfInterestA'))
        water=hectares(layer('observedEventA'))
        for r,ha,covered in zip(records,water,coverage):
            if covered>0: r['floods'].append([scan['t'],round(ha,2)])
for f,r,g in zip(features,records,bounds):
    r['center']=[round(n,5) for n in r['center']]
    f.clear()
    f.update(type='Feature',properties=r,geometry=json.loads(sh.to_geojson(sh.make_valid(g.simplify(.00065),method='structure',keep_collapsed=False))))
for r in records:
    if r['name'] in ['Leiria','Coimbra','Marinha Grande']: print(r)
(PUB/'municipalities.geojson').write_text(json.dumps(dict(type='FeatureCollection',features=features),ensure_ascii=False,separators=(',',':')))
