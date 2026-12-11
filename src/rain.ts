// Half-hourly satellite rain (NASA GPM IMERG Late run), packed by scripts/build_imerg.py.
import type { Map as MlMap, ImageSource } from "maplibre-gl";

export interface RainBasin { name: string; river: string; areaKm2: number; cells: number; cumMm: number[]; maxRate: number }
export interface RainMeta {
  source: string; t: number[]; step: number; nx: number; ny: number; lon0: number; lat0: number; dlon: number; dlat: number;
  basins: RainBasin[];
}

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const invMercY = (y: number) => (360 / Math.PI) * Math.atan(Math.exp(y)) - 90;

// rain rate (mm/h) → colour; transparent below a drizzle
const STOPS: [number, [number, number, number, number]][] = [
  [0.2, [90, 160, 255, 0]], [0.5, [90, 160, 255, 110]], [1.5, [50, 110, 255, 170]], [4, [120, 70, 240, 205]],
  [8, [200, 60, 220, 225]], [15, [255, 120, 220, 240]], [30, [255, 235, 250, 250]],
];
export const RAIN_LEGEND = [0.5, 1.5, 4, 8, 15] as const;
export function rainColor(r: number): [number, number, number, number] {
  if (!(r >= STOPS[0][0])) return [0, 0, 0, 0];
  for (let i = 1; i < STOPS.length; i++) {
    const [r1, c1] = STOPS[i];
    if (r <= r1) {
      const [r0, c0] = STOPS[i - 1]; const f = (r - r0) / (r1 - r0);
      return c0.map((v, k) => Math.round(v + (c1[k] - v) * f)) as [number, number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

export class Rain {
  private data: Uint8Array = new Uint8Array();
  private canvas = document.createElement("canvas");
  private lastFrame = -2;
  readonly bounds: [number, number, number, number];   // W, S, E, N of cell edges
  constructor(private map: MlMap, readonly meta: RainMeta, private beforeId?: string) {
    const { lon0, lat0, dlon, dlat, nx, ny } = meta;
    this.bounds = [lon0 - dlon / 2, lat0 + dlat * (ny - 0.5), lon0 + dlon * (nx - 0.5), lat0 - dlat / 2];
  }

  async load(url: string) {
    this.data = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const [w, s, e, n] = this.bounds;
    this.render(-1);
    this.map.addSource("rain", { type: "image", url: this.canvas.toDataURL(), coordinates: [[w, n], [e, n], [e, s], [w, s]] });
    this.map.addLayer({ id: "rain", type: "raster", source: "rain", layout: { visibility: "none" },
      paint: { "raster-opacity": 0.85, "raster-fade-duration": 0, "raster-resampling": "linear" } }, this.beforeId);
  }

  frameAt(t: number): number {
    const ts = this.meta.t; const k = Math.floor((t - ts[0]) / this.meta.step + 1e-6);
    return k >= 0 && k < ts.length && t < ts[k] + this.meta.step ? k : -1;
  }

  /** basin-mean rain (mm/h) during the half hour containing t, from the cumulative series */
  basinRate(b: RainBasin, t: number): number | null {
    const k = this.frameAt(t); if (k < 0) return null;
    return (b.cumMm[k] - (k ? b.cumMm[k - 1] : 0)) / this.meta.step;
  }

  /** basin-mean rain since the start of the record (mm) at time t */
  basinTotal(b: RainBasin, t: number): number | null {
    const ts = this.meta.t; if (t < ts[0]) return null;
    const k = Math.min(ts.length - 1, Math.floor((t - ts[0]) / this.meta.step));
    const prev = k ? b.cumMm[k - 1] : 0; const f = Math.min(1, (t - ts[k]) / this.meta.step);
    return prev + (b.cumMm[k] - prev) * f;
  }

  update(t: number, visible: boolean) {
    const k = visible ? this.frameAt(t) : -1;
    this.map.setLayoutProperty("rain", "visibility", k >= 0 ? "visible" : "none");
    if (k < 0 || k === this.lastFrame) return;
    this.render(k); this.lastFrame = k;
    const [w, s, e, n] = this.bounds;
    (this.map.getSource("rain") as ImageSource).updateImage({ url: this.canvas.toDataURL(), coordinates: [[w, n], [e, n], [e, s], [w, s]] });
  }

  private render(k: number) {
    const { nx, ny } = this.meta; const [w, s, e, n] = this.bounds;
    const W = nx * 4, H = Math.round(W * ((mercY(n) - mercY(s)) / (((e - w) * Math.PI) / 180)));
    this.canvas.width = W; this.canvas.height = H;
    const ctx = this.canvas.getContext("2d")!; const img = ctx.createImageData(W, H);
    if (k >= 0) {
      const base = k * nx * ny, d = this.data;
      const val = (r: number, c: number) => { const v = d[base + r * nx + c]; return v === 255 ? NaN : (v / 40) ** 2; };
      const y0 = mercY(n), y1 = mercY(s);
      for (let j = 0; j < H; j++) {
        const lat = invMercY(y0 + ((y1 - y0) * (j + 0.5)) / H);
        const fr = Math.min(ny - 1, Math.max(0, (n - lat) / 0.1 - 0.5)); const r0 = Math.floor(fr), r1 = Math.min(ny - 1, r0 + 1), fy = fr - r0;
        for (let i = 0; i < W; i++) {
          const fc = Math.min(nx - 1, Math.max(0, ((i + 0.5) / W) * nx - 0.5)); const c0 = Math.floor(fc), c1 = Math.min(nx - 1, c0 + 1), fx = fc - c0;
          const a = val(r0, c0), b = val(r0, c1), c = val(r1, c0), dd = val(r1, c1);
          const v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + dd * fx) * fy;
          const col = rainColor(v); const o = (j * W + i) * 4;
          img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = col[3];
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
}
