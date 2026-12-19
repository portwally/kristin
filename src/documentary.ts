import { tr } from "./i18n";
import { CHAPTERS, type Chapter } from "./story";
import { makeScenes, historicalTime } from "./filmTiming";
import { scans } from "./radar";
import { rainStops } from "./rainReplay";

const chapters = CHAPTERS.slice();
const compare = chapters.findIndex(c=>c.id==="compare");
chapters.splice(compare,0,{...chapters[compare], id:"canopy",chart:"none",
  kicker:tr("Sentinel-2 · 18 Jan / 22 Feb","Sentinel-2 · 18 jan / 22 fev"),
  title:tr("Northwest of Leiria","A noroeste de Leiria"),
  body:tr("Watch the woods west of the motorway. The dark green canopy of January turns brown in February. Amber marks wind damage mapped by Copernicus. Lighting, seasonal growth and clearing can also change the colours.",
    "Observe a floresta a oeste da autoestrada. O verde-escuro de janeiro dá lugar ao castanho em fevereiro. A cor âmbar indica os danos do vento cartografados pelo Copernicus. A luz, o crescimento sazonal e os cortes também alteram as cores.")});
const scenes = makeScenes(chapters,scans,rainStops.map(s=>s.t));
const duration = scenes.at(-1)!.start + scenes.at(-1)!.length;
const stamp = (s:number)=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");

export function documentary(activate:(chapter:Chapter)=>void, time:(t:number)=>void,
  enter:()=>void, leave:(chapter:Chapter)=>void) {
  const controls = document.createElement("section");
  controls.id="film-controls"; controls.hidden=true;
  const caption=document.createElement("section");
  caption.id="film-caption";
  document.querySelector("#left")!.append(caption);
  document.body.append(controls);
  const title=tr("Documentary","Documentário");
  controls.innerHTML=`
    <button class="prev" aria-label="${tr("Previous chapter","Capítulo anterior")}">|◀</button>
    <button class="run"></button>
    <button class="next" aria-label="${tr("Next chapter","Capítulo seguinte")}">▶|</button>
    <select class="chapters" aria-label="${tr("Chapter","Capítulo")}"></select>
    <input type="range" min="0" max="${duration}" step="0.1" aria-label="${tr("Documentary position","Posição no documentário")}">
    <span></span>
    <select class="rate" aria-label="${tr("Playback speed","Velocidade de reprodução")}">
      ${[0.75,1,1.5,2].map(n=>`<option value="${n}" ${n===1?"selected":""}>${n}×</option>`).join("")}
    </select>
    <button class="exit">${tr("Exit","Sair")} ×</button>`;
  const prev=controls.querySelector<HTMLButtonElement>(".prev")!;
  const next=controls.querySelector<HTMLButtonElement>(".next")!;
  const run=controls.querySelector<HTMLButtonElement>(".run")!;
  const select=controls.querySelector<HTMLSelectElement>(".chapters")!;
  const rate=controls.querySelector<HTMLSelectElement>(".rate")!;
  const seek=controls.querySelector("input")!;
  const clock=controls.querySelector("span")!;
  scenes.forEach(({chapter},i)=>select.add(new Option(`${i+1} / ${scenes.length} · ${chapter.title}`,String(i))));
  const left=document.querySelector<HTMLElement>("#left")!;
  const still=document.createElement("div");
  still.id="film-still"; still.hidden=true;
  document.querySelector("#mapwrap")!.append(still);
  let index=-1, position=0, playing=false, last=0, frame=0, active=false;
  const launch=document.createElement("button");
  launch.className="film-launch";
  launch.textContent=tr("▶ Watch documentary","▶ Ver documentário")+" · "+stamp(duration);
  document.querySelector("#ch-open p")!.after(launch);
  const mode=document.createElement("button");
  mode.textContent=title;
  document.querySelector(".modes")!.append(mode);

  function render() {
    let i=scenes.length-1;
    while (i>0 && scenes[i].start>position) i--;
    const scene=scenes[i], c=scene.chapter;
    const elapsed=position-scene.start, fraction=elapsed/scene.length;
    const t=historicalTime(scene,elapsed);
    if(i!==index) {
      index=i; select.value=String(i);
      prev.disabled=i===0; next.disabled=i===scenes.length-1;
      caption.innerHTML='<small></small><h2></h2><p></p>';
      caption.querySelector("small")!.textContent=c.kicker;
      caption.querySelector("h2")!.textContent=c.title;
      caption.querySelector("p")!.textContent=c.body.replace(/ (Scroll to begin|Percorra para começar)\.$/,"");
      if(c.ending) caption.append(document.querySelector(".end-figs")!.cloneNode(true));
      document.body.classList.toggle("film-canopy",c.id==="canopy");
      still.replaceChildren();
      if(c.id==="canopy") {
        const pair=document.querySelector<HTMLElement>(".forest-pair")!.cloneNode(true) as HTMLElement;
        pair.querySelector("input")!.remove();
        pair.querySelectorAll("img").forEach(img=>img.loading="eager");
        still.append(pair);
        const credit=document.createElement("small");
        credit.textContent=tr("Contains modified Copernicus Sentinel data (2026) · EMSN233","Contém dados modificados do Copernicus Sentinel (2026) · EMSN233");
        still.append(credit);
      }
      activate(c);
    }
    const radar=c.id==="peak" && scans.includes(t);
    still.hidden=!radar && c.id!=="canopy";
    if(radar && still.dataset.scan!==String(t)) {
      still.dataset.scan=String(t);
      const img=document.querySelector<HTMLImageElement>(".radar-panel img");
      still.replaceChildren();
      if(img) {
        still.append(img.cloneNode(true));
        const label=document.createElement("strong");
        label.textContent=t===scans[0]?tr("IPMA · 05:07 UTC · Doppler velocity (right)","IPMA · 05:07 UTC · Velocidade Doppler (direita)"):
          tr("IPMA · 05:10 UTC · Reflectivity (left)","IPMA · 05:10 UTC · Refletividade (esquerda)");
        still.append(label);
      } else still.hidden=true;
    }
    if(!radar) delete still.dataset.scan;
    if(c.id==="canopy") {
      const split=Math.min(100,Math.max(0,(0.73-fraction)*185));
      still.style.setProperty("--split",split+"%");
      still.querySelector<HTMLElement>(".forest-mask")!.hidden=fraction<0.8;
      still.querySelector<HTMLElement>(".date-left")!.hidden=split<30;
      still.querySelector<HTMLElement>(".date-right")!.hidden=split>70;
    }
    time(t);
    left.scrollTop=Math.max(0,left.scrollHeight-left.clientHeight)*Math.max(0,Math.min(1,(fraction-.18)/.68));
    seek.value=String(position);
    clock.textContent=stamp(position)+" / "+stamp(duration);
    seek.setAttribute("aria-valuetext",clock.textContent);
  }
  function tick(now:number) {
    if(!playing) return;
    if(last) position=Math.min(duration,position+Math.min(0.5,(now-last)/1000)*Number(rate.value));
    last=now; render();
    if(position>=duration) play(false);
    else frame=requestAnimationFrame(tick);
  }
  function play(on:boolean) {
    cancelAnimationFrame(frame);
    playing=on; last=0;
    if(on && position>=duration) position=0;
    run.textContent=on?"❚❚":position>=duration?"↻":"▶";
    run.setAttribute("aria-label",on?tr("Pause","Pausa"):position>=duration?tr("Replay","Repetir"):tr("Play","Reproduzir"));
    if(on) frame=requestAnimationFrame(tick);
  }
  function go(seconds:number) {
    position=seconds; render(); play(playing && position<duration);
  }
  function exit() {
    if(!active) return;
    play(false); active=false; controls.hidden=true; still.hidden=true;
    document.body.classList.remove("film","film-canopy");
    mode.classList.remove("on");
    const c=scenes[index].chapter;
    leave(c.id==="canopy"?CHAPTERS[compare]:c);
  }
  launch.onclick=mode.onclick=()=>{
    if(active) return;
    enter(); active=true; index=-1; position=0;
    document.body.classList.add("film");
    document.querySelectorAll(".modes button").forEach(b=>b.classList.toggle("on",b===mode));
    controls.hidden=false; render(); play(true); run.focus();
  };
  run.onclick=()=>play(!playing);
  prev.onclick=()=>go(scenes[index-1].start);
  next.onclick=()=>go(scenes[index+1].start);
  select.onchange=()=>go(scenes[Number(select.value)].start);
  seek.oninput=()=>go(Number(seek.value));
  controls.querySelector("button.exit")!.addEventListener("click",exit);
  document.addEventListener("visibilitychange",()=>{last=0;});
  document.addEventListener("keydown",event=>{
    if(!active || event.altKey || event.metaKey || event.ctrlKey) return;
    if(event.key==="Escape") {exit(); return;}
    if(event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
    if(event.key==="ArrowLeft") prev.click();
    else if(event.key==="ArrowRight") next.click();
    else if(event.code==="Space" && !(event.target instanceof HTMLButtonElement)) run.click();
    else return;
    event.preventDefault();
  });
  return {exit, active:()=>active, act:(n:number)=>go(scenes.find(s=>s.chapter.act===n && s.chapter.actcard)!.start)};
}
