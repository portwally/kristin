// Act 2 "rivers that swell": river stretches coloured and widened by their gauge's level, streaks that
// move along the river (faster at higher level) and reservoirs coloured by how full they are.
// Level is shown relative to each gauge's own range in this period: SNIRH gives no alert stages here.
import { PT, tr } from "./i18n";
import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { valueAt, type Gauge } from "./data";

export interface RiverNet {
  stretches: { river: string; gauge: string | null; coords: [number, number][] }[];
  reservoirs: { name: string; gauge: string; capacity: number; rings: [number, number][][] }[];
}

/** Colour stops for level within range (0 = lowest this period, 1 = peak). */
export const LEVEL_STOPS: [number, string][] = [[0, "#1f4e8c"], [0.4, "#2f8fe0"], [0.65, "#3fd0e0"], [0.8, "#f5c542"], [0.92, "#ff7a3d"], [1, "#ff3b3b"]];

interface GaugeState { rel: number | null; v: number | null; lo: number; hi: number; phase: number; unit: string }

export class Rivers {
  private ctx: CanvasRenderingContext2D;
  private byGauge = new Map<string, Gauge>();
  private gs = new Map<string, GaugeState>();
  private last = performance.now();
  private lastKey = "";
  visible = true;

  constructor(private map: MLMap, private canvas: HTMLCanvasElement, private net: RiverNet, gauges: Gauge[], beforeId?: string) {
    this.ctx = canvas.getContext("2d")!;
    for (const g of gauges) {
      this.byGauge.set(g.name, g);
      const vals = g.series.map((s) => s[1]);
      this.gs.set(g.name, { rel: null, v: null, lo: Math.min(...vals), hi: Math.max(...vals), phase: 0, unit: g.unit });
    }
    const relExpr = ["coalesce", ["get", "rel"], 0];
    const colorExpr = ["interpolate", ["linear"], relExpr, ...LEVEL_STOPS.flat()];

    map.addSource("reservoirs", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "reservoirs", type: "fill", source: "reservoirs",
      paint: { "fill-color": ["interpolate", ["linear"], ["get", "pct"], 0.6, "#1d3f66", 0.85, "#2f8fe0", 0.95, "#f5c542", 1, "#ff7a3d"], "fill-opacity": 0.75 } }, beforeId);
    map.addLayer({ id: "reservoir-labels", type: "symbol", source: "reservoirs",
      layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 11, "text-allow-overlap": false },
      paint: { "text-color": "#ffe9b0", "text-halo-color": "#0e1116", "text-halo-width": 1.4 } });

    map.addSource("rivers", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    // context rivers (no gauge) first, thin and dim
    map.addLayer({ id: "rivers-context", type: "line", source: "rivers", filter: ["==", ["get", "kind"], "context"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#2c5d8a", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 11, 2], "line-opacity": 0.8 } }, beforeId);
    map.addLayer({ id: "rivers-silent", type: "line", source: "rivers", filter: ["==", ["get", "kind"], "silent"],
      layout: { "line-cap": "round" },
      paint: { "line-color": "#6b7480", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.2, 11, 3], "line-dasharray": [1.5, 1.5] } }, beforeId);
    map.addLayer({ id: "rivers-glow", type: "line", source: "rivers", filter: ["==", ["get", "kind"], "live"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": colorExpr as never, "line-blur": 5, "line-opacity": 0.45,
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, ["+", 2, ["*", 8, relExpr]], 11, ["+", 5, ["*", 18, relExpr]]] as never } }, beforeId);
    map.addLayer({ id: "rivers-live", type: "line", source: "rivers", filter: ["==", ["get", "kind"], "live"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": colorExpr as never,
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, ["+", 1.2, ["*", 3, relExpr]], 11, ["+", 3, ["*", 12, relExpr]]] as never } }, beforeId);

    const reset = () => this.resize();
    map.on("resize", reset);
    this.resize();
    const loop = (now: number) => { this.draw(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  layerIds() { return ["reservoirs", "reservoir-labels", "rivers-context", "rivers-silent", "rivers-glow", "rivers-live"]; }

  /** Gauge reading behind a river stretch, for popups. */
  describe(gauge: string | null, river: string): string {
    if (!gauge) return `<b>${river}</b><br><span style="color:#9aa5b4">${tr("No gauge in this reconstruction for this stretch", "Sem estação hidrométrica neste troço nesta reconstituição")}</span>`;
    const s = this.gs.get(gauge)!;
    const d = (v: number, n: number) => (PT ? v.toFixed(n).replace(".", ",") : v.toFixed(n));
    if (s.v == null) return `<b>${river}</b> · ${tr("gauge", "estação")} ${gauge}<br>${tr("No reading at this time (gauge silent)", "Sem leitura neste momento (estação sem dados)")}`;
    return `<b>${river}</b> · ${tr("gauge", "estação")} ${gauge}<br>${d(s.v, 2)} ${s.unit}: ${Math.round((s.rel ?? 0) * 100)} % ${tr("of its range this period", "do seu intervalo neste período")} (${d(s.lo, 1)}–${d(s.hi, 1)} ${s.unit})`;
  }

  update(t: number) {
    for (const [name, s] of this.gs) {
      const g = this.byGauge.get(name)!;
      s.v = valueAt(g.series, t, g.kind === "volume" ? 26 : 3);
      s.rel = s.v == null ? null : Math.max(0, Math.min(1, (s.v - s.lo) / (s.hi - s.lo || 1)));
    }
    // only re-upload when something visible changed (setTime runs every frame while playing)
    const key = [...this.gs.values()].map((g) => (g.rel == null ? "x" : Math.round(g.rel * 100)) + ":" + (g.v == null ? "x" : g.unit === "hm³" ? Math.round(g.v) : "")).join("|");
    if (key === this.lastKey) return;
    this.lastKey = key;
    const feats: GeoJSON.Feature[] = this.net.stretches.map((st) => {
      const s = st.gauge ? this.gs.get(st.gauge) : undefined;
      const kind = !st.gauge ? "context" : s?.rel == null ? "silent" : "live";
      return { type: "Feature", properties: { kind, rel: s?.rel ?? null, gauge: st.gauge, river: st.river },
        geometry: { type: "LineString", coordinates: st.coords } };
    });
    (this.map.getSource("rivers") as GeoJSONSource).setData({ type: "FeatureCollection", features: feats });
    const res: GeoJSON.Feature[] = this.net.reservoirs.map((r) => {
      const v = this.gs.get(r.gauge)?.v ?? null;
      const pct = v == null ? 0 : v / r.capacity;
      return { type: "Feature", properties: { pct, label: v == null ? r.name : `${r.name} ${Math.round(pct * 100)} % ${tr("full", "cheia")}`,
        html: `<b>Albufeira ${r.name}</b><br>${v == null ? tr("No reading", "Sem leitura") : `${Math.round(v)} ${tr("of about", "de cerca de")} ${r.capacity} hm³ (${Math.round(pct * 100)} %)`}` },
        geometry: { type: "Polygon", coordinates: r.rings } };
    });
    (this.map.getSource("reservoirs") as GeoJSONSource).setData({ type: "FeatureCollection", features: res });
  }

  private resize() {
    const r = this.map.getContainer().getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = r.width * dpr; this.canvas.height = r.height * dpr;
    this.canvas.style.width = `${r.width}px`; this.canvas.style.height = `${r.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Streaks: a dash pattern sliding along each live stretch in flow direction, faster when the river is higher. */
  private draw(now: number) {
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    const { ctx, map } = this;
    ctx.clearRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
    if (!this.visible) return;
    for (const s of this.gs.values()) if (s.rel != null) s.phase += dt * (10 + 70 * s.rel * s.rel);
    const z = map.getZoom();
    ctx.lineCap = "round";
    for (const st of this.net.stretches) {
      const s = st.gauge ? this.gs.get(st.gauge) : undefined;
      if (!s || s.rel == null) continue;
      ctx.beginPath();
      st.coords.forEach(([lon, lat], i) => { const p = map.project([lon, lat]); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      ctx.setLineDash([3 + 4 * s.rel, 12 + 6 * s.rel]);
      ctx.lineDashOffset = -s.phase;
      ctx.lineWidth = (z < 8 ? 1 : 1.4) + 1.6 * s.rel;
      ctx.strokeStyle = `rgba(235,248,255,${0.35 + 0.5 * s.rel})`;
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}
