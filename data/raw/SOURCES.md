# Data sources (gathered 2026-12-10)

All times WET = UTC (Jan–Feb).

## SNIRH river data (data/raw/snirh/)
Downloaded by hand in a browser (snirh.apambiente.pt is unreachable from the dev machine's network).
URL pattern:
`https://snirh.apambiente.pt/snirh/_dadosbase/site/paraCSV/dados_csv.php?sites=<siteId>&pars=<uid>&tmin=20/01/2026&tmax=20/02/2026&formato=csv`
CSV is cp1252, rows `dd/MM/yyyy HH:mm,value,flag`, no station name in header.

| File | Station | Site id | Param | Notes |
|---|---|---|---|---|
| ponte_santa_clara_1843_raw.csv | Mondego, Ponte Santa Clara (Coimbra) | 1627759222 | 1843 level | hourly, complete; peak 4.32 m 11 Feb 17:00 |
| mondego_ponte_penacova_raw.csv | Mondego, Ponte Penacova | 1627759162 | 1843 | hourly, ends 31 Jan 12:00 |
| ceira_ponte_conraria_raw.csv | Ceira, Ponte Conraria | 1627759068 | 1843 | 15-min from 25 Jan 10:30 |
| ceira_ponte_cabouco_raw.csv | Ceira, Ponte Cabouco | 1627759030 | 1843 | hourly, complete |
| tejo_almourol_raw.csv | Tejo, Almourol | 1627743414 | 1843 | hourly, complete; peak 11.62 m 6 Feb 01:00 |
| tejo_omnias_raw.csv | Tejo, Ómnias | 1627758916 | 1843 | EMPTY |
| res_aguieira_raw.csv | Aguieira reservoir | 1627743384 | 354895398 volume dam3 | daily (23:00) |
| res_raiva_raw.csv | Raiva | 1627759328 | 354895398 | daily |
| res_fronhas_raw.csv | Fronhas | 1627758668 | 354895398 | daily |
| res_castelo_de_bode_raw.csv | Castelo de Bode | 1627743896 | 354895398 | daily |

Mapping (download order) verified against coimbra.pt 10 Feb anchors: Santa Clara 3.88 m at 16:00 (exact), Cabouco 4.54 vs reported 4.47 m at 16:00, Conraria 6.46 m at 16:15 (exact, 15-min file).
Other parameter UIDs (from Fluvio code, SNIRHService.swift): 920632614 hourly level, 1845 daily mean level, 1844 instantaneous flow (unverified), 1850 daily mean flow.
Not found: Lis/Leiria station, Montemor-o-Velho station, hourly flow.

## Weather (data/raw/weather/, data/raw/cds/)
- Climate Data Store account works (~/.cdsapirc). ERA5 single levels: u10, v10, fg10 (max gust in previous hour, end-of-interval), msl, tp. Test file cds/era5_20260128.nc (zip of 3 netCDF).
- CERRA test request queued, not yet returned.
- Open-Meteo archive (ERA5, ECMWF IFS 9 km), no key, CC-BY 4.0.
- METAR Monte Real LPMR / Lisbon LPPT: Iowa Mesonet asos.py. LPMR 28 Jan 05:00 29068G95KT; wind sensor ///// from 06:00.
- Satellite: EUMETView WMS (MTG IR10.5 `mtg_fd:ir105_hrfi`, 10 min; MSG `msg_fes:ir108`), NASA GIBS IMERG 30 min. Licence for redistribution to be checked.
- ERA5 underestimates gusts (~126-134 km/h vs 176 measured at Monte Real).

## Floods (data/raw/hydro/)
- Copernicus EMS EMSR861 (Coimbra AOI, S1 1 Feb 18:34) and EMSR864 (AOIs Leiria, Coimbra, Salvaterra, Tomar, … 5-15 Feb; damage grading Marinha Grande/Leiria). Zips: `https://rapidmapping.emergency.copernicus.eu/backend/EMSR864/AOI05/DEL_MONIT01/EMSR864_AOI05_DEL_MONIT01_v1.zip` (GET, 302 to S3).
- GFM Sentinel-1 flood extent via EODC STAC, 16 dates.
- GloFAS daily discharge via Open-Meteo flood API (shape only; Tejo/Lis values not credible).

## Impacts (data/raw/chronology/)
- Event chronology: ../events.csv (from Opus research agent; confidence H/M/L).
- fogos.pt API with `all=1` returns all ANEPC incident types incl. tree falls, floods, power lines (4609 on 28 Jan). Rate-limited without key (request at https://api.fogos.pt/api/request-access). Sample fogos_28jan.json = newest 50 only (late evening) — do not plot as representative.
- E-REDES national 15-min consumption (proxy for outages): eredes_national_*.json.

## Flood extent between satellite passes (Act 2 · B)

`scripts/build_floodmodel.py` → `public/data/floodmodel/*.png`, `public/data/floodmodel.json`. Terrain: Mapzen terrarium
tiles (AWS Open Data), cached in `data/raw/dem/`. River lines: OpenStreetMap via Overpass
(`scripts/fetch_rivers_osm.py` → `data/raw/osm/rivers_overpass.json`, built by `scripts/build_rivers.py`).

- **Method:** between two Copernicus EMS passes, new water advances from the water already present (distance
  through the later pass's water, lower ground first); receding water dries farthest from the remaining water first.
  Cells outside a pass's mapped outline take the nearest covering pass's state. Before the first pass the
  extent is scaled by the gauge level (Santa Clara for Coimbra, Almourol for the Tejo; none for the Lis); after
  the last pass the last map is held.
- **Rejected first attempt:** a terrain threshold model (height above the river, driven by the gauge). The 30 m
  terrain is too flat and noisy (about ±1 m over a valley floor several km wide; no dike visible in a cross-section
  at Casais), so the predicted spread did not overlap the satellite maps.
- **Casais breach:** new water on the 12 Feb pass reached from the breach point without crossing the Mondego
  covers about 0.5 km²; most surrounding fields were already wet on 10 Feb. That area stays dry until 11 Feb 17:00
  and then fills outward from the breach.
- **Caveat:** different sensors (ICEYE, Sentinel-1, RADARSAT-2, COSMO-SkyMed, PAZ) map water differently, which shows
  up as apparent change between passes.

Leave-one-out test (IoU with the hidden pass, inside the area all three passes mapped):

| Area | Hidden pass | Interpolated | Hold previous map | Nearest map |
|---|---|---|---|---|
| Coimbra | EMSR864_AOI05_DEL_PRODUCT_v2 (RADARSAT-2) | 0.75 | 0.63 | 0.75 |
| Coimbra | EMSR864_AOI05_DEL_MONIT01_v1 (Sentinel-1) | 0.78 | 0.75 | 0.75 |
| Coimbra | EMSR864_AOI05_DEL_MONIT02_v1 (COSMO-SkyMed SG) | 0.75 | 0.82 | 0.63 |
| Coimbra | EMSR864_AOI05_DEL_MONIT03_v1 (COSMO-SkyMed) | 0.65 | 0.63 | 0.63 |
| Leiria | EMSR864_AOI04_DEL_MONIT01_v1 (Sentinel-1) | 0.64 | 0.56 | 0.56 |
| Salvaterra de Magos | EMSR864_AOI03_DEL_MONIT01_v2 (Sentinel-1) | 0.69 | 0.55 | 0.78 |

## Forest damage (Act 1 "The forests go down", Act 3)

`scripts/build_forest.py` → `public/data/forest.png`, `public/data/forest.json`.

- **Damage footprint:** Copernicus EMS Risk & Recovery **EMSN233**, product P01 "Delineation and Grading of
  Wind-Damaged Forest Areas", requested by ICNF. Page: https://riskandrecovery.emergency.copernicus.eu/EMSN233/
  Geospatial zip downloaded without an account (`data/raw/emsn233/EMSN233.zip`, 98 MB; reporting PDF alongside).
  42,098 polygons in UTM 29N: 14,803 ha (high 4,447, moderate 5,861, low 4,495). Built from Sentinel-2
  (29 Dec 2025 / 22 Feb 2026) and SPOT-6/7 (4 Mar – 1 Apr 2026); stated overall accuracy about 59 %, conservative.
  Licence: marked public; no formal licence text found. **Check before publishing.**
- **Time of fall (modelled):** EMSN233 has no dates. Each cell is timed by the peak of the ERA5 hourly gust
  (bilinear, half an hour before the reported hour, refined between hours). With the current ERA5 field all
  damage falls between 05:00 and 06:10 UTC on 28 Jan (half of it by 05:20). Rebuild after the ERA5 field changes (`npm run data`).
- **Satellite discovery:** Global Forest Watch `umd_glad_dist_alerts` (OPERA/HLS vegetation disturbance),
  public PNG tiles at zoom 12 cached in `data/raw/gfw_dist/` (`scripts/fetch_gfw_dist.py`). Decoded as
  day = R*255 + G from 2020-12-31 (checked: the jump in alerts starts the week of 21 Feb, matching the first
  clear Sentinel-2 image on 22 Feb); B = confidence. Dates are first detection, not damage. Kept from 28 Jan to
  250 days later, everywhere in the area.
- **Agreement:** alerts and the Copernicus map overlap 3× more than chance and line up best at zero shift, but by
  30 Apr only about 2,296 ha of 13,706 ha of alerts lie inside the damage map (grid of ~29 m). Alerts also
  catch clear-felling and salvage logging; Copernicus calls its map conservative.
- **Press figures (annotations only):** Mata Nacional de Leiria 11,021 ha, ~1,200 ha of adult stands >90 %
  affected (ICNF, 20 Feb); Leiria municipality >10,000 ha of fallen trees (councillor). Not used in the data.

## Rain (Act 1 "The rivers answer", Act 2 "Storm after storm")

- **Rain field:** NASA GPM IMERG **Late Run v07**, half-hourly, 0.1° (GES DISC collection GPM_3IMERGHHL),
  20 Jan – 16 Feb 2026, cut on the server (OPeNDAP) to 36–44 N, 16–1 W by `scripts/fetch_imerg.py`
  (Earthdata login in ~/.netrc). Packed by `scripts/build_imerg.py` into `public/data/imerg/`.
  The gauge-calibrated Final Run only reached Sep 2025 at GES DISC (checked 11 Dec 2026), so this is the
  satellite-only run with climatological calibration. NASA data: open, cite as Huffman et al., IMERG V07.
- **Basins:** HydroBASINS v1c level 7, Europe (Lehner & Grill 2013, HydroSHEDS), `scripts/build_basins.py`:
  Mondego basin 6,656 km² (level 7 does not split it at Coimbra), Tejo above Almourol 71,139 km²
  (including Spain), Lis basin 836 km². HydroSHEDS licence: free use with attribution.
- **Check:** basin-average rain 26 Jan – 16 Feb: Mondego 463 mm (IMERG) against 431 mm from ERA5 over a box
  around the basin; Lis 400 mm against 338 mm. Wettest days over the Mondego: 29 Jan (55 mm), 10 Feb (51 mm).
