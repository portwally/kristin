// Forest damage (scripts/build_forest.py): one RGB grid.
// A  Copernicus EMS EMSN233 wind-damaged forest, graded; each cell appears at the time of the strongest ERA5 gust
//    over it (R = 10-minute step from 27 Jan 18:00, G = severity 1-3). Modelled timing.
// B  Global Forest Watch disturbance alerts: each cell appears on the day a satellite first saw it (B = day from 28 Jan).
import type { CanvasSource, Map as MLMap } from "maplibre-gl";

export interface ForestMeta {
  coords: [number, number][]; width: number; height: number;
  a: { t0: number; step: number; cumHa: number[]; totalHa: Record<string, number>; source: string };
  b: { t0: number; stepH: number; cumHaInside: number[]; cumHaOutside: number[]; source: string };
}

export const SEVERITY_COLORS = ["", "#e8c36a", "#e8843a", "#c4372b"];
const SEV_RGBA = [[0, 0, 0, 0], [232, 195, 106, 170], [232, 132, 58, 205], [196, 55, 43, 235]];
export const ALERT_COLOR = "#b7ff4a";

export class ForestLayer {
  private grid: Uint8ClampedArray | null = null;
  private cells = new Int32Array();
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private key = "";
  private vis: boolean | null = null;

  constructor(private map: MLMap, public meta: ForestMeta, beforeId?: string) {
    this.canvas.width = meta.width; this.canvas.height = meta.height;
    this.ctx = this.canvas.getContext("2d")!;
    this.img = this.ctx.createImageData(meta.width, meta.height);
    map.addSource("forest", { type: "canvas", canvas: this.canvas, coordinates: meta.coords as never, animate: false });
    map.addLayer({ id: "forest", type: "raster", source: "forest", layout: { visibility: "none" },
      paint: { "raster-opacity": 0.9, "raster-fade-duration": 0, "raster-resampling": "nearest" } }, beforeId);
  }

  async load(url: string) {
    const im = new Image(); im.src = url; await im.decode();
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
    const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(im, 0, 0);
    this.grid = x.getImageData(0, 0, im.width, im.height).data;
    // most of the grid is empty: keep the byte offsets of cells that ever show, and only loop over those
    const idx: number[] = [];
    for (let p = 0, g = this.grid, n = g.length; p < n; p += 4) if (g[p] !== 255 || g[p + 2] !== 255) idx.push(p);
    this.cells = Int32Array.from(idx);
  }

  /** A: step index reached at t (fractional); B: day index reached at t. */
  private idx(t: number) {
    return { a: (t - this.meta.a.t0) / this.meta.a.step, b: (t - this.meta.b.t0) / this.meta.b.stepH };
  }

  /** Hectares at t: fallen so far (A, modelled timing) and detected so far (B, inside/outside the Copernicus map). */
  counts(t: number) {
    const { a, b } = this.idx(t);
    const pick = (arr: number[], i: number) => (i < 0 ? 0 : arr[Math.min(arr.length - 1, Math.floor(i))]);
    return { fallen: pick(this.meta.a.cumHa, a), total: this.meta.a.cumHa.at(-1)!,
      detectedIn: pick(this.meta.b.cumHaInside, b), detectedOut: pick(this.meta.b.cumHaOutside, b) };
  }

  update(t: number, visible: boolean, showAlerts: boolean) {
    if (visible !== this.vis) { this.vis = visible; this.map.setLayoutProperty("forest", "visibility", visible ? "visible" : "none"); }
    if (!visible || !this.grid) return;
    // clamp to the last step of each series: past it nothing changes, so the key must stop changing too
    const { a: ra, b: rb } = this.idx(t);
    const a = Math.min(ra, this.meta.a.cumHa.length + 2), b = Math.min(rb, this.meta.b.cumHaInside.length + 1);
    const key = `${Math.floor(a)}|${showAlerts ? Math.floor(b) : -1}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.grid, out = this.img.data;
    const aNow = Math.floor(a), bNow = showAlerts ? Math.floor(b) : -1;
    const cells = this.cells;
    for (let i = 0, n = cells.length; i < n; i++) {
      const p = cells[i];
      const st = g[p], sev = g[p + 1], day = g[p + 2];
      if (day !== 255 && day <= bNow) { out[p] = 183; out[p + 1] = 255; out[p + 2] = 74; out[p + 3] = 235; continue; }
      if (st !== 255 && st <= aNow) {
        if (aNow - st < 2) { out[p] = 255; out[p + 1] = 243; out[p + 2] = 192; out[p + 3] = 255; continue; }   // falling now
        const c = SEV_RGBA[sev]; out[p] = c[0]; out[p + 1] = c[1]; out[p + 2] = c[2]; out[p + 3] = c[3]; continue;
      }
      out[p + 3] = 0;
    }
    this.ctx.putImageData(this.img, 0, 0);
    const src = this.map.getSource("forest") as CanvasSource | undefined;
    if (src) { src.play(); requestAnimationFrame(() => src.pause()); }
  }
}
