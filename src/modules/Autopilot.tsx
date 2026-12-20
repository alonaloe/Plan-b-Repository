import {useEffect,useRef,useState} from "react";
import {Activity,Cloud,WifiOff,RefreshCw} from "lucide-react";
import {api} from "../api";
import {useApp} from "../store";

type Mode={mode:"offline"|"online";storage:"local";google:boolean;alpaca:boolean};
type Counts={overdue:number;dueSoon:number;pendingTransactions:number;unpaidWork:number;vehiclesExpired:number;vehiclesDueSoon:number;expiredRates:number};
type Report={at:string;trigger:"manual"|"scheduled";counts:Counts};
type Status={enabled:boolean;intervalMinutes:number;nextAt:string|null;history:Report[];lastError:string|null;deferred:{at:string;reasons:string[]}|null};
type Health={host:{at:string;platform:string;cores:number;cpuPercent:number|null;memoryFreeMiB:number;memoryTotalMiB:number;diskFreeMiB:number|null;serverRssMiB:number;serverUptimeSeconds:number;pressure:string[]};localAiBusy:boolean;autocontrol:{history:string;recent:{completed:number;blockedOrFailed:number;cancelled:number}}};
const reasons:Record<string,string>={cpu:"CPU muito ocupada",memory:"RAM livre baixa",disk:"Pouco espaço no disco"};
const gib=(v:number|null)=>v===null?"—":(v/1024).toFixed(1)+" GB";
const eventName="pb:desktop-mode";
const labels:Record<keyof Counts,string>={overdue:"Tarefas/eventos vencidos",dueSoon:"Prazos nos próximos 7 dias",pendingTransactions:"Lançamentos pendentes",unpaidWork:"Registros de trabalho não pagos",vehiclesExpired:"Registros de veículos vencidos",vehiclesDueSoon:"Veículos: próximos 7 dias",expiredRates:"Observações de taxas expiradas"};
const dt=(s:string)=>new Date(s).toLocaleString("pt-BR");
const panel={padding:16,display:"grid",gap:12,minWidth:0} as const;
function useMode(){
 const [mode,setMode]=useState<Mode|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);const lock=useRef(false);
 useEffect(()=>{let alive=true;async function read(){try{const v=await api.get<Mode>("/api/desktop-mode");if(alive)setMode(v);}catch{if(alive)setMode(null);}}
 const changed=(e:Event)=>setMode((e as CustomEvent<Mode>).detail);
 void read();const t=window.setInterval(()=>void read(),5000);window.addEventListener(eventName,changed);
 return()=>{alive=false;clearInterval(t);window.removeEventListener(eventName,changed);};},[]);
 async function change(next:Mode["mode"]){if(lock.current)return;lock.current=true;setBusy(true);setError("");try{const v=await api.post<Mode>("/api/desktop-mode",{mode:next,confirmed:true});setMode(v);window.dispatchEvent(new CustomEvent(eventName,{detail:v}));}catch(e){setError(e instanceof Error?e.message:"Não foi possível alternar");}finally{lock.current=false;setBusy(false);}}
 return {mode,busy,error,change};
}
export function DesktopModeBadge({compact}:{compact?:boolean}){
 const {mode,busy,error,change}=useMode();
 const online=mode?.mode==="online";
 return <button className={`net-badge ${online?"is-on":"is-off"} ${compact?"compact":""}`} disabled={!mode||busy} onClick={()=>void change(online?"offline":"online")} title={error||(online?"Serviços externos autorizados. Clique para voltar ao modo offline.":"Clique para autorizar os conectores online; os dados continuam locais.")}>
 {online?<Cloud size={12}/>:<WifiOff size={12}/>}<span>{busy?"Alternando…":error?"Erro ao alternar":!mode?"Desktop · …":online?"Online permitido":"Offline · ativar online"}</span></button>;
}
export default function Autopilot(){
 const {mode,busy:modeBusy,error:modeError,change}=useMode();
 const {go,openNucleo}=useApp();const [health,setHealth]=useState<Health|null>(null);
 const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");const lock=useRef(false);
 useEffect(()=>{let alive=true;async function read(){if(lock.current)return;try{const s=await api.get<Status>("/api/autopilot/status");if(alive)setStatus(s);try{const h=await api.get<Health>("/api/desktop-health");if(alive)setHealth(h);}catch{if(alive)setHealth(null);}}catch{if(alive)setError("Autopilot local indisponível.");}}void read();const timer=window.setInterval(()=>void read(),5000);return()=>{alive=false;clearInterval(timer);};},[]);
 async function act(fn:()=>Promise<Status>){if(lock.current)return;lock.current=true;setBusy(true);setError("");try{setStatus(await fn());}catch(e){setError(e instanceof Error?e.message:"Não foi possível concluir");}finally{lock.current=false;setBusy(false);}}
 const configure=(enabled:boolean,intervalMinutes:number)=>void act(()=>api.post<Status>("/api/autopilot/configure",{enabled,intervalMinutes,confirmed:true}));
 const latest=status?.history[0];
 return <div style={{display:"grid",gap:16,maxWidth:1100}}>
 <div><h1><Activity size={24}/> Autopilot</h1><p className="muted">Monitoramento local do Plan-B</p></div>
 <section className="panel" style={panel}>
 <h2>Computador local</h2>
 {health?<><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10}}>
 {[[health.host.cpuPercent===null?"A medir":health.host.cpuPercent+"%","CPU · "+health.host.cores+" lógicos"],[gib(health.host.memoryFreeMiB),"RAM livre de "+gib(health.host.memoryTotalMiB)],[gib(health.host.diskFreeMiB),"Disco livre"],[health.host.serverRssMiB+" MiB","Memória do servidor"]].map(([value,label])=><div className="panel" style={{padding:12}} key={label}><strong className="display" style={{fontSize:22}}>{value}</strong><div className="small muted">{label}</div></div>)}
 </div><span className="small muted">Servidor ativo há {Math.floor(health.host.serverUptimeSeconds/60)} min · IA local: {health.localAiBusy?"consulta em andamento":"sem consulta em andamento"} · Atualizado {dt(health.host.at)}</span>
 <strong>{health.host.pressure.length?health.host.pressure.map(x=>reasons[x]??x).join(" · "):"Sem pressão de recursos detectada"}</strong>
 <span className="small">AutoControl: {health.autocontrol.history==="available"?health.autocontrol.recent.completed+" concluídas · "+health.autocontrol.recent.blockedOrFailed+" bloqueadas/falhas · "+health.autocontrol.recent.cancelled+" canceladas (trecho recente)":"sem histórico disponível"}</span>
 <button className="chip" onClick={()=>openNucleo("status computador")}>Consultar Núcleo</button></>:<p className="small muted">Métricas do computador indisponíveis.</p>}
 <button className="btn" onClick={()=>go({module:"captura"})}>Capturar ideia por voz ou texto</button>
 </section>
 <section className="panel" style={panel}>
 <h2>Modo de conexão</h2>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
 <button className={`btn ${mode?.mode==="offline"?"btn-accent":""}`} disabled={!mode||modeBusy||mode.mode==="offline"} onClick={()=>void change("offline")}><WifiOff size={16}/> Offline</button>
 <button className={`btn ${mode?.mode==="online"?"btn-accent":""}`} disabled={!mode||modeBusy||mode.mode==="online"} onClick={()=>void change("online")}><Cloud size={16}/> Permitir online</button>
 </div>
 <strong>{mode?.mode==="online"?"Conectores online autorizados":mode?.mode==="offline"?"Conectores online bloqueados":"Verificando modo local…"}</strong>
 <p className="small muted">Dados sempre no SQLite deste PC. Online permite Google Agenda e Alpaca Paper após autorização individual; não confirma internet ou sincronização com Netlify. Offline encerra sessões locais e cancela consultas em andamento. Links manuais e outros programas do Windows não são bloqueados.</p>
 <span className="small">Google Agenda: {mode?.google?"sessão ativa":"sem sessão"} · Alpaca Paper: {mode?.alpaca?"sessão ativa":"sem sessão"}</span>
 {modeError&&<p role="alert">{modeError}</p>}
 </section>
 <section className="panel" style={panel}>
 <h2>Rotina de monitoramento</h2>
 <strong>{status?status.enabled?"Monitoramento ativo":"Monitoramento pausado":"Carregando…"}</strong>
 <label>Intervalo <select className="input" value={status?.intervalMinutes??15} disabled={!status||busy} onChange={e=>configure(status!.enabled,Number(e.target.value))}>{[5,15,60].map(n=><option key={n} value={n}>{n} minutos</option>)}</select></label>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
 <button className="btn btn-accent" disabled={!status||busy} onClick={()=>configure(!status!.enabled,status!.intervalMinutes)}>{status?.enabled?"Pausar rotina":"Ativar rotina"}</button>
 <button className="btn" disabled={!status||busy} onClick={()=>void act(()=>api.post<Status>("/api/autopilot/run",{confirmed:true}))}><RefreshCw size={16}/> Verificar agora</button></div>
 <span className="small muted">{status?.nextAt?"Próxima verificação: "+dt(status.nextAt):"Sem verificação programada"}. Só roda enquanto o servidor Desktop está aberto; não executa pagamentos ou comandos externos.</span>
 {status?.deferred&&<p role="status">Rotina adiada por uso de recursos: {status.deferred.reasons.map(x=>reasons[x]??x).join(" · ")}. Nova tentativa em até 1 minuto.</p>}
 {status?.lastError&&<p role="alert">{status.lastError}</p>}
 {error&&<p role="alert">{error}</p>}
 </section>
 {latest&&<section className="panel" style={panel}><h2>Última verificação</h2><span className="small muted">{dt(latest.at)}</span>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:10}}>
 {(Object.keys(labels) as (keyof Counts)[]).map(k=><div key={k} className="panel" style={{padding:12}}><strong className="display" style={{fontSize:28}}>{latest.counts[k]}</strong><div className="small muted">{labels[k]}</div></div>)}
 </div></section>}
 <section className="panel" style={panel}><h2>Histórico local</h2>{status?.history.length?status.history.map((r,i)=><div key={r.at+"-"+i} className="small" style={{display:"flex",gap:12,flexWrap:"wrap"}}><strong>{dt(r.at)}</strong><span>{r.trigger==="manual"?"Manual":"Programada"}</span><span className="muted">{r.counts.overdue} vencidos · {r.counts.pendingTransactions} lançamentos pendentes</span></div>):<p className="small muted">Nenhuma verificação registrada.</p>}</section>
 </div>;
}
