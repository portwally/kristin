import { Map as MLMap, NavigationControl, Popup, ScaleControl, setWorkerUrl, type GeoJSONSource, type ImageSource } from "maplibre-gl";
// MapLibre 6 looks for its worker next to its own module; a bundled build has to say where it went.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "./style.css";
import { at, fmtDay, fmtTime, loadAll, valueAt, type Data, type EventItem, type FloodPass } from "./data";
import { WindParticles, renderGustField, gustColor } from "./wind";
import { Chart } from "./charts";
import { CHAPTERS, type Chapter } from "./story";
import { Rivers, LEVEL_STOPS, type RiverNet } from "./rivers";
import { FloodModelLayer, type FloodModel } from "./floodmodel";
import { Rain, RAIN_LEGEND, rainColor, type RainMeta } from "./rain";
import { ForestLayer, SEVERITY_COLORS, ALERT_COLOR, type ForestMeta } from "./forest";

// ------------------------------------------------------------------ constants
type Act = 1 | 2 | 3;
const ACTS: Record<Act, [number, number]> = { 1: [at(1, 26, 12), at(1, 31, 0)], 2: [at(1, 30, 0), at(2, 16, 12)], 3: [at(1, 27, 0), at(4, 30, 0)] };
const ACT_NAMES: Record<Act, string> = { 1: "Act 1 · The wind", 2: "Act 2 · The water", 3: "Act 3 · The forest" };
const CAT_COLOR: Record<string, string> = {
  warning: "#f5c542", alert: "#f5c542", meteorology: "#9ec5ff", wind: "#ffb86b", power: "#c792ea",
  road: "#d0d0d0", rail: "#d0d0d0", impact: "#ff8f6b", structural: "#ff8f6b", death: "#ff4d4d", health: "#ff8f6b",
  occurrences: "#ff8f6b", flood: "#4c9bff", governance: "#7fd1b9", response: "#7fd1b9", data: "#7fd1b9",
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
setWorkerUrl(workerUrl);
const data = await loadAll();
if (!data.era5) {
  const n = $("#notice");
  n.hidden = false;
  n.textContent = "ERA5 wind fields are not built yet (run npm run data once the Climate Data Store download has finished). Wind, gusts and pressure are hidden.";
} else if (data.era5.meta.source?.includes("Open-Meteo")) {
  const n = $("#notice");
  n.hidden = false;
  n.textContent = "Wind fields: ERA5 via Open-Meteo, a temporary stand-in until the Climate Data Store download arrives.";
}

const map: MLMap = new MLMap({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/dark",
  center: CHAPTERS[0].camera.center,
  zoom: CHAPTERS[0].camera.zoom,
  attributionControl: { compact: true, customAttribution: [
    "Clouds: MTG IR © EUMETSAT", "Wind: ERA5 © ECMWF / Copernicus C3S" + (data.era5?.meta.source?.includes("Open-Meteo") ? " via Open-Meteo" : ""), "Rain: NASA GPM IMERG", "Floods: Copernicus EMS EMSR861/864",
    "Rivers: SNIRH / APA", "Terrain: Mapzen terrain tiles (AWS Open Data)"] },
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
map.addLayer({ id: "sat", type: "raster", source: "sat", paint: { "raster-opacity": 0.55, "raster-fade-duration": 0, "raster-resampling": "linear" } }, firstSymbol);

// gust field (ERA5)
const gustCanvas = document.createElement("canvas");
if (data.era5) {
  const { coords } = renderGustField(data.era5, state.t, gustCanvas);
  map.addSource("gust", { type: "image", url: gustCanvas.toDataURL(), coordinates: coords as never });
  map.addLayer({ id: "gust", type: "raster", source: "gust", paint: { "raster-opacity": 0.75, "raster-fade-duration": 0, "raster-resampling": "linear" } }, firstSymbol);
}

// satellite rain (NASA GPM IMERG), above the gust field, under floods and rivers
const rainMeta = await fetch("data/imerg/meta.json").then((r) => (r.ok ? (r.json() as Promise<RainMeta>) : null)).catch(() => null);
const rain = rainMeta ? new Rain(map, rainMeta, firstSymbol) : null;
if (rain) await rain.load("data/imerg/rain.bin");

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

// station gust peaks
map.addSource("peaks", { type: "geojson", data: fc([]) });
map.addLayer({ id: "peaks", type: "circle", source: "peaks",
  paint: { "circle-radius": ["interpolate", ["linear"], ["get", "kmh"], 120, 5, 210, 11], "circle-color": ["get", "color"],
    "circle-stroke-color": ["case", ["get", "official"], "#ffffff", "#ffffff"], "circle-stroke-width": ["case", ["get", "official"], 1.2, 0],
    "circle-opacity": ["get", "op"] } });
map.addLayer({ id: "peak-labels", type: "symbol", source: "peaks",
  layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, -1.3], "text-anchor": "bottom", "text-allow-overlap": true },
  paint: { "text-color": "#ffe0b8", "text-halo-color": "#0e1116", "text-halo-width": 1.6, "text-opacity": ["get", "op"] } });

// events with a location
map.addSource("events", { type: "geojson", data: fc([]) });
map.addLayer({ id: "events", type: "circle", source: "events",
  paint: { "circle-radius": ["case", ["==", ["get", "where"], "exact"], 6, 5], "circle-color": ["get", "color"], "circle-opacity": ["get", "op"],
    "circle-stroke-color": "#0e1116", "circle-stroke-width": 1.5 } });

// pressure minimum
map.addSource("low", { type: "geojson", data: fc([]) });
map.addLayer({ id: "low", type: "symbol", source: "low",
  layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 15, "text-allow-overlap": true },
  paint: { "text-color": "#ff7b7b", "text-halo-color": "#0e1116", "text-halo-width": 2 } });

const particles = data.era5 ? new WindParticles(map, $("#particles") as HTMLCanvasElement, data.era5) : null;

// popups
for (const id of ["events", "peaks", "gauges"]) {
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
function srcLink(src: string) { return src.startsWith("http") ? `<a href="${esc(src)}" target="_blank" rel="noopener">source</a>` : esc(src); }
function setVis(id: string, on: boolean) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); }

// ------------------------------------------------------------------ charts (A)
const right = $("#right");
const gaugeColors: Record<string, string> = {
  "Ponte Santa Clara (Coimbra)": "#4c9bff", "Ponte Penacova": "#7fd1ff", "Ponte Conraria": "#9b8cff", "Ponte Cabouco": "#c3b8ff",
  Almourol: "#4fd1a5", Aguieira: "#4c9bff", Raiva: "#7fd1ff", Fronhas: "#9b8cff", "Castelo de Bode": "#4fd1a5",
};
const lpmr = data.metar["LPMR"]?.obs ?? [];
const lpmrGap: [number, number] | null = (() => {
  // the Monte Real wind sensor stops reporting after the 05:00 peak
  const after = lpmr.filter((o) => o[0] >= at(1, 28, 5, 30));
  const firstMissing = after.find((o) => o[1] == null);
  const back = firstMissing ? after.find((o) => o[0] > firstMissing[0] && o[1] != null) : null;
  return firstMissing ? [firstMissing[0], back ? back[0] : firstMissing[0] + 24] : null;
})();

const era5Gust = data.era5 ? data.era5.series("gust", ...MONTE_REAL) : [];
const era5Msl = data.era5 ? data.era5.series("msl", ...MONTE_REAL) : [];

const chartGust = new Chart(right, [
  { label: "ERA5 at Monte Real", color: "#ffb86b", points: era5Gust },
  { label: "METAR Monte Real", color: "#ffffff", kind: "dots", points: lpmr.map((o) => [o[0], o[2] != null ? o[2] * KMH_PER_KT : null]) },
  { label: "Station peaks", color: "#ff5c5c", kind: "dots", points: data.peaks.map((p) => [p.t, p.kmh]) },
], { title: "Wind gusts", unit: "km/h", yMin: 0, note: "Model gusts (line) miss the sting jet's core; dots are measured. Monte Real's sensor was destroyed after 05:00.",
  gaps: lpmrGap ? [[lpmrGap[0], lpmrGap[1], "Monte Real sensor out"]] : [] });

const chartMsl = new Chart(right, [
  { label: "ERA5 at Monte Real", color: "#9ec5ff", points: era5Msl },
  { label: "METAR Monte Real", color: "#ffffff", kind: "dots", points: lpmr.map((o) => [o[0], o[4]]) },
], { title: "Sea-level pressure", unit: "hPa" });

const chartPower = new Chart(right, [
  { label: "Without power", color: "#c792ea", kind: "step", points: data.power.map(([t, v]) => [t, v / 1000]) },
  { label: "", color: "#c792ea", kind: "dots", points: data.power.map(([t, v]) => [t, v / 1000]) },
], { title: "Customers without power", unit: "thousand (press snapshots)", yMin: 0 });

const BASIN_COLORS: Record<string, string> = { Mondego: "#7fb3ff", Tejo: "#c79bff", Lis: "#5fd6c8" };
const chartRain = rain ? new Chart(right, rain.meta.basins.map((b) => ({
  label: b.name, color: BASIN_COLORS[b.river] ?? "#aaa",
  points: b.cumMm.map((v, k) => [rain.meta.t[k] + rain.meta.step, v] as [number, number]),
})), { title: "Rain over the river basins", unit: "mm since 20 Jan, basin average", yMin: 0,
  note: "Satellite estimate (IMERG Late run), not corrected with rain gauges; can be off by tens of percent." }) : null;

const levelGauges = data.gauges.filter((g) => g.kind === "level");
const chartLevels = new Chart(right, levelGauges.map((g) => ({ label: g.name, color: gaugeColors[g.name] ?? "#aaa", points: g.series })),
  { title: "River levels (SNIRH)", unit: "m above gauge zero", note: "Penacova's record ends at noon on 31 Jan; Conraria starts on 25 Jan.",
    gaps: [[at(1, 31, 12), at(2, 21), "Penacova silent"]] });

const resGauges = data.gauges.filter((g) => g.kind === "volume");
const chartRes = new Chart(right, resGauges.map((g) => ({
  label: g.name, color: gaugeColors[g.name] ?? "#aaa", kind: "step" as const,
  points: g.series.map(([t, v]) => [t, v - g.series[0][1]] as [number, number]),
})), { title: "Reservoir storage change", unit: "hm³ since 20 Jan (daily)" });

const chartForest = forestMeta ? new Chart(right, [
  { label: "Forest down (timed by gust peak)", color: "#e8843a", kind: "step", maxGap: 5000, points: [...forestMeta.a.cumHa.map((v, k) => [forestMeta.a.t0 + k * forestMeta.a.step, v] as [number, number]),
    [ACTS[3][1], forestMeta.a.cumHa[forestMeta.a.cumHa.length - 1]]] },   // hold the total to the end of Act 3
  { label: "Alerts inside damage map", color: ALERT_COLOR, maxGap: 30, points: forestMeta.b.cumHaInside.map((v, k) => [forestMeta.b.t0 + k * forestMeta.b.stepH, v] as [number, number]) },
  { label: "Alerts elsewhere", color: "#6f8f3a", maxGap: 30, points: forestMeta.b.cumHaOutside.map((v, k) => [forestMeta.b.t0 + k * forestMeta.b.stepH, v] as [number, number]) },
], { title: "Forest damage", unit: "ha, cumulative", yMin: 0,
  note: "Copernicus mapped 14,803 ha (conservative, ~59 % accuracy); local estimates run far higher. Alerts are dated when a satellite first saw the change." }) : null;

const charts = [chartGust, chartMsl, chartPower, ...(chartRain ? [chartRain] : []), chartLevels, chartRes, ...(chartForest ? [chartForest] : [])];

// ------------------------------------------------------------------ timeline
const scrub = $<HTMLInputElement>("#scrub");
const ticks = $("#ticks") as unknown as SVGSVGElement;
function range() { return ACTS[state.act]; }
function tToScrub(t: number) { const [a, b] = range(); return Math.round(((t - a) / (b - a)) * 1000); }
function scrubToT(v: number) { const [a, b] = range(); return a + (v / 1000) * (b - a); }

function drawTicks() {
  const [a, b] = range();
  const W = ticks.clientWidth || 800;
  const x = (t: number) => ((t - a) / (b - a)) * W;
  const parts: string[] = [];
  const gaps: [number, number, string][] = [
    [a, data.sat.frames[0][0], "no satellite loop"], [data.sat.frames.at(-1)![0], b, "no satellite loop"],
  ];
  if (lpmrGap) gaps.push([lpmrGap[0], lpmrGap[1], "Monte Real sensor out"]);
  for (const [g0, g1, label] of gaps) {
    if (g1 <= a || g0 >= b) continue;
    parts.push(`<rect class="gap" x="${x(Math.max(g0, a))}" y="0" width="${x(Math.min(g1, b)) - x(Math.max(g0, a))}" height="30"><title>${label}</title></rect>`);
  }
  for (let d = Math.ceil(a / 24) * 24; d <= b; d += 24) {
    parts.push(`<line class="day" x1="${x(d)}" x2="${x(d)}" y1="0" y2="30"/>`);
    const every = Math.max(1, Math.ceil((b - a) / 24 / 16));
    if ((d / 24) % every === 0) parts.push(`<text class="daylabel" x="${x(d) + 3}" y="28">${fmtDay(d)}</text>`);
  }
  data.events.forEach((e, i) => {
    if (e.t < a || e.t > b) return;
    const c = CAT_COLOR[e.cat] ?? "#aaa";
    parts.push(`<rect class="ev" data-i="${i}" x="${x(e.t) - 1.5}" y="${e.timeKnown ? 4 : 10}" width="3" height="${e.timeKnown ? 14 : 8}" fill="${c}"><title>${esc(fmtTime(e.t))} · ${esc(e.text)}</title></rect>`);
  });
  ticks.innerHTML = parts.join("");
}
ticks.addEventListener("click", (ev) => {
  const i = (ev.target as Element).getAttribute("data-i");
  if (i == null) return;
  const e = data.events[+i];
  setTime(e.t);
  if (e.lon != null && e.lat != null && state.mode === "explore") map.flyTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 8) });
});
scrub.addEventListener("input", () => { stopPlay(); setTime(scrubToT(+scrub.value)); });

let last = 0, raf = 0;
function playLoop(ts: number) {
  if (!state.playing) return;
  const dt = last ? (ts - last) / 1000 : 0; last = ts;
  const [a, b] = state.chapter?.play && state.mode === "story" ? state.chapter.play : range();
  const speed = state.mode === "story" && state.chapter?.speed ? state.chapter.speed : state.speed;
  let t = state.t + dt * speed;
  if (t > b) t = a;
  setTime(t);
  raf = requestAnimationFrame(playLoop);
}
function startPlay() { state.playing = true; last = 0; $("#play").textContent = "❚❚"; raf = requestAnimationFrame(playLoop); }
function stopPlay() { state.playing = false; cancelAnimationFrame(raf); $("#play").textContent = "▶"; }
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
  scrub.value = String(tToScrub(t));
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
    const h = Math.round(t);
    if (h !== lastGustHour && data.era5.has(h)) {
      const { coords } = renderGustField(data.era5, h, gustCanvas);
      (map.getSource("gust") as ImageSource).updateImage({ url: gustCanvas.toDataURL(), coordinates: coords as never });
      lastGustHour = h;
    }
    setVis("gust", L.gust && data.era5.has(t));
    if (particles) { particles.t = t; particles.enabled = L.wind; if (!L.wind) particles.clear(); }
    const low = data.era5.low(t);
    const showLow = state.act === 1 && low != null && low.hPa < 1000;
    (map.getSource("low") as GeoJSONSource).setData(fc(showLow ? [pt(low!.lon, low!.lat, { label: `L ${Math.round(low!.hPa)}` })] : []));
  }

  rain?.update(t, L.rain);

  // floods
  const latest = L.floods ? latestPassPerAoi(t) : [];
  const shown = new Set(latest.map((p) => p.product));
  for (const p of data.floods) {
    setVis(`flood-${p.product}`, shown.has(p.product));
    // the observed water is exact only at the pass time: fade it as it ages so the modelled spread shows through
    // where the interpolated layer exists it takes over within hours; elsewhere the old map stays, faded
    if (shown.has(p.product)) map.setPaintProperty(`flood-${p.product}`, "raster-opacity", floodModel.has(p.aoi)
      ? Math.max(0, 0.85 - Math.max(0, t - p.t - 1) / 8 * 0.85)
      : Math.max(0.3, 0.85 - Math.max(0, t - p.t - 3) / 24 * 0.55));
  }
  floodModel.update(t, L.floods);
  (map.getSource("flood-outline") as GeoJSONSource).setData(fc(latest.map((p) => ({ type: "Feature", properties: {},
    geometry: { type: "LineString", coordinates: p.outline } }))));
  const badges = $("#floodbadges");
  const passBadges = latest.map((p) => {
    const d = document.createElement("div");
    const age = t - p.t;
    if (age > 30) d.className = "stale";
    const ml = floodModel.label(p.aoi);
    d.innerHTML = `<b>${esc(p.aoi)}</b> · ${esc(p.sensor)} ${esc(fmtTime(p.t))} <span class="age">· seen ${age < 1 ? "now" : `${Math.round(age)} h ago`}</span>${ml ? `<br><span class="age">water shown: ${esc(ml)}</span>` : ""}`;
    return d;
  });
  // areas whose modelled water shows before their first satellite map
  const early = L.floods ? floodModel.areas().filter((a) => !latest.some((p) => p.aoi === a.aoi) && floodModel.label(a.aoi)).map((a) => {
    const d = document.createElement("div");
    d.innerHTML = `<b>${esc(a.aoi)}</b> · no satellite map yet<br><span class="age">water shown: ${esc(floodModel.label(a.aoi))}</span>`;
    return d;
  }) : [];
  badges.replaceChildren(...passBadges, ...early);

  // forest damage
  const fc_ = $("#forestcount");
  if (forest && L.forest) {
    const alerts = state.act !== 1;
    forest.update(t, true, alerts);
    const c = forest.counts(t);
    const fmt = (v: number) => Math.round(v).toLocaleString("en-GB");
    fc_.hidden = false;
    fc_.innerHTML = `<div>Forest down: <b>${fmt(c.fallen)}</b> of ${fmt(c.total)} ha</div><div class="muted">Copernicus EMS damage map; time of fall from the ERA5 gust peak (modelled)</div>`
      + (alerts ? `<div style="margin-top:4px">Satellite alerts so far: <b style="color:${ALERT_COLOR}">${fmt(c.detectedIn + c.detectedOut)}</b> ha</div><div class="muted">${fmt(c.detectedIn)} ha inside the damage map, ${fmt(c.detectedOut)} ha elsewhere (alerts also catch felling and salvage)</div>` : "");
  } else { forest?.update(t, false, false); fc_.hidden = true; }

  // gauges
  const gaugeFeats: GeoJSON.Feature[] = [], cols: GeoJSON.Feature[] = [];
  if (L.gauges) for (const g of data.gauges) {
    const v = valueAt(g.series, t, g.kind === "volume" ? 26 : 3);
    const vals = g.series.map((s) => s[1]);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const color = gaugeColors[g.name] ?? "#4c9bff";
    const label = v == null ? `${g.name}: no data` : g.kind === "volume" ? `${g.name} ${Math.round(v)} hm³` : `${g.name} ${v.toFixed(2)} m`;
    gaugeFeats.push(pt(g.lon, g.lat, { color: v == null ? "#555" : color, label,
      html: `<b>${esc(g.name)}</b> (${esc(g.river)})<br>${v == null ? "No reading at this time" : esc(label)}<br><span style="color:#9aa5b4">SNIRH site ${g.id} · range ${lo.toFixed(1)}–${hi.toFixed(1)} ${esc(g.unit)}</span>` }));
    if (v != null && g.kind === "level") {
      const f = (v - lo) / (hi - lo || 1);
      const d = 0.0035;
      cols.push({ type: "Feature", properties: { color, h: 150 + f * 2500 },
        geometry: { type: "Polygon", coordinates: [[[g.lon - d, g.lat - d * 0.77], [g.lon + d, g.lat - d * 0.77], [g.lon + d, g.lat + d * 0.77], [g.lon - d, g.lat + d * 0.77], [g.lon - d, g.lat - d * 0.77]]] } });
    }
  }
  (map.getSource("gauges") as GeoJSONSource).setData(fc(gaugeFeats));
  (map.getSource("gauge-cols") as GeoJSONSource).setData(fc(cols));
  setVis("gauges", L.gauges); setVis("gauge-labels", L.gauges);
  setVis("gauge-cols", L.gauges && L.terrain);
  rivers.visible = L.gauges;
  rivers.update(t);
  for (const id of rivers.layerIds()) setVis(id, L.gauges);

  // station gust peaks (appear at their time and stay)
  (map.getSource("peaks") as GeoJSONSource).setData(fc(state.act === 1 ? data.peaks.filter((p) => p.t <= t + 1e-6).map((p) => {
    const c = gustColor(p.kmh);
    return pt(p.lon, p.lat, { kmh: p.kmh, official: p.official, op: t - p.t < 1 ? 1 : 0.8,
      color: `rgb(${c[0]},${c[1]},${c[2]})`, label: `${Math.round(p.kmh)}${p.official ? "" : "*"}`,
      html: `<b>${esc(p.name)}</b><br>Gust ${p.kmh} km/h at ${esc(fmtTime(p.t, false))}${p.official ? "" : "<br><i>* not an IPMA station, not validated</i>"}${p.name.includes("Monte Real") ? "<br><i>Air Force station, not in IPMA's network; value cited by IPMA</i>" : ""}` });
  }) : []));

  // events near the current time
  const win = state.act === 1 ? 6 : state.act === 2 ? 48 : 24 * 7;
  (map.getSource("events") as GeoJSONSource).setData(fc(data.events.filter((e) => e.lon != null && e.t <= t && t - e.t < win && e.cat !== "wind").map((e) =>
    pt(e.lon!, e.lat!, { color: CAT_COLOR[e.cat] ?? "#aaa", where: e.where, op: 1 - (t - e.t) / win,
      html: `<b>${esc(fmtTime(e.t))}</b> · ${esc(e.place)}<br>${esc(e.text)}<br><span style="color:#9aa5b4">confidence ${e.conf}${e.where === "town" ? " · placed at town centre" : ""}</span>` }))));

  updateFeed();
  updateCharts();
}

function updateCharts() {
  const t = state.t;
  const f1 = (v: number | null, u = "", d = 0) => (v == null || Number.isNaN(v) ? "–" : `${v.toFixed(d)}${u}`);
  const lastObs = (i: number) => { let v: number | null = null; for (const o of lpmr) { if (o[0] > t) break; if (t - o[0] < 1.1) v = o[i]; } return v; };
  const lg = lastObs(2);
  chartGust.setTime(t, [
    { label: "ERA5", value: f1(valueAt(era5Gust, t)), color: "#ffb86b" },
    { label: "Monte Real", value: lg == null ? "–" : f1(lg * KMH_PER_KT), color: "#fff" },
  ]);
  chartMsl.setTime(t, [
    { label: "ERA5", value: f1(valueAt(era5Msl, t), "", 1), color: "#9ec5ff" },
    { label: "Monte Real", value: f1(lastObs(4), "", 0), color: "#fff" },
  ]);
  const pw = [...data.power].reverse().find(([pt0]) => pt0 <= t);
  chartPower.setTime(t, [{ label: pw ? `as of ${fmtTime(pw[0])}` : "no figure yet", value: pw ? `${Math.round(pw[1] / 1000)}k` : "–", color: "#c792ea" }]);
  if (chartRain && rain) chartRain.setTime(t, rain.meta.basins.map((b) => {
    const tot = rain.basinTotal(b, t), r = rain.basinRate(b, t);
    return { label: b.river, value: tot == null ? "–" : `${Math.round(tot)} mm${r != null && r >= 0.1 ? ` · ${r.toFixed(1)}/h` : ""}`, color: BASIN_COLORS[b.river] ?? "#aaa" };
  }));
  chartLevels.setTime(t, levelGauges.map((g) => ({ label: g.name.replace(" (Coimbra)", ""), value: f1(valueAt(g.series, t), " m", 2), color: gaugeColors[g.name] ?? "#aaa" })));
  if (chartForest && forest) { const c = forest.counts(t); chartForest.setTime(t, [
    { label: "Down", value: `${Math.round(c.fallen).toLocaleString("en-GB")} ha`, color: "#e8843a" },
    { label: "Alerts", value: `${Math.round(c.detectedIn + c.detectedOut).toLocaleString("en-GB")} ha`, color: ALERT_COLOR }]); }
  chartRes.setTime(t, resGauges.map((g) => { const v = valueAt(g.series, t, 26); return { label: g.name, value: v == null ? "–" : `${v - g.series[0][1] > 0 ? "+" : ""}${Math.round(v - g.series[0][1])}`, color: gaugeColors[g.name] ?? "#aaa" }; }));
}

// ------------------------------------------------------------------ event feed (explore)
const feed = $("#feed");
let feedKey = "";
function updateFeed() {
  if (state.mode !== "explore") return;
  const t = state.t;
  const near = data.events.filter((e) => Math.abs(e.t - t) < (state.act === 1 ? 8 : state.act === 2 ? 48 : 24 * 7));
  const key = near.map((e) => e.t).join(",") + "|" + Math.floor(t * 4);
  if (key === feedKey) return; feedKey = key;
  feed.replaceChildren(...near.map((e: EventItem) => {
    const li = document.createElement("li");
    li.style.setProperty("--c", CAT_COLOR[e.cat] ?? "#aaa");
    if (e.t > t) li.className = "future";
    li.innerHTML = `<div class="meta"><span>${esc(e.timeKnown ? fmtTime(e.t) : fmtDay(e.t) + " (time unknown)")}</span><span>${esc(e.place)}</span><span class="conf" title="Source confidence">${e.conf}</span></div>${esc(e.text)} <span class="meta">${srcLink(e.src)}</span>`;
    li.addEventListener("click", (ev) => {
      if ((ev.target as Element).tagName === "A") return;
      setTime(e.t);
      if (e.lon != null && e.lat != null) map.flyTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 8.5) });
    });
    return li;
  }));
  const past = [...feed.querySelectorAll("li:not(.future)")];
  past.at(-1)?.scrollIntoView({ block: "nearest" });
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

function drawLegend() {
  const L = effectiveLayers();
  const parts: string[] = [];
  if ((L.gust || L.wind) && data.era5) {
    const stops = [40, 70, 90, 110, 130, 160, 200].map((k, i, a) => { const c = gustColor(k); return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(c[3], 60) / 255}) ${(i / (a.length - 1)) * 100}%`; });
    parts.push(`<div>Gusts, ERA5 (km/h) · max in previous hour</div><div class="ramp" style="background:linear-gradient(90deg,${stops.join(",")})"></div><div class="row"><span>40</span><span>90</span><span>130</span><span>200</span></div>`);
    parts.push(`<div>Dots: measured station peaks · * not validated</div>`);
  }
  if (L.rain && rain) {
    const stops = [0.3, ...RAIN_LEGEND, 30].map((k, i, a) => { const c = rainColor(k); return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(c[3], 90) / 255}) ${(i / (a.length - 1)) * 100}%`; });
    parts.push(`<div>Rain, satellite estimate (NASA IMERG, mm/h, half-hourly)</div><div class="ramp" style="background:linear-gradient(90deg,${stops.join(",")})"></div><div class="row"><span>0.5</span><span>4</span><span>15</span><span>30</span></div>`);
  }
  if (L.floods) {
    parts.push(`<div><span style="color:#4c9bff">■</span> Flooded area seen by radar satellite (Copernicus EMS), fading as it ages; dashed line = mapped area</div>`);
    if (modelData) parts.push(`<div><span style="color:#3c96f5">■</span> Water between satellite maps, interpolated along the terrain; <span style="color:#aaebff">■</span> edge advancing or receding. Before the first map: scaled by the gauge; after the last: held. An estimate, not a flood simulation.</div>`);
  }
  if (L.gauges) {
    parts.push(`<div>River level within its own range this period (SNIRH gauges); streaks move faster when higher</div><div class="ramp" style="background:linear-gradient(90deg,${LEVEL_STOPS.map(([f, c]) => `${c} ${f * 100}%`).join(",")})"></div><div class="row"><span>lowest</span><span>peak</span></div>`);
    parts.push(`<div><span style="color:#6b7480">┅</span> gauge silent · <span style="color:#2c5d8a">━</span> no gauge · reservoirs coloured by how full</div>`);
    if (L.terrain) parts.push(`<div>Columns: gauge level within its own range</div>`);
  }
  if (L.forest && forest) {
    parts.push(`<div>Wind-damaged forest (Copernicus EMS): <span style="color:${SEVERITY_COLORS[1]}">■</span> low <span style="color:${SEVERITY_COLORS[2]}">■</span> moderate <span style="color:${SEVERITY_COLORS[3]}">■</span> high; appears at the local gust peak (modelled)</div>`);
    if (state.act !== 1) parts.push(`<div><span style="color:${ALERT_COLOR}">■</span> Satellite disturbance alert, on the day first seen (Global Forest Watch)</div>`);
  }
  if (L.sat) parts.push(`<div>Clouds: MTG infrared 10.5 µm © EUMETSAT</div>`);
  $("#legend").innerHTML = parts.join("");
  $("#legend").hidden = parts.length === 0;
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
  if (act === 3 && chartForest) right.scrollTo({ top: chartForest.box.offsetTop - right.offsetTop, behavior: "smooth" });
  else right.scrollTo({ top: 0, behavior: "smooth" });
  if (!keepTime) setTime(Math.min(Math.max(state.t, a), b));
}
document.querySelectorAll<HTMLButtonElement>(".acts button").forEach((b) => b.addEventListener("click", () => {
  const act = +b.dataset.act! as Act;
  if (state.mode === "story") {
    const first = CHAPTERS.find((c) => c.act === act)!;
    document.getElementById(`ch-${first.id}`)!.scrollIntoView({ behavior: "smooth" });
  } else {
    setAct(act);
  }
}));

function setMode(mode: "story" | "explore") {
  state.mode = mode;
  document.querySelectorAll<HTMLButtonElement>(".modes button").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  $("#story").hidden = mode !== "story";
  $("#explore").hidden = mode !== "explore";
  if (mode === "explore") { state.chapter = null; feedKey = ""; }
  applyTerrain(); drawLegend(); setTime(state.t);
  if (mode === "story") activateChapter(currentChapter ?? CHAPTERS[0], true);
}
document.querySelectorAll<HTMLButtonElement>(".modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode as "story" | "explore")));

// ------------------------------------------------------------------ story (B)
const storyEl = $("#story");
let prevAct = 1;
for (const c of CHAPTERS) {
  if (c.act !== prevAct) {
    const brk = document.createElement("div"); brk.className = "actbreak"; brk.textContent = ACT_NAMES[c.act]; storyEl.appendChild(brk);
    prevAct = c.act;
  }
  const s = document.createElement("section");
  s.className = "chapter"; s.id = `ch-${c.id}`; s.dataset.id = c.id;
  s.innerHTML = `<div class="kicker ${c.act === 1 ? "" : `act${c.act}`}"></div><h2></h2><p></p>`;
  s.querySelector(".kicker")!.textContent = c.kicker;
  s.querySelector("h2")!.textContent = c.title;
  s.querySelector("p")!.textContent = c.body;
  storyEl.appendChild(s);
}

let currentChapter: Chapter | null = null;
function activateChapter(c: Chapter, force = false) {
  if (!force && currentChapter?.id === c.id) return;
  currentChapter = c; state.chapter = c;
  document.querySelectorAll(".chapter").forEach((el) => el.classList.toggle("active", (el as HTMLElement).dataset.id === c.id));
  if (state.act !== c.act) setAct(c.act, true);
  applyTerrain(); drawLegend();
  map.flyTo({ center: c.camera.center, zoom: c.camera.zoom, pitch: c.camera.pitch ?? 0, bearing: c.camera.bearing ?? 0, duration: 2200, essential: true });
  setTime(c.t);
  if (c.play) { setTime(c.play[0]); if (!state.playing) startPlay(); } else stopPlay();
}

const io = new IntersectionObserver((entries) => {
  if (state.mode !== "story") return;
  const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (vis) activateChapter(CHAPTERS.find((c) => c.id === (vis.target as HTMLElement).dataset.id)!);
}, { root: $("#left"), rootMargin: "-35% 0px -45% 0px", threshold: [0, 0.25, 0.5] });
document.querySelectorAll(".chapter").forEach((el) => io.observe(el));

// ------------------------------------------------------------------ start
window.addEventListener("resize", drawTicks);
setAct(1, true);
activateChapter(CHAPTERS[0], true);
