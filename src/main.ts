import { documentary } from "./documentary";
import { municipalities } from "./municipalities";
import { rainReplay, rainStops } from "./rainReplay";
import { forestComparison } from "./forestCompare";
import { setupRadar, scans } from "./radar";
import { isobars, stormTrack } from "./pressure";
import { Map as MLMap, NavigationControl, Popup, ScaleControl, setWorkerUrl, type CanvasSource, type GeoJSONSource, type ImageSource } from "maplibre-gl";
// MapLibre 6 looks for its worker next to its own module; a bundled build has to say where it went.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "./style.css";
import { PT, tr, num, setLang, translateStatic, LANG } from "./i18n";
import { at, fmtDay, fmtTime, loadAll, valueAt, type Data, type EventItem, type FloodPass } from "./data";
import { WindParticles, renderGustField, gustColor } from "./wind";
import { Chart } from "./charts";
import { CHAPTERS, type Chapter, type ChartKey } from "./story";
import { Rivers, LEVEL_STOPS, type RiverNet } from "./rivers";
import { FloodModelLayer, type FloodModel } from "./floodmodel";
import { Rain, RAIN_LEGEND, rainColor, type RainMeta } from "./rain";
import { ForestLayer, SEVERITY_COLORS, ALERT_COLOR, type ForestMeta } from "./forest";

// ------------------------------------------------------------------ constants
type Act = 1 | 2 | 3;
const ACTS: Record<Act, [number, number]> = { 1: [at(1, 26, 12), at(1, 31, 0)], 2: [at(1, 20), at(2, 16, 12)], 3: [at(1, 27, 0), at(4, 30, 0)] };
const ACT_NAMES: Record<Act, string> = PT ? { 1: "Ato 1 · O vento", 2: "Ato 2 · A água", 3: "Ato 3 · A floresta" } : { 1: "Act 1 · The wind", 2: "Act 2 · The water", 3: "Act 3 · The forest" };
const CAT_COLOR: Record<string, string> = {
  warning: "#f5c542", alert: "#f5c542", meteorology: "#9ec5ff", wind: "#ffb86b", power: "#c792ea",
  road: "#d0d0d0", rail: "#d0d0d0", impact: "#e0a070", structural: "#e0a070", death: "#f2f2f2", health: "#e0a070",
  occurrences: "#e0a070", flood: "#4c9bff", governance: "#7fd1b9", response: "#7fd1b9", data: "#7fd1b9",
  storm: "#9ec5ff", "lead-up": "#9ec5ff",
};
const KMH_PER_KT = 1.852;
const MONTE_REAL: [number, number] = [-8.8873, 39.8312];

type LayerKey = "sat" | "gust" | "wind" | "floods" | "gauges" | "terrain" | "forest" | "rain";

const state = {
  t: CHAPTERS[0].t,
  act: 1 as Act,
  mode: "story" as "story" | "explore",
  playing: false,
  speed: 3,
  layers: { sat: true, gust: true, wind: true, floods: true, gauges: true, terrain: false, forest: true, rain: true } as Record<LayerKey, boolean>,
  chapter: null as Chapter | null,
};

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;

// ------------------------------------------------------------------ boot
translateStatic();
document.querySelectorAll<HTMLButtonElement>(".langs button").forEach((b) => {
  b.classList.toggle("on", b.dataset.lang === LANG);
  b.addEventListener("click", () => { if (b.dataset.lang !== LANG) setLang(b.dataset.lang as "en" | "pt"); });
});
setWorkerUrl(workerUrl);
const data = await loadAll();
if (!data.era5) {
  const n = $("#notice");
  n.hidden = false;
  n.textContent = tr("ERA5 wind fields are not built yet (run npm run data once the Climate Data Store download has finished). Wind, gusts and pressure are hidden.",
    "Os campos de vento ERA5 ainda não foram gerados. Vento, rajadas e pressão estão ocultos.");
} else if (data.era5.meta.source?.includes("Open-Meteo")) {
  const n = $("#notice");
  n.hidden = false;
  n.textContent = tr("Wind fields: ERA5 via Open-Meteo, a temporary stand-in until the Climate Data Store download arrives.", "Campos de vento: ERA5 via Open-Meteo, uma substituição temporária.");
}

// The area the satellite frames and ERA5 cover (16°W–5°W, 36°N–44°N), less the outer 8 % where both fade out:
// the wide chapters fit this to the window, so the data fills the map at any window size.
const DATA_BOX: [[number, number], [number, number]] = [[-15.1, 36.65], [-5.9, 43.35]];
const map: MLMap = new MLMap({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/dark",
  ...(CHAPTERS[0].camera.fit ? { bounds: DATA_BOX } : { center: CHAPTERS[0].camera.center, zoom: CHAPTERS[0].camera.zoom }),
  attributionControl: { compact: true, customAttribution: [
    tr("Clouds", "Nuvens") + ": MTG IR © EUMETSAT", tr("Wind", "Vento") + ": ERA5 © ECMWF / Copernicus C3S" + (data.era5?.meta.source?.includes("Open-Meteo") ? " via Open-Meteo" : ""), tr("Rain", "Chuva") + ": NASA GPM IMERG", tr("Floods", "Cheias") + ": Copernicus EMS EMSR861/864",
    tr("Rivers", "Rios") + ": SNIRH / APA", tr("Terrain: Mapzen terrain tiles (AWS Open Data)", "Relevo: Mapzen terrain tiles (AWS Open Data)")] },
  maxPitch: 75,
});
if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map;
map.addControl(new NavigationControl({ visualizePitch: true }), "top-right");
map.addControl(new ScaleControl({ unit: "metric" }), "bottom-right");

await new Promise<void>((res) => map.once("load", () => res()));
const firstSymbol = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");

// ------------------------------------------------------------------ sources and layers
const popup = new Popup({ closeButton: false, closeOnClick: false, offset: 10 });
map.addSource("dem", {
  type: "raster-dem",
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  encoding: "terrarium", tileSize: 256, maxzoom: 13,
});
map.addLayer({ id: "hillshade", type: "hillshade", source: "dem", layout: { visibility: "none" },
  paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#05070a", "hillshade-highlight-color": "#3a4452" } }, firstSymbol);

// satellite infrared (MTG, © EUMETSAT)
const [sw, ss, se, sn] = data.sat.bounds;
const satCoords: [[number, number], [number, number], [number, number], [number, number]] = [[sw, sn], [se, sn], [se, ss], [sw, ss]];
map.addSource("sat", { type: "image", url: data.sat.frames[0][1], coordinates: satCoords });
map.addLayer({ id: "sat", type: "raster", source: "sat", paint: { "raster-opacity": 0.85, "raster-fade-duration": 0, "raster-resampling": "linear" } }, firstSymbol);

// gust field (ERA5)
const gustCanvas = document.createElement("canvas");
if (data.era5) {
  const { coords } = renderGustField(data.era5, state.t, gustCanvas);
  // a canvas source: redrawing the canvas and nudging the source is far cheaper than re-encoding a PNG each hour
  map.addSource("gust", { type: "canvas", canvas: gustCanvas, coordinates: coords as never, animate: false });
  map.addLayer({ id: "gust", type: "raster", source: "gust", paint: { "raster-opacity": 0.75, "raster-fade-duration": 0, "raster-resampling": "linear" } }, firstSymbol);
}

// satellite rain (NASA GPM IMERG), above the gust field, under floods and rivers
const rainMeta = await fetch("data/imerg/meta.json").then((r) => (r.ok ? (r.json() as Promise<RainMeta>) : null)).catch(() => null);
const rain = rainMeta ? new Rain(map, rainMeta, firstSymbol) : null;
if (rain) await rain.load("data/imerg/rain.bin");
const accumulation = rain && rainReplay(rain, data.gauges, t => {
  if (!rainChapter()) activateChapter(CHAPTERS.find(c=>c.id==="rain")!);
  stopPlay(); setTime(t);
});

// flood extents: one image per satellite pass, shown when it is the latest pass for its area
for (const p of data.floods) {
  map.addSource(`flood-${p.product}`, { type: "image", url: p.image, coordinates: p.coords as never });
  map.addLayer({ id: `flood-${p.product}`, type: "raster", source: `flood-${p.product}`, layout: { visibility: "none" },
    paint: { "raster-opacity": 0.85, "raster-fade-duration": 0 } }, firstSymbol);
}
// modelled spread between passes, drawn under the observed water
const floodModel = new FloodModelLayer(map, (t) => fmtTime(t));
const modelData = await fetch("data/floodmodel.json").then((r) => (r.ok ? (r.json() as Promise<FloodModel>) : null)).catch(() => null);
if (modelData) floodModel.load(modelData, data.gauges, data.floods.length ? `flood-${data.floods[0].product}` : undefined);
// forest damage: Copernicus EMSN233 timed by the gust peak (A) + satellite disturbance alerts by detection day (B)
const forestMeta = await fetch("data/forest.json").then((r) => (r.ok ? (r.json() as Promise<ForestMeta>) : null)).catch(() => null);
const forest = forestMeta ? new ForestLayer(map, forestMeta, data.floods.length ? `flood-${data.floods[0].product}` : undefined) : null;
if (forest) await forest.load("data/forest.png");
// the Casais dike breach (Coimbra, 11 Feb 17:00): a pulsing ring at the reported location and the A1 next to it
const breach = modelData?.areas.find((a) => a.breach)?.breach ?? null;
const A1_CLOSED = at(2, 11, 17, 45);
map.addSource("a1", { type: "geojson", data: "data/a1_casais.json" });
map.addLayer({ id: "a1-glow", type: "line", source: "a1", layout: { visibility: "none", "line-cap": "round" },
  paint: { "line-color": "#ffb84d", "line-width": 9, "line-opacity": 0.25, "line-blur": 4 } });
map.addLayer({ id: "a1-line", type: "line", source: "a1", layout: { visibility: "none", "line-cap": "round" },
  paint: { "line-color": "#ffc46b", "line-width": 2.5 } });
map.addLayer({ id: "a1-label", type: "symbol", source: "a1", layout: { visibility: "none", "symbol-placement": "line", "text-field": "A1",
  "text-font": ["Noto Sans Bold"], "text-size": 12, "symbol-spacing": 400 },
  paint: { "text-color": "#ffd9a0", "text-halo-color": "#0e1116", "text-halo-width": 2 } });
map.addSource("breach", { type: "geojson", data: fc(breach ? [pt(breach.lonlat[0], breach.lonlat[1], {})] : []) });
map.addLayer({ id: "breach-pulse", type: "circle", source: "breach", layout: { visibility: "none" },
  paint: { "circle-radius": 10, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#ffc65c", "circle-stroke-width": 3.5, "circle-stroke-opacity": 0.8, "circle-pitch-alignment": "map" } });
map.addLayer({ id: "breach-dot", type: "circle", source: "breach", layout: { visibility: "none" },
  paint: { "circle-radius": 7, "circle-color": "#ffc65c", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
map.addSource("breach-label", { type: "geojson", data: fc([]) });
map.addLayer({ id: "breach-label", type: "symbol", source: "breach-label",
  layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 14, "text-anchor": "bottom", "text-offset": [0, -1.4], "text-allow-overlap": true, "text-max-width": 16 },
  paint: { "text-color": "#ffe6b8", "text-halo-color": "#0e1116", "text-halo-width": 2 } });
let pulseRaf = 0;
function pulse(on: boolean) {
  if (on === (pulseRaf !== 0)) return;
  if (!on) { cancelAnimationFrame(pulseRaf); pulseRaf = 0; return; }
  const t0 = performance.now();
  const loop = (now: number) => {
    const f = ((now - t0) / 1600) % 1;            // one ring every 1.6 s
    map.setPaintProperty("breach-pulse", "circle-radius", 10 + f * 70);
    map.setPaintProperty("breach-pulse", "circle-stroke-opacity", 0.9 * (1 - f));
    pulseRaf = requestAnimationFrame(loop);
  };
  pulseRaf = requestAnimationFrame(loop);
}
map.addSource("flood-outline", { type: "geojson", data: fc([]) });
map.addLayer({ id: "flood-outline", type: "line", source: "flood-outline", paint: { "line-color": "#4c9bff", "line-width": 1, "line-dasharray": [2, 2], "line-opacity": 0.8 } });

// river gauges: flat circles, or columns when the 3D terrain is on
map.addSource("gauges", { type: "geojson", data: fc([]) });
map.addSource("gauge-cols", { type: "geojson", data: fc([]) });
map.addLayer({ id: "gauge-cols", type: "fill-extrusion", source: "gauge-cols", layout: { visibility: "none" },
  paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.9 } });
map.addLayer({ id: "gauges", type: "circle", source: "gauges",
  paint: { "circle-radius": 5, "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 1 } });
map.addLayer({ id: "gauge-labels", type: "symbol", source: "gauges",
  layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 11.5, "text-offset": [0.8, 0], "text-anchor": "left", "text-allow-overlap": false },
  paint: { "text-color": "#cfe3ff", "text-halo-color": "#0e1116", "text-halo-width": 1.4 } });

// rivers that swell with their gauge, streaks for the current, reservoirs filling (Act 2 · A)
const riverNet = await fetch("data/river_net.json").then((r) => r.json() as Promise<RiverNet>);
const rivers = new Rivers(map, $("#streaks") as HTMLCanvasElement, riverNet, data.gauges, "gauge-cols");
for (const id of ["rivers-live", "rivers-silent", "rivers-context", "reservoirs"]) {
  map.on("mousemove", id, (e) => {
    const f = e.features?.[0]; if (!f) return;
    map.getCanvas().style.cursor = "pointer";
    const html = id === "reservoirs" ? String(f.properties.html) : rivers.describe(f.properties.gauge ?? null, String(f.properties.river));
    popup.setLngLat(e.lngLat).setHTML(html).addTo(map);
  });
  map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; popup.remove(); });
}

// station gust peaks: a ring expands once when each peak is recorded
map.addSource("peak-rings", { type: "geojson", data: fc([]) });
map.addLayer({ id: "peak-rings", type: "circle", source: "peak-rings",
  paint: { "circle-radius": ["interpolate", ["linear"], ["get", "f"], 0, 8, 1, 64], "circle-color": "rgba(0,0,0,0)",
    "circle-stroke-color": ["get", "color"], "circle-stroke-width": 3, "circle-stroke-opacity": ["-", 1, ["get", "f"]] } });
map.addSource("peaks", { type: "geojson", data: fc([]) });
map.addLayer({ id: "peaks", type: "circle", source: "peaks",
  paint: { "circle-radius": ["interpolate", ["linear"], ["get", "kmh"], 120, 5, 210, 11], "circle-color": ["get", "color"],
    "circle-stroke-color": ["case", ["get", "dead"], "#ffb0a8", "#ffffff"], "circle-stroke-width": ["case", ["get", "dead"], 2.5, ["get", "official"], 1.2, 0],
    "circle-opacity": ["get", "op"] } });
map.addLayer({ id: "peak-labels", type: "symbol", source: "peaks",
  layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": ["case", ["get", "fresh"], 22, 12], "text-radial-offset": 0.85, "text-anchor": ["get","anchor"], "text-allow-overlap": true },
  paint: { "text-color": "#ffe0b8", "text-halo-color": "#0e1116", "text-halo-width": 1.6, "text-opacity": ["get", "op"] } });

// events with a location
map.addSource("events", { type: "geojson", data: fc([]) });
map.addLayer({ id: "events", type: "circle", source: "events",
  paint: { "circle-radius": ["case", ["==", ["get", "where"], "exact"], 6, 5], "circle-color": ["get", "color"], "circle-opacity": ["get", "op"],
    "circle-stroke-color": "#0e1116", "circle-stroke-width": 1.5 } });

// deaths: small white markers with one line each, no other emphasis
map.addSource("deaths", { type: "geojson", data: fc([]) });
map.addLayer({ id: "deaths", type: "circle", source: "deaths",
  paint: { "circle-radius": 3.5, "circle-color": "#f2f2f2", "circle-stroke-color": "#0e1116", "circle-stroke-width": 1.5 } });
map.addLayer({ id: "death-labels", type: "symbol", source: "deaths",
  layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 11.5, "text-anchor": ["get", "anchor"],
    "text-offset": ["match", ["get", "anchor"], "left", ["literal", [0.8, 0]], "right", ["literal", [-0.8, 0]], ["literal", [0, 0.7]]], "text-allow-overlap": true },
  paint: { "text-color": "#e8edf3", "text-halo-color": "#0e1116", "text-halo-width": 1.6 } });

for (const id of ["isobars", "storm-track"]) map.addSource(id, { type:"geojson", data:fc([]) });
map.addLayer({ id:"isobars", type:"line", source:"isobars",
  paint: { "line-color":"#def5ff", "line-opacity":0.42, "line-width":1.1 } }, "peak-rings");
map.addLayer({ id:"storm-track", type:"line", source:"storm-track",
  paint:{ "line-color":"#87e6ff", "line-width":2.5, "line-dasharray":[3,2] } }, "peak-rings");
map.addLayer({ id:"track-times", type:"symbol", source:"storm-track", filter:["==",["geometry-type"],"Point"],
  layout:{ "text-field":["get","label"], "text-size":12, "text-font":["Noto Sans Bold"], "text-offset":[0,-1] },
  paint:{ "text-color":"#87e6ff", "text-halo-color":"#101722", "text-halo-width":2 } });
// pressure minimum
map.addSource("low", { type: "geojson", data: fc([]) });
map.addLayer({ id: "low", type: "symbol", source: "low",
  layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 15, "text-allow-overlap": true },
  paint: { "text-color": "#e8edf3", "text-halo-color": "#0e1116", "text-halo-width": 2 } });   // the model's low: not a measurement, so not red

// the breach marks sit above every other point layer
for (const id of ["a1-glow", "a1-line", "a1-label", "breach-pulse", "breach-dot", "breach-label"]) map.moveLayer(id);

const particles = data.era5 ? new WindParticles(map, $("#particles") as HTMLCanvasElement, data.era5) : null;

// popups
for (const id of ["events", "peaks", "gauges", "deaths"]) {
  map.on("mouseenter", id, (e) => {
    map.getCanvas().style.cursor = "pointer";
    const f = e.features?.[0]; if (!f) return;
    popup.setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number]).setHTML(String(f.properties.html)).addTo(map);
  });
  map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; popup.remove(); });
}

// ------------------------------------------------------------------ helpers
function fc(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection { return { type: "FeatureCollection", features }; }
function pt(lon: number, lat: number, props: Record<string, unknown>): GeoJSON.Feature {
  return { type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: props };
}
function esc(s: string) { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!); }
/** Event places and plain-text citations in Portuguese; names that are already Portuguese pass through. */
const PLACE_PT: Record<string, string> = {
  "+9 municipalities": "+9 concelhos", "25 AOIs": "25 áreas de interesse", "59 municipalities": "59 concelhos", "68 municipalities": "68 concelhos",
  "A1 near Leiria": "A1 perto de Leiria", "A1 km 191.2": "A1 km 191,2", "Almourol, Tejo": "Almourol, Tejo", "Leiria aerodrome": "Aeródromo de Leiria",
  "Leiria area (Coruche radar)": "Zona de Leiria (radar de Coruche)", "Leiria district": "Distrito de Leiria", "Leiria district coast": "Costa do distrito de Leiria",
  "Leiria hospital": "Hospital de Leiria", "Coimbra and Castelo Branco AOIs": "Áreas de interesse de Coimbra e Castelo Branco", "Coast": "Costa",
  "Coast Viana do Castelo to Setúbal": "Costa de Viana do Castelo a Setúbal", "Districts": "Distritos", "Mainland": "Continente", "Mainland / Leiria": "Continente / Leiria",
  "Mainland to Spain": "Do continente para Espanha", "Mainly Viana do Castelo": "Sobretudo Viana do Castelo", "Monte Real Air Base": "Base Aérea de Monte Real",
  "National": "Nacional", "North of Cabo Mondego": "A norte do Cabo Mondego", "Porto, Aveiro, Coimbra; all districts": "Porto, Aveiro, Coimbra; todos os distritos",
  "Rail": "Ferrovia", "Rail network": "Rede ferroviária", "Santarém district": "Distrito de Santarém", "Tejo basin, Santarém district": "Bacia do Tejo, distrito de Santarém",
  "West of Portuguese coast": "A oeste da costa portuguesa",
};
function placeText(p: string) { return PT ? PLACE_PT[p] ?? p : p; }
const SRC_PT: Record<string, string> = {
  "CNN/Lusa 28 Jan": "CNN/Lusa 28 jan", "E-REDES 29 Jan": "E-REDES 29 jan", "IPMA note; Iowa Mesonet METAR LPMR": "nota do IPMA; Iowa Mesonet METAR LPMR",
  "IPMA technical note": "nota técnica do IPMA", "Observador A1 article": "Observador, artigo sobre a A1", "Observador victims article": "Observador, artigo sobre as vítimas",
  "RTP Mondego live": "RTP, direto sobre o Mondego", "RTP live 28 Jan": "RTP, direto 28 jan", "SNIRH data/raw/snirh": "dados SNIRH", "Sábado live": "Sábado, direto",
  "Sábado live; RTP live": "Sábado, direto; RTP, direto", "Wayback IPMA warnings 20260207202450": "avisos IPMA no Wayback 20260207202450",
  "partidochega.pt hearing summary (snippet)": "partidochega.pt, resumo da audição (excerto)",
};
function srcLink(src: string) { return src.startsWith("http") ? `<a href="${esc(src)}" target="_blank" rel="noopener">${tr("source", "fonte")}</a>` : esc(PT ? SRC_PT[src] ?? src : src); }
/** A decimal in the current language: 4.32 in English, 4,32 in Portuguese. */
function dec(v: number, d: number) { const s = v.toFixed(d); return PT ? s.replace(".", ",") : s; }
/** An event's text in the current language (the Portuguese column of events.csv when there is one). */
function evText(e: EventItem) { return PT && e.textPt ? e.textPt : e.text; }
const visCache: Record<string, boolean> = {};
function setVis(id: string, on: boolean) {
  if (visCache[id] === on || !map.getLayer(id)) return;
  visCache[id] = on; map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
}
/** push GeoJSON to a source only when its key changed: setData re-tiles in the worker, the most expensive call per frame */
const dataKeys: Record<string, string> = {};
function setDataIf(id: string, key: string, build: () => GeoJSON.Feature[]) {
  if (dataKeys[id] === key) return;
  dataKeys[id] = key; (map.getSource(id) as GeoJSONSource).setData(fc(build()));
}
const paintCache: Record<string, number> = {};
function setOpacity(id: string, v: number) {
  const r = Math.round(v * 50) / 50;
  if (paintCache[id] === r) return;
  paintCache[id] = r; map.setPaintProperty(id, "raster-opacity", r);
}
function setHtml(el: HTMLElement, html: string) { if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } }
function refreshCanvas(id: string) { const src = map.getSource(id) as CanvasSource | undefined; if (src) { src.play(); requestAnimationFrame(() => src.pause()); } }

// ------------------------------------------------------------------ charts (A)
const right = $("#right");
const updateRadar = setupRadar(map, data.peaks, t => { stopPlay(); setTime(t); }, stopPlay);
const gaugeColors: Record<string, string> = {
  "Ponte Santa Clara (Coimbra)": "#4c9bff", "Ponte Penacova": "#7fd1ff", "Ponte Conraria": "#9b8cff", "Ponte Cabouco": "#c3b8ff",
  Almourol: "#4fd1a5", Aguieira: "#4c9bff", Raiva: "#7fd1ff", Fronhas: "#9b8cff", "Castelo de Bode": "#4fd1a5",
};
const lpmr = data.metar["LPMR"]?.obs ?? [];
const gaugeRange = new Map(data.gauges.map((g) => {
  const vals = g.series.map((s) => s[1]).filter((v): v is number => v != null);
  return [g, [Math.min(...vals), Math.max(...vals)]] as const;
}));
const lpmrGap: [number, number] | null = (() => {
  // the Monte Real wind sensor stops reporting after the 05:00 peak
  const after = lpmr.filter((o) => o[0] >= at(1, 28, 5, 30));
  const firstMissing = after.find((o) => o[1] == null);
  const back = firstMissing ? after.find((o) => o[0] > firstMissing[0] && o[1] != null) : null;
  return firstMissing ? [firstMissing[0], back ? back[0] : firstMissing[0] + 24] : null;
})();

const SENSOR_DEAD = lpmrGap ? lpmrGap[0] : at(1, 28, 5, 30);
const era5Gust = data.era5 ? data.era5.series("gust", ...MONTE_REAL) : [];
const era5Msl = data.era5 ? data.era5.series("msl", ...MONTE_REAL) : [];

const chartGust = new Chart(right, [
  { label: tr("ERA5 at Monte Real", "ERA5 em Monte Real"), color: "#ffb86b", points: era5Gust },
  { label: "METAR Monte Real", color: "#ffffff", kind: "dots", points: lpmr.map((o) => [o[0], o[2] != null ? o[2] * KMH_PER_KT : null]) },
  { label: tr("Station peaks", "Máximos das estações"), color: "#ff5c5c", kind: "dots", points: data.peaks.filter(p => p.official).map(p => [p.t, p.kmh]) },
  { label: tr("Unvalidated", "Por validar"), color: "#c39fff", kind: "dots", hollow: true,
    points: data.peaks.filter(p => !p.official).map(p => [p.t, p.kmh]) },
], { title: tr("Wind gusts", "Rajadas de vento"), unit: "km/h", yMin: 0,
  note: tr("ERA5 shows the maximum gust in the previous hour at Monte Real. Its sensor stopped reporting after 05:00.",
    "O ERA5 mostra a rajada máxima na hora anterior em Monte Real. O sensor deixou de transmitir após as 05:00."),
  gaps: lpmrGap ? [[lpmrGap[0], lpmrGap[1], tr("Monte Real sensor out", "Sensor de Monte Real inoperacional")]] : [] });

const key = document.createElement("div");
key.className = "gust-key";
key.innerHTML = `<span>● ${tr("Station peaks","Máximos das estações")}</span><span>○ ${tr("Unvalidated","Por validar")}</span>`;
chartGust.box.querySelector(".note")!.before(key);
const chartMsl = new Chart(right, [
  { label: tr("ERA5 at Monte Real", "ERA5 em Monte Real"), color: "#9ec5ff", points: era5Msl },
  { label: "METAR Monte Real", color: "#ffffff", kind: "dots", points: lpmr.map((o) => [o[0], o[4]]) },
], { title: tr("Sea-level pressure", "Pressão ao nível do mar"), unit: "hPa" });

const chartPower = new Chart(right, [
  { label: tr("Without power", "Sem eletricidade"), color: "#c792ea", kind: "step", points: data.power.map(([t, v]) => [t, v / 1000]) },
  { label: "", color: "#c792ea", kind: "dots", points: data.power.map(([t, v]) => [t, v / 1000]) },
], { title: tr("Customers without power", "Clientes sem eletricidade"), unit: tr("thousand (press snapshots)", "milhares (valores da imprensa)"), yMin: 0 });

const BASIN_COLORS: Record<string, string> = { Mondego: "#7fb3ff", Tejo: "#c79bff", Lis: "#5fd6c8" };
const chartRain = rain ? new Chart(right, rain.meta.basins.map((b) => ({
  label: PT ? ({ Mondego: "Bacia do Mondego", Tejo: "Tejo a montante de Almourol", Lis: "Bacia do Lis" } as Record<string, string>)[b.river] ?? b.name : b.name, color: BASIN_COLORS[b.river] ?? "#aaa",
  points: b.cumMm.map((v, k) => [rain.meta.t[k] + rain.meta.step, v] as [number, number]),
})), { title: tr("Rain over the river basins", "Chuva nas bacias hidrográficas"), unit: tr("mm since 20 Jan, basin average", "mm desde 20 jan, média da bacia"), yMin: 0,
  note: tr("Satellite estimate (IMERG Late run), not corrected with rain gauges; can be off by tens of percent.",
    "Estimativa de satélite (IMERG Late run), sem correção com udómetros; pode errar em dezenas de por cento.") }) : null;

const levelGauges = data.gauges.filter((g) => g.kind === "level");
const chartLevels = new Chart(right, levelGauges.map((g) => ({ label: g.name, color: gaugeColors[g.name] ?? "#aaa", points: g.series })),
  { title: tr("River levels (SNIRH)", "Níveis dos rios (SNIRH)"), unit: tr("m above gauge zero", "m acima do zero da escala"),
    note: tr("Penacova's record ends at noon on 31 Jan; Conraria starts on 25 Jan.", "O registo de Penacova termina ao meio-dia de 31 jan; o de Conraria começa a 25 jan."),
    gaps: [[at(1, 31, 12), at(2, 21), tr("Penacova silent", "Penacova sem dados")]] });

const resGauges = data.gauges.filter((g) => g.kind === "volume");
const chartRes = new Chart(right, resGauges.map((g) => ({
  label: g.name, color: gaugeColors[g.name] ?? "#aaa", kind: "step" as const,
  points: g.series.map(([t, v]) => [t, v - g.series[0][1]] as [number, number]),
})), { title: tr("Reservoir storage change", "Variação do armazenamento nas albufeiras"), unit: tr("hm³ since 20 Jan (daily)", "hm³ desde 20 jan (diário)") });

const chartForest = forestMeta ? new Chart(right, [
  { label: tr("Forest down (timed by gust peak)", "Floresta caída (hora da rajada máxima)"), color: "#e8843a", kind: "step", maxGap: 5000, points: [...forestMeta.a.cumHa.map((v, k) => [forestMeta.a.t0 + k * forestMeta.a.step, v] as [number, number]),
    [ACTS[3][1], forestMeta.a.cumHa[forestMeta.a.cumHa.length - 1]]] },   // hold the total to the end of Act 3
  { label: tr("Alerts inside damage map", "Alertas dentro do mapa de danos"), color: ALERT_COLOR, maxGap: 30, points: forestMeta.b.cumHaInside.map((v, k) => [forestMeta.b.t0 + k * forestMeta.b.stepH, v] as [number, number]) },
  { label: tr("Alerts elsewhere", "Alertas noutros locais"), color: "#6f8f3a", maxGap: 30, points: forestMeta.b.cumHaOutside.map((v, k) => [forestMeta.b.t0 + k * forestMeta.b.stepH, v] as [number, number]) },
], { title: tr("Forest damage", "Danos na floresta"), unit: tr("ha, cumulative", "ha, acumulado"), yMin: 0,
  note: tr("Copernicus mapped 14,803 ha (conservative, ~59 % accuracy); local estimates run far higher. Alerts are dated when a satellite first saw the change.",
    "O Copernicus cartografou 14 803 ha (conservador, ~59 % de exatidão); as estimativas locais são muito mais altas. Os alertas são datados do dia em que um satélite viu a mudança pela primeira vez.") }) : null;

const charts = [chartGust, chartMsl, chartPower, ...(chartRain ? [chartRain] : []), chartLevels, chartRes, ...(chartForest ? [chartForest] : [])];
const chartByKey: Partial<Record<ChartKey, Chart>> = { gust: chartGust, msl: chartMsl, power: chartPower, rain: chartRain ?? undefined,
  levels: chartLevels, res: chartRes, forest: chartForest ?? undefined };
const ACT_CHART: Record<Act, ChartKey> = { 1: "gust", 2: "levels", 3: "forest" };
/** Story mode: one chart, large, chosen by the chapter. Explore: all charts, small. */
function layoutCharts() {
  const story = state.mode === "story";
  document.body.classList.toggle("landfall", landfall());
  document.body.classList.toggle("rain-replay",rainChapter());
  chartRain?.setRange(...range());
  chartGust.setRange(...range());
  drawTicks();
  const key = story ? (state.chapter?.chart ?? ACT_CHART[state.act]) : null;
  for (const [k, c] of Object.entries(chartByKey) as [ChartKey, Chart | undefined][]) {
    if (!c) continue;
    const hero = story && k === key;
    c.box.hidden = story && !hero;
    c.box.classList.toggle("hero", hero);
    c.setHeight(hero ? (landfall() ? 158 : 230) : 96);
  }
  if (story) right.scrollTo({ top: 0 });
}

// ------------------------------------------------------------------ timeline
const scrub = $<HTMLInputElement>("#scrub");
const ticks = $("#ticks") as unknown as SVGSVGElement;
function landfall() { return state.mode === "story" && state.chapter?.id === "peak"; }
function rainChapter() { return !!accumulation && state.mode==="story" && state.chapter?.id==="rain"; }
function range() { return landfall() || rainChapter() ? state.chapter!.play! : ACTS[state.act]; }
function tToScrub(t: number) { const [a, b] = range(); return Math.round(((t - a) / (b - a)) * 1000); }
function scrubToT(v: number) { const [a, b] = range(); return a + (v / 1000) * (b - a); }

function drawTicks() {
  const [a, b] = range();
  const W = ticks.clientWidth || 800;
  const x = (t: number) => ((t - a) / (b - a)) * W;
  const parts: string[] = [];
  const gaps: [number, number, string][] = [
    [a, data.sat.frames[0][0], tr("no satellite loop", "sem animação de satélite")], [data.sat.frames.at(-1)![0], b, tr("no satellite loop", "sem animação de satélite")],
  ];
  if (lpmrGap) gaps.push([lpmrGap[0], lpmrGap[1], tr("Monte Real sensor out", "Sensor de Monte Real inoperacional")]);
  for (const [g0, g1, label] of gaps) {
    if (g1 <= a || g0 >= b) continue;
    parts.push(`<rect class="gap" x="${x(Math.max(g0, a))}" y="0" width="${x(Math.min(g1, b)) - x(Math.max(g0, a))}" height="30"><title>${label}</title></rect>`);
  }
  for (let d = Math.ceil(a / 24) * 24; d <= b; d += 24) {
    parts.push(`<line class="day" x1="${x(d)}" x2="${x(d)}" y1="0" y2="30"/>`);
    const every = Math.max(1, Math.ceil((b - a) / 24 / 16));
    if ((d / 24) % every === 0) parts.push(`<text class="daylabel" x="${x(d) + 3}" y="28">${fmtDay(d)}</text>`);
  }
  if (landfall()) {
    for (let i = 0; i <= 4; i++) {
      const hour = a + i/2;
      parts.push(`<text class="daylabel" text-anchor="${i===0?"start":i===4?"end":"middle"}" x="${x(hour)}" y="28">${fmtTime(hour,false)}</text>`);
    }
  }
  data.events.forEach((e, i) => {
    if (e.t < a || e.t > b) return;
    const c = CAT_COLOR[e.cat] ?? "#aaa";
    parts.push(`<rect class="ev" data-i="${i}" x="${x(e.t) - 1.5}" y="${e.timeKnown ? 4 : 10}" width="3" height="${e.timeKnown ? 14 : 8}" fill="${c}"><title>${esc(fmtTime(e.t))} · ${esc(evText(e))}</title></rect>`);
  });
  ticks.innerHTML = parts.join("");
}
ticks.addEventListener("click", (ev) => {
  const i = (ev.target as Element).getAttribute("data-i");
  if (i == null) return;
  const e = data.events[+i];
  if (landfall() || rainChapter()) stopPlay();
  setTime(e.t);
  if (e.lon != null && e.lat != null && state.mode === "explore") map.flyTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 8) });
});
scrub.addEventListener("input", () => { stopPlay(); setTime(scrubToT(+scrub.value)); });

let last = 0, raf = 0, holdUntil = 0;
function playLoop(ts: number) {
  if (!state.playing) return;
  const dt = last ? (ts - last) / 1000 : 0; last = ts;
  const [a, b] = state.chapter?.play && state.mode === "story" ? state.chapter.play : range();
  // in a story chapter, never sweep the loop in under ~6 s, however fast the speed menu is set
  const speed = state.mode === "story" && state.chapter
    ? Math.min(state.chapter.speed ?? state.speed, (b - a) / 6)
    : state.speed;
  if (ts < holdUntil) { raf = requestAnimationFrame(playLoop); return; }   // a held beat: the clock waits
  let t = state.t + dt * speed;
  const hold = state.mode === "story" ? state.chapter?.hold : undefined;
  if (hold && state.t < hold[0] && t >= hold[0]) { t = hold[0]; holdUntil = ts + hold[1] * 1000; }
  if (landfall()) {
    const scan = scans.find(hour => state.t < hour && t >= hour);
    if (scan !== undefined) { t = scan; holdUntil = ts + 3200; }
  }
  if (rainChapter()) {
    const stop = rainStops.find(s => state.t < s.t && t >= s.t);
    if (stop) { t = stop.t; holdUntil = ts + 3500; }
  }
  if (t > b) {   // rest on the last frame for 1.5 s, then loop
    if (state.t < b) { t = b; holdUntil = ts + 1500; } else t = a;
  }
  setTime(t);
  raf = requestAnimationFrame(playLoop);
}
function startPlay() { $("#play").setAttribute("aria-label",tr("Pause","Pausa")); state.playing = true; last = 0; $("#play").textContent = "❚❚"; raf = requestAnimationFrame(playLoop); }
function stopPlay() { holdUntil = 0; $("#play").setAttribute("aria-label",tr("Play","Reproduzir")); state.playing = false; cancelAnimationFrame(raf); $("#play").textContent = "▶"; }
$("#play").addEventListener("click", () => (state.playing ? stopPlay() : startPlay()));
$<HTMLSelectElement>("#speed").addEventListener("change", (e) => { state.speed = +(e.target as HTMLSelectElement).value; });

// ------------------------------------------------------------------ scene update
let lastGustHour = NaN, lastSat = "";
function latestPassPerAoi(t: number): FloodPass[] {
  const best = new Map<string, FloodPass>();
  for (const p of data.floods) if (p.t <= t && (!best.has(p.aoi) || best.get(p.aoi)!.t < p.t)) best.set(p.aoi, p);
  return [...best.values()];
}

function setTime(t: number) {
  state.t = t;
  updateRadar(landfall(),t);
  scrub.value = String(tToScrub(t));
  scrub.setAttribute("aria-valuetext",fmtTime(t));
  if (landfall()) {
    for (const button of document.querySelectorAll<HTMLButtonElement>(".station-stop"))
      button.setAttribute("aria-pressed", String(Math.abs(t - Number(button.dataset.hour)) < 1/120));
  }
  $("#clock .when").textContent = fmtTime(t);
  const L = effectiveLayers();

  // satellite frame: latest frame within 45 min
  const frames = data.sat.frames;
  let frame: string | null = null;
  for (const [ft, url] of frames) if (ft <= t + 1e-6 && t - ft <= 0.75) frame = url;
  if (frame && frame !== lastSat) { (map.getSource("sat") as ImageSource).updateImage({ url: frame, coordinates: satCoords }); lastSat = frame; }
  setVis("sat", L.sat && !!frame);

  // gust field and particles
  if (data.era5) {
    const h = landfall() ? Math.floor(t) : Math.round(t);
    if (h !== lastGustHour && data.era5.has(h)) {
      renderGustField(data.era5, h, gustCanvas);
      refreshCanvas("gust");
      lastGustHour = h;
    }
    setVis("gust", L.gust && data.era5.has(t));
    if (particles) { particles.t = t; particles.enabled = L.wind; if (!L.wind) particles.clear(); }
    const grid = data.era5;
    const showPressure = state.act === 1 && !onCard() && t >= at(1,28,1) && t <= at(1,28,7)
      && (state.mode === "explore" || ["bomb", "sting", "peak"].includes(state.chapter?.id ?? ""));
    const hour = showPressure ? Math.floor(t) : h;
    setDataIf("isobars", showPressure ? String(hour) : "", () => showPressure ? isobars(grid, hour) : []);
    setDataIf("storm-track", showPressure ? String(hour) : "", () => showPressure ? stormTrack(grid, at(1,28,1), hour) : []);
    const low = grid.low(hour);
    const cover = onCard();   // title cards stay clean
    const showLow = state.act === 1 && !cover && low != null && low.hPa < 1000;
    setDataIf("low", showLow ? `${low!.lon.toFixed(2)},${low!.lat.toFixed(2)},${Math.round(low!.hPa)}` : "",
      () => (showLow ? [pt(low!.lon, low!.lat, { label: `L ${Math.round(low!.hPa)} hPa` })] : []));
  }

  rain?.update(t, L.rain, rainChapter());
  if (rainChapter()) accumulation!.update(t);

  // floods
  const latest = L.floods ? latestPassPerAoi(t) : [];
  const shown = new Set(latest.map((p) => p.product));
  for (const p of data.floods) {
    setVis(`flood-${p.product}`, shown.has(p.product));
    // the observed water is exact only at the pass time: fade it as it ages so the modelled spread shows through
    // where the interpolated layer exists it takes over within hours; elsewhere the old map stays, faded
    if (shown.has(p.product)) setOpacity(`flood-${p.product}`, floodModel.has(p.aoi)
      ? Math.max(0, 0.85 - Math.max(0, t - p.t - 1) / 8 * 0.85)
      : Math.max(0.3, 0.85 - Math.max(0, t - p.t - 3) / 24 * 0.55));
  }
  floodModel.update(t, L.floods);
  // the breach: marker from 17:00 on 11 Feb, rings for the first six hours and while the clock holds on it
  const bOn = !!breach && L.floods && state.act === 2 && t >= breach.t - 1e-6;
  setVis("breach-dot", bOn); setVis("breach-pulse", bOn && t - breach!.t < 6);
  pulse(bOn && t - breach!.t < 6);
  const a1On = !!breach && L.floods && state.act === 2 && t >= breach.t - 3 && t - breach.t < 60;
  setVis("a1-glow", a1On); setVis("a1-line", a1On); setVis("a1-label", a1On);
  setDataIf("breach-label", bOn ? (t >= A1_CLOSED ? "closed" : "breach") : "", () => bOn
    ? [pt(breach!.lonlat[0], breach!.lonlat[1], { label: tr(`Casais dike breaks · 17:00${t >= A1_CLOSED ? "\nA1 closed ~17:45" : ""}\n(approximate location)`,
      `Rotura do dique dos Casais · 17:00${t >= A1_CLOSED ? "\nA1 fechada ~17:45" : ""}\n(localização aproximada)`) })] : []);
  setDataIf("flood-outline", latest.map((p) => p.product).join(","), () => latest.map((p) => ({ type: "Feature", properties: {},
    geometry: { type: "LineString", coordinates: p.outline } })));
  const badges = $("#floodbadges");
  const passBadges = latest.map((p) => {
    const age = t - p.t;
    const ml = floodModel.label(p.aoi);
    return `<div${age > 30 ? ' class="stale"' : ""}><b>${esc(p.aoi)}</b> · ${esc(p.sensor)} ${esc(fmtTime(p.t))} <span class="age">· ${age < 1 ? tr("seen now", "visto agora") : tr(`seen ${Math.round(age)} h ago`, `visto há ${Math.round(age)} h`)}</span>${ml ? `<br><span class="age">${tr("water shown", "água mostrada")}: ${esc(ml)}</span>` : ""}</div>`;
  });
  // areas whose modelled water shows before their first satellite map
  const early = L.floods ? floodModel.areas().filter((a) => !latest.some((p) => p.aoi === a.aoi) && floodModel.label(a.aoi)).map((a) =>
    `<div><b>${esc(a.aoi)}</b> · ${tr("no satellite map yet", "ainda sem mapa de satélite")}<br><span class="age">${tr("water shown", "água mostrada")}: ${esc(floodModel.label(a.aoi))}</span></div>`) : [];
  setHtml(badges, [...passBadges, ...early].join(""));

  // forest damage
  const fc_ = $("#forestcount");
  if (forest && L.forest) {
    const alerts = state.act !== 1;
    forest.update(t, true, alerts);
    const c = forest.counts(t);
    const fmt = num;
    fc_.hidden = false;
    setHtml(fc_, tr(`<div>Forest down: <b>${fmt(c.fallen)}</b> of ${fmt(c.total)} ha</div><div class="muted">Copernicus EMS damage map; time of fall from the ERA5 gust peak (modelled)</div>`,
        `<div>Floresta caída: <b>${fmt(c.fallen)}</b> de ${fmt(c.total)} ha</div><div class="muted">Mapa de danos Copernicus EMS; hora da queda pela rajada máxima do ERA5 (modelada)</div>`)
      + (alerts ? tr(`<div style="margin-top:4px">Satellite alerts so far: <b style="color:${ALERT_COLOR}">${fmt(c.detectedIn + c.detectedOut)}</b> ha</div><div class="muted">${fmt(c.detectedIn)} ha inside the damage map, ${fmt(c.detectedOut)} ha elsewhere (alerts also catch felling and salvage)</div>`,
        `<div style="margin-top:4px">Alertas de satélite até agora: <b style="color:${ALERT_COLOR}">${fmt(c.detectedIn + c.detectedOut)}</b> ha</div><div class="muted">${fmt(c.detectedIn)} ha dentro do mapa de danos, ${fmt(c.detectedOut)} ha noutros locais (os alertas também apanham cortes e abate de recuperação)</div>`) : ""));
  } else { forest?.update(t, false, false); fc_.hidden = true; }

  // gauges
  const gaugeFeats: GeoJSON.Feature[] = [], cols: GeoJSON.Feature[] = [];
  const gv = L.gauges ? data.gauges.map((g) => valueAt(g.series, t, g.kind === "volume" ? 26 : 3)) : [];
  const gKey = gv.map((v) => (v == null ? "-" : v.toFixed(2))).join(",");
  if (L.gauges && dataKeys.gauges !== gKey) data.gauges.forEach((g, gi) => {
    const v = gv[gi];
    const [lo, hi] = gaugeRange.get(g)!;
    const color = gaugeColors[g.name] ?? "#4c9bff";
    const label = v == null ? `${g.name}: ${tr("no data", "sem dados")}` : g.kind === "volume" ? `${g.name} ${Math.round(v)} hm³` : `${g.name} ${dec(v, 2)} m`;
    gaugeFeats.push(pt(g.lon, g.lat, { color: v == null ? "#555" : color, label,
      html: `<b>${esc(g.name)}</b> (${esc(g.river)})<br>${v == null ? tr("No reading at this time", "Sem leitura neste momento") : esc(label)}<br><span style="color:#9aa5b4">${tr("SNIRH site", "Estação SNIRH")} ${g.id} · ${tr("range", "intervalo")} ${dec(lo, 1)}–${dec(hi, 1)} ${esc(g.unit)}</span>` }));
    if (v != null && g.kind === "level") {
      const f = (v - lo) / (hi - lo || 1);
      const d = 0.0035;
      cols.push({ type: "Feature", properties: { color, h: 150 + f * 2500 },
        geometry: { type: "Polygon", coordinates: [[[g.lon - d, g.lat - d * 0.77], [g.lon + d, g.lat - d * 0.77], [g.lon + d, g.lat + d * 0.77], [g.lon - d, g.lat + d * 0.77], [g.lon - d, g.lat - d * 0.77]]] } });
    }
  });
  setDataIf("gauges", gKey, () => gaugeFeats);
  setDataIf("gauge-cols", gKey, () => cols);
  setVis("gauges", L.gauges); setVis("gauge-labels", L.gauges);
  setVis("gauge-cols", L.gauges && L.terrain);
  rivers.visible = L.gauges;
  rivers.update(t);
  for (const id of rivers.layerIds()) setVis(id, L.gauges);

  // station gust peaks (appear at their time and stay)
  const peaksNow = state.act === 1 && !onCard() && !(state.mode === "story" && state.chapter?.deaths) ? data.peaks.filter((p) => p.t <= t + 1e-6) : [];
  // Monte Real's anemometer is destroyed after its 05:00 reading: its dot goes hollow when the reports stop
  const isDead = (p: { name: string }) => p.name.includes("Monte Real") && t >= SENSOR_DEAD;
  const fresh = (p: { t: number }) => t - p.t < 0.6;
  setDataIf("peaks", peaksNow.map((p) => `${p.name}${t - p.t < 1 ? "!" : ""}${fresh(p) ? "f" : ""}${isDead(p) ? "x" : ""}`).join("|"), () => peaksNow.map((p) => {
    const c = gustColor(p.kmh);
    return pt(p.lon, p.lat, { anchor: p.name.includes("Leiria") ? "top" : p.name.includes("Monte Real") ? "right" : "bottom",
      kmh: p.kmh, official: p.official, op: t - p.t < 1 ? 1 : 0.8, fresh: fresh(p), dead: isDead(p),
      color: !p.official ? "#c39fff" : isDead(p) ? "rgba(0,0,0,0)" : `rgb(${c[0]},${c[1]},${c[2]})`,
      label: `${Math.round(p.kmh)}${p.official ? "" : "*"}${isDead(p) ? tr("\nsensor destroyed", "\nsensor destruído") : ""}`,
      html: `<b>${esc(placeText(p.name))}</b><br>${tr("Gust", "Rajada")} ${dec(p.kmh, p.kmh % 1 ? 1 : 0)} km/h ${tr("at", "às")} ${esc(fmtTime(p.t, false))}${p.official ? "" : tr("<br><i>* not an IPMA station, not validated</i>", "<br><i>* não é uma estação do IPMA, valor não validado</i>")}${p.name.includes("Monte Real") ? tr("<br><i>Air Force station, not in IPMA's network; value cited by IPMA</i>", "<br><i>Estação da Força Aérea, fora da rede do IPMA; valor citado pelo IPMA</i>") : ""}` });
  }));

  const rings = peaksNow.filter((p) => t - p.t < 0.5);
  const ringF = (p: { t: number }) => Math.round(((t - p.t) / 0.5) * 25) / 25;
  setDataIf("peak-rings", rings.map((p) => `${p.name}${ringF(p)}`).join("|"), () => rings.map((p) => {
    const c = gustColor(p.kmh); return pt(p.lon, p.lat, { f: ringF(p), color: `rgb(${c[0]},${c[1]},${c[2]})` });
  }));

  // big readout for the peak chapter: the strongest validated gust measured so far, against the model at the same place
  const big = $("#bignum");
  if (state.mode === "story" && state.chapter?.bignum === "gust") {
    const selected = !state.playing && peaksNow.find(p => Math.abs(t-p.t)<1e-6 && /Leiria|Degracias/.test(p.name));
    const top = selected ?? peaksNow.filter((p) => p.official).sort((a, b) => b.kmh - a.kmh)[0];
    const model = top && !selected && data.era5 ? data.era5.sample("gust", Math.ceil(top.t), top.lon, top.lat) : NaN;
    big.hidden = false;
    setHtml(big, top
      ? `<div class="sub">${esc(placeText(top.name))} · ${fmtTime(top.t,false)} UTC</div>
         <div class="num">${top.official ? Math.round(top.kmh) : dec(top.kmh,1)}<span> km/h</span></div>`
        + (Number.isFinite(model) ? `<div class="sub model">ERA5 · ${Math.round(model)} km/h · ${Math.round((1-model/top.kmh)*100)}% ${tr("lower","abaixo")}</div>`
          : !top.official ? `<div class="sub">${tr("* Unvalidated report","* Valor por validar")}</div>` : "")
      : `<div class="sub">${tr("waiting for the first station peak…", "à espera do primeiro máximo numa estação…")}</div>`);
  } else if (state.mode === "story" && state.chapter?.bignum === "occ") {
    big.hidden = false;
    const rep = OCC.find(([ot]) => Math.abs(ot - t) < 0.25);   // at a reported time show the reported figure exactly
    const reported = !!rep;
    const n = rep ? rep[1] : Math.round(occAt(t) / 10) * 10;
    const approx = rep ? rep[0] === OCC[1][0] : false;   // the 08:00 figure was reported as "~1500"
    setHtml(big, `<div class="num calm">${approx ? "~" : ""}${num(n)}</div><div class="sub">${tr("Civil Protection occurrences since 16:00 on 27 January", "Ocorrências da Proteção Civil desde as 16:00 de 27 de janeiro")}</div>`
      + `<div class="sub model">${reported ? tr("reported count", "valor divulgado") : tr("between reported counts (interpolated)", "entre valores divulgados (interpolado)")} · ${tr("tree falls, collapsed structures, flooding", "quedas de árvores, estruturas colapsadas, inundações")}</div>`);
  } else big.hidden = true;

  // quiet death markers
  const showDeaths = state.mode === "story" && !!state.chapter?.deaths;
  const deathsNow = showDeaths ? DEATHS.filter((d) => d.t <= t) : [];
  setDataIf("deaths", deathsNow.length + "", () => deathsNow.map((d) => pt(d.lon, d.lat, { label: d.text, anchor: d.anchor,
    html: `<b>${esc(fmtTime(d.t))}</b><br>${esc(d.text)}<br><a href="${VICTIMS_SRC}" target="_blank" rel="noopener">${tr("source", "fonte")}</a>` })));

  // events near the current time
  const win = state.act === 1 ? 6 : state.act === 2 ? 48 : 24 * 7;
  const evNow = rainChapter() ? [] : data.events.filter((e) => e.lon != null && e.t <= t && t - e.t < win && e.cat !== "wind" && !(showDeaths && e.cat === "death"));
  const evOp = (e: EventItem) => Math.round((1 - (t - e.t) / win) * 10) / 10;   // fade in tenths: re-push 10× per window, not every frame
  setDataIf("events", evNow.map((e) => `${e.t}:${evOp(e)}`).join(","), () => evNow.map((e) =>
    pt(e.lon!, e.lat!, { color: CAT_COLOR[e.cat] ?? "#aaa", where: e.where, op: evOp(e),
      html: `<b>${esc(fmtTime(e.t))}</b> · ${esc(placeText(e.place))}<br>${esc(evText(e))}<br><span style="color:#9aa5b4">${tr("confidence", "confiança")} ${e.conf}${e.where === "town" ? tr(" · placed at town centre", " · colocado no centro da localidade") : ""}</span>` })));

  updateFeed();
  updateCharts();
}

function updateCharts() {
  const t = state.t;
  const f1 = (v: number | null, u = "", d = 0) => (v == null || Number.isNaN(v) ? "–" : `${dec(v, d)}${u}`);
  const lastObs = (i: number) => { let v: number | null = null; for (const o of lpmr) { if (o[0] > t) break; if (t - o[0] < 1.1) v = o[i]; } return v; };
  const lg = lastObs(2);
  const peak = landfall() && t >= at(1,28,5) ? data.peaks.find(p => p.name.includes("Monte Real")) : undefined;
  chartGust.setTime(t, [
    { label: "ERA5", value: f1(valueAt(era5Gust, landfall() ? Math.floor(t) : t)), color: "#ffb86b" },
    { label: peak ? "Monte Real 05:00" : "Monte Real", value: peak ? f1(peak.kmh) : lg == null ? "–" : f1(lg * KMH_PER_KT), color: peak ? "#ff5c5c" : "#fff" },
  ]);
  chartMsl.setTime(t, [
    { label: "ERA5", value: f1(valueAt(era5Msl, t), "", 1), color: "#9ec5ff" },
    { label: "Monte Real", value: f1(lastObs(4), "", 0), color: "#fff" },
  ]);
  const pw = [...data.power].reverse().find(([pt0]) => pt0 <= t);
  chartPower.setTime(t, [{ label: pw ? tr(`as of ${fmtTime(pw[0])}`, `às ${fmtTime(pw[0])}`) : tr("no figure yet", "ainda sem valor"), value: pw ? `${Math.round(pw[1] / 1000)}${tr("k", " mil")}` : "–", color: "#c792ea" }]);
  if (chartRain && rain) chartRain.setTime(t, rain.meta.basins.map((b) => {
    const tot = rain.basinTotal(b, rainChapter() ? Math.floor(t*2)/2 : t), r = rainChapter() ? null : rain.basinRate(b, t);
    return { label: b.river, value: tot == null ? "–" : `${Math.round(tot)} mm${r != null && r >= 0.1 ? ` · ${dec(r, 1)}/h` : ""}`, color: BASIN_COLORS[b.river] ?? "#aaa" };
  }));
  chartLevels.setTime(t, levelGauges.map((g) => ({ label: g.name.replace(" (Coimbra)", ""), value: f1(valueAt(g.series, t), " m", 2), color: gaugeColors[g.name] ?? "#aaa" })));
  if (chartForest && forest) { const c = forest.counts(t); chartForest.setTime(t, [
    { label: tr("Down", "Caída"), value: `${num(c.fallen)} ha`, color: "#e8843a" },
    { label: tr("Alerts", "Alertas"), value: `${num(c.detectedIn + c.detectedOut)} ha`, color: ALERT_COLOR }]); }
  chartRes.setTime(t, resGauges.map((g) => { const v = valueAt(g.series, t, 26); return { label: g.name, value: v == null ? "–" : `${v - g.series[0][1] > 0 ? "+" : ""}${Math.round(v - g.series[0][1])}`, color: gaugeColors[g.name] ?? "#aaa" }; }));
}

// ------------------------------------------------------------------ event feed (explore)
const feed = $("#feed");
let feedKey = "";
let previousLayers: typeof state.layers | undefined;
function syncLayers() {
  document.querySelectorAll<HTMLInputElement>(".toggles input").forEach(cb=>cb.checked=state.layers[cb.dataset.layer as LayerKey]);
  applyTerrain(); drawLegend();
}
function restoreLayers() {
  if(previousLayers) { state.layers=previousLayers; previousLayers=undefined; syncLayers(); }
}
function localJump(t:number, mode:"wind"|"water"|"forest") {
  stopPlay();
  previousLayers ??= state.layers;
  state.layers = {sat:false,wind:mode==="wind",gust:mode==="wind",rain:false,
    floods:mode==="water",gauges:mode==="water",forest:mode==="forest",terrain:false};
  legendOpen=false;
  setAct(mode==="wind"?1:mode==="water"?2:3,true);
  syncLayers(); feedKey=""; setTime(t);
}
const local = await municipalities(map,data,localJump,()=>{
  restoreLayers(); feedKey=""; setTime(state.t);
  map.fitBounds([[-9.65,38.45],[-7.6,40.8]],{padding:30,duration:800});
}).catch(error=>{console.warn(error);return null;});
const heading = $(".feedhead");
const defaultHeading = heading.textContent;
function updateFeed() {
  if (state.mode !== "explore") return;
  const t = state.t;
  const selected = local?.selected();
  const near = selected ? data.events.filter(e=>local?.includes(e)) : data.events.filter((e) => Math.abs(e.t - t) < (state.act === 1 ? 8 : state.act === 2 ? 48 : 24 * 7));
  const key = selected?.code ?? near.map((e) => e.t).join(",") + "|" + Math.floor(t * 4);
  if (key === feedKey) return; feedKey = key;
  heading.textContent = selected ? (near.length ? tr("Local reports · all dates","Registos locais · todas as datas") : tr("No geolocated reports in this selection","Sem registos georreferenciados nesta seleção")) : defaultHeading;
  feed.replaceChildren(...near.map((e: EventItem) => {
    const li = document.createElement("li");
    li.style.setProperty("--c", CAT_COLOR[e.cat] ?? "#aaa");
    if (!selected && e.t > t) li.className = "future";
    li.innerHTML = `<div class="meta"><span>${esc(e.timeKnown ? fmtTime(e.t) : fmtDay(e.t) + tr(" (time unknown)", " (hora desconhecida)"))}</span><span>${esc(placeText(e.place))}</span><span class="conf" title="${tr("Source confidence", "Confiança na fonte")}">${e.conf}</span></div>${esc(evText(e))} <span class="meta">${srcLink(e.src)}</span>`;
    li.tabIndex=0;
    li.onkeydown=e=>{ if(e.target===li && (e.key==="Enter" || e.key===" ")) { e.preventDefault(); li.click(); } };
    li.addEventListener("click", (ev) => {
      if ((ev.target as Element).tagName === "A") return;
      if(selected) { localJump(e.t,e.t < at(1,29) ? "wind":"water"); return; }
      setTime(e.t);
      if (e.lon != null && e.lat != null) map.flyTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 8.5) });
    });
    return li;
  }));

}

// ------------------------------------------------------------------ layers, terrain, legend
function effectiveLayers(): Record<LayerKey, boolean> {
  if (state.mode === "story" && state.chapter) {
    const c = state.chapter.layers;
    return { sat: !!c.sat, gust: !!c.gust, wind: !!c.wind, floods: !!c.floods, gauges: !!c.gauges, terrain: !!c.terrain, forest: !!c.forest, rain: !!c.rain };
  }
  return state.layers;
}

function applyTerrain() {
  const on = effectiveLayers().terrain;
  setVis("hillshade", on);
  map.setTerrain(on ? { source: "dem", exaggeration: 1.8 } : null);
}

let legendOpen = false;
$("#legend").addEventListener("click", (e) => {
  if (!(e.target as Element).closest(".lg-head")) return;
  legendOpen = !legendOpen; drawLegend();
});
function drawLegend() {
  const L = effectiveLayers();
  const parts: string[] = [];
  const chips: [string, string][] = [];
  if (state.act === 1 && data.era5) {
    parts.push(`<div>${tr("01:00–07:00 UTC · ERA5 hourly lows joined by a dashed line. Isobars every 4 hPa.", "01:00–07:00 UTC · A linha tracejada une os mínimos horários do ERA5. Isóbaras de 4 em 4 hPa.")}</div>`);
    if (landfall()) parts.push(tr("<div>Green dashes · estimated sting-jet corridor, 05:00–05:30 UTC. Open IPMA radar for the method.</div>", "<div>Tracejado verde · corredor estimado do sting jet, 05:00–05:30 UTC. Abra o radar IPMA para ver o método.</div>"));
    if (landfall()) chips.push([tr("Pressure","Pressão"),"#87e6ff"]);
  }
  if (L.gust && data.era5) chips.push([tr("Gusts", "Rajadas"), "linear-gradient(90deg,#f0d25a,#e64632,#781488)"]);
  else if (L.wind && data.era5) chips.push([tr("Wind", "Vento"), "#dfe6ee"]);
  if (L.rain && rain && !rainChapter()) chips.push([tr("Rain", "Chuva"), "linear-gradient(90deg,#326eff,#c83cdc)"]);
  if (L.floods) chips.push([tr("Flood water", "Água de cheia"), "#3c96f5"]);
  if (L.gauges) chips.push([tr("Rivers", "Rios"), `linear-gradient(90deg,${LEVEL_STOPS.map(([, c]) => c).join(",")})`]);
  if (L.forest && forest) chips.push([tr("Forest damage", "Danos na floresta"), SEVERITY_COLORS[3]]);
  if (L.sat) chips.push([tr("Clouds", "Nuvens"), "#b8c2cc"]);
  if ((L.gust || L.wind) && data.era5) {
    const stops = [40, 70, 90, 110, 130, 160, 200].map((k, i, a) => { const c = gustColor(k); return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(c[3], 60) / 255}) ${(i / (a.length - 1)) * 100}%`; });
    parts.push(`<div>${tr("Gusts, ERA5 (km/h) · max in previous hour", "Rajadas, ERA5 (km/h) · máximo na hora anterior")}</div><div class="ramp" style="background:linear-gradient(90deg,${stops.join(",")})"></div><div class="row"><span>40</span><span>90</span><span>130</span><span>200</span></div>`);
    parts.push(`<div>${tr("Dots: measured station peaks · * not validated", "Pontos: máximos medidos nas estações · * não validado")}</div>`);
  }
  if (rainChapter()) {
    parts.push(tr("<div>NASA IMERG · rainfall accumulated in completed half hours since 20 Jan. River levels in metres from SNIRH.</div>", "<div>NASA IMERG · chuva acumulada desde 20 jan em intervalos completos de meia hora. Níveis dos rios em metros do SNIRH.</div>"));
  } else if (L.rain && rain) {
    const stops = [0.3, ...RAIN_LEGEND, 30].map((k, i, a) => { const c = rainColor(k); return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(c[3], 90) / 255}) ${(i / (a.length - 1)) * 100}%`; });
    parts.push(`<div>${tr("Rain, satellite estimate (NASA IMERG, mm/h, half-hourly)", "Chuva, estimativa de satélite (NASA IMERG, mm/h, de meia em meia hora)")}</div><div class="ramp" style="background:linear-gradient(90deg,${stops.join(",")})"></div><div class="row"><span>${dec(0.5, 1)}</span><span>4</span><span>15</span><span>30</span></div>`);
  }
  if (L.floods) {
    parts.push(tr(`<div><span style="color:#4c9bff">■</span> Flooded area seen by radar satellite (Copernicus EMS), fading as it ages; dashed line = mapped area</div>`,
      `<div><span style="color:#4c9bff">■</span> Área inundada vista por satélite radar (Copernicus EMS), a desvanecer com o tempo; linha tracejada = área cartografada</div>`));
    if (modelData) parts.push(tr(`<div><span style="color:#3c96f5">■</span> Water between satellite maps, interpolated along the terrain; <span style="color:#aaebff">■</span> edge advancing or receding. Before the first map: scaled by the gauge; after the last: held. An estimate, not a flood simulation.</div>`,
      `<div><span style="color:#3c96f5">■</span> Água entre mapas de satélite, interpolada ao longo do terreno; <span style="color:#aaebff">■</span> rebordo a avançar ou a recuar. Antes do primeiro mapa: escalada pela estação hidrométrica; depois do último: mantida. Uma estimativa, não uma simulação de cheia.</div>`));
  }
  if (L.gauges) {
    parts.push(`<div>${tr("River level within its own range this period (SNIRH gauges); streaks move faster when higher", "Nível do rio dentro do seu próprio intervalo neste período (estações SNIRH); os traços andam mais depressa quando está mais alto")}</div><div class="ramp" style="background:linear-gradient(90deg,${LEVEL_STOPS.map(([f, c]) => `${c} ${f * 100}%`).join(",")})"></div><div class="row"><span>${tr("lowest", "mínimo")}</span><span>${tr("peak", "máximo")}</span></div>`);
    parts.push(tr(`<div><span style="color:#6b7480">┅</span> gauge silent · <span style="color:#2c5d8a">━</span> no gauge · reservoirs coloured by how full</div>`,
      `<div><span style="color:#6b7480">┅</span> estação sem dados · <span style="color:#2c5d8a">━</span> sem estação · albufeiras coloridas pelo enchimento</div>`));
    if (L.terrain) parts.push(`<div>${tr("Columns: gauge level within its own range", "Colunas: nível da estação dentro do seu intervalo")}</div>`);
  }
  if (L.forest && forest) {
    parts.push(tr(`<div>Wind-damaged forest (Copernicus EMS): <span style="color:${SEVERITY_COLORS[1]}">■</span> low <span style="color:${SEVERITY_COLORS[2]}">■</span> moderate <span style="color:${SEVERITY_COLORS[3]}">■</span> high; appears at the local gust peak (modelled)</div>`,
      `<div>Floresta danificada pelo vento (Copernicus EMS): <span style="color:${SEVERITY_COLORS[1]}">■</span> baixo <span style="color:${SEVERITY_COLORS[2]}">■</span> moderado <span style="color:${SEVERITY_COLORS[3]}">■</span> alto; aparece na hora da rajada máxima local (modelada)</div>`));
    if (state.act !== 1) parts.push(tr(`<div><span style="color:${ALERT_COLOR}">■</span> Satellite disturbance alert, on the day first seen (Global Forest Watch)</div>`,
      `<div><span style="color:${ALERT_COLOR}">■</span> Alerta de perturbação por satélite, no dia em que foi visto pela primeira vez (Global Forest Watch)</div>`));
  }
  if (L.sat) parts.push(`<div>${tr("Clouds: MTG infrared 10.5 µm © EUMETSAT", "Nuvens: infravermelho MTG 10,5 µm © EUMETSAT")}</div>`);
  const lg = $("#legend");
  lg.innerHTML = `<button class="lg-head" aria-expanded="${legendOpen}">${chips.map(([n, c]) => `<span class="chip"><i style="background:${c}"></i>${n}</span>`).join("")}<span class="lg-more">${legendOpen ? tr("hide key ▾", "ocultar legenda ▾") : tr("key ▸", "legenda ▸")}</span></button><div class="lg-body">${parts.join("")}</div>`;
  lg.classList.toggle("closed", !legendOpen);
  lg.hidden = parts.length === 0;
}

document.querySelectorAll<HTMLInputElement>(".toggles input").forEach((cb) => {
  cb.addEventListener("change", () => {
    state.layers[cb.dataset.layer as LayerKey] = cb.checked;
    applyTerrain(); drawLegend(); setTime(state.t);
  });
});

// ------------------------------------------------------------------ acts and modes
function setAct(act: Act, keepTime = false) {
  state.act = act;
  document.querySelectorAll<HTMLButtonElement>(".acts button").forEach((b) => b.classList.toggle("on", +b.dataset.act! === act));
  const [a, b] = range();
  charts.forEach((c) => c.setRange(a, b));
  drawTicks();
  drawLegend();
  // the forest chart is what matters in Act 3: bring it to the top of the panel; elsewhere start at the top
  if (state.mode === "explore") {
    if (act === 3 && chartForest) right.scrollTo({ top: chartForest.box.offsetTop - right.offsetTop, behavior: "smooth" });
    else right.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (!keepTime) setTime(Math.min(Math.max(state.t, a), b));
}
document.querySelectorAll<HTMLButtonElement>(".acts button").forEach((b) => b.addEventListener("click", () => {
  const act = +b.dataset.act! as Act;
  if (film.active()) { film.act(act); return; }
  if (state.mode === "story") {
    const first = CHAPTERS.find((c) => c.act === act)!;
    document.getElementById(`ch-${first.id}`)!.scrollIntoView({ behavior: "smooth" });
  } else {
    if (local?.selected()) localJump(act===1?at(1,28,5):act===2?at(2,11,17):at(4,30),act===1?"wind":act===2?"water":"forest");
    else setAct(act);
  }
}));

function setMode(mode: "story" | "explore") {
  if (film.active()) { film.exit(); if (mode==="story") return; }
  holdUntil = 0;
  state.mode = mode;
  local?.show(mode==="explore");
  if(mode==="story") restoreLayers();
  document.querySelectorAll<HTMLButtonElement>(".modes button").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  $("#story").hidden = mode !== "story";
  $("#explore").hidden = mode !== "explore";
  document.body.classList.toggle("story", mode === "story");
  if (mode === "explore") { state.chapter = null; feedKey = ""; legendOpen = !matchMedia("(max-width: 760px)").matches; $("#coldopen").hidden = true; $("#actcard").hidden = true; document.body.classList.remove("cover"); }
  else legendOpen = false;
  layoutCharts(); applyTerrain(); drawLegend(); setTime(state.t);
  if (mode === "explore") $("#left").scrollTop=0;
  if (mode === "story") activateChapter(currentChapter ?? CHAPTERS[0], true);
}
document.querySelectorAll<HTMLButtonElement>(".modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode as "story" | "explore")));

// The deaths of 28 January, shown quietly in the "count" chapter. Town-level positions; each appears at the time it was
// reported. Source: Observador, 28 Jan 2026 (victims article) and the event chronology. A third Leiria death (Fonte de
// Oleiro) is left out: Leiria's mayor later said it was not caused by the storm.
const VICTIMS_SRC = "https://observador.pt/2026/01/28/da-sao-tomense-recem-chegada-ao-entregador-de-pao-quem-sao-as-vitimas-mortais-da-depressao-kristin/";
const DEATHS: { t: number; lon: number; lat: number; text: string; anchor: "left" | "right" | "top" }[] = [
  { t: at(1, 28, 11, 50), lon: -8.3487, lat: 37.264, text: tr("Silves · a car swept away by a flooded stream", "Silves · carro arrastado por uma ribeira transbordada"), anchor: "right" },
  { t: at(1, 28, 15, 7), lon: -8.9889, lat: 38.9121, text: tr("Vila Franca de Xira · a tree falls on a van", "Vila Franca de Xira · árvore cai sobre uma carrinha"), anchor: "right" },
  { t: at(1, 28, 15, 7), lon: -8.8071, lat: 39.7438, text: tr("Leiria · two deaths", "Leiria · duas mortes"), anchor: "left" },
  { t: at(1, 28, 17, 30), lon: -8.9299, lat: 39.7496, text: tr("Marinha Grande · one death", "Marinha Grande · uma morte"), anchor: "top" },
];
// Civil Protection (ANEPC) occurrences since 16:00 on 27 January, as reported; the readout interpolates between them.
const OCC: [number, number][] = [[at(1, 27, 16), 0], [at(1, 28, 8), 1500], [at(1, 28, 12), 3300], [at(1, 28, 14), 4183], [at(1, 28, 22), 5463]];
function occAt(t: number): number {
  if (t <= OCC[0][0]) return 0;
  for (let i = 1; i < OCC.length; i++) if (t <= OCC[i][0]) {
    const [t0, v0] = OCC[i - 1], [t1, v1] = OCC[i];
    return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
  }
  return OCC[OCC.length - 1][1];
}

// ------------------------------------------------------------------ story (B)
/** True while a story title card (the cold open or an act card) is on screen: the map stays uncluttered. */
function onCard() { return state.mode === "story" && !!(state.chapter?.cover || state.chapter?.actcard); }
// The closing chapter: the totals across the three acts, the sources, and where to go next.
const END_FIGS: [string, string, boolean?][] = PT ? [
  ["176 km/h", "rajada mais forte medida, Base Aérea de Monte Real (IPMA)", true],
  ["~1 000 000", "clientes sem eletricidade no pico (E-REDES)"],
  ["~460 mm", "de chuva na bacia do Mondego, 26 jan – 13 fev (NASA IMERG)"],
  ["3500", "pessoas retiradas do Baixo Mondego depois da rotura dos Casais"],
  ["14 803 ha", "de floresta cartografada como danificada pelo vento (Copernicus EMS)"],
] : [   // third value: a measured extreme, shown in red
  ["176 km/h", "strongest gust measured, Monte Real air base (IPMA)", true],
  ["~1,000,000", "electricity customers cut off at the peak (E-REDES)"],
  ["~460 mm", "of rain on the Mondego basin, 26 Jan – 13 Feb (NASA IMERG)"],
  ["3,500", "people moved out of the lower Mondego after the Casais breach"],
  ["14,803 ha", "of forest mapped as wind-damaged (Copernicus EMS)"],
];
const END_SOURCES: [string, string][] = [
  [tr("Clouds: EUMETSAT MTG infrared", "Nuvens: infravermelho MTG da EUMETSAT"), "https://view.eumetsat.int/"],
  [tr("Wind: ERA5 reanalysis, Copernicus Climate Data Store", "Vento: reanálise ERA5, Copernicus Climate Data Store"), "https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels"],
  [tr("Rain: NASA GPM IMERG", "Chuva: NASA GPM IMERG"), "https://gpm.nasa.gov/data/imerg"],
  [tr("Rivers and reservoirs: SNIRH / APA", "Rios e albufeiras: SNIRH / APA"), "https://snirh.apambiente.pt/"],
  [tr("Flood maps: Copernicus EMS EMSR861", "Mapas de cheias: Copernicus EMS EMSR861"), "https://rapidmapping.emergency.copernicus.eu/EMSR861/"],
  [tr("Flood maps: Copernicus EMS EMSR864", "Mapas de cheias: Copernicus EMS EMSR864"), "https://rapidmapping.emergency.copernicus.eu/EMSR864/"],
  [tr("Forest damage: Copernicus EMS EMSN233", "Danos na floresta: Copernicus EMS EMSN233"), "https://riskandrecovery.emergency.copernicus.eu/EMSN233/"],
  [tr("Forest alerts: Global Forest Watch", "Alertas florestais: Global Forest Watch"), "https://www.globalforestwatch.org/"],
  [tr("Station gusts: IPMA", "Rajadas nas estações: IPMA"), "https://www.ipma.pt/"],
];
function endingHtml(): HTMLElement {
  const d = document.createElement("div"); d.className = "ending";
  const figs = document.createElement("div"); figs.className = "end-figs";
  for (const [n, what, extreme] of END_FIGS) {
    const f = document.createElement("div"); if (extreme) f.className = "x";
    const b = document.createElement("b"); b.textContent = n;
    const sp = document.createElement("span"); sp.textContent = what;
    f.append(b, sp); figs.appendChild(f);
  }
  const h = document.createElement("h3"); h.textContent = tr("Sources", "Fontes");
  const ul = document.createElement("ul"); ul.className = "end-sources";
  for (const [name, url] of END_SOURCES) {
    const li = document.createElement("li"); const a = document.createElement("a");
    a.href = url; a.target = "_blank"; a.rel = "noopener"; a.textContent = name;
    li.appendChild(a); ul.appendChild(li);
  }
  const btns = document.createElement("div"); btns.className = "end-btns";
  const ex = document.createElement("button"); ex.textContent = tr("Explore the events and their sources", "Explorar os acontecimentos e as suas fontes");
  ex.addEventListener("click", () => setMode("explore"));
  const again = document.createElement("button"); again.textContent = tr("Watch from the start", "Ver desde o início");
  again.addEventListener("click", () => { $("#left").scrollTo({ top: 0, behavior: "smooth" }); document.getElementById("ch-open")?.scrollIntoView({ behavior: "smooth" }); });
  btns.append(ex, again);
  d.append(figs, h, ul, btns);
  return d;
}

const storyEl = $("#story");
let resumeForest = false;
const addComparison = forestComparison(
  () => { resumeForest = state.playing; stopPlay(); },
  () => { if (resumeForest && !state.playing) startPlay(); },
);
let prevAct = 1;
for (const c of CHAPTERS) {
  if (c.act !== prevAct && !c.actcard) {   // an act without a title card still gets a divider
    const brk = document.createElement("div"); brk.className = "actbreak"; brk.textContent = ACT_NAMES[c.act]; storyEl.appendChild(brk);
  }
  prevAct = c.act;
  const s = document.createElement("section");
  s.className = c.actcard ? "chapter actchap" : "chapter"; s.id = `ch-${c.id}`; s.dataset.id = c.id;
  s.innerHTML = `<div class="kicker ${c.act === 1 ? "" : `act${c.act}`}"></div><h2></h2><p></p>`;
  s.querySelector(".kicker")!.textContent = c.kicker;
  s.querySelector("h2")!.textContent = c.title;
  s.querySelector("p")!.textContent = c.body;
  if(c.cover && local) {
    const button=document.createElement("button");
    button.className="town-launch";
    button.textContent=tr("Find your municipality","Encontre o seu concelho")+" →";
    button.onclick=()=>{setMode("explore");stopPlay();local.focusTown();};
    s.append(button);
  }
  if (c.cover || c.id === "peak") {
    const replay = document.createElement("button");
    replay.className = "replay";
    replay.textContent = (c.cover ? tr("▶ Watch landfall", "▶ Ver a chegada à costa") : tr("↻ Replay", "↻ Repetir")) + " · 04:00–06:00";
    replay.onclick = () => {
      const peak = CHAPTERS.find(ch => ch.id === "peak")!;
      $("#ch-peak").scrollIntoView({block:"center", behavior:"instant"});
      activateChapter(peak, true);
    };
    s.appendChild(replay);
  }
  if (accumulation && (c.cover || c.id === "act2" || c.id === "rain")) {
    const launch = document.createElement("button");
    launch.className = "rain-launch";
    launch.textContent = c.id === "rain" ? tr("↻ Replay rainfall","↻ Repetir a chuva") : tr("▶ Watch rainfall build up","▶ Ver a chuva acumulada");
    launch.onclick = () => {
      const chapter = $("#ch-rain");
      chapter.scrollIntoView({block:"center",behavior:"instant"});
      // Keep the gauge jumps in view below the period totals on laptop screens.
      const pane = $("#left");
      const heading = chapter.querySelector(".kicker")!.getBoundingClientRect();
      pane.scrollTop += Math.max(0,heading.top - pane.getBoundingClientRect().top - 18);
      activateChapter(CHAPTERS.find(ch=>ch.id==="rain")!,true);
    };
    s.append(launch);
    if (c.id === "rain") s.append(accumulation.panel);
  }
  if (c.id === "peak") {
    const stops = document.createElement("div");
    stops.className = "stops";
    for (const p of data.peaks.filter(p => /Monte Real|Leiria|Degracias/.test(p.name))) {
      const button = document.createElement("button");
      button.className = "station-stop";
      button.dataset.hour = String(p.t);
      button.textContent = fmtTime(p.t,false) + " · " + p.name.split(/ Air| aerodrome/)[0] + (p.official ? "" : "*");
      button.onclick = () => { if (!landfall()) activateChapter(c); stopPlay(); setTime(p.t); };
      stops.appendChild(button);
    }
    s.appendChild(stops);
    const source = document.createElement("div");
    source.className = "ipma";
    source.innerHTML = `<a href="https://www.ipma.pt/pt/media/noticias/news.detail.jsp?f=Tempestade_kristin_portugal_continental.html&y=2026" target="_blank" rel="noopener">IPMA · ${dec(175.9,1)} km/h ↗</a> · <a href="https://www.ipma.pt/pt/media/noticias/news.detail.jsp?f=Periodo_excepcional_precipitacao.html&y=2026" target="_blank" rel="noopener">${tr("Later summary","Síntese posterior")} · ${dec(177.8,1)} km/h ↗</a>`;
    s.appendChild(source);
  }
  if (c.cover || ["forest", "act3", "seen", "compare"].includes(c.id)) addComparison(s);
  if (c.ending) s.appendChild(endingHtml());
  storyEl.appendChild(s);
}

let currentChapter: Chapter | null = null;
function activateChapter(c: Chapter, force = false, auto = false) {
  if (!force && currentChapter?.id === c.id) return;
  holdUntil = 0;
  currentChapter = c; state.chapter = c;
  document.querySelectorAll(".chapter").forEach((el) => el.classList.toggle("active", (el as HTMLElement).dataset.id === c.id));
  if (state.act !== c.act) setAct(c.act, true);
  layoutCharts(); applyTerrain(); drawLegend();
  $("#coldopen").hidden = !c.cover;
  const card = $("#actcard");
  if (c.actcard) {
    card.querySelector(".ac-kicker")!.textContent = c.kicker;
    card.querySelector(".ac-title")!.textContent = c.title;
    card.querySelector(".ac-sub")!.textContent = c.body;
    card.className = `act${c.act}`;
    card.hidden = false; card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";   // replay the fade-in
  } else card.hidden = true;
  document.body.classList.toggle("cover", !!(c.cover || c.actcard));
  map.resize();
  // chapter cameras are framed for a ~900 px wide map: on a narrower map zoom out so the same area stays in view
  const zoomFit = Math.min(0, Math.log2(map.getContainer().clientWidth / 900));
  const fitted = c.camera.fit ? map.cameraForBounds(DATA_BOX) : undefined;
  map.flyTo({ center: fitted?.center ?? c.camera.center, zoom: fitted?.zoom ?? c.camera.zoom + zoomFit, pitch: c.camera.pitch ?? 0, bearing: c.camera.bearing ?? 0, duration: 2200, essential: true });
  if(auto) return;
  setTime(c.play?.[0] ?? c.t);
  if (c.play) { if (!state.playing) startPlay(); } else stopPlay();
}

const io = new IntersectionObserver((entries) => {
  if (state.mode !== "story" || film.active()) return;
  const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (vis) activateChapter(CHAPTERS.find((c) => c.id === (vis.target as HTMLElement).dataset.id)!);
}, { root: $("#left"), rootMargin: "-35% 0px -45% 0px", threshold: [0, 0.25, 0.5] });
function observeStory() {
  document.querySelectorAll(".chapter").forEach(el=>io.observe(el));
}
const film = documentary(c=>activateChapter(c,true,true),setTime,()=>{
  io.disconnect();
  if(state.mode!=="story") setMode("story");
  stopPlay(); legendOpen=false;
},c=>{
  $(".modes [data-mode=story]").classList.add("on");
  activateChapter(c,true);
  $("#ch-"+c.id).scrollIntoView({block:"center",behavior:"instant"});
  observeStory();
  $(".modes [data-mode=story]").focus({preventScroll:true});
});
observeStory();

// ------------------------------------------------------------------ start
// dev-only hook for timing the scene update from the browser console
if (import.meta.env.DEV) (window as unknown as { __setTime: (t: number) => void }).__setTime = setTime;
window.addEventListener("resize", drawTicks);
document.body.classList.add("story");
setAct(1, true);
activateChapter(CHAPTERS[0], true);
