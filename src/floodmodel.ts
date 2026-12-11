// Act 2 "water spreading across the floodplains": the flood extent between Copernicus EMS satellite passes,
// interpolated along the terrain (scripts/build_floodmodel.py). New water advances from water already there,
// receding water dries farthest first; outside the pass window the extent is scaled by the gauge level.
// Each segment is an RGB image: R = order of change 0..250, G = flags (1 wet at start/in extent, 2 wet at end).
import { tr } from "./i18n";
import type { CanvasSource, Map as MLMap } from "maplibre-gl";
import { valueAt, type Gauge } from "./data";

type Segment =
  | { kind: "between"; ta: number; tb: number; image: string; gain_km2: number; loss_km2: number }
  | { kind: "before" | "after"; t: number; image: string; base: number; ref: number | null };
export interface FloodModelArea {
  aoi: string; coords: [number, number][]; width: number; height: number; gauge: string | null;
  breach: { lonlat: [number, number]; t: number } | null;
  passes: { t: number; product: string; sensor: string; km2: number }[];
  segments: Segment[];
  leaveOneOut: { hidden: string; sensor: string; t: number; interpolated: number; holdPrevious: number; nearestPass: number }[];
}
export interface FloodModel { note: string; areas: FloodModelArea[] }

interface Live { area: FloodModelArea; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData; key: string; gauge?: Gauge; label: string }

const cache = new Map<string, Promise<Uint8ClampedArray>>();
function pixels(url: string): Promise<Uint8ClampedArray> {
  if (!cache.has(url)) cache.set(url, (async () => {
    const im = new Image();
    im.src = url;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = im.width; c.height = im.height;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.drawImage(im, 0, 0);
    return x.getImageData(0, 0, im.width, im.height).data;
  })());
  return cache.get(url)!;
}

export class FloodModelLayer {
  private live: Live[] = [];
  constructor(private map: MLMap, private fmt: (t: number) => string) {}

  load(model: FloodModel, gauges: Gauge[], beforeId?: string) {
    for (const area of model.areas) {
      const canvas = document.createElement("canvas");
      canvas.width = area.width; canvas.height = area.height;
      const ctx = canvas.getContext("2d")!;
      const id = `model-${area.aoi}`;
      this.map.addSource(id, { type: "canvas", canvas, coordinates: area.coords as never, animate: false });
      this.map.addLayer({ id, type: "raster", source: id, layout: { visibility: "none" },
        paint: { "raster-opacity": 0.85, "raster-fade-duration": 0, "raster-resampling": "nearest" } }, beforeId);
      this.live.push({ area, canvas, ctx, img: ctx.createImageData(area.width, area.height), key: "",
        gauge: gauges.find((g) => g.name === area.gauge), label: "" });
    }
  }

  has(aoi: string) { return this.live.some((l) => l.area.aoi === aoi); }
  /** Short description of what the layer shows now for an area, for the flood badges. */
  label(aoi: string) { return this.live.find((l) => l.area.aoi === aoi)?.label ?? ""; }
  areas() { return this.live.map((l) => l.area); }

  update(t: number, visible: boolean) {
    for (const l of this.live) {
      const id = `model-${l.area.aoi}`;
      const pick = visible ? this.pick(l, t) : null;
      this.map.setLayoutProperty(id, "visibility", pick ? "visible" : "none");
      l.label = pick?.label ?? "";
      if (!pick) continue;
      const key = `${pick.seg.image}|${Math.round(pick.f * 250)}`;
      if (key === l.key) continue;
      l.key = key;
      void pixels(pick.seg.image).then((grid) => { if (l.key === key) this.paint(l, grid, pick.seg.kind === "between", pick.f); });
    }
  }

  /** Which segment applies at t, and how far into it (f: share of the change done, or gauge-scaled extent). */
  private pick(l: Live, t: number): { seg: Segment; f: number; label: string } | null {
    const P = l.area.passes, S = l.area.segments;
    const first = P[0].t, last = P[P.length - 1].t;
    const gaugeShare = (seg: Extract<Segment, { kind: "before" | "after" }>) => {
      const v = l.gauge ? valueAt(l.gauge.series, t, 3) : null;
      if (v == null || seg.ref == null || seg.ref <= seg.base) return null;
      return Math.max(0, Math.min(1, (v - seg.base) / (seg.ref - seg.base)));
    };
    if (t < first) {
      const seg = S.find((s) => s.kind === "before") as Extract<Segment, { kind: "before" }> | undefined;
      const f = seg ? gaugeShare(seg) : null;
      return seg && f != null && f > 0 ? { seg, f, label: tr(`estimated from the gauge, before the first satellite map (${this.fmt(first)})`, `estimada pela estação hidrométrica, antes do primeiro mapa de satélite (${this.fmt(first)})`) } : null;
    }
    if (t > last) {
      // held, not scaled: river levels fall within hours, flooded fields drain over days
      const hold = [...S].reverse().find((s) => s.kind === "between");
      return hold ? { seg: hold, f: 1, label: tr("last satellite map, held", "último mapa de satélite, mantido") } : null;
    }
    const seg = S.find((s) => s.kind === "between" && t >= s.ta && t <= s.tb) as Extract<Segment, { kind: "between" }> | undefined;
    if (!seg) return null;
    const f = (t - seg.ta) / (seg.tb - seg.ta);
    const near = Math.min(t - seg.ta, seg.tb - t);
    return { seg, f, label: near < 1 ? tr("satellite map", "mapa de satélite") : tr(`interpolated: ${Math.round(t - seg.ta)} h after one map, ${Math.round(seg.tb - t)} h before the next`, `interpolada: ${Math.round(t - seg.ta)} h depois de um mapa, ${Math.round(seg.tb - t)} h antes do seguinte`) };
  }

  private paint(l: Live, grid: Uint8ClampedArray, between: boolean, f: number) {
    const out = l.img.data, fr = f * 250;
    for (let p = 0, n = grid.length; p < n; p += 4) {
      const r = grid[p], g = grid[p + 1];
      let wet: boolean, front = false;
      if (between) {
        const s = (g & 1) !== 0, e = (g & 2) !== 0;
        wet = (s && e) || (!s && e && r <= fr) || (s && !e && r > fr);
        front = s !== e && Math.abs(r - fr) < 14;                   // the cells changing right now
      } else {
        wet = (g & 1) !== 0 && r <= fr;
        front = wet && fr - r < 10;
      }
      if (!wet) { out[p + 3] = 0; continue; }
      if (front) { out[p] = 170; out[p + 1] = 235; out[p + 2] = 255; out[p + 3] = 235; }
      else { out[p] = 60; out[p + 1] = 150; out[p + 2] = 245; out[p + 3] = 190; }
    }
    l.ctx.putImageData(l.img, 0, 0);
    const src = this.map.getSource(`model-${l.area.aoi}`) as CanvasSource | undefined;
    if (src) { src.play(); requestAnimationFrame(() => src.pause()); }
  }
}
