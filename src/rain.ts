// Half-hourly satellite rain (NASA GPM IMERG Late run), packed by scripts/build_imerg.py.
import type { Map as MlMap, CanvasSource } from "maplibre-gl";
import { edgeFade } from "./wind";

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
export const TOTAL_SCALE: typeof STOPS = [
  [0,[42,110,147,0]], [50,[46,166,183,140]], [150,[47,171,234,170]], [300,[74,101,242,190]],
  [450,[161,90,232,210]], [600,[244,110,175,220]], [750,[255,212,137,230]]
];
export const totalGradient = "linear-gradient(90deg," + TOTAL_SCALE.map(([n,c]) =>
  `rgba(${c.slice(0,3).join(",")},${c[3]/255}) ${n/7.5}%`).join(",") + ")";
export function rainColor(r: number, stops = STOPS): [number, number, number, number] {
  if (!(r >= stops[0][0])) return [0, 0, 0, 0];
  for (let i = 1; i < stops.length; i++) {
    const [r1, c1] = stops[i];
    if (r <= r1) {
      const [r0, c0] = stops[i - 1]; const f = (r - r0) / (r1 - r0);
      return c0.map((v, k) => Math.round(v + (c1[k] - v) * f)) as [number, number, number, number];
    }
  }
  return stops[stops.length - 1][1];
}

// decoded rate per stored byte, and colour per 0.05 mm/h up to 60 mm/h
const RATE = Float32Array.from({ length: 256 }, (_, v) => (v === 255 ? NaN : (v / 40) ** 2));
const LUT_N = 1201;
const LUT = (() => { const a = new Uint8ClampedArray(LUT_N * 4); for (let k = 0; k < LUT_N; k++) a.set(rainColor(k / 20), k * 4); return a; })();

const TOTAL_LUT = new Uint8ClampedArray(751 * 4);
for (let i=0; i<=750; i++) TOTAL_LUT.set(rainColor(i,TOTAL_SCALE),i*4);

export class Rain {
  private totals = new Float32Array(0);
  private accumulated = 0;
  private showingTotal = false;

  // Integrate only completed half hours. Rebuild on backward seeks and loop resets.
  private integrate(count: number) {
    const { nx, ny, step } = this.meta;
    if (!this.totals.length) this.totals = new Float32Array(nx * ny);
    if (count < this.accumulated) { this.totals.fill(0); this.accumulated = 0; }
    while (this.accumulated < count) {
      const offset = this.accumulated++ * this.totals.length;
      for (let i=0; i<this.totals.length; i++) this.totals[i] += RATE[this.data[offset+i]] * step;
    }
  }

  private data: Uint8Array = new Uint8Array();
  private canvas = document.createElement("canvas");
  private lastFrame = -2;
  private vis: boolean | null = null;
  readonly bounds: [number, number, number, number];   // W, S, E, N of cell edges
  constructor(private map: MlMap, readonly meta: RainMeta, private beforeId?: string) {
    const { lon0, lat0, dlon, dlat, nx, ny } = meta;
    this.bounds = [lon0 - dlon / 2, lat0 + dlat * (ny - 0.5), lon0 + dlon * (nx - 0.5), lat0 - dlat / 2];
  }

  async load(url: string) {
    this.data = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const [w, s, e, n] = this.bounds;
    this.render(-1);
    this.map.addSource("rain", { type: "canvas", canvas: this.canvas, coordinates: [[w, n], [e, n], [e, s], [w, s]], animate: false });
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

  update(t: number, visible: boolean, total = false) {
    const k = !visible ? -1 : total && t >= this.meta.t[0]
      ? Math.min(this.meta.t.length, Math.floor((t-this.meta.t[0])/this.meta.step + 1e-6))
      : this.frameAt(t);
    if ((k >= 0) !== this.vis) { this.vis = k >= 0; this.map.setLayoutProperty("rain", "visibility", this.vis ? "visible" : "none"); }
    if (k < 0 || (k === this.lastFrame && total === this.showingTotal)) return;
    this.showingTotal = total;
    if (total) this.integrate(k);
    this.render(k); this.lastFrame = k;
    const src = this.map.getSource("rain") as CanvasSource | undefined;
    if (src) { src.play(); requestAnimationFrame(() => src.pause()); }
  }

  private render(k: number) {
    const { nx, ny } = this.meta; const [w, s, e, n] = this.bounds;
    const W = nx * 3, H = Math.round(W * ((mercY(n) - mercY(s)) / (((e - w) * Math.PI) / 180)));
    this.canvas.width = W; this.canvas.height = H;
    const ctx = this.canvas.getContext("2d")!; const img = ctx.createImageData(W, H);
    if (k >= 0) {
      const base = k * nx * ny, d = this.data;
      const val = (r: number, c: number) => this.showingTotal ? this.totals[r*nx+c] : RATE[d[base + r * nx + c]];
      const lut = this.showingTotal ? TOTAL_LUT : LUT;
      const scale = this.showingTotal ? 1 : 20;
      const y0 = mercY(n), y1 = mercY(s);
      for (let j = 0; j < H; j++) {
        const lat = invMercY(y0 + ((y1 - y0) * (j + 0.5)) / H);
        const fr = Math.min(ny - 1, Math.max(0, (n - lat) / 0.1 - 0.5)); const r0 = Math.floor(fr), r1 = Math.min(ny - 1, r0 + 1), fy = fr - r0;
        for (let i = 0; i < W; i++) {
          const fc = Math.min(nx - 1, Math.max(0, ((i + 0.5) / W) * nx - 0.5)); const c0 = Math.floor(fc), c1 = Math.min(nx - 1, c0 + 1), fx = fc - c0;
          const a = val(r0, c0), b = val(r0, c1), c = val(r1, c0), dd = val(r1, c1);
          const v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + dd * fx) * fy;
          if (!(v >= 0.2)) continue;   // transparent below a drizzle (ImageData starts transparent)
          const q = Math.min(lut.length / 4 - 1, Math.round(v * scale)) * 4, o = (j * W + i) * 4;
          img.data[o] = lut[q]; img.data[o + 1] = lut[q + 1]; img.data[o + 2] = lut[q + 2]; img.data[o + 3] = lut[q + 3] * edgeFade(i, j, W, H, 0.05);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
}
