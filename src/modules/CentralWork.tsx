import {useEffect,useRef,useState} from "react";
import {Activity,ArrowUpRight,Pause,Play,RefreshCw} from "lucide-react";
import {useApp} from "../store";

type QueueSummary={id:string;revision:number;model:string;createdAt:string;total:number;pending:number;done:number;error:number;stale:number;reviewable:number;retryable:number;outdated:number};
type VoiceSummary={ready:boolean;paused:boolean;automatic:boolean;language:string;active:boolean;counts:{queued:number;running:number;done:number;failed:number;cancelled:number};reviewed:number;unreviewed:number;deferred:string|null};
type WorkStatus={queue:QueueSummary|null;triageActive:boolean;localAiBusy:boolean;voiceActive:boolean;voice:VoiceSummary;autopilot:{enabled:boolean;nextAt:string|null;deferred:boolean;lastAt:string|null}};
async function localRequest<T>(path:string,signal:AbortSignal,body?:unknown):Promise<T>{
 const res=await fetch(path,{method:body===undefined?"GET":"POST",credentials:"same-origin",headers:body===undefined?undefined:{"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal});
 const data=await res.json();if(!res.ok)throw Error(data.error||"Central local indisponível");return data;
}
export default function CentralWork(){
 const {go}=useApp(),[status,setStatus]=useState<WorkStatus|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[running,setRunning]=useState(false),[voiceBusy,setVoiceBusy]=useState(false);
 const active=useRef(false),operation=useRef<AbortController|null>(null),poll=useRef<AbortController|null>(null),locked=useRef(false);
 async function refresh(){
  if(locked.current||poll.current)return;
  const c=new AbortController();poll.current=c;
  try{const value=await localRequest<WorkStatus>("/api/desktop-work",c.signal);if(active.current&&!c.signal.aborted){setStatus(value);setError("");}}
  catch(e){if(active.current&&!c.signal.aborted){setStatus(null);setError(e instanceof Error?e.message:"Central local indisponível");}}
  finally{if(poll.current===c)poll.current=null;}
 }
 useEffect(()=>{active.current=true;void refresh();const t=window.setInterval(()=>void refresh(),3000);return()=>{active.current=false;window.clearInterval(t);poll.current?.abort();poll.current=null;operation.current?.abort();};},[]);
 async function resume(){
  const q=status?.queue;if(!q||!q.pending||status?.localAiBusy||locked.current)return;
  if(!window.confirm("Retomar "+q.pending+" item(ns) no Ollama local ("+q.model+")? As sugestões serão salvas no banco. Nenhum cartão será alterado automaticamente."))return;
  locked.current=true;poll.current?.abort();poll.current=null;
  const c=new AbortController();operation.current=c;setRunning(true);setNotice("");setError("");
  try{
   let current:QueueSummary|null=q;
   while(current&&current.pending&&!c.signal.aborted){
    const r:{queue:QueueSummary|null}=await localRequest("/api/capture-hub/queue-step-summary",c.signal,{id:current.id,revision:current.revision,confirmed:true,localOnlyConfirmed:true});
    const next=r.queue;current=next;
    if(active.current&&!c.signal.aborted)setStatus(s=>s?{...s,queue:next}:s);
   }
   if(active.current&&!c.signal.aborted)setNotice("Fila processada. Abra o Hub para revisar as sugestões e falhas.");
  }catch(e){if(active.current&&!c.signal.aborted){setStatus(null);setNotice(e instanceof Error?e.message:"Fila não concluída");}}
  finally{
   if(operation.current===c){operation.current=null;locked.current=false;if(active.current){setRunning(false);if(c.signal.aborted)setNotice("Pausa solicitada. O progresso confirmado continua salvo.");void refresh();}}
  }
 }
 async function toggleVoice(){
  const current=status?.voice;if(!current||locked.current)return;
  const paused=!current.paused;
  if(!window.confirm(paused?"Pausar novos trabalhos de voz? A transcrição em andamento poderá terminar normalmente.":"Retomar a fila de voz local? A configuração automática e o idioma serão mantidos."))return;
  locked.current=true;poll.current?.abort();poll.current=null;
  const c=new AbortController();operation.current=c;setVoiceBusy(true);setNotice("");setError("");
  try{
   const v=await localRequest<VoiceSummary>("/api/voice/configure-summary",c.signal,{patch:{paused},expected:{paused:current.paused},confirmed:true});
   if(active.current&&!c.signal.aborted){setStatus(s=>s?{...s,voice:v,voiceActive:v.active}:s);setNotice(v.paused?"Novas transcrições pausadas.":"Fila de voz retomada; depende do motor local e dos recursos do computador.");}
  }catch(e){if(active.current&&!c.signal.aborted)setNotice(e instanceof Error?e.message:"Não foi possível alterar a fila de voz");}
  finally{if(operation.current===c){operation.current=null;locked.current=false;if(active.current){setVoiceBusy(false);void refresh();}}}
 }
 const q=status?.queue;
 const openHub=()=>go({module:"captura",triage:true});
 return <section className="panel" style={{marginBottom:16}}>
  <header className="panel-head"><h3><Activity size={17}/> Trabalhos do Núcleo</h3><button className="btn" disabled={running||voiceBusy} onClick={()=>void refresh()} aria-label="Atualizar trabalhos"><RefreshCw size={15}/></button></header>
  <div className="pad" style={{display:"grid",gap:12}}>
   {error&&<p role="alert">{error}</p>}
   {notice&&<p role="status">{notice}</p>}
   {!status&&!error&&<p className="muted" role="status">Consultando o servidor local…</p>}
   {status&&<>
    <div style={{display:"flex",gap:10,flexWrap:"wrap"}}><span className="chip">{running||status.triageActive?"Triagem em processamento":status.localAiBusy?"IA local ocupada":"IA local livre"}</span><span className="chip">{status.voiceActive?"Voz em transcrição":"Voz sem transcrição ativa"}</span><button className="chip" disabled={running||voiceBusy} onClick={()=>go({module:"autopilot"})}>{status.autopilot.enabled?"Autopilot ativo":"Autopilot desativado"}{status.autopilot.deferred?" · adiado":""} <ArrowUpRight size={12}/></button></div>
    <div style={{display:"grid",gap:6}}>
     <strong>Transcrição de áudio local</strong>
     <p className="small muted">{status.voice.ready?"Arquivos do motor encontrados":"Motor local não instalado"} · {status.voice.paused?"Novos trabalhos pausados":"Fila habilitada"} · {status.voice.automatic?"Novos áudios automáticos":"Inclusão manual"}</p>
     <p role="status" className="small">{status.voice.counts.queued} na fila · {status.voice.counts.running} em execução · {status.voice.counts.done} concluídas · {status.voice.counts.failed} falhas · {status.voice.counts.cancelled} canceladas</p>
     <p className="small muted">{status.voice.unreviewed} aguardando revisão · {status.voice.reviewed} revisadas{status.voice.deferred&&!status.voice.paused?" · "+status.voice.deferred:""}</p>
     <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={running||voiceBusy} onClick={()=>void toggleVoice()}>{status.voice.paused?<Play size={15}/>:<Pause size={15}/>} {status.voice.paused?"Retomar voz":"Pausar novos trabalhos de voz"}</button><button className="btn" disabled={running||voiceBusy} onClick={()=>go({module:"captura",voice:true})}>Abrir transcrições <ArrowUpRight size={14}/></button></div>
     <p className="small muted">Pausar a fila de voz não interrompe o áudio em andamento. A transcrição continua no servidor local mesmo ao mudar de tela.</p>
    </div>
    <div><strong>Fila de triagem</strong>{q?<><p className="small muted">{q.model} · {q.total} registros</p><progress aria-label="Progresso da fila" style={{width:"100%"}} value={q.total-q.pending} max={q.total}/><p className="small" role="status">{q.pending} pendentes · {q.done} concluídos · {q.error} falhas · {q.stale} ignorados por alteração</p><p className="small muted">{q.reviewable} sugestões atuais para revisar · {q.outdated} fontes desatualizadas (podem estar entre os estados acima)</p></>:<p className="muted small">Nenhuma fila salva. Crie uma no Hub de informações.</p>}</div>
   </>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn btn-accent" disabled={!status||!q?.pending||running||voiceBusy||status.localAiBusy} onClick={()=>void resume()}><Play size={15}/> Retomar fila</button>
    {running&&<button className="btn" onClick={()=>operation.current?.abort()}><Pause size={15}/> Pausar</button>}
    <button className="btn" disabled={running||voiceBusy} onClick={openHub}>Abrir fila no Hub <ArrowUpRight size={14}/></button>
   </div>
   <p className="small muted">A retomada é manual. Sair desta tela durante uma análise solicita sua interrupção; cada resultado já confirmado permanece no banco.</p>
  </div>
 </section>;
}
