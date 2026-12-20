import {useEffect,useRef,useState} from "react";
import {Calendar,ExternalLink,RefreshCw,Save,Link2,Unlink} from "lucide-react";
import {api,type Card} from "../api";
import {useApp} from "../store";

type Status={connected:boolean;pending:boolean;expiresAt:string|null;lastRead:string|null;hasMore:boolean;busy:boolean};
type Event={key:string;title:string;start:string;end:string;allDay:boolean;location:string};
type Space={id:number;name:string};
const base="/api/google-calendar/";
const format=(value:string,allDay:boolean)=>allDay?value.split("-").reverse().join("/"):new Date(value).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});

export default function GoogleCalendar(){
 const {go}=useApp();
 const [status,setStatus]=useState<Status|null>(null),[auth,setAuth]=useState(""),[file,setFile]=useState<File|null>(null),[events,setEvents]=useState<Event[]>([]),[spaces,setSpaces]=useState<Space[]>([]),[space,setSpace]=useState(""),[more,setMore]=useState(false),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false),[saved,setSaved]=useState<Record<string,Card>>({});
 const lock=useRef(false),input=useRef<HTMLInputElement>(null);
 async function refresh(){const s=await api.get<Status>(base+"status");setStatus(s);if(s.connected||!s.pending)setAuth("");if(!s.connected){setEvents([]);setSaved({});setMore(false);}return s;}
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Operação indisponível");try{await refresh();}catch{}}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{void task(async()=>{await refresh();const list=await api.get<Space[]>("/api/spaces");setSpaces(list);setSpace(String(list[0]?.id??""));});},[]);
 useEffect(()=>{if(!status?.pending&&!status?.connected)return;const timer=window.setInterval(()=>{if(!lock.current)void refresh().catch(()=>{});},3000);return()=>clearInterval(timer);},[status?.pending,status?.connected]);
 return <section className="panel" style={{padding:14,display:"grid",gap:12}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}><div><h2><Calendar size={19}/> Google Agenda</h2><p className="muted small">Conecte sua agenda principal e copie compromissos para o Plan-B.</p></div><strong className="small">{status?.connected?"Conectado":status?.pending?"Aguardando autorização":"Desconectado"}</strong></div>
  {!status?.connected&&<>
   <p className="small muted">No Google Cloud Console, habilite Google Calendar API e crie um cliente OAuth do tipo Aplicativo para computador. Selecione aqui o JSON baixado. As credenciais e o token não são gravados.</p>
   <a className="chip" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">Configurar no Google Cloud <ExternalLink size={14}/></a>
   <label>Credenciais OAuth (JSON)<input ref={input} className="input" type="file" accept=".json,application/json" onChange={e=>setFile(e.target.files?.[0]??null)} style={{width:"100%"}}/></label>
   <button className="btn btn-accent" disabled={busy||!file} onClick={()=>void task(async()=>{if(!file||file.size>64000)throw Error("Arquivo de credenciais inválido ou grande demais");let credentials:unknown;try{credentials=JSON.parse(await file.text());}catch{throw Error("JSON de credenciais inválido");}const r=await api.post<{url:string}>(base+"connect",{confirmed:true,credentials});setFile(null);if(input.current)input.current.value="";setAuth(r.url);setStatus(await api.get<Status>(base+"status"));})}><Link2 size={15}/> Preparar conexão</button>
   {auth&&<a className="btn btn-accent" href={auth} target="_blank" rel="noopener noreferrer">Autorizar no Google <ExternalLink size={15}/></a>}
   {status?.pending&&<p className="small muted">Conclua a autorização no navegador em até 5 minutos e volte para esta tela.</p>}
  </>}
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
   <button className="chip" disabled={busy} onClick={()=>void task(async()=>{await refresh();})}><RefreshCw size={14}/> Atualizar estado</button>
   {status?.connected&&<button className="btn btn-accent" disabled={busy} onClick={()=>void task(async()=>{const r=await api.post<{events:Event[];hasMore:boolean}>(base+"events",{confirmed:true});setEvents(r.events);setMore(r.hasMore);setMsg(r.events.length?"Eventos carregados.":"Nenhum compromisso nos próximos 30 dias.");})}><Calendar size={15}/> Consultar próximos 30 dias</button>}
   {(status?.connected||status?.pending)&&<button className="chip" disabled={busy} onClick={()=>void task(async()=>{const r=await api.post<{revoked:boolean|null}>(base+"disconnect",{confirmed:true});await refresh();setMsg(r.revoked===false?"Sessão local encerrada. Revogue o acesso também na sua Conta Google.":"Sessão encerrada.");})}><Unlink size={14}/> Desconectar</button>}
  </div>
  {status?.connected&&<p className="muted small">Somente leitura · acesso temporário até {status.expiresAt?format(status.expiresAt,false):"expirar"} · reconecte após reiniciar o servidor.</p>}
  {events.length>0&&<>
   <label>Mapa de destino dos cartões<select className="input" style={{width:"100%"}} value={space} onChange={e=>setSpace(e.target.value)}>{spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   {more&&<p className="small muted">Exibindo a primeira página (até 250 eventos).</p>}
   <div style={{display:"grid",gap:8,maxHeight:450,overflowY:"auto"}}>{events.map(e=><div key={e.key} className="panel" style={{padding:10,display:"grid",gap:5}}>
    <strong>{e.title}</strong><span className="small muted">{format(e.start,e.allDay)} — {format(e.end,e.allDay)}{e.allDay?" · dia inteiro (fim exclusivo)":""}</span>{e.location&&<span className="small">{e.location}</span>}
    {saved[e.key]?<button className="chip" onClick={()=>go({module:"mapas",spaceId:saved[e.key].spaceId,cardId:saved[e.key].id})}>Abrir cartão local</button>:<button className="chip" disabled={busy||!space} onClick={()=>void task(async()=>{const r=await api.post<{card:Card;duplicate:boolean}>(base+"import",{confirmed:true,key:e.key,spaceId:Number(space)});setSaved(s=>({...s,[e.key]:r.card}));setMsg(r.duplicate?"Este evento já possui um cartão local.":"Cópia local salva.");})}><Save size={14}/> Copiar ao Plan-B</button>}
   </div>)}</div>
  </>}
  <p role="status" className="small muted">{busy?"Processando…":msg||"Os cartões copiados ficam disponíveis offline; alterações na agenda não atualizam as cópias."}</p>
 </section>;
}
