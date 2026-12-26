import {useEffect,useRef,useState} from "react";
import {MapPin,Globe,Plus,Search,ExternalLink,Navigation,Save,Trash2,Minus,LocateFixed} from "lucide-react";
import {api,type Card} from "../api";
import GoogleCalendar from "./GoogleCalendar";
import {useApp} from "../store";
import {GEO_CATEGORIES,coordinatePair,exportGeoJson,googleMapsUrl,projectGeo,unprojectGeo,type GeoPlace,type GeoView} from "../geo";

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
    <div className="panel" style={{padding:14,display:"grid",gap:8}}>
     <strong>Transferir locais · GeoJSON</strong>
     <p className="muted small">Importe pontos WGS84 (longitude, latitude) de um arquivo. A prévia é local e não altera o mapa. Exporte os locais com coordenadas do filtro atual; os vínculos internos não são exportados.</p>
     <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><label className="small">Arquivo GeoJSON <input className="input" type="file" accept=".geojson,.json,application/geo+json,application/json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void task(()=>loadTransfer(f));}}/></label><button className="btn" disabled={busy} onClick={exportTransfer}>Exportar locais filtrados</button></div>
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
