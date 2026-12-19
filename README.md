# Kristin

An hour-by-hour reconstruction of storm Kristin (27–28 January 2026) and the floods that followed in central Portugal, through to April 2026.

**Live:** https://portwally.com/kristin/

The story is told in three acts:

1. **The wind:** the storm's passage, with satellite clouds, ERA5 wind and pressure, and the gusts measured at IPMA stations.
2. **The water:** rain, rising rivers and reservoirs, and the flood extent mapped by Copernicus EMS.
3. **The forest:** the trees the wind brought down, from Copernicus EMS and Global Forest Watch.

There are two ways to view it:

- **Story** scrolls through the chapters while the map follows along.
- **Explore** gives you the full timeline, the layers, a feed of events with their sources, and a profile for each municipality.

The page is in English and European Portuguese. It opens in Portuguese for browsers set to Portuguese, and a switch in the header changes the language.

## Running it

You need Node.js. Then:

```bash
npm install
```

```bash
npm run dev
```

To check the types and build:

```bash
npm run build
```

To run the tests:

```bash
node --test tests/
```

The site is static. `npx vite build --base=./` builds a copy you can serve from any folder.

## Data

The viewer reads only the compact files in `public/data/`. Those files are already in the repo, so you don't need Python to run the site.

The scripts in `scripts/` turn the raw downloads in `data/raw/` into those files:

- `fetch_*.py` download the inputs. ERA5 needs a Copernicus Climate Data Store account, and IMERG needs a NASA Earthdata login.
- `build_*.py` build the files in `public/data/`. `npm run data` runs the main build steps with the Python in `.venv/`.

`data/raw/SOURCES.md` records where each raw file came from, how it was fetched, and the method behind the flood model.

`data/events.csv` lists the timeline of events, each with its source and a confidence level.

Some large raw inputs are left out of the repo (see `.gitignore`); the fetch scripts download them again.

## Sources

- **Clouds:** EUMETSAT MTG infrared ([EUMETView](https://view.eumetsat.int/))
- **Wind and pressure:** ERA5 reanalysis, [Copernicus Climate Data Store](https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels)
- **Rain:** [NASA GPM IMERG](https://gpm.nasa.gov/data/imerg)
- **Rivers and reservoirs:** [SNIRH / APA](https://snirh.apambiente.pt/)
- **Flood maps:** Copernicus EMS [EMSR861](https://rapidmapping.emergency.copernicus.eu/EMSR861/) and [EMSR864](https://rapidmapping.emergency.copernicus.eu/EMSR864/)
- **Forest damage:** Copernicus EMS [EMSN233](https://riskandrecovery.emergency.copernicus.eu/EMSN233/) and [Global Forest Watch](https://www.globalforestwatch.org/)
- **Station gusts:** [IPMA](https://www.ipma.pt/)
- **Municipal boundaries:** DGT CAOP 2025
- **Terrain and rivers:** Mapzen terrain tiles (AWS Open Data) and OpenStreetMap
- **Base map:** [OpenFreeMap](https://openfreemap.org/), with © OpenStreetMap contributors

The data remains under each provider's own terms. Not all of the providers' redistribution terms have been confirmed yet.

## License

The code and the story text are under the [MIT License](LICENSE). The data in `data/` and `public/data/` is not covered by it and stays under its providers' terms (see Sources).
