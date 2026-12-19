import { tr } from "./i18n";

export function forestComparison(pause: () => void, resume: () => void) {
  const view = document.createElement("dialog");
  view.className = "forest-view";
  view.setAttribute("aria-labelledby","forest-title");
  const before = tr("Before","Antes"), after = tr("After","Depois");
  const left = before + tr(" · 18 Jan"," · 18 jan");
  const right = after + tr(" · 22 Feb"," · 22 fev");
  const folder = "data/leiria/";
  view.innerHTML = `
    <header><div><small>SENTINEL-2 · 2026</small><h2 id="forest-title">${tr("Northwest of Leiria","A noroeste de Leiria")}</h2></div>
      <button autofocus>${tr("Close","Fechar")} ×</button></header>
    <div class="forest-content">
      <div class="forest-pair">
        <img loading="lazy" src="${folder}S2B_29TNE_20260222_1_L2A.png" alt="${tr("22 February. Brown patches across the forest west of the motorway.","22 de fevereiro. Manchas castanhas na floresta a oeste da autoestrada.")}">
        <img loading="lazy" hidden class="forest-mask" src="${folder}emsn233.png" alt="">
        <img loading="lazy" class="forest-before" src="${folder}S2C_29TNE_20260118_0_L2A.png" alt="${tr("18 January. Dark green canopy over the same area.","18 de janeiro. Coberto florestal verde-escuro na mesma zona.")}">
        <span class="date-left">${left}</span><span class="date-right">${right}</span>
        <span class="km">1 km</span>
        <div class="split-line" aria-hidden="true"><b>‹ ›</b></div>
        <input type="range" min="0" max="100" value="50" aria-label="${tr("Share of the image showing the forest before Kristin","Percentagem da imagem que mostra a floresta antes da Kristin")}">
      </div>
      <div class="forest-guide">
        <strong>${tr("Drag the divider","Arraste a linha")}</strong>
        <div class="forest-presets"><button>${before}</button><button>50 / 50</button><button>${after}</button></div>
        <label><input type="checkbox"> ${tr("Mapped damage","Danos cartografados")}</label>
        <p>${tr("Look west of the motorway. Much of the dark green canopy turns brown. Switch on the amber overlay to see where Copernicus mapped wind damage in the February view.",
        "Observe a zona a oeste da autoestrada. Grande parte do verde-escuro dá lugar a tons castanhos. Ative a camada âmbar para ver na imagem de fevereiro os danos causados pelo vento cartografados pelo Copernicus.")}</p>
        <p>${tr("Light, seasonal growth and clearing can also change the colours.","A luz, o crescimento sazonal e os cortes também podem alterar as cores.")}</p>
        <small>8 × 7 km · 10 m/px · ↑ N<br>${tr("Contains modified Copernicus Sentinel data (2026)","Contém dados modificados do Copernicus Sentinel (2026)")}<br>
        <a target="_blank" rel="noopener" href="https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2C_29TNE_20260118_0_L2A">S2C · 18/01</a> ·
        <a target="_blank" rel="noopener" href="https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2B_29TNE_20260222_1_L2A">S2B · 22/02</a> ·
        <a target="_blank" rel="noopener" href="https://riskandrecovery.emergency.copernicus.eu/EMSN233/">CEMS EMSN233</a></small>
      </div>
    </div>`;
  document.body.append(view);
  const slider = view.querySelector<HTMLInputElement>("input[type=range]")!;
  const toggle = view.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  const mask = view.querySelector<HTMLImageElement>(".forest-mask")!;
  const presets = view.querySelectorAll<HTMLButtonElement>(".forest-presets button");
  const positions = [100,50,0];
  function update() {
    const n = slider.valueAsNumber;
    view.style.setProperty("--split", n+"%");
    slider.setAttribute("aria-valuetext", `${before} ${n}%, ${after} ${100-n}%`);
    presets.forEach((b,i) => b.setAttribute("aria-pressed", String(n === positions[i])));
    view.querySelector<HTMLElement>(".date-left")!.hidden = n < 30;
    view.querySelector<HTMLElement>(".date-right")!.hidden = n > 70;
  }
  slider.oninput = update;
  presets.forEach((b,i) => b.onclick = () => { slider.valueAsNumber = positions[i]; update(); });
  toggle.onchange = () => {
    mask.hidden = !toggle.checked;
    if (toggle.checked && slider.valueAsNumber > 70) { slider.value = "50"; update(); }
  };
  view.querySelector("header button")!.addEventListener("click", () => view.close());
  view.onclose = resume;
  return (host: HTMLElement) => {
    const b = document.createElement("button");
    b.className = "forest-launch";
    b.textContent = tr("Compare forest before & after","Comparar a floresta antes e depois") + " ↔";
    b.setAttribute("aria-haspopup","dialog");
    b.onclick = () => { pause(); update(); view.showModal(); };
    host.append(b);
  };
}
