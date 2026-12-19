// Loading and sampling of the prepared data in public/data.
import { PT } from "./i18n";
// Time everywhere is "hours since 2026-01-26 00:00 UTC" (UTC = WET in winter).

export const T0 = Date.UTC(2026, 0, 26, 0);

export interface EventItem {
  t: number; timeKnown: boolean; place: string; text: string; textPt?: string; cat: string;
  conf: "H" | "M" | "L"; src: string; lon: number | null; lat: number | null; where: string | null;
}
export interface GustPeak { t: number; kmh: number; name: string; lon: number; lat: number; official: boolean }
export interface Gauge {
  id: number; name: string; river: string; kind: "level" | "volume"; unit: string;
  lon: number; lat: number; series: [number, number][];
}
export interface FloodPass {
  aoi: string; t: number; sensor: string; acq: string; product: string; image: string;
  coords: [number, number][]; outline: [number, number][]; polygons: number;
}
export interface Metar { lon: number; lat: number; obs: [number, number | null, number | null, number | null, number | null][] }
export interface SatInfo { bounds: [number, number, number, number]; credit: string; frames: [number, string][] }

export interface Era5Meta {
  source?: string; tStart: number; nt: number; ny: number; nx: number; lat0: number; lon0: number; dlat: number; dlon: number;
  vars: Record<string, { offset: number; scale: number; max: number; min: number }>;
}

export class Era5 {
  constructor(public meta: Era5Meta, private grids: Record<string, Uint8Array>) {}

  get bounds(): [number, number, number, number] {
    const m = this.meta;
    const lon1 = m.lon0 + m.dlon * (m.nx - 1);
    const lat1 = m.lat0 + m.dlat * (m.ny - 1);
    return [Math.min(m.lon0, lon1), Math.min(m.lat0, lat1), Math.max(m.lon0, lon1), Math.max(m.lat0, lat1)];
  }

  has(t: number) { return t >= this.meta.tStart && t <= this.meta.tStart + this.meta.nt - 1; }

  /** Raw decoded value at grid cell for an integer time index. */
  cell(name: string, ti: number, iy: number, ix: number): number {
    const m = this.meta; const v = m.vars[name];
    return v.offset + v.scale * this.grids[name][(ti * m.ny + iy) * m.nx + ix];
  }

  /** Bilinear in space, linear in time. Returns NaN outside the grid. */
  sample(name: string, t: number, lon: number, lat: number): number {
    const m = this.meta;
    const fx = (lon - m.lon0) / m.dlon, fy = (lat - m.lat0) / m.dlat;
    if (fx < 0 || fy < 0 || fx > m.nx - 1 || fy > m.ny - 1) return NaN;
    const ft = Math.min(Math.max(t - m.tStart, 0), m.nt - 1);
    const t0 = Math.floor(ft), t1 = Math.min(t0 + 1, m.nt - 1), wt = ft - t0;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const x1 = Math.min(x0 + 1, m.nx - 1), y1 = Math.min(y0 + 1, m.ny - 1);
    const wx = fx - x0, wy = fy - y0;
    const at = (ti: number) =>
      (this.cell(name, ti, y0, x0) * (1 - wx) + this.cell(name, ti, y0, x1) * wx) * (1 - wy) +
      (this.cell(name, ti, y1, x0) * (1 - wx) + this.cell(name, ti, y1, x1) * wx) * wy;
    return at(t0) * (1 - wt) + at(t1) * wt;
  }

  /** Time series at a point, one value per hour. */
  series(name: string, lon: number, lat: number): [number, number][] {
    const out: [number, number][] = [];
    for (let i = 0; i < this.meta.nt; i++) {
      const t = this.meta.tStart + i;
      out.push([t, this.sample(name, t, lon, lat)]);
    }
    return out;
  }

  private slices = new Map<string, Float32Array>();
  /** Decoded field for one integer time index, row-major [iy][ix]; cached. */
  slice(name: string, ti: number): Float32Array {
    const key = `${name}|${ti}`; let a = this.slices.get(key);
    if (a) return a;
    const m = this.meta, v = m.vars[name], g = this.grids[name], n = m.nx * m.ny, o = ti * n;
    a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = v.offset + v.scale * g[o + i];
    if (this.slices.size > 64) this.slices.delete(this.slices.keys().next().value!);
    this.slices.set(key, a);
    return a;
  }

  private lowCache = new Map<number, { lon: number; lat: number; hPa: number } | null>();
  /** Grid position and value of the lowest sea-level pressure at hour t (nearest hour). */
  low(t: number): { lon: number; lat: number; hPa: number } | null {
    const m = this.meta;
    const ti = Math.round(Math.min(Math.max(t - m.tStart, 0), m.nt - 1));
    if (this.lowCache.has(ti)) return this.lowCache.get(ti)!;
    const r = this.lowAt(ti); this.lowCache.set(ti, r); return r;
  }
  private lowAt(ti: number): { lon: number; lat: number; hPa: number } | null {
    const m = this.meta;
    let best = Infinity, bx = 0, by = 0;
    for (let iy = 0; iy < m.ny; iy++) for (let ix = 0; ix < m.nx; ix++) {
      const v = this.cell("msl", ti, iy, ix);
      if (v < best) { best = v; bx = ix; by = iy; }
    }
    // a minimum on the edge of the grid is just where the domain ends, not the centre of a low
    if (bx === 0 || by === 0 || bx === m.nx - 1 || by === m.ny - 1) return null;
    return { lon: m.lon0 + bx * m.dlon, lat: m.lat0 + by * m.dlat, hPa: best };
  }
}

async function json<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

async function loadEra5(): Promise<Era5 | null> {
  try {
    const meta = await json<Era5Meta>("data/era5/meta.json");
    const grids: Record<string, Uint8Array> = {};
    await Promise.all(Object.keys(meta.vars).map(async (k) => {
      const r = await fetch(`data/era5/${k}.bin`);
      grids[k] = new Uint8Array(await r.arrayBuffer());
    }));
    return new Era5(meta, grids);
  } catch {
    return null;
  }
}

export interface Data {
  events: EventItem[]; peaks: GustPeak[]; gauges: Gauge[]; floods: FloodPass[];
  metar: Record<string, Metar>; power: [number, number, string][]; sat: SatInfo; era5: Era5 | null;
}

export async function loadAll(): Promise<Data> {
  const [ev, peaks, gauges, floods, metar, power, sat, era5] = await Promise.all([
    json<{ events: EventItem[] }>("data/events.json"),
    json<GustPeak[]>("data/gust_peaks.json"),
    json<Gauge[]>("data/rivers.json"),
    json<FloodPass[]>("data/flood_passes.json"),
    json<Record<string, Metar>>("data/metar.json"),
    json<[number, number, string][]>("data/power.json"),
    json<SatInfo>("data/sat.json"),
    loadEra5(),
  ]);
  return { // Retain the unverified warning in the source archive only.
    events: ev.events.filter(e => !e.src.includes("hearing summary (snippet)")), peaks, gauges, floods, metar, power, sat, era5 };
}

// ------------------------------------------------------------------ time helpers
const DOW = PT ? ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = PT ? ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
  : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function toDate(t: number) { return new Date(T0 + Math.round(t * 60) * 60_000); }

export function fmtTime(t: number, withDay = true): string {
  const d = toDate(t);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const day = `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
  return withDay ? `${day} · ${hh}:${mm}` : `${hh}:${mm}`;
}

export function fmtDay(t: number): string {
  const d = toDate(t);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

/** Hours since T0 for a given UTC date. */
export function at(month: number, day: number, hour = 0, minute = 0) {
  return (Date.UTC(2026, month - 1, day, hour, minute) - T0) / 3600_000;
}

/** Value of a step/point series at time t, linear between samples; null outside. */
export function valueAt(series: [number, number][], t: number, maxGap = 3): number | null {
  if (!series.length || t < series[0][0] || t > series[series.length - 1][0]) return null;
  let lo = 0, hi = series.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (series[mid][0] <= t) lo = mid; else hi = mid; }
  const [ta, va] = series[lo], [tb, vb] = series[hi];
  if (tb - ta > maxGap) return t - ta < 1.5 ? va : null; // do not bridge gaps in the record
  return tb === ta ? va : va + (vb - va) * ((t - ta) / (tb - ta));
}
