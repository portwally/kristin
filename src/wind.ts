// Wind particles drawn on a canvas above the map, advected by the ERA5 10 m wind.
// Positions live in lon/lat; the step is scaled so screen speed stays similar at any zoom,
// and the longitude step carries the 1/cos(lat) term so directions are not skewed.
import type { Map as MLMap } from "maplibre-gl";
import type { Era5 } from "./data";

const R = 6371000;

interface P { lon: number; lat: number; age: number; life: number }

export class WindParticles {
  private ctx: CanvasRenderingContext2D;
  private ps: P[] = [];
  private raf = 0;
  enabled = true;
  private moving = false;
  t = 0;

  constructor(private map: MLMap, private canvas: HTMLCanvasElement, private era5: Era5, private count = 2600) {
    this.ctx = canvas.getContext("2d")!;
    const reset = () => { this.resize(); this.clear(); };
    map.on("resize", reset);
    // while the camera moves, old trails no longer line up with the map: fade them fast instead of wiping
    // every frame, so the wind stays visible during chapter fly-ins
    map.on("movestart", () => { this.moving = true; });
    map.on("moveend", () => { this.moving = false; });
    this.resize();
    this.seed();
    const loop = () => { this.step(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() { cancelAnimationFrame(this.raf); }

  private resize() {
    const r = this.map.getContainer().getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = r.width * dpr; this.canvas.height = r.height * dpr;
    this.canvas.style.width = `${r.width}px`; this.canvas.style.height = `${r.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  clear() { this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); }

  private randomPoint(): P {
    const b = this.map.getBounds();
    const [w, s, e, n] = this.era5.bounds;
    const lon = Math.max(w, b.getWest()) + Math.random() * (Math.min(e, b.getEast()) - Math.max(w, b.getWest()));
    const lat = Math.max(s, b.getSouth()) + Math.random() * (Math.min(n, b.getNorth()) - Math.max(s, b.getSouth()));
    const life = 40 + Math.random() * 80;
    return { lon, lat, age: Math.random() * life, life };
  }

  private seed() { this.ps = Array.from({ length: this.count }, () => this.randomPoint()); }

  private step() {
    const { ctx, map } = this;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    // fade previous trails
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = this.moving ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.9)";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    if (!this.enabled || !this.era5.has(this.t)) return;

    // seconds of "virtual" travel per frame, scaled so 20 m/s ≈ 1.2 px per frame at any zoom
    const zoom = map.getZoom();
    const metresPerPx = 40075016 * Math.cos((map.getCenter().lat * Math.PI) / 180) / (512 * 2 ** zoom);
    const dt = (1.2 / 20) * metresPerPx;

    ctx.lineWidth = 1.1;
    const buckets: [number, number, number, number][][] = [[], [], [], [], []];
    for (const p of this.ps) {
      p.age++;
      const u = this.era5.sample("u", this.t, p.lon, p.lat);
      const v = this.era5.sample("v", this.t, p.lon, p.lat);
      if (p.age > p.life || Number.isNaN(u)) { Object.assign(p, this.randomPoint(), { age: 0 }); continue; }
      const a = map.project([p.lon, p.lat]);
      p.lon += ((u * dt) / (R * Math.cos((p.lat * Math.PI) / 180))) * (180 / Math.PI);
      p.lat += ((v * dt) / R) * (180 / Math.PI);
      const b = map.project([p.lon, p.lat]);
      if (a.x < -20 || a.y < -20 || a.x > w + 20 || a.y > h + 20) { Object.assign(p, this.randomPoint(), { age: 0 }); continue; }
      const speed = Math.hypot(u, v) * 3.6; // km/h
      const k = speed < 30 ? 0 : speed < 50 ? 1 : speed < 70 ? 2 : speed < 90 ? 3 : 4;
      buckets[k].push([a.x, a.y, b.x, b.y]);
    }
    const colors = ["rgba(200,215,230,0.35)", "rgba(220,230,240,0.55)", "rgba(255,240,200,0.75)", "rgba(255,200,120,0.85)", "rgba(255,140,110,0.95)"];
    buckets.forEach((segs, i) => {
      ctx.strokeStyle = colors[i];
      ctx.beginPath();
      for (const [x0, y0, x1, y1] of segs) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
      ctx.stroke();
    });
  }
}

// ------------------------------------------------------------------ gust field image
// Rendered on an offscreen canvas resampled to Web Mercator rows, so the four-corner image
// source lines up with the basemap.
const STOPS: [number, [number, number, number, number]][] = [
  [40, [40, 60, 90, 0]], [70, [70, 120, 170, 90]], [90, [240, 210, 90, 140]],
  [110, [245, 150, 50, 170]], [130, [230, 70, 50, 190]], [160, [190, 30, 120, 210]], [200, [120, 20, 140, 220]],
];

export function gustColor(kmh: number): [number, number, number, number] {
  if (kmh <= STOPS[0][0]) return STOPS[0][1];
  for (let i = 1; i < STOPS.length; i++) {
    const [k1, c1] = STOPS[i];
    if (kmh <= k1) {
      const [k0, c0] = STOPS[i - 1]; const f = (kmh - k0) / (k1 - k0);
      return c0.map((c, j) => c + (c1[j] - c) * f) as [number, number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

function mercY(lat: number) { return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)); }
function invMercY(y: number) { return (360 / Math.PI) * Math.atan(Math.exp(y)) - 90; }

const GUST_LUT = (() => { const a = new Uint8ClampedArray(256 * 4); for (let k = 0; k < 256; k++) a.set(gustColor(k), k * 4); return a; })();

/** soft edge: alpha falls to 0 over the outer `f` of the image, so rasters fade into the dark instead of ending in a box */
export function edgeFade(i: number, j: number, W: number, H: number, f = 0.08): number {
  const e = Math.min(i / W, (W - 1 - i) / W, j / H, (H - 1 - j) / H) / f;
  return e >= 1 ? 1 : e <= 0 ? 0 : e * e * (3 - 2 * e);
}

export function renderGustField(era5: Era5, t: number, canvas: HTMLCanvasElement) {
  const [w, s, e, n] = era5.bounds;
  const m = era5.meta;
  const W = 220, H = Math.round(W * ((mercY(n) - mercY(s)) / (((e - w) * Math.PI) / 180)));
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  // hourly field (t is a whole hour here): decode once, then bilinear with precomputed row/column weights
  const ti = Math.round(Math.min(Math.max(t - m.tStart, 0), m.nt - 1));
  const g = era5.slice("gust", ti);
  const cx0 = new Int32Array(W), cx1 = new Int32Array(W), cwx = new Float32Array(W);
  for (let i = 0; i < W; i++) {
    const fx = Math.min(m.nx - 1, Math.max(0, ((w + ((e - w) * (i + 0.5)) / W) - m.lon0) / m.dlon));
    cx0[i] = Math.floor(fx); cx1[i] = Math.min(cx0[i] + 1, m.nx - 1); cwx[i] = fx - cx0[i];
  }
  const y0 = mercY(n), y1 = mercY(s);
  for (let j = 0; j < H; j++) {
    const lat = invMercY(y0 + ((y1 - y0) * (j + 0.5)) / H);
    const fy = Math.min(m.ny - 1, Math.max(0, (lat - m.lat0) / m.dlat));
    const r0 = Math.floor(fy) * m.nx, r1 = Math.min(Math.floor(fy) + 1, m.ny - 1) * m.nx, wy = fy - Math.floor(fy);
    for (let i = 0; i < W; i++) {
      const a = g[r0 + cx0[i]], b = g[r0 + cx1[i]], c = g[r1 + cx0[i]], d = g[r1 + cx1[i]], wx = cwx[i];
      const v = (a + (b - a) * wx) * (1 - wy) + (c + (d - c) * wx) * wy;
      const k = Math.min(255, Math.max(0, Math.round(v))) * 4, o = (j * W + i) * 4;
      img.data[o] = GUST_LUT[k]; img.data[o + 1] = GUST_LUT[k + 1]; img.data[o + 2] = GUST_LUT[k + 2];
      img.data[o + 3] = GUST_LUT[k + 3] * edgeFade(i, j, W, H);
    }
  }
  ctx.putImageData(img, 0, 0);
  return { coords: [[w, n], [e, n], [e, s], [w, s]] as [number, number][] };
}
