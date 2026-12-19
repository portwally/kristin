import type { Map as MlMap } from "maplibre-gl";
import { at, fmtTime, type Data, type EventItem } from "./data";
import { tr, num, LOCALE } from "./i18n";

interface Profile {
  name:string; code:string; district:string; center:[number,number];
  rain?:number; stormRain?:number; forest?:number;
  stations:string[]; gauges:number[]; events:string[]; floods:[number,number][];
}
type Mode = "wind"|"water"|"forest";
type Area = GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.Polygon, Profile>;
const normalize = (s:string) => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
const ha = (x:number) => (x<1?"<1":num(Math.round(x)))+" ha";

export async function municipalities(map:MlMap,data:Data, jump:(t:number, mode:Mode)=>void, reset:()=>void) {
  const host = document.querySelector<HTMLElement>("#local")!;
  const response = await fetch("data/municipalities.geojson");
  if (!response.ok) throw Error("Missing CAOP data");
  const {features}:{features:Area[]} = await response.json();
  features.sort((a,b)=>a.properties.name.localeCompare(b.properties.name,"pt"));
  const byCode = new Map(features.map(f=>[f.properties.code,f]));
  const byName = (s:string) => features.find(f=>f.properties.name===s)!;
  let active:Profile|undefined;

  map.addSource("municipalities",{type:"geojson",data:{type:"FeatureCollection",
    features:features.map(({geometry,properties:{code}})=>({type:"Feature",geometry,properties:{code}}))},
    attribution:"DGT · CAOP2025"});
  map.addLayer({id:"municipal-hit",type:"fill",source:"municipalities",layout:{visibility:"none"},
    paint:{"fill-color":"#acefff","fill-opacity":0.001}});
  map.addLayer({id:"municipal-line",type:"line",source:"municipalities",layout:{visibility:"none"},
    paint:{"line-width":0.9,"line-color":"#b9dbe8","line-opacity":0.36}});
  map.addLayer({id:"municipal-selected",type:"line",source:"municipalities",filter:["==",["get","code"],""],
    paint:{"line-width":3,"line-color":"#ffe68b"}});
  const scope = document.createElement("div");
  scope.className="chart-scope";
  scope.textContent=tr("Regional charts · all locations","Gráficos regionais · todos os locais");
  document.querySelector("#right")!.prepend(scope);
  host.innerHTML = `<label for="town">${tr("Find your municipality","Encontre o seu concelho")}</label>
    <div class="town-search"><input type="search" id="town" autocomplete="off" placeholder="${tr("Search mainland Portugal","Pesquisar em Portugal continental")}"><button hidden aria-label="${tr("Clear municipality","Limpar concelho")}">×</button></div>
    <div class="town-options"></div><div class="town-profile"></div>`;
  const input = host.querySelector("input")!;
  const clear = host.querySelector("button")!;
  const options = host.querySelector<HTMLElement>(".town-options")!;
  const details = host.querySelector<HTMLElement>(".town-profile")!;
  const focusTown = () => { input.focus(); input.select(); };
  function renderOptions() {
    options.replaceChildren();
    const q = normalize(input.value);
    const matches = q ? features.filter(f=>normalize(f.properties.name).includes(q))
      .sort((a,b)=>normalize(a.properties.name).indexOf(q)-normalize(b.properties.name).indexOf(q))
      : ["Leiria","Coimbra","Santarém"].map(byName);
    for(const f of matches) {
      const button = document.createElement("button");
      button.textContent = f.properties.name + (q ? " · "+f.properties.district : "");
      button.onclick = ()=>select(f);
      options.append(button);
    }
    if (!matches.length) options.textContent = tr("No mainland municipality found.","Nenhum concelho encontrado no continente.");
    clear.hidden = !input.value && !active;
  }
  input.oninput = renderOptions;
  input.onkeydown = e=>{
    if(e.key==="Enter") options.querySelector("button")?.click();
    if(e.key==="Escape") {e.preventDefault(); clear.click();}
  };
  function deselect() {
    active=undefined;
    input.value=""; details.replaceChildren();
    map.setFilter("municipal-selected",["==",["get","code"],""]);
    document.body.classList.remove("local-view");
    renderOptions();
  }
  clear.onclick = ()=>{ deselect(); reset(); focusTown(); };
  function select(f:Area) {
    const p = active = f.properties;
    document.body.classList.add("local-view");
    options.replaceChildren(); details.replaceChildren(); input.blur(); input.value=p.name; clear.hidden=false;
    map.setFilter("municipal-selected",["==",["get","code"],p.code]);
    const box:[number,number,number,number]=[180,90,-180,-90];
    const polys=f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
    for(const poly of polys) for(const [x,y] of poly[0]) {
      box[0]=Math.min(box[0],x); box[1]=Math.min(box[1],y);
      box[2]=Math.max(box[2],x); box[3]=Math.max(box[3],y);
    }
    function text(tag:string,s:string) {
      const el=document.createElement(tag); el.textContent=s; details.append(el); return el;
    }
    function row(name:string,v:string,t:number,mode:Mode) {
      const button=document.createElement("button");
      const label=document.createElement("span"); label.textContent=name;
      const value=document.createElement("b"); value.textContent=v;
      button.append(label,value); button.title=fmtTime(t);
      button.onclick=()=>jump(t,mode); details.append(button);
    }
    text("h2",p.name+" · "+tr("District of ","Distrito de ")+p.district);
    text("small",tr("Select a reading to move the map clock.","Selecione um valor para acertar o relógio do mapa."));
    const stations=data.peaks.filter(s=>p.stations.includes(s.name));
    const winds=stations.filter(s=>s.official).sort((a,b)=>b.kmh-a.kmh);
    for(const s of stations) row(s.name+" · "+fmtTime(s.t,false)+(s.official?"":tr(" · unvalidated"," · por validar")),s.kmh.toLocaleString(LOCALE)+" km/h",s.t,"wind");
    let windTime=at(1,28,5);
    if(!winds.length && data.era5) {
      let best=-1;
      for(let t=at(1,28);t<=at(1,28,12);t++) {
        const v=data.era5.sample("gust",t,...p.center);
        if(v>best) {best=v;windTime=t;}
      }
      if(best>=0) row(tr("ERA5 gust estimate · 28 Jan","Rajada estimada ERA5 · 28 jan"),"≈ "+Math.round(best)+" km/h",windTime,"wind");
      text("small",tr("Model at one interior point. No verified station peak here in this dataset.","Modelo num ponto interior. Sem máximo validado de estação neste conjunto de dados."));
    }
    if(p.rain!=null) {
      text("h3",tr("Rain · IMERG area average","Chuva · média da área IMERG"));
      text("p",tr("27–28 Jan","27–28 jan")+" · "+p.stormRain+" mm");
      text("p",tr("20 Jan – 13 Feb","20 jan – 13 fev")+" · "+p.rain+" mm");
    } else text("small",tr("Incomplete rainfall coverage","Cobertura incompleta da chuva"));
    text("h3",tr("Floods and rivers","Cheias e rios"));
    const flood=p.floods.slice().sort((a,b)=>b[1]-a[1])[0];
    if(flood?.[1]) row(tr("Flooded · ","Inundado · ")+fmtTime(flood[0]),ha(flood[1]),flood[0],"water");
    text("small",!flood ? tr("Outside available flood maps.","Fora dos mapas de cheias disponíveis.") :
      flood[1] ? tr("Largest single EMS observation. Coverage can be partial.","Maior área numa observação EMS. A cobertura pode ser parcial.") :
      tr("No flood mapped in the surveyed portion.","Sem inundação cartografada na parte observada."));
    if(p.floods.length>1) {
      const passes = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = tr("All flood observations","Todas as observações de cheias")+" ("+p.floods.length+")";
      passes.append(summary);
      for(const [t,area] of p.floods.slice().sort((a,b)=>a[0]-b[0])) {
        const scan = data.floods.find(scan=>scan.t===t);
        const b=document.createElement("button");
        b.textContent = fmtTime(t)+" · "+(scan?.sensor??"")+" · "+(area?ha(area):tr("None mapped","Sem mancha"));
        b.onclick=()=>jump(t,"water");
        passes.append(b);
      }
      details.append(passes);
    }
    for(const g of data.gauges.filter(g=>p.gauges.includes(g.id)&&g.kind==="level")) {
      const peak=g.series.filter(([t,v])=>t>=at(1,27)&&t<at(2,16)&&v!=null).sort((a,b)=>b[1]-a[1])[0];
      if(peak) row(g.name+" · "+fmtTime(peak[0]),peak[1].toLocaleString(LOCALE)+" m",peak[0],"water");
    }
    if(p.forest) row(tr("Wind-damaged forest","Floresta danificada pelo vento"),ha(p.forest),at(4,30),"forest");
    else text("small",tr("No local forest damage polygons in EMSN233.","Sem polígonos locais de danos florestais no EMSN233."));
    text("small",tr("Gaps do not rule out damage. DGT CAOP2025 · NASA · Copernicus EMS · SNIRH","A falta de dados não exclui danos. DGT CAOP2025 · NASA · Copernicus EMS · SNIRH"));
    jump(winds[0]?.t??windTime,"wind");
    map.fitBounds(box,{padding:50,maxZoom:12,pitch:0,bearing:0,duration:900});
    document.querySelector("#left")!.scrollTop=0;
  }
  map.on("click","municipal-hit",e=>{
    const f=byCode.get(e.features?.[0]?.properties.code);
    if(f) select(f);
  });
  renderOptions();
  return {focusTown, selected:()=>active, includes:(e:EventItem)=>active?.events.includes(e.t+"|"+e.place),
    show(on:boolean) {
      for(const id of ["municipal-hit","municipal-line"]) map.setLayoutProperty(id,"visibility",on?"visible":"none");
      if(!on) deselect();
    }};
}
