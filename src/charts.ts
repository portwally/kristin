// Small linked SVG charts sharing the timeline cursor.
import { fmtDay, fmtTime } from "./data";

export interface Series {
  label: string;
  color: string;
  points: [number, number | null][];
  kind?: "line" | "dots" | "step";
  hollow?: boolean;
  dash?: string;
  axis?: "left" | "right";
  maxGap?: number; // hours between points before the line breaks (default 3, steps 400)
}

export interface ChartOpts {
  title: string;
  unit: string;
  note?: string;
  yMin?: number;
  yMax?: number;
  gaps?: [number, number, string][]; // shaded "no data" intervals
}

const NS = "http://www.w3.org/2000/svg";
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

export class Chart {
  private svg: SVGSVGElement;
  readonly box: HTMLElement;
  private cursor: SVGLineElement;
  private readout: HTMLDivElement;
  private range: [number, number] = [0, 1];
  private shape = ""; private vals: HTMLElement[] = [];
  private W = 300; private H = 96; private pad = { l: 34, r: 8, t: 6, b: 16 };

  constructor(host: HTMLElement, private series: Series[], private opts: ChartOpts) {
    const box = this.box = document.createElement("section");
    box.className = "chart";
    box.innerHTML = `<header><h3></h3><span class="unit"></span></header>`;
    box.querySelector("h3")!.textContent = opts.title;
    box.querySelector(".unit")!.textContent = opts.unit;
    this.svg = el("svg", { viewBox: `0 0 ${this.W} ${this.H}`, preserveAspectRatio: "none" }) as SVGSVGElement;
    box.appendChild(this.svg);
    this.readout = document.createElement("div");
    this.readout.className = "readout";
    box.appendChild(this.readout);
    if (opts.note) {
      const n = document.createElement("p"); n.className = "note"; n.textContent = opts.note; box.appendChild(n);
    }
    host.appendChild(box);
    this.cursor = el("line", { class: "cursor" }) as SVGLineElement;
  }

  setRange(a: number, b: number) { this.range = [a, b]; this.draw(); }

  /** chart height in px (the SVG is drawn 1:1, so text is not stretched) */
  setHeight(h: number) {
    if (h === this.H) return;
    this.H = h; this.svg.setAttribute("viewBox", `0 0 ${this.W} ${h}`); this.svg.style.height = `${h}px`;
    this.draw();
  }

  private x(t: number) {
    const [a, b] = this.range; const { l, r } = this.pad;
    return l + ((t - a) / (b - a)) * (this.W - l - r);
  }

  private yScale() {
    const vals: number[] = [];
    for (const s of this.series) for (const [t, v] of s.points)
      if (v != null && t >= this.range[0] - 24 && t <= this.range[1] + 24) vals.push(v);
    let lo = this.opts.yMin ?? Math.min(...vals), hi = this.opts.yMax ?? Math.max(...vals);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-6) hi = lo + 1;
    const padv = (hi - lo) * 0.08;
    if (this.opts.yMin == null) lo -= padv;
    if (this.opts.yMax == null) hi += padv;
    const { t, b } = this.pad;
    return { lo, hi, y: (v: number) => this.H - b - ((v - lo) / (hi - lo)) * (this.H - t - b) };
  }

  draw() {
    const svg = this.svg; svg.replaceChildren();
    const [a, b] = this.range; const { y, lo, hi } = this.yScale();
    const { l, r, t: pt, b: pb } = this.pad;
    for (const [g0, g1, label] of this.opts.gaps ?? []) {
      if (g1 < a || g0 > b) continue;
      const x0 = Math.max(this.x(g0), l), x1 = Math.min(this.x(g1), this.W - r);
      svg.appendChild(el("rect", { x: x0, y: pt, width: Math.max(x1 - x0, 1), height: this.H - pt - pb, class: "gap" }));
      const tx = el("text", { x: x0 + 3, y: pt + 9, class: "gaplabel" }); tx.textContent = label; svg.appendChild(tx);
    }
    // y ticks
    const ticks = b - a <= 4 && lo === 0 && hi > 200 ? [0, 50, 100, 150, 200] : [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1];
    for (const v of ticks) {
      const yy = y(v);
      svg.appendChild(el("line", { x1: l, x2: this.W - r, y1: yy, y2: yy, class: "grid" }));
      const tx = el("text", { x: l - 4, y: yy + 3, class: "tick", "text-anchor": "end" });
      tx.textContent = Math.abs(hi - lo) > 20 ? String(Math.round(v)) : v.toFixed(1);
      svg.appendChild(tx);
    }
    // day ticks
    // at most ~5 day labels across the chart: 1, 2, 3 days, then whole weeks
    const days = (b - a) / 24;
    const every = days <= 0.2 ? 1 : 24 * ([1, 2, 3, 7, 14, 21, 28, 56].find((n) => days / n <= 5) ?? 56);
    for (let d = Math.ceil(a / every) * every; d <= b; d += every) {
      const xx = this.x(d);
      svg.appendChild(el("line", { x1: xx, x2: xx, y1: pt, y2: this.H - pb, class: "grid" }));
      const tx = el("text", { x: xx + 2, y: this.H - 4, class: "tick" }); if (every === 1) {
        tx.setAttribute("text-anchor", d === b ? "end" : "middle");
        tx.textContent = fmtTime(d, false);
      } else tx.textContent = fmtDay(d); svg.appendChild(tx);
    }
    for (const s of this.series) {
      const gap = s.maxGap ?? (s.kind === "step" ? 400 : 3);
      const m = Math.max(2, Math.min(gap, 400));
      const margin = every === 1 ? 0 : m;
      const pts = s.points.filter(([t]) => t >= a - margin && t <= b + margin);
      if (s.kind === "dots") {
        for (const [t, v] of pts) if (v != null && t >= a && t <= b) {
          const dot = el("circle", { cx: this.x(t), cy: y(v), r: s.hollow ? 4 : 2.8,
            fill: s.hollow ? "none" : s.color, stroke: s.color, "stroke-width": s.hollow ? 2 : 0 });
          const title = el("title");
          title.textContent = s.label + " · " + fmtTime(t, false) + " · " + Math.round(v) + " " + this.opts.unit;
          dot.appendChild(title);
          svg.appendChild(dot);
        }
        continue;
      }
      let d = ""; let pen = false; let prevT = -Infinity;
      for (const [t, v] of pts) {
        if (v == null || t - prevT > gap) pen = false;
        if (v == null) { prevT = t; continue; }
        if (s.kind === "step" && pen) d += `H${this.x(t)}V${y(v)}`;
        else d += `${pen ? "L" : "M"}${this.x(t)},${y(v)}`;
        pen = true; prevT = t;
      }
      svg.appendChild(el("path", { d, stroke: s.color, fill: "none", "stroke-width": 1.4, "stroke-dasharray": s.dash ?? "", "vector-effect": "non-scaling-stroke" }));
    }
    svg.appendChild(this.cursor);
  }

  setTime(t: number, values: { label: string; value: string; color: string }[]) {
    const x = this.x(t);
    this.cursor.setAttribute("x1", String(x)); this.cursor.setAttribute("x2", String(x));
    this.cursor.setAttribute("y1", String(this.pad.t)); this.cursor.setAttribute("y2", String(this.H - this.pad.b));
    // rebuild the readout only when its labels change; otherwise just swap the numbers
    const shape = values.map((v) => v.label + v.color).join("|");
    if (shape !== this.shape) {
      this.shape = shape;
      this.readout.replaceChildren(...values.map((v) => {
        const s = document.createElement("span");
        s.innerHTML = `<i style="background:${v.color}"></i>`;
        s.append(`${v.label} `);
        s.append(document.createElement("b"));
        return s;
      }));
      this.vals = [...this.readout.querySelectorAll("b")];
    }
    values.forEach((v, i) => { const b = this.vals[i]; if (b.textContent !== v.value) b.textContent = v.value; });
    const title = fmtTime(t); if (this.readout.title !== title) this.readout.title = title;
  }
}
