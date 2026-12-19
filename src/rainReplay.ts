import { at, valueAt, type Gauge } from "./data";
import { tr, LOCALE } from "./i18n";
import { totalGradient, type Rain } from "./rain";

export const rainStops = [
  { t: at(1,29,20,30), name:"Ponte Conraria", note:tr("Ceira peaks at Conraria","Pico do Ceira em Conraria") },
  { t: at(2,6,1), name:"Almourol", note:tr("Tejo peaks at Almourol","Pico do Tejo em Almourol") },
  { t: at(2,11,17), name:"Ponte Santa Clara (Coimbra)", note:tr("Casais dike breaks · Coimbra","Rotura do dique dos Casais · Coimbra") },
];
const periods: [number, string, string][] = [
  [at(1,20),tr("20–26 Jan","20–26 jan"),tr("Before Kristin","Antes da Kristin")],
  [at(1,27),tr("27–28 Jan","27–28 jan"),"Kristin"],
  [at(1,29),tr("29 Jan – 3 Feb","29 jan – 3 fev"),tr("More rain","Mais chuva")],
  [at(2,4),tr("4–7 Feb","4–7 fev"),"Leonardo · Marta"],
  [at(2,8),tr("8–9 Feb","8–9 fev"),tr("Lighter rain","Chuva fraca")],
  [at(2,10),tr("10–13 Feb","10–13 fev"),"Nils · Oriana"],
];

export function rainReplay(rain: Rain, gauges: Gauge[], seek:(t:number)=>void) {
  const basin = rain.meta.basins.find(b=>b.river==="Mondego")!;
  const total = (t:number) => rain.basinTotal(basin,t) ?? 0;
  const panel = document.createElement("section");
  panel.className = "rain-periods";
  panel.innerHTML = `<strong>${tr("Mondego · rain per period","Mondego · chuva por período")}</strong>`;
  const rows = periods.map(([start,date,name],i)=>{
    const end = periods[i+1]?.[0] ?? at(2,14);
    const button = document.createElement("button");
    button.innerHTML = `<span>${date}</span><span>${name}</span><b>${Math.round(total(end)-total(start))} mm</b>`;
    button.onclick = () => seek(end);
    panel.append(button);
    return button;
  });
  const jumps = document.createElement("div");
  jumps.className = "stops";
  for (const [i,label] of [tr("Ceira peak","Pico do Ceira"),tr("Tejo peak","Pico do Tejo"),tr("Dike breach","Rotura do dique")].entries()) {
    const b = document.createElement("button");
    b.className = "station-stop"; b.textContent = label;
    b.onclick = () => seek(rainStops[i].t);
    jumps.append(b);
  }
  panel.append(jumps);
  const source = document.createElement("a");
  source.href = "https://www.ipma.pt/resources.www/docs/im.publicacoes/edicoes.online/20260313/CBjzUlJXcuiWLlKxxXex/cli_20260201_20260228_pcl_mm_co_pt.pdf#page=3";
  source.target = "_blank"; source.rel = "noopener";
  source.textContent = tr("IPMA · February storm chronology ↗","IPMA · Cronologia de fevereiro ↗");
  panel.append(source);
  const overlay = document.createElement("section");
  overlay.className = "rain-sum";
  overlay.innerHTML = `<div>${tr("Mondego average since 20 Jan","Média do Mondego desde 20 jan")}</div>
    <strong></strong><div class="rain-phase"></div><div class="rain-impact"></div>`;
  const key = document.createElement("div");
  key.className = "rain-scale";
  key.innerHTML = `${tr("Rain since 20 Jan · mm","Chuva desde 20 jan · mm")}<div style="background:${totalGradient}"></div>
    <span>0</span><span>150</span><span>300</span><span>450</span><span>600</span><span>750+</span>`;
  document.querySelector("#mapwrap")!.append(overlay,key);
  const number = new Intl.NumberFormat(LOCALE,{maximumFractionDigits:2, minimumFractionDigits:2});
  const impact = overlay.querySelector<HTMLElement>(".rain-impact")!;
  let last = NaN;
  function update(t:number) {
    const time = Math.floor(t * 2 + 1e-6)/2;
    if (time === last) return;
    last = time;
    const i = Math.max(0,periods.filter(([start])=>start < time).length-1);
    rows.forEach((b,j)=>b.classList.toggle("current",i===j));
    overlay.querySelector("strong")!.textContent = Math.round(total(time)) + " mm";
    overlay.querySelector(".rain-phase")!.textContent = periods[i][2]+" · +"+Math.round(total(time)-total(periods[i][0]))+" mm";
    const stop = rainStops.find(s=>time>=s.t && time<s.t+12);
    const gauge = gauges.find(g=>g.name===(stop?.name ?? "Ponte Santa Clara (Coimbra)"));
    const v = gauge && valueAt(gauge.series,stop?.t ?? time);
    impact.textContent = (stop?.note ?? "Coimbra") + (v == null ? " · —" : " · "+number.format(v)+" m");
    impact.classList.toggle("peak",!!stop);
  }
  return {panel,update};
}
