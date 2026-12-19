import type { Map as StormMap } from "maplibre-gl";
import { at, type GustPeak } from "./data";
import { tr } from "./i18n";

const figure = "https://www.ipma.pt/opencms/pt/media/noticias/imagens/2026/Tempestade_Kristin_2.png";
const source = "https://www.ipma.pt/pt/media/noticias/news.detail.jsp?f=Tempestade_kristin_portugal_continental.html&y=2026";
export const scans = [at(1,28,5,7), at(1,28,5,10)];

// A fixed, round-ended 20 km swath in local kilometre coordinates.
// Its radius is an illustrative choice, not a recovered radar boundary.
function corridor(peaks: GustPeak[]): GeoJSON.Polygon {
  const west = peaks.find(p => p.official && p.name.includes("Monte Real"))!;
  const east = peaks.find(p => p.official && p.name === "Ansião")!;
  const kmLat = 111.2, kmLon = kmLat * Math.cos((west.lat + east.lat)*Math.PI/360);
  const bearing = Math.atan2((east.lat-west.lat)*kmLat, (east.lon-west.lon)*kmLon);
  const ring: number[][] = [];
  for (const station of [east, west]) {
    const start = bearing + (station === east ? -1 : 1)*Math.PI/2;
    for (let i=0; i<=24; i++) {
      const angle = start + i*Math.PI/24;
      ring.push([station.lon + 10*Math.cos(angle)/kmLon, station.lat + 10*Math.sin(angle)/kmLat]);
    }
  }
  ring.push(ring[0]);
  return { type:"Polygon", coordinates:[ring] };
}

export function setupRadar(map: StormMap, peaks: GustPeak[], seek: (t:number)=>void, pause: ()=>void) {
  map.addSource("sting", {type:"geojson", data:{type:"Feature", properties:{}, geometry:corridor(peaks)}});
  map.addLayer({id:"sting-area", type:"fill", source:"sting", layout:{visibility:"none"},
    paint:{"fill-color":"#5effc3","fill-opacity":0.23}}, "peak-rings");
  map.addLayer({id:"sting-edge", type:"line", source:"sting", layout:{visibility:"none"},
    paint:{"line-color":"#81ffcf","line-width":2,"line-dasharray":[3,2]}}, "peak-rings");

  const title = tr("IPMA radar","Radar IPMA");
  const estimate = tr("Estimated sting jet","Sting jet estimado");
  const description = tr("The dashed green band shows the estimated surface corridor for 05:00–05:30 UTC. It spans 10 km either side of the line from Monte Real to Ansião and includes Leiria. We chose this width to illustrate the scale IPMA describes. The stations recorded gusts. The edges and timing of the jet remain uncertain.",
    "A faixa verde tracejada indica o corredor estimado à superfície entre as 05:00 e as 05:30 UTC. Estende-se 10 km para cada lado da linha entre Monte Real e Ansião e inclui Leiria. Escolhemos esta largura para ilustrar a escala descrita pelo IPMA. As estações mediram rajadas. Os limites e a duração do jato são incertos.");
  const alt = tr("IPMA figure 2. Left, reflectivity at 05:10 UTC. Right, Doppler velocity at 05:07 UTC. Both mark Leiria aerodrome.",
    "Figura 2 do IPMA. À esquerda, refletividade às 05:10 UTC. À direita, velocidade Doppler às 05:07 UTC. Ambas assinalam o aeródromo de Leiria.");
  const controls = document.createElement("div");
  controls.className = "radar-tools";
  controls.innerHTML = `<button aria-pressed="false">${estimate}</button><button>${title} ↗</button>`;
  document.querySelector("#mapwrap")!.append(controls);
  const [toggle, expand] = controls.querySelectorAll("button");
  const panel = document.createElement("section");
  panel.className = "radar-panel";
  const labels = ["05:07 · Doppler", "05:10 · " + tr("Reflectivity","Refletividade")];
  // Match the left/right order of the original figure.
  const buttons = [1,0].map(i=>`<button data-scan="${i}">${labels[i]}</button>`).join("");
  panel.innerHTML = `<button class="radar-open"><strong>${title} · UTC</strong><span>${tr("Enlarge","Ampliar")} ↗</span>
    <img alt="${alt}" referrerpolicy="no-referrer" src="${figure}"></button><div class="scan-times">${buttons}</div>`;
  document.querySelector("#right")!.prepend(panel);
  const dialog = document.createElement("dialog");
  dialog.className = "radar-dialog";
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<header><strong>${title} · 28 Jan 2026 · UTC</strong><button autofocus>${tr("Close","Fechar")} ×</button></header>
    <img alt="${alt}" referrerpolicy="no-referrer" src="${figure}">
    <div class="scan-times">${buttons}</div>
    <p>${tr("Left (a) · The curved tip of the cloud head appears in reflectivity at 05:10. Right (b) · Doppler velocity at 05:07 shows motion along the radar beam. Neither panel measures the surface gust directly.",
    "Esquerda (a) · Na refletividade das 05:10 vê-se a ponta curva da massa nebulosa. Direita (b) · A velocidade Doppler às 05:07 mostra o movimento ao longo do feixe do radar. Nenhum painel mede diretamente a rajada à superfície.")}</p>
    <strong class="estimate">${estimate}</strong><p>${description}</p>
    <a target="_blank" rel="noopener" href="${source}">© IPMA · ${tr("Figure 2 and technical note","Figura 2 e nota técnica")} ↗</a>`;
  document.body.append(dialog);
  for (const parent of [panel,dialog]) {
    const img = parent.querySelector("img")!;
    img.onerror = () => { img.replaceWith(tr("Image unavailable · See IPMA figure 2", "Imagem indisponível · Ver figura 2 do IPMA")); };
    parent.querySelectorAll<HTMLButtonElement>("[data-scan]").forEach(b => b.onclick = () => {
      if (dialog.open) dialog.close();
      seek(scans[Number(b.dataset.scan)]);
    });
  }
  expand.onclick = panel.querySelector("button")!.onclick = () => { pause(); dialog.showModal(); };
  dialog.querySelector("button")!.onclick = () => dialog.close();
  let enabled = true, visible = false, current = -1, active = false, time = 0;
  function update(inChapter:boolean, t:number) {
    active = inChapter; time = t;
    const show = active && enabled && t >= at(1,28,5) && t <= at(1,28,5,30);
    if (show !== visible) {
      visible = show;
      for (const id of ["sting-area","sting-edge"]) map.setLayoutProperty(id,"visibility",show?"visible":"none");
      toggle.classList.toggle("showing",show);
      toggle.setAttribute("aria-pressed",String(show));
    }
    const index = active ? scans.findIndex(hour => Math.abs(hour-t)<1/120) : -1;
    if (index === current) return;
    current = index;

    for (const b of document.querySelectorAll<HTMLButtonElement>("button[data-scan]"))
      b.setAttribute("aria-pressed",String(Number(b.dataset.scan)===index));
  }
  toggle.title = description;
  toggle.onclick = () => {
    if (enabled && !visible) { seek(scans[0]); return; }
    enabled = !enabled;

    if (enabled && (time < at(1,28,5) || time > at(1,28,5,30))) seek(scans[0]);
    else update(active,time);
  };
  return update;
}
