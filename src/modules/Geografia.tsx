import {useEffect,useRef,useState} from "react";
import {MapPin,Globe,Plus,Search,ExternalLink,Navigation,Save,Trash2,Minus,LocateFixed} from "lucide-react";
import {api,type Card} from "../api";
import GoogleCalendar from "./GoogleCalendar";
import {useApp} from "../store";
import {GEO_CATEGORIES,coordinatePair,exportGeoJson,geoRouteGpx,googleMapsUrl,projectGeo,unprojectGeo,type GeoPlace,type GeoView} from "../geo";

type Land=number[][][][];
type TransferPreview={digest:string;total:number;skipped:number;items:{index:number;status:"new"|"existing"|"duplicate";place:Omit<GeoPlace,"id">}[]};
type Draft={name:string;category:string;address:string;lat:string;lon:string;notes:string;cardId:string};
const empty=():Draft=>({name:"",category:"Outro",address:"",lat:"",lon:"",notes:"",cardId:""});
const services=[
 ["Gmail","E-mail","https://mail.google.com/"],
 ["Drive","Arquivos","https://drive.google.com/"],
 ["Agenda","Eventos","https://calendar.google.com/"],
 ["Contatos","Pessoas","https://contacts.google.com/"],
 ["Maps","Locais e rotas","https://maps.google.com/"],
 ["Docs","Documentos","https://docs.google.com/"],
 ["Sheets","Planilhas","https://sheets.google.com/"],
 ["Tasks","Tarefas","https://tasks.google.com/"],
 ["Photos","Fotos","https://photos.google.com/"],
 ["Gemini","Inteligência artificial","https://gemini.google.com/"],
 ["YouTube","Vídeos","https://www.youtube.com/"],
 ["Conta Google","Configurações e segurança","https://myaccount.google.com/"]
];
const W=1000,H=500,world:GeoView={latitude:0,longitude:0,zoom:1};

function MapCanvas({places,selected,view,onSelect,onPoint,pick}:{places:GeoPlace[];selected:number|null;view:GeoView;onSelect:(id:number)=>void;onPoint:(lat:number,lon:number)=>void;pick:boolean}){
 const canvas=useRef<HTMLCanvasElement>(null),[land,setLand]=useState<Land|null>(null),[error,setError]=useState("");
 useEffect(()=>{let active=true;fetch("/geo-land.json",{cache:"force-cache"}).then(r=>{if(!r.ok)throw Error("Mapa indisponível");return r.json();}).then(data=>{if(active)setLand(data);}).catch(()=>{if(active)setError("Base cartográfica indisponível; coordenadas continuam acessíveis.");});return()=>{active=false;};},[]);
 useEffect(()=>{
  const ctx=canvas.current?.getContext("2d");if(!ctx)return;
  ctx.clearRect(0,0,W,H);ctx.fillStyle="#172b35";ctx.fillRect(0,0,W,H);
  ctx.strokeStyle="#35505a";ctx.lineWidth=.6;
  for(let lon=-180;lon<=180;lon+=30){const a=projectGeo(-90,lon,view,W,H),b=projectGeo(90,lon,view,W,H);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
  for(let lat=-90;lat<=90;lat+=30){const a=projectGeo(lat,-180,view,W,H),b=projectGeo(lat,180,view,W,H);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
  if(land){ctx.fillStyle="#57685d";ctx.strokeStyle="#7d9181";ctx.lineWidth=.7;for(const poly of land){ctx.beginPath();for(const ring of poly){ring.forEach(([lon,lat],i)=>{const p=projectGeo(lat,lon,view,W,H);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);});ctx.closePath();}ctx.fill("evenodd");ctx.stroke();}}
  const markers=places.filter(p=>p.latitude!==null&&p.longitude!==null).sort((a,b)=>Number(a.id===selected)-Number(b.id===selected));
  for(const p of markers){const {x,y}=projectGeo(p.latitude!,p.longitude!,view,W,H);if(x<0||x>W||y<0||y>H)continue;ctx.beginPath();ctx.arc(x,y,p.id===selected?9:5,0,Math.PI*2);ctx.fillStyle=p.id===selected?"#ffc46b":"#e6a55b";ctx.fill();ctx.strokeStyle="#161c20";ctx.lineWidth=2;ctx.stroke();if(p.id===selected){ctx.font="bold 15px sans-serif";ctx.textAlign=x>W-200?"right":"left";ctx.fillStyle="#fff";ctx.fillText(p.name.slice(0,48),x>W-200?x-13:x+13,Math.max(16,y-12));}}
 },[land,places,selected,view]);
 return <div>
  <canvas ref={canvas} width={W} height={H} aria-label="Mapa mundial offline; locais podem ser selecionados pela lista" style={{display:"block",width:"100%",height:"auto",borderRadius:10,cursor:pick?"crosshair":"pointer"}} onClick={e=>{
   const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*W,y=(e.clientY-r.top)/r.height*H;
   if(pick){const point=unprojectGeo(x,y,view,W,H);if(Math.abs(point.latitude)<=90&&Math.abs(point.longitude)<=180)onPoint(point.latitude,point.longitude);return;}
   let nearest:{id:number;distance:number}|null=null;for(const p of places){if(p.latitude===null||p.longitude===null)continue;const a=projectGeo(p.latitude,p.longitude,view,W,H),d=Math.hypot(a.x-x,a.y-y);if(d<25&&(!nearest||d<nearest.distance))nearest={id:p.id,distance:d};}if(nearest)onSelect(nearest.id);
  }}/>
  <p className="muted small" style={{marginTop:7}}>Mapa mundial 1:110 milhões · Made with Natural Earth · coordenadas aproximadas, sem ruas.</p>
  {error&&<p role="alert" className="small">{error}</p>}
 </div>;
}

type Nearby={center:{id:number;name:string};radiusKm:number;total:number;items:{id:number;name:string;category:string;km:number}[]};
type Route={stops:{id:number;name:string;latitude:number;longitude:number}[];legs:{fromId:number;toId:number;km:number}[];totalKm:number;distanceType:string};
function LocalGeoPlanning({places,onSelect}:{places:GeoPlace[];onSelect:(id:number)=>void}){
 const valid=places.filter(p=>p.latitude!==null&&p.longitude!==null);
 const [center,setCenter]=useState(""),[radius,setRadius]=useState("10"),[category,setCategory]=useState("Todos"),[nearby,setNearby]=useState<Nearby|null>(null),[ids,setIds]=useState<number[]>([]),[optimize,setOptimize]=useState(false),[returnToStart,setReturn]=useState(false),[route,setRoute]=useState<Route|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const lock=useRef(false);
 useEffect(()=>{setNearby(null);setRoute(null);setIds(old=>old.filter(id=>places.some(p=>p.id===id&&p.latitude!==null&&p.longitude!==null)));setCenter(old=>places.some(p=>String(p.id)===old&&p.latitude!==null&&p.longitude!==null)?old:"");},[places]);
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Erro de planejamento");}finally{lock.current=false;setBusy(false);}}
 const query=()=>void task(async()=>{setNearby(null);const km=Number(radius.replace(",","."));setNearby(await api.post<Nearby>("/api/geo-nearby",{centerId:Number(center),radiusKm:km,category}));});
 const plan=()=>void task(async()=>{setRoute(null);setRoute(await api.post<Route>("/api/geo-plan",{ids,optimize,returnToStart}));});
 const move=(i:number,d:number)=>{setIds(old=>{const n=[...old];[n[i],n[i+d]]=[n[i+d],n[i]];return n;});setRoute(null);};
 function download(){if(!route||!confirm("Exportar nomes e coordenadas deste roteiro GPX? Guarde o arquivo em local privado."))return;try{const blob=new Blob([geoRouteGpx(route.stops)],{type:"application/gpx+xml"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="Plan-B-roteiro.gpx";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setMsg(e instanceof Error?e.message:"Exportação inválida");}}
 return <section className="panel" style={{padding:14,display:"grid",gap:9}}><h2>Planejar locais offline</h2><p className="small muted">Distâncias em linha geodésica entre pontos cadastrados; não são trajetos por ruas nem estimativas de tempo.</p>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:8}}><label>Local de referência<select className="input" style={{width:"100%"}} disabled={busy} value={center} onChange={e=>{setCenter(e.target.value);setNearby(null);}}><option value="">Escolher</option>{valid.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Raio em km<input className="input" style={{width:"100%"}} disabled={busy} value={radius} onChange={e=>{setRadius(e.target.value);setNearby(null);}}/></label><label>Categoria<select className="input" style={{width:"100%"}} disabled={busy} value={category} onChange={e=>{setCategory(e.target.value);setNearby(null);}}>{["Todos",...GEO_CATEGORIES].map(c=><option key={c}>{c}</option>)}</select></label></div>
 <button className="btn btn-accent" disabled={busy||!center} onClick={query}>Buscar locais próximos</button>
 {nearby&&<><strong>{nearby.total} locais próximos a {nearby.center.name} (até 100 exibidos)</strong><div style={{display:"grid",gap:5,maxHeight:210,overflow:"auto"}}>{nearby.items.map(p=><button className="chip" key={p.id} onClick={()=>onSelect(p.id)}>{p.name} · {p.category} · {p.km.toFixed(2)} km</button>)}</div></>}
 <h3>Roteiro de múltiplos pontos</h3><div style={{display:"grid",gap:5,maxHeight:180,overflow:"auto"}}>{valid.map(p=><label key={p.id}><input type="checkbox" disabled={busy||(!ids.includes(p.id)&&ids.length>=20)} checked={ids.includes(p.id)} onChange={e=>{setIds(old=>e.target.checked?[...old,p.id]:old.filter(i=>i!==p.id));setRoute(null);}}/> {p.name}</label>)}</div>
 {ids.map((id,i)=><div key={id} style={{display:"flex",gap:8,alignItems:"center"}}><span>{i+1}. {valid.find(p=>p.id===id)?.name}</span><button className="chip" disabled={busy||i===0} onClick={()=>move(i,-1)} aria-label="Subir ponto">↑</button><button className="chip" disabled={busy||i===ids.length-1} onClick={()=>move(i,1)} aria-label="Descer ponto">↓</button></div>)}
 <label><input type="checkbox" disabled={busy} checked={optimize} onChange={e=>{setOptimize(e.target.checked);setRoute(null);}}/> Sugerir ordem por vizinho mais próximo (não garante ótimo)</label><label><input type="checkbox" disabled={busy} checked={returnToStart} onChange={e=>{setReturn(e.target.checked);setRoute(null);}}/> Retornar ao início</label>
 <button className="btn btn-accent" disabled={busy||ids.length<2} onClick={plan}>Calcular roteiro</button>
 {route&&<><strong>{route.totalKm.toFixed(2)} km aproximados em linha geodésica</strong><ol>{route.stops.map((p,i)=><li key={i}>{p.name}{i>0?" · "+route.legs[i-1].km.toFixed(2)+" km":""}</li>)}</ol><button className="chip" onClick={download}>Exportar roteiro GPX</button></>}
 <p className="small muted" role="status">{busy?"Calculando…":msg}</p></section>;
}
type NetworkResult={reachable:boolean;totalKm:number|null;path:{id:string;lat:number;lon:number}[]};
type NetworkGraph={nodes:NetworkResult["path"];edges:{from:string;to:string;oneWay:boolean}[]};
type SavedNetwork={id:number;name:string;source:string;nodes:number;edges:number;updatedAt:string};
function NetworkDiagram({graph,result}:{graph:NetworkGraph;result:NetworkResult|null}){
 const canvas=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{const ctx=canvas.current?.getContext("2d");if(!ctx||!graph.nodes.length)return;
  const anchor=graph.nodes[0].lon,lat0=graph.nodes[0].lat,cos=Math.max(.01,Math.cos(lat0*Math.PI/180));
  const points=graph.nodes.map(n=>({id:n.id,x:((((n.lon-anchor)+540)%360)-180)*cos,y:n.lat-lat0})),xs=points.map(n=>n.x),ys=points.map(n=>n.y),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),scale=Math.min(560/Math.max(maxX-minX,1e-9),260/Math.max(maxY-minY,1e-9));
  const pos=new Map(points.map(n=>[n.id,{x:320+(n.x-(minX+maxX)/2)*scale,y:160-(n.y-(minY+maxY)/2)*scale}]));
  ctx.fillStyle="#172b35";ctx.fillRect(0,0,640,320);
  const line=(aId:string,bId:string,color:string,width:number,arrow=false)=>{const a=pos.get(aId),b=pos.get(bId);if(!a||!b)return;ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();if(arrow){const angle=Math.atan2(b.y-a.y,b.x-a.x),x=(a.x+b.x)/2,y=(a.y+b.y)/2;ctx.beginPath();ctx.moveTo(x-7*Math.cos(angle-.5),y-7*Math.sin(angle-.5));ctx.lineTo(x,y);ctx.lineTo(x-7*Math.cos(angle+.5),y-7*Math.sin(angle+.5));ctx.stroke();}};
  for(const e of graph.edges)line(e.from,e.to,"#65808b",1.3,e.oneWay);
  const route=result?.path??[],active=new Set(route.map(n=>n.id));for(let i=1;i<route.length;i++)line(route[i-1].id,route[i].id,"#47d7a2",4,true);
  for(const n of graph.nodes){const p=pos.get(n.id)!;ctx.fillStyle=active.has(n.id)?"#47d7a2":"#b7c7cc";ctx.beginPath();ctx.arc(p.x,p.y,active.has(n.id)?4:2.5,0,Math.PI*2);ctx.fill();if(graph.nodes.length<=35||n.id===route[0]?.id||n.id===route.at(-1)?.id){ctx.font="12px sans-serif";ctx.fillText(n.id,p.x+6,p.y-5);}}
 },[graph,result]);
 return <div><canvas ref={canvas} width={640} height={320} role="img" aria-label="Esquema da rede: setas de sentido único, caminho calculado em verde" style={{width:"100%",borderRadius:8}}/><p className="small muted">Esquema aproximado, sem mapa de ruas. Cinza: ligações; verde: caminho selecionado; setas: sentido.</p></div>;
}
function LocalNetworkRoute(){
 const [raw,setRaw]=useState(""),[graph,setGraph]=useState<NetworkGraph|null>(null),[start,setStart]=useState(""),[end,setEnd]=useState(""),[result,setResult]=useState<NetworkResult|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const lock=useRef(false);
 const [saved,setSaved]=useState<SavedNetwork[]>([]),[name,setName]=useState(""),[loaded,setLoaded]=useState<SavedNetwork|null>(null);
 async function refreshSaved(){setSaved(await api.post<SavedNetwork[]>("/api/geo-network-saved/list",{}));}
 useEffect(()=>{void task(refreshSaved);},[]);
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");setResult(null);try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Falha na rede");}finally{lock.current=false;setBusy(false);}}
 function demo(){setLoaded(null);setRaw(JSON.stringify({nodes:[{id:"A",lat:0,lon:0},{id:"B",lat:0,lon:.01},{id:"C",lat:.01,lon:.01}],edges:[{from:"A",to:"B",oneWay:false},{from:"B",to:"C",oneWay:true}]},null,2));setStart("A");setEnd("C");setResult(null);setGraph(null);}
 return <section className="panel" style={{padding:14,display:"grid",gap:8}}><h2>Rotas em rede local</h2><p className="small muted">Calcula o caminho mais curto pelas ligações da rede JSON, GeoJSON ou OSM XML que você fornece. Distâncias aproximadas por segmento; não verifica ruas, trânsito ou condições reais. GeoJSON conecta somente vértices com coordenadas idênticas; cruzamentos sem vértice compartilhado não são conectados. OSM: recorte de até 1 MiB, estradas compatíveis, vias de restrição omitidas; não é navegador de direção. Nenhum arquivo enviado à nuvem.</p>
 <div className="panel" style={{padding:10,display:"grid",gap:8}}><h3>Redes salvas no computador</h3><p className="small muted">Até 6 redes normalizadas, incluídas no backup JSON. Os arquivos de origem não são enviados ou armazenados.</p>
 {saved.map(r=><div key={r.id} style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}><strong>{r.name}</strong><span className="small muted">{r.source} · {r.nodes} nós · {r.edges} ligações</span><button className="chip" disabled={busy} onClick={()=>void task(async()=>{const v=await api.post<{graph:NetworkGraph;name:string;source:string}>("/api/geo-network-saved/load",{id:r.id});setLoaded(r);setRaw(JSON.stringify(v.graph));setGraph(v.graph);setName(v.name);setStart("");setEnd("");})}>Abrir</button><button className="chip" disabled={busy} onClick={()=>{if(confirm("Remover esta rede salva?"))void task(async()=>{await api.post("/api/geo-network-saved/remove",{id:r.id,confirmed:true});if(loaded?.id===r.id)setLoaded(null);await refreshSaved();});}}>Remover</button></div>)}
 <label>Nome da rede validada<input className="input" style={{width:"100%"}} maxLength={120} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label><button className="btn" disabled={busy||!graph||!name.trim()||!!loaded} onClick={()=>{if(confirm("Salvar esta rede validada localmente?"))void task(async()=>{const v=await api.post<{id:number;name:string;source:string;graph:NetworkGraph;updatedAt:string}>("/api/geo-network-saved/save",{name,raw,confirmed:true});setLoaded({id:v.id,name:v.name,source:v.source,nodes:v.graph.nodes.length,edges:v.graph.edges.length,updatedAt:v.updatedAt});await refreshSaved();setMsg("Rede salva.");});}}>Salvar rede validada</button></div>
 <label>Arquivo JSON, GeoJSON ou OSM de rede<input className="input" type="file" accept=".json,.geojson,.osm,.xml,application/json,application/geo+json,application/xml" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void task(async()=>{if(f.size>1024*1024)throw Error("Arquivo maior que 1 MiB");setRaw(await f.text());setLoaded(null);setGraph(null);setStart("");setEnd("");});}}/></label>
 <button className="chip" disabled={busy} onClick={()=>{if(!raw||confirm("Substituir pela rede fictícia?"))demo();}}>Carregar exemplo fictício</button>
 <label>Rede JSON, GeoJSON LineString com properties.oneWay, ou OSM XML 0.6<textarea className="input" style={{width:"100%"}} rows={5} value={raw} disabled={busy} onChange={e=>{setRaw(e.target.value);setLoaded(null);setResult(null);setGraph(null);setStart("");setEnd("");}}/></label>
 <button className="chip" disabled={busy||!raw} onClick={()=>void task(async()=>{setGraph(null);const g=await api.post<NetworkGraph>("/api/geo-network",{raw});setGraph(g);setStart(v=>g.nodes.some(n=>n.id===v)?v:"");setEnd(v=>g.nodes.some(n=>n.id===v)?v:"");})}>Validar rede e mostrar nós</button>
 {(loaded?.source==="osm"||raw.trimStart().startsWith("<"))&&<p className="small muted">Dados © OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">ODbL e atribuição</a>. Grafo esquemático; confirme as condições reais por outros meios.</p>}
 {graph&&<><strong>{graph.nodes.length} nós · {graph.edges.length} ligações</strong><NetworkDiagram graph={graph} result={result}/></>}
 <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>{(["start","end"] as const).map(k=><label key={k}>{k==="start"?"Nó inicial":"Nó final"}{graph?<select className="input" style={{width:"100%"}} value={k==="start"?start:end} disabled={busy} onChange={e=>{(k==="start"?setStart:setEnd)(e.target.value);setResult(null);}}><option value="">Selecionar</option>{graph.nodes.map(n=><option key={n.id} value={n.id}>{n.id} · {n.lat}, {n.lon}</option>)}</select>:<input className="input" style={{width:"100%"}} value={k==="start"?start:end} disabled={busy} onChange={e=>{(k==="start"?setStart:setEnd)(e.target.value);setResult(null);}}/>}</label>)}</div>
 <button className="btn btn-accent" disabled={busy||!raw||!start||!end} onClick={()=>void task(async()=>{setResult(await api.post<NetworkResult>("/api/geo-network",{raw,start,end}));})}>Calcular caminho na rede</button>
 {result&&(result.reachable?<><strong>{result.totalKm?.toFixed(2)} km · {result.path.length} nós</strong><ol style={{maxHeight:180,overflow:"auto"}}>{result.path.map(n=><li key={n.id}>{n.id} · {n.lat}, {n.lon}</li>)}</ol><button className="chip" disabled={result.path.length>21} onClick={()=>{if(confirm("Exportar coordenadas deste caminho?")){const url=URL.createObjectURL(new Blob([geoRouteGpx(result.path.map(n=>({name:n.id,latitude:n.lat,longitude:n.lon})))],{type:"application/gpx+xml"}));const a=document.createElement("a");a.href=url;a.download="Plan-B-rede-local.gpx";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}}>Exportar caminho GPX (até 21 nós)</button></>:<p>Nenhum caminho permitido entre estes nós.</p>)}
 <p role="status" className="small muted">{busy?"Calculando…":msg}</p></section>;
}
export default function Geografia(){
 const {go}=useApp();
 const [places,setPlaces]=useState<GeoPlace[]>([]),[cards,setCards]=useState<Card[]>([]),[selected,setSelected]=useState<number|null>(null),[draft,setDraft]=useState<Draft>(empty),[q,setQ]=useState(""),[category,setCategory]=useState("Todos"),[view,setView]=useState<GeoView>(world),[pick,setPick]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [transfer,setTransfer]=useState<TransferPreview|null>(null),[transferRaw,setTransferRaw]=useState(""),[transferSelected,setTransferSelected]=useState<number[]>([]);
 const [tab,setTab]=useState<"map"|"google">("map"),lock=useRef(false);
 const task=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Operação indisponível");}finally{lock.current=false;setBusy(false);}};
 async function refresh(){setPlaces(await api.get<GeoPlace[]>("/api/geoPlaces"));setCards(await api.get<Card[]>("/api/cards"));}
 useEffect(()=>{void task(refresh);},[]);
 const filtered=places.filter(p=>(category==="Todos"||p.category===category)&&[p.name,p.address,p.notes,p.category].join(" ").toLocaleLowerCase("pt-BR").includes(q.toLocaleLowerCase("pt-BR").trim()));
 const active=places.find(p=>p.id===selected);
 async function loadTransfer(file:File){
  setTransfer(null);setTransferRaw("");setTransferSelected([]);
  if(file.size>2*1024*1024)throw Error("Arquivo maior que 2 MiB.");
  const raw=await file.text(),preview=await api.post<TransferPreview>("/api/geo-transfer/preview",{raw});
  setTransferRaw(raw);setTransfer(preview);setTransferSelected(preview.items.filter(x=>x.status==="new").map(x=>x.index));
 }
 async function importTransfer(){
  if(!transfer||!transferSelected.length||!confirm("Importar os pontos selecionados ao mapa local? Locais existentes não serão alterados."))return;
  await task(async()=>{const r=await api.post<{imported:number}>("/api/geo-transfer/import",{raw:transferRaw,digest:transfer.digest,selected:transferSelected,confirmed:true});setTransfer(null);setTransferRaw("");setTransferSelected([]);await refresh();setMessage(r.imported+" pontos importados.");});
 }
 function exportTransfer(){
  const output=exportGeoJson(filtered);
  if(!output.features.length){setMessage("Não há pontos com coordenadas no filtro atual.");return;}
  const blob=new Blob([JSON.stringify(output,null,2)],{type:"application/geo+json"});
  if(output.features.length>500||blob.size>2*1024*1024){setMessage("Reduza o filtro a até 500 pontos e 2 MiB para exportar um arquivo reimportável.");return;}
  if(!confirm("Exportar "+output.features.length+" locais do filtro atual? O arquivo inclui nomes, posições, endereços e notas. Guarde-o em local privado."))return;
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download="Plan-B-locais.geojson";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function select(id:number){const p=places.find(x=>x.id===id);if(!p)return;setSelected(id);setDraft({name:p.name,category:p.category,address:p.address,lat:p.latitude==null?"":String(p.latitude),lon:p.longitude==null?"":String(p.longitude),notes:p.notes,cardId:p.cardId==null?"":String(p.cardId)});setPick(false);}
 function newPlace(){setSelected(null);setDraft(empty());setPick(false);}
 function patch<K extends keyof Draft>(key:K,value:Draft[K]){setDraft(old=>({...old,[key]:value}));}
 function focus(){if(active?.latitude!=null&&active.longitude!=null)setView({latitude:active.latitude,longitude:active.longitude,zoom:16});}
 function openMaps(action:"search"|"dir"){if(!active)return;try{const url=googleMapsUrl(active,action);if(confirm("Abrir Google Maps? O endereço ou coordenadas deste local serão enviados ao Google."))window.open(url,"_blank","noopener,noreferrer");}catch(e){setMessage(e instanceof Error?e.message:"Destino inválido");}}
 return <div style={{display:"grid",gap:16}}>
   <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
    <div><h1 className="display">Geografia e Google</h1><p className="muted">Locais pessoais, mapas e serviços externos</p></div>
    <div className="seg"><button className={tab==="map"?"on":""} onClick={()=>setTab("map")}><MapPin size={14}/> Mapa geográfico</button><button className={tab==="google"?"on":""} onClick={()=>setTab("google")}><Globe size={14}/> Google</button></div>
   </div>
   {tab==="map"?<>
    <LocalGeoPlanning places={places} onSelect={select}/>
    <LocalNetworkRoute/>
    <div className="panel" style={{padding:14,display:"grid",gap:8}}>
     <strong>Transferir locais · GeoJSON, GPX e KML</strong>
     <p className="muted small">Importe pontos GeoJSON WGS84, waypoints/pontos de roteiro GPX ou placemarks Point KML. Trilhas, polígonos e links externos não são importados. A prévia é local e não altera o mapa. Exporte os locais com coordenadas do filtro atual; os vínculos internos não são exportados.</p>
     <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><label className="small">Arquivo de locais <input className="input" type="file" accept=".geojson,.json,.gpx,.kml,application/geo+json,application/json,application/gpx+xml,application/vnd.google-earth.kml+xml" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void task(()=>loadTransfer(f));}}/></label><button className="btn" disabled={busy} onClick={exportTransfer}>Exportar locais filtrados</button></div>
     {transfer&&<>
      <p className="small muted">{transfer.total} elementos · {transfer.skipped} ignorados (inválidos ou não são pontos) · {transfer.items.filter(x=>x.status!=="new").length} duplicados/existentes · {transferSelected.length} selecionados.</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="chip" disabled={busy} onClick={()=>setTransferSelected(transfer.items.filter(x=>x.status==="new").map(x=>x.index))}>Selecionar novos</button><button className="chip" disabled={busy} onClick={()=>setTransferSelected([])}>Limpar seleção</button></div>
      <div style={{maxHeight:280,overflow:"auto",display:"grid",gap:5}}>{transfer.items.map(row=><label key={row.index} className="small" style={{display:"flex",gap:8,alignItems:"start",padding:"4px 0"}}><input type="checkbox" checked={transferSelected.includes(row.index)} disabled={busy||row.status!=="new"} onChange={e=>setTransferSelected(old=>e.target.checked?[...old,row.index]:old.filter(i=>i!==row.index))}/><span><strong>{row.place.name}</strong> · {row.place.latitude}, {row.place.longitude} · {row.place.category}<span className="muted"> {row.status==="existing"?"Já cadastrado":row.status==="duplicate"?"Repetido no arquivo":""}</span>{row.place.address&&<span className="muted" style={{display:"block"}}>{row.place.address}</span>}{row.place.notes&&<span className="muted" style={{display:"block",whiteSpace:"pre-wrap"}}>{row.place.notes}</span>}</span></label>)}</div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-accent" disabled={busy||!transferSelected.length} onClick={()=>void importTransfer()}>Importar selecionados</button><button className="btn" disabled={busy} onClick={()=>{setTransfer(null);setTransferRaw("");setTransferSelected([]);}}>Descartar prévia</button></div>
     </>}
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,320px),1fr))",gap:16,alignItems:"start"}}>
     <div className="panel" style={{padding:14,display:"grid",gap:10,minWidth:0}}>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><strong>{filtered.length} locais</strong><span className="muted small">{filtered.filter(p=>p.latitude!==null).length} com coordenadas</span><button className="chip" onClick={()=>setView(world)}><Globe size={14}/> Mundo</button><button className="chip" disabled={!active||active.latitude===null} onClick={focus}><LocateFixed size={14}/> Focar</button><button className="chip" disabled={view.zoom>=32} onClick={()=>setView(v=>({...v,zoom:Math.min(32,v.zoom*2)}))}><Plus size={14}/> Zoom</button><button className="chip" disabled={view.zoom<=1} onClick={()=>setView(v=>({...v,zoom:Math.max(1,v.zoom/2)}))}><Minus size={14}/></button></div>
      <MapCanvas places={filtered} selected={selected} view={view} pick={pick} onSelect={select} onPoint={(lat,lon)=>{setDraft(d=>({...d,lat:lat.toFixed(5),lon:lon.toFixed(5)}));setPick(false);}}/>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><input className="input" aria-label="Buscar locais" placeholder="Buscar locais" value={q} onChange={e=>setQ(e.target.value)}/><select className="input" aria-label="Filtrar categoria" value={category} onChange={e=>setCategory(e.target.value)}>{["Todos",...GEO_CATEGORIES].map(c=><option key={c}>{c}</option>)}</select></div>
      {filtered.length===0&&<p className="muted">Nenhum local encontrado.</p>}
      <div style={{display:"grid",gap:5,maxHeight:270,overflow:"auto"}}>{filtered.map(p=><button key={p.id} className="chip" style={{textAlign:"left",justifyContent:"space-between",whiteSpace:"normal",background:p.id===selected?"var(--accent-soft)":undefined}} onClick={()=>select(p.id)}><span><MapPin size={14}/> {p.name} · {p.category}</span><small className="muted">{p.latitude===null?"Sem posição":p.address||"Coordenadas"}</small></button>)}</div>
     </div>
     <div className="panel" style={{padding:14,display:"grid",gap:10,minWidth:0}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><strong>{selected?"Editar local":"Novo local"}</strong><button className="chip" disabled={busy} onClick={newPlace}><Plus size={14}/> Novo</button></div>
      <label>Nome<input className="input" style={{width:"100%"}} maxLength={160} value={draft.name} onChange={e=>patch("name",e.target.value)}/></label>
      <label>Categoria<select className="input" style={{width:"100%"}} value={draft.category} onChange={e=>patch("category",e.target.value)}>{GEO_CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Endereço<input className="input" style={{width:"100%"}} maxLength={500} value={draft.address} onChange={e=>patch("address",e.target.value)}/></label>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}><label>Latitude<input className="input" style={{width:"100%"}} inputMode="decimal" value={draft.lat} onChange={e=>patch("lat",e.target.value)}/></label><label>Longitude<input className="input" style={{width:"100%"}} inputMode="decimal" value={draft.lon} onChange={e=>patch("lon",e.target.value)}/></label></div>
      <button className="chip" onClick={()=>setPick(v=>!v)}>{pick?"Cancelar seleção":"Marcar coordenadas no mapa (aproximadas)"}</button>
      <label>Vincular a cartão<select className="input" style={{width:"100%"}} value={draft.cardId} onChange={e=>patch("cardId",e.target.value)}><option value="">Nenhum</option>{cards.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
      <label>Notas<textarea className="input" style={{width:"100%"}} maxLength={4000} rows={3} value={draft.notes} onChange={e=>patch("notes",e.target.value)}/></label>
      <button className="btn btn-accent" disabled={busy||!draft.name.trim()} onClick={()=>void task(async()=>{const body={name:draft.name.trim(),category:draft.category,address:draft.address,notes:draft.notes,cardId:draft.cardId?Number(draft.cardId):null,...coordinatePair(draft.lat,draft.lon)};const result=selected?await api.patch<GeoPlace>("/api/geoPlaces/"+selected,body):await api.post<GeoPlace>("/api/geoPlaces",body);await refresh();setSelected(result.id);setMessage("Local salvo.");})}><Save size={15}/> Salvar local</button>
      {active&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="chip" onClick={()=>openMaps("search")}><ExternalLink size={14}/> Abrir no Maps</button><button className="chip" onClick={()=>openMaps("dir")}><Navigation size={14}/> Rota</button>{active.cardId&&cards.find(c=>c.id===active.cardId)&&<button className="chip" onClick={()=>{const c=cards.find(x=>x.id===active.cardId)!;go({module:"mapas",spaceId:c.spaceId,cardId:c.id});}}>Abrir cartão</button>}<button className="chip" disabled={busy} onClick={()=>{if(confirm("Excluir somente este local?"))void task(async()=>{await api.del("/api/geoPlaces/"+active.id);newPlace();await refresh();setMessage("Local excluído.");});}}><Trash2 size={14}/> Excluir</button></div>}
      <p className="muted small" role="status">{busy?"Salvando/carregando…":message||"O endereço pode ser cadastrado sem coordenadas; não haverá marcador até informá-las."}</p>
     </div>
    </div>
   </>:<div className="panel" style={{padding:16,display:"grid",gap:12}}>
    <GoogleCalendar/>
    <h2>Serviços Google</h2><p className="muted">Atalhos oficiais abrem no navegador. A integração da agenda é opcional.</p>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:10}}>{services.map(([name,desc,url])=><a key={name} href={url} target="_blank" rel="noopener noreferrer" className="panel" style={{padding:12,display:"grid",gap:5,textDecoration:"none",color:"inherit"}}><strong>{name} <ExternalLink size={13}/></strong><span className="muted small">{desc}</span><span className="small">Abrir serviço</span></a>)}</div>
   </div>}
 </div>;
}
