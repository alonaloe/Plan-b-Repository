import {useEffect,useRef,useState} from "react";
import {Activity,ArrowUpRight,Database,Pause,Play,RefreshCw} from "lucide-react";
import {useApp} from "../store";
import RecallSource from "./RecallSource";

type QueueSummary={id:string;revision:number;model:string;createdAt:string;total:number;pending:number;done:number;error:number;stale:number;reviewable:number;retryable:number;outdated:number};
type VoiceSummary={ready:boolean;paused:boolean;automatic:boolean;language:string;active:boolean;counts:{queued:number;running:number;done:number;failed:number;cancelled:number};reviewed:number;unreviewed:number;deferred:string|null};
type IndexQueue={id:string;revision:number;model:string;createdAt:string;sourceCount:number;origin:"manual"|"continuous";startPage:number;endPage:number;nextPage:number;total:number;done:number;pending:number;computed:number;reused:number};
type ContinuousIndex={enabled:boolean;model:string;completed:number;computed:number;reused:number;scanned:number;deferred:string|null;active:boolean};
type WorkStatus={historyContinuous:ContinuousIndex|null;historyIndex:IndexQueue|null;historyIndexActive:boolean;historyIndexEnabled:boolean;historyIndexDeferred:string|null;queue:QueueSummary|null;triageActive:boolean;localAiBusy:boolean;voiceActive:boolean;voice:VoiceSummary;autopilot:{enabled:boolean;nextAt:string|null;deferred:boolean;lastAt:string|null}};
async function localRequest<T>(path:string,signal:AbortSignal,body?:unknown):Promise<T>{
 const res=await fetch(path,{method:body===undefined?"GET":"POST",credentials:"same-origin",headers:body===undefined?undefined:{"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal});
 const data=await res.json();if(!res.ok)throw Error(data.error||"Central local indisponível");return data;
}
export default function CentralWork(){
 const {go}=useApp(),[status,setStatus]=useState<WorkStatus|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[running,setRunning]=useState(false),[voiceBusy,setVoiceBusy]=useState(false),[indexRunning,setIndexRunning]=useState(false);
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
 async function runIndex(action:"start"|"pause"|"clear"){
  const q=status?.historyIndex;if(!q||locked.current||status?.historyContinuous?.enabled)return;
  if(action==="start"&&(!q.pending||status?.historyIndexEnabled||status?.historyIndexActive))return;
  if(action==="clear"&&(status?.localAiBusy||status?.historyIndexEnabled))return;
  if(action!=="pause"&&!window.confirm(action==="clear"?"Descartar somente a fila de indexação? Os vetores e textos já salvos serão preservados.":"Autorizar o servidor local a preparar "+q.pending+" página(s) em segundo plano enquanto estiver aberto?"))return;
  locked.current=true;poll.current?.abort();poll.current=null;
  const c=new AbortController();operation.current=c;setIndexRunning(true);setNotice("");setError("");
  try{
   const body=action==="pause"?{id:q.id,confirmed:true}:action==="clear"?{id:q.id,revision:q.revision,confirmed:true}:{id:q.id,revision:q.revision,confirmed:true,localOnlyConfirmed:true};
   await localRequest("/api/history-index-queue/"+action,c.signal,body);
   if(active.current&&!c.signal.aborted)setNotice(action==="clear"?"Fila descartada; cache preservado.":action==="pause"?"Pausa solicitada. O cursor confirmado permanece salvo.":"Indexação em segundo plano autorizada.");
  }catch(e){if(active.current&&!c.signal.aborted)setNotice(e instanceof Error?e.message:"Operação indisponível");}
  finally{if(operation.current===c){operation.current=null;locked.current=false;if(active.current){setIndexRunning(false);void refresh();}}}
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
 const q=status?.queue,iq=status?.historyIndex;
 const openHub=()=>go({module:"captura",triage:true});
 return <section className="panel" style={{marginBottom:16}}>
  <header className="panel-head"><h3><Activity size={17}/> Trabalhos do Núcleo</h3><button className="btn" disabled={running||indexRunning||voiceBusy} onClick={()=>void refresh()} aria-label="Atualizar trabalhos"><RefreshCw size={15}/></button></header>
  <div className="pad" style={{display:"grid",gap:12}}>
   {error&&<p role="alert">{error}</p>}
   {notice&&<p role="status">{notice}</p>}
   {!status&&!error&&<p className="muted" role="status">Consultando o servidor local…</p>}
   {status&&<>
    <div style={{display:"flex",gap:10,flexWrap:"wrap"}}><span className="chip">{status.historyIndexActive?"Indexação em processamento":running||status.triageActive?"Triagem em processamento":status.localAiBusy?"IA local ocupada":"IA local livre"}</span><span className="chip">{status.voiceActive?"Voz em transcrição":"Voz sem transcrição ativa"}</span><button className="chip" disabled={running||indexRunning||voiceBusy} onClick={()=>go({module:"autopilot"})}>{status.autopilot.enabled?"Autopilot ativo":"Autopilot desativado"}{status.autopilot.deferred?" · adiado":""} <ArrowUpRight size={12}/></button></div>
    <AutopilotAlerts/>
    <RecurringObligations/>
    <PhysicalAcceptance/>
    <MamonPeriodReport/>
    <LocalTravelPlanning/>
    <CalendarFileImport/>
    <LocalVehicleCompare/>
    <div style={{display:"grid",gap:6}}>
     <strong>Transcrição de áudio local</strong>
     <p className="small muted">{status.voice.ready?"Arquivos do motor encontrados":"Motor local não instalado"} · {status.voice.paused?"Novos trabalhos pausados":"Fila habilitada"} · {status.voice.automatic?"Novos áudios automáticos":"Inclusão manual"}</p>
     <p role="status" className="small">{status.voice.counts.queued} na fila · {status.voice.counts.running} em execução · {status.voice.counts.done} concluídas · {status.voice.counts.failed} falhas · {status.voice.counts.cancelled} canceladas</p>
     <p className="small muted">{status.voice.unreviewed} aguardando revisão · {status.voice.reviewed} revisadas{status.voice.deferred&&!status.voice.paused?" · "+status.voice.deferred:""}</p>
     <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={running||indexRunning||voiceBusy} onClick={()=>void toggleVoice()}>{status.voice.paused?<Play size={15}/>:<Pause size={15}/>} {status.voice.paused?"Retomar voz":"Pausar novos trabalhos de voz"}</button><button className="btn" disabled={running||indexRunning||voiceBusy} onClick={()=>go({module:"captura",voice:true})}>Abrir transcrições <ArrowUpRight size={14}/></button></div>
     <p className="small muted">Pausar a fila de voz não interrompe o áudio em andamento. A transcrição continua no servidor local mesmo ao mudar de tela.</p>
    </div>
    <div><strong>Fila de indexação da memória</strong>{iq?<><p className="small muted">{iq.model} · {iq.sourceCount} consultas · páginas {iq.startPage}–{iq.endPage}</p><progress aria-label="Progresso da indexação" style={{width:"100%"}} value={iq.done} max={iq.total}/><p className="small" role="status">{iq.done}/{iq.total} páginas processadas · {iq.computed} vetores calculados · {iq.reused} reutilizados</p><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={!iq.pending||running||indexRunning||voiceBusy||status.historyIndexEnabled||status.historyIndexActive||status.historyContinuous?.enabled} onClick={()=>void runIndex("start")}><Play size={15}/> Retomar indexação</button>{status.historyIndexEnabled&&<button className="btn" disabled={running||indexRunning||voiceBusy} onClick={()=>void runIndex("pause")}><Pause size={15}/> Pausar indexação</button>}<button className="btn" disabled={running||indexRunning||voiceBusy||status.localAiBusy||status.historyIndexEnabled||status.historyContinuous?.enabled} onClick={()=>void runIndex("clear")}>Descartar fila</button></div><p role="status" className="small">{status.historyContinuous?.enabled?"Gerida pela indexação contínua":status.historyIndexEnabled?(status.historyIndexActive?"Processando lote":"Habilitada · aguardando execução"):status.historyIndexActive?"Pausando lote":iq.pending?"Pausada":"Concluída"}{status.historyIndexDeferred?" · "+status.historyIndexDeferred:""}</p><p className="small muted">A execução continua ao mudar de tela enquanto o servidor local estiver aberto. Após reiniciar o servidor, autorize a retomada. A contagem de páginas não garante permanência no cache limitado.</p></>:<p className="small muted">Crie uma fila em Memória pessoal, na pesquisa por significado das consultas arquivadas.</p>}</div>
    <ReviewedArchiveImport/>
    <ArchiveOptIn blocked={running||indexRunning||voiceBusy||status.localAiBusy||status.historyIndexEnabled||!!status.historyContinuous?.enabled}/>
    <HistoryCoverage unavailable={running||indexRunning||voiceBusy||status.localAiBusy} savedQueue={iq??null} continuous={status.historyContinuous} onQueued={()=>void refresh()}/>
    <div><strong>Fila de triagem</strong>{q?<><p className="small muted">{q.model} · {q.total} registros</p><progress aria-label="Progresso da fila" style={{width:"100%"}} value={q.total-q.pending} max={q.total}/><p className="small" role="status">{q.pending} pendentes · {q.done} concluídos · {q.error} falhas · {q.stale} ignorados por alteração</p><p className="small muted">{q.reviewable} sugestões atuais para revisar · {q.outdated} fontes desatualizadas (podem estar entre os estados acima)</p></>:<p className="muted small">Nenhuma fila salva. Crie uma no Hub de informações.</p>}</div>
   </>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn btn-accent" disabled={!status||!q?.pending||running||indexRunning||voiceBusy||status.localAiBusy} onClick={()=>void resume()}><Play size={15}/> Retomar fila</button>
    {running&&<button className="btn" onClick={()=>operation.current?.abort()}><Pause size={15}/> Pausar</button>}
    <button className="btn" disabled={running||indexRunning||voiceBusy} onClick={openHub}>Abrir fila no Hub <ArrowUpRight size={14}/></button>
   </div>
   <p className="small muted">A triagem é manual; sair desta tela durante a triagem solicita sua interrupção. A indexação autorizada em segundo plano continua enquanto o servidor estiver aberto.</p>
  </div>
 </section>;
}

type RecurringItem={id:string;title:string;spaceId:number;intervalDays:number;nextDate:string;enabled:boolean;revision:number;lastCreated:string|null};
type RecurringResult={items:RecurringItem[];autoEnabled:boolean;today:string;created?:number;remaining?:number;blocked?:{id:string;reason:string}[]};
function RecurringObligations(){
 const [result,setResult]=useState<RecurringResult|null>(null),[spaces,setSpaces]=useState<{id:number;name:string}[]>([]),[title,setTitle]=useState(""),[spaceId,setSpaceId]=useState(0),[firstDate,setFirstDate]=useState(""),[interval,setIntervalDays]=useState(7),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const op=useRef<AbortController|null>(null);useEffect(()=>()=>op.current?.abort(),[]);
 async function run(action:string,b?:unknown){
  if(op.current)return;
  const c=new AbortController();op.current=c;setBusy(true);setError("");setNotice("");
  try{const r=await localRequest<RecurringResult>("/api/autopilot-recurring/"+action,c.signal,b);if(c.signal.aborted)return;setResult(r);
   if(action==="list"){const p=await localRequest<{id:number;name:string}[]>("/api/spaces",c.signal);if(!c.signal.aborted){setSpaces(p);setSpaceId(p[0]?.id??0);setFirstDate(r.today);}}
   if(action==="create")setTitle("");
   if(action==="run")setNotice((r.created??0)+" obrigações criadas · "+(r.remaining??0)+" rotina(s) ainda com datas pendentes"+(r.blocked?.length?" · "+r.blocked.length+" sem mapa válido":""));
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Rotinas indisponíveis");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 function change(r:RecurringItem,action:string){if(!window.confirm(action==="remove"?"Remover a rotina? Obrigações anteriores serão preservadas.":action==="pause"?"Pausar a rotina?":"Retomar a rotina? Datas pendentes poderão ser geradas."))return;void run("change",{id:r.id,revision:r.revision,action,confirmed:true});}
 return <details className="panel" style={{padding:8}}><summary>Autopilot — obrigações recorrentes</summary>
  <p className="small muted">Cria tarefas locais ao meio-dia da data prevista. Intervalos em dias (30 dias não é mês civil). Com Autopilot programado ativo, gera vencimentos enquanto o servidor estiver em execução; após desligamento, recupera datas pendentes em lotes de até 30. Não efetua pagamentos nem outras ações externas.</p>
  <button className="btn" disabled={busy} onClick={()=>void run("list")}>Carregar rotinas</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {result&&<><p className="small">{result.autoEnabled?"Monitoramento programado ativo":"Monitoramento programado desligado; geração manual disponível"}</p>
   <form style={{display:"grid",gap:6}} onSubmit={e=>{e.preventDefault();if(window.confirm("Autorizar esta rotina a criar obrigações locais?"))void run("create",{title,spaceId,firstDate,intervalDays:interval,confirmed:true});}}>
    <label>Título<input className="input" maxLength={160} required disabled={busy} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Mapa<select className="input" disabled={busy} value={spaceId} onChange={e=>setSpaceId(Number(e.target.value))}>{spaces.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>
    <label>Primeira data<input className="input" type="date" min={result.today} required value={firstDate} disabled={busy} onChange={e=>setFirstDate(e.target.value)}/></label>
    <label>Repetir a cada<select className="input" value={interval} disabled={busy} onChange={e=>setIntervalDays(Number(e.target.value))}>{[1,7,14,30].map(n=><option key={n} value={n}>{n} dia(s)</option>)}</select></label>
    <button type="submit" className="btn" disabled={busy||!title.trim()||!spaceId||!firstDate}>Criar rotina</button>
   </form>
   {result.items.map(r=><article className="panel" style={{padding:8}} key={r.id}><strong>{r.title}</strong><p className="small">A cada {r.intervalDays} dias · próxima {r.nextDate} · {r.enabled?"ativa":"pausada"}</p><button className="btn" disabled={busy} onClick={()=>change(r,r.enabled?"pause":"resume")}>{r.enabled?"Pausar":"Retomar"}</button>{!r.enabled&&<button className="btn" disabled={busy} onClick={()=>change(r,"remove")}>Remover rotina</button>}</article>)}
   <button className="btn" disabled={busy||!result.items.some(r=>r.enabled)} onClick={()=>{if(window.confirm("Gerar até 30 ocorrências pendentes?"))void run("run",{confirmed:true});}}>Gerar vencimentos agora</button></>}
 </details>;
}
type FinanceCurrency={currency:string;assets:number;liabilities:number;recordedNet:number;credits:number;debits:number;flow:number;accountCount:number;oldestBalance:string|null;newestBalance:string|null};
type FinanceAccountReport={id:number;name:string;currency:string;kind:string;balanceCents:number;asOf:string;count:number;credits:number;debits:number;net:number};
type FinanceReport={from:string;to:string;currencies:FinanceCurrency[];accounts:FinanceAccountReport[]};
const money=(cents:number,currency:string)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency}).format(cents/100);
function MamonPeriodReport(){
 const today=new Date(),day=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
 const [from,setFrom]=useState(()=>day(new Date(today.getFullYear(),today.getMonth(),1))),[to,setTo]=useState(()=>day(today)),[report,setReport]=useState<FinanceReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const op=useRef<AbortController|null>(null);useEffect(()=>()=>op.current?.abort(),[]);
 async function load(){if(op.current)return;const c=new AbortController();op.current=c;setBusy(true);setReport(null);setError("");
  try{const r=await localRequest<FinanceReport>("/api/mamon-report",c.signal,{from,to});if(!c.signal.aborted)setReport(r);}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Relatório indisponível");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 function exportReport(){if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="Plan-B-Mamon-"+report.from+"-"+report.to+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <details className="panel" style={{padding:8}}><summary>Mamon — consolidação por moeda</summary>
  <p className="small muted">Saldos registrados e extratos importados são informações distintas. Não somamos moedas nem misturamos extratos com lançamentos manuais; transferências internas podem aparecer como entrada e saída. Não é saldo bancário em tempo real.</p>
  <label>Início<input type="date" className="input" value={from} disabled={busy} onChange={e=>{setFrom(e.target.value);setReport(null);}}/></label>
  <label>Fim<input type="date" className="input" value={to} disabled={busy} onChange={e=>{setTo(e.target.value);setReport(null);}}/></label>
  <button className="btn" disabled={busy||!from||!to||from>to} onClick={()=>void load()}>Consolidar registros locais</button>
  {error&&<p role="alert">{error}</p>}
  {report&&<><p className="small">Extratos: {report.from} a {report.to}</p>{report.currencies.length===0&&<p className="muted">Nenhuma conta cadastrada.</p>}
   {report.currencies.map(c=><article className="panel" style={{padding:8}} key={c.currency}><strong>{c.currency} · {c.accountCount} contas</strong><p>Ativos registrados: {money(c.assets,c.currency)} · passivos: {money(c.liabilities,c.currency)}</p><p>Diferença dos saldos cadastrados: {money(c.recordedNet,c.currency)}</p><p className="small muted">Datas dos saldos: {c.oldestBalance} a {c.newestBalance}</p><p>Extratos: entradas {money(c.credits,c.currency)} · saídas {money(c.debits,c.currency)} · líquido {money(c.flow,c.currency)}</p></article>)}
   <details><summary>Detalhamento por conta</summary>{report.accounts.map(a=><p className="small" key={a.id}><strong>{a.name}</strong> · {a.kind} · {money(a.balanceCents,a.currency)} em {a.asOf} · {a.count} movimentos · líquido {money(a.net,a.currency)}</p>)}</details>
   <button className="btn" onClick={exportReport}>Exportar relatório privado JSON</button></>}
 </details>;
}
type PlaceOption={id:number;name:string;latitude:number|null;longitude:number|null};
type GeoResult={method:string;distanceType:string;stops:{id:number;name:string;latitude:number;longitude:number}[];legs:{fromId:number;toId:number;km:number}[];totalKm:number};
type VehicleOption={id:number;title:string;kind:string;status:string};
type VehicleItem={id:number;title:string;kind:string;make:string;model:string;year:number|null;odometerKm:number|null;originalOdometer:number|null;originalUnit:string;amountCents:number|null;currency:string;date:string;status:string;relatedCount:number;knownCosts:{currency:string;kind:string;status:string;amountCents:number;count:number}[]};
function useLocalPlanning<T,R>(listPath:string,route:string){
 const [items,setItems]=useState<T[]>([]),[result,setResult]=useState<R|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const operation=useRef<AbortController|null>(null);useEffect(()=>()=>operation.current?.abort(),[]);
 async function run(body?:unknown){if(operation.current)return;const c=new AbortController();operation.current=c;setBusy(true);setError("");setResult(null);
  try{if(body===undefined){const r=await localRequest<T[]>(listPath,c.signal);if(!c.signal.aborted)setItems(r);}else{const r=await localRequest<R>(route,c.signal,body);if(!c.signal.aborted)setResult(r);}}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Consulta indisponível");}
  finally{if(operation.current===c){operation.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 return {items,result,setResult,busy,error,run};
}
function LocalTravelPlanning(){
 const {items,result,setResult,busy,error,run}=useLocalPlanning<PlaceOption,GeoResult>("/api/geoPlaces","/api/geo-plan");
 const [ids,setIds]=useState<number[]>([]),[optimize,setOptimize]=useState(false),[roundTrip,setRoundTrip]=useState(false);
 const available=items.filter(p=>p.latitude!==null&&p.longitude!==null);
 function change(next:number[]){setIds(next);setResult(null);}
 return <details className="panel" style={{padding:8}}><summary>Mapa — planejamento local de paradas</summary>
  <p className="small muted">Usa locais já cadastrados com coordenadas, sem internet. Distância em linha geodésica, não rota rodoviária, tempo de viagem ou navegação. A ordenação por proximidade é aproximada.</p>
  <button className="btn" disabled={busy} onClick={()=>{change([]);void run();}}>Carregar locais</button>
  {available.map(p=><label key={p.id} style={{display:"block"}}><input type="checkbox" checked={ids.includes(p.id)} disabled={busy||!ids.includes(p.id)&&ids.length>=20} onChange={e=>change(e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/> {p.name}{ids.includes(p.id)?" · parada "+(ids.indexOf(p.id)+1):""}</label>)}
  <label style={{display:"block"}}><input type="checkbox" checked={optimize} disabled={busy} onChange={e=>{setOptimize(e.target.checked);setResult(null);}}/> Ordenar por vizinho mais próximo (mantém a primeira parada)</label>
  <label style={{display:"block"}}><input type="checkbox" checked={roundTrip} disabled={busy} onChange={e=>{setRoundTrip(e.target.checked);setResult(null);}}/> Retornar ao primeiro local</label>
  <button className="btn" disabled={busy||ids.length<2} onClick={()=>void run({ids,optimize,returnToStart:roundTrip})}>Calcular percurso aproximado</button>
  {error&&<p role="alert">{error}</p>}
  {result&&<><strong>{result.totalKm.toLocaleString("pt-BR")} km em linha geodésica</strong><ol>{result.stops.map((p,i)=><li key={i}>{p.name}{i>0?" · "+result.legs[i-1].km.toLocaleString("pt-BR")+" km":""}</li>)}</ol></>}
 </details>;
}
function LocalVehicleCompare(){
 const {items,result,setResult,busy,error,run}=useLocalPlanning<VehicleOption,{items:VehicleItem[]}>("/api/vehicleRecords","/api/vehicle-compare");
 const [ids,setIds]=useState<number[]>([]);function change(next:number[]){setIds(next);setResult(null);}
 return <details className="panel" style={{padding:8}}><summary>Veículos — comparação de registros</summary>
  <p className="small muted">Compare seus veículos e anúncios cadastrados. Valores são registros manuais, não preços de mercado atuais. Custos vinculados são separados por moeda, tipo e status; não representam custo total de propriedade.</p>
  <button className="btn" disabled={busy} onClick={()=>{change([]);void run();}}>Carregar registros</button>
  {items.filter(r=>["veiculo","anuncio"].includes(r.kind)).map(r=><label style={{display:"block"}} key={r.id}><input type="checkbox" disabled={busy||!ids.includes(r.id)&&ids.length>=10} checked={ids.includes(r.id)} onChange={e=>change(e.target.checked?[...ids,r.id]:ids.filter(id=>id!==r.id))}/> {r.title} · {r.kind} · {r.status}</label>)}
  <button className="btn" disabled={busy||ids.length<2} onClick={()=>void run({ids})}>Comparar selecionados</button>
  {error&&<p role="alert">{error}</p>}{result?.items.map(r=><article className="panel" style={{padding:8}} key={r.id}><strong>{r.title}</strong><p>{r.make} {r.model} {r.year??""} · {r.status}</p><p>Valor registrado: {r.amountCents===null?"não informado":money(r.amountCents,r.currency)}{r.date?" · "+r.date:""}</p><p>Odômetro: {r.odometerKm===null?"não informado":r.originalOdometer+" "+r.originalUnit+" (≈ "+r.odometerKm+" km)"}</p><p className="small muted">{r.relatedCount} registros associados não arquivados</p>{r.knownCosts.map((c,i)=><p className="small" key={i}>{c.kind} · {c.status} · {c.count} registro(s) · {money(c.amountCents,c.currency)}</p>)}</article>)}
 </details>;
}
type CalendarPreview={digest:string;total:number;skipped:number;unsupported:number;items:{key:string;title:string;start:string;end:string;allDay:boolean;location:string;state:string}[]};
function CalendarFileImport(){
 const [spaces,setSpaces]=useState<{id:number;name:string}[]>([]),[spaceId,setSpaceId]=useState(0),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<CalendarPreview|null>(null),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
 const op=useRef<AbortController|null>(null),raw=useRef("");useEffect(()=>()=>{op.current?.abort();raw.current="";},[]);
 function clear(){setPreview(null);setSelected([]);raw.current="";}
 async function run(action:"spaces"|"preview"|"import"){
  if(op.current)return;if(action==="import"&&!window.confirm("Criar "+selected.length+" evento(s) locais? Não altera a agenda externa."))return;
  const c=new AbortController();op.current=c;setBusy(true);setError("");setNotice("");
  try{
   if(action==="spaces"){const r=await localRequest<{id:number;name:string}[]>("/api/spaces",c.signal);if(!c.signal.aborted){setSpaces(r);setSpaceId(r[0]?.id??0);clear();}}
   else if(action==="preview"){if(!file||file.size>2*1024*1024||!spaceId)throw Error("Escolha mapa e arquivo ICS de até 2 MiB");const text=await file.text();if(c.signal.aborted)return;const p=await localRequest<CalendarPreview>("/api/calendar-file/preview",c.signal,{raw:text,spaceId});if(!c.signal.aborted){raw.current=text;setPreview(p);setSelected(p.items.filter(e=>e.state==="new").map(e=>e.key));}}
   else{const r=await localRequest<{created:number}>("/api/calendar-file/import",c.signal,{raw:raw.current,spaceId,digest:preview?.digest,selected,confirmed:true});if(!c.signal.aborted){clear();setNotice(r.created+" eventos locais criados. Nenhuma agenda externa foi alterada.");}}
  }catch(e){if(!c.signal.aborted){clear();setError(e instanceof Error?e.message:"Importação indisponível");}}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 return <details className="panel" style={{padding:8}}><summary>Agenda — importar arquivo ICS offline</summary>
  <p className="small muted">Eventos de dia inteiro ou horários UTC explícitos com início e fim. Recorrências, horários com fuso local não resolvido e eventos ambíguos são ignorados, sem alteração da origem.</p>
  <button className="btn" disabled={busy} onClick={()=>void run("spaces")}>Carregar mapas</button>
  <label>Mapa de destino<select className="input" disabled={busy} value={spaceId} onChange={e=>{setSpaceId(Number(e.target.value));clear();}}><option value={0}>Escolha</option>{spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
  <input type="file" accept=".ics,.ical" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);clear();}}/>
  <button className="btn" disabled={busy||!file||!spaceId} onClick={()=>void run("preview")}>Revisar calendário</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {preview&&<><p className="small">{preview.total} eventos · {preview.skipped} inválidos/cancelados · {preview.unsupported} não suportados</p>{preview.items.map((e,i)=><label key={i} style={{display:"block"}}><input type="checkbox" checked={selected.includes(e.key)&&e.state==="new"} disabled={busy||e.state!=="new"} onChange={x=>setSelected(old=>x.target.checked?[...old,e.key]:old.filter(k=>k!==e.key))}/> {e.title} · {e.start} → {e.end} · {({new:"novo",existing:"já importado",conflict:"alterado na origem",repeated:"UID repetido"} as Record<string,string>)[e.state]}</label>)}
   <button className="btn" disabled={busy||!selected.length} onClick={()=>void run("import")}>Confirmar {selected.length} eventos</button></>}
 </details>;
}
const physicalSteps:Record<string,[string,string]>={
 install:["Instalação no Windows","Abra o pacote em uma pasta de teste e inicie o Plan-B pelo Launcher."],
 offlineRestart:["Reabertura sem internet","Crie uma nota fictícia, desligue a internet, feche e reabra. Verifique a nota."],
 upgrade:["Atualização sem perda","Faça backup. Atualize uma cópia de teste, abra e confira os registros anteriores."],
 backupRestore:["Backup e restauração","Com o servidor fechado, restaure um backup em pasta de teste e confira os registros."],
 localChat:["IA local","Com Ollama e modelo local instalados, faça uma pergunta fictícia sem internet."],
 semanticRecall:["Pesquisa semântica","Crie duas notas fictícias e pesquise por significado; confira a fonte."],
 voice:["Captura e voz","Grave um áudio de teste, transcreva com o motor local e confira o texto."],
 mobileCapture:["Captura no celular","Pareie o aparelho. Grave uma nota sem conexão, reconecte e confirme a entrega única."],
 mobileChat:["IA pelo celular","Com permissão específica, consulte o modelo do PC e confira a resposta."],
 mobileAlerts:["Pendências pelo celular","Autorize alertas, confira os títulos e revogue o aparelho; acesso deve ser recusado."],
 windowControl:["AutoControl do Windows","Use Bloco de Notas fictício: selecione alvo, teste foco/teclado e F12; confirme que janela diferente recusa entrada."],
 onlineOffline:["Alternância online/offline","Ative online, depois offline. Confira a desativação da ponte e dos conectores externos; dados locais permanecem."]
};
type PhysicalState="passed"|"failed"|"not_tested";
type PhysicalReport={version:string;revision:number;items:{id:string;state:PhysicalState;at:string|null}[];observations:{platform:string;networkMode:string;databaseReadable:boolean;voiceFilesDetected:boolean;bridgeActive:boolean};generatedAt:string;evidence:string};
function PhysicalAcceptance(){
 const [report,setReport]=useState<PhysicalReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const operation=useRef<AbortController|null>(null);
 useEffect(()=>()=>operation.current?.abort(),[]);
 async function run(id?:string,state?:PhysicalState){
  if(operation.current||id&&!report)return;
  if(id&&state==="passed"&&!window.confirm("Você executou este teste nesta versão e confirmou o resultado no aparelho real?"))return;
  const c=new AbortController();operation.current=c;setBusy(true);setError("");
  try{const r=await localRequest<PhysicalReport>("/api/physical-acceptance",c.signal,id?{id,state,confirmed:true,version:report?.version,revision:report?.revision}:undefined);if(!c.signal.aborted)setReport(r);}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Validação indisponível");}
  finally{if(operation.current===c){operation.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 function exportReport(){
  if(!report)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="Plan-B-validacao-"+report.version+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <details className="panel" style={{padding:8}}><summary>Validação no seu computador e telefone</summary>
  <p className="small muted">Roteiro de testes com dados fictícios. Resultados marcados pelo proprietário, separados de observações automáticas. Um novo pacote começa com testes não realizados. O arquivo exportado não inclui notas, conversas, chaves nem identificação da máquina.</p>
  <button className="btn" disabled={busy} onClick={()=>void run()}>Carregar roteiro</button>
  {error&&<p role="alert">{error}</p>}
  {report&&<><p className="small">{report.version} · {report.items.filter(i=>i.state==="passed").length}/{report.items.length} confirmados pelo proprietário</p>
   <p className="small muted">Observações: {report.observations.platform} · modo {report.observations.networkMode} · consulta SQLite {report.observations.databaseReadable?"responde":"falhou"} · arquivos de voz {report.observations.voiceFilesDetected?"detectados":"ausentes"} · ponte {report.observations.bridgeActive?"ativa":"inativa"}. Não comprovam funcionamento físico.</p>
   {report.items.map(i=><article className="panel" style={{padding:8}} key={i.id}><strong>{physicalSteps[i.id]?.[0]||i.id}</strong><p className="small muted">{physicalSteps[i.id]?.[1]}</p><label>Resultado<select className="input" disabled={busy} value={i.state} onChange={e=>void run(i.id,e.target.value as PhysicalState)}><option value="not_tested">Não testado</option><option value="passed">Funcionou</option><option value="failed">Falhou</option></select></label>{i.at&&<p className="small muted">{new Date(i.at).toLocaleString("pt-BR")}</p>}</article>)}
   <button className="btn" disabled={busy} onClick={exportReport}>Exportar relatório JSON</button></>}
 </details>;
}

type AlertItem={key:string;digest:string;kind:string;id:number;condition:string;title:string;when:string|null;snoozedUntil:string|null};
type AlertPage={total:number;snoozed:number;items:AlertItem[];nextOffset:number|null};
const alertLabels:Record<string,string>={overdue:"Obrigação atrasada",dueSoon:"Obrigação próxima",pendingTransactions:"Movimento pendente",unpaidWork:"Trabalho a receber",vehiclesExpired:"Prazo de veículo vencido",vehiclesDueSoon:"Prazo de veículo próximo",expiredRates:"Taxa desatualizada"};
type PilotRules={rules:{days:number;enabled:Record<string,boolean>};digest:string};
function AutopilotRules({onSaved,blocked}:{onSaved:()=>Promise<void>;blocked:boolean}){
 const [value,setValue]=useState<PilotRules|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const op=useRef<AbortController|null>(null);
 useEffect(()=>()=>op.current?.abort(),[]);
 async function run(save:boolean){
  if(op.current||blocked||save&&!value)return;
  if(save&&!window.confirm("Aplicar prioridades do Autopilot? Os dados originais permanecem intactos."))return;
  const c=new AbortController();op.current=c;setBusy(true);setError("");setNotice("");
  try{const v=await localRequest<PilotRules>("/api/autopilot/rules",c.signal,save?{...value,confirmed:true}:undefined);if(!c.signal.aborted){setValue(v);if(save){setNotice("Prioridades salvas.");await onSaved();}}}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Prioridades indisponíveis");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 return <details className="panel" style={{padding:8}}><summary>Configurar prioridades</summary>
  <p className="small muted">As condições desmarcadas não aparecem nos alertas atuais, nem nos próximos relatórios programados. Relatórios anteriores não são recalculados.</p>
  <button className="btn" disabled={busy||blocked} onClick={()=>void run(false)}>Carregar prioridades</button>
  {value&&<><label>Antecedência em dias (1–30)<input className="input" type="number" min={1} max={30} value={value.rules.days} disabled={busy} onChange={e=>setValue({...value,rules:{...value.rules,days:Number(e.target.value)}})}/></label>
   {Object.entries(value.rules.enabled).map(([key,enabled])=><label key={key} style={{display:"block"}}><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setValue({...value,rules:{...value.rules,enabled:{...value.rules.enabled,[key]:e.target.checked}}})}/> {alertLabels[key]||key}</label>)}
   <button className="btn btn-accent" disabled={busy||blocked||!Number.isInteger(value.rules.days)||value.rules.days<1||value.rules.days>30} onClick={()=>void run(true)}>Salvar prioridades</button></>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 </details>;
}
function AutopilotAlerts(){
 const [page,setPage]=useState<AlertPage|null>(null),[offset,setOffset]=useState(0),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const op=useRef<AbortController|null>(null);
 useEffect(()=>()=>op.current?.abort(),[]);
 async function load(signal:AbortSignal,o:number,visible:boolean){
  const r=await localRequest<AlertPage>("/api/autopilot/alerts",signal,{offset:o,showSnoozed:visible});
  if(!signal.aborted){setPage(r);setOffset(o);setShow(visible);}
 }
 async function run(fn:(signal:AbortSignal)=>Promise<void>){
  if(op.current)return;const c=new AbortController();op.current=c;setBusy(true);setError("");setNotice("");
  try{await fn(c.signal);}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Alertas indisponíveis");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 function change(a:AlertItem,minutes:number){
  if(!window.confirm(minutes?"Adiar apenas este alerta? O registro original não será alterado.":"Reativar este alerta?"))return;
  void run(async signal=>{await localRequest("/api/autopilot/review",signal,{key:a.key,digest:a.digest,minutes,confirmed:true});if(!signal.aborted){setNotice(minutes?"Alerta adiado.":"Alerta reativado.");await load(signal,0,show);}});
 }
 return <details className="panel" style={{padding:8}}>
  <summary>Pendências do Autopilot</summary>
  <p className="small muted">Consulta atual dos dados locais, mesmo com o monitoramento desligado. Adiar um alerta não paga, conclui nem modifica o registro; mudanças no registro reativam sua revisão.</p>
  <AutopilotRules blocked={busy} onSaved={async()=>{setPage(null);await run(signal=>load(signal,0,show));}}/>
  <button className="btn" disabled={busy} onClick={()=>void run(signal=>load(signal,0,show))}>Atualizar pendências</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {page&&<><p className="small" role="status">{page.total-page.snoozed} ativos · {page.snoozed} adiados</p>
   <label><input type="checkbox" checked={show} disabled={busy} onChange={e=>{const visible=e.target.checked;void run(signal=>load(signal,0,visible));}}/> Mostrar adiados</label>
   {page.items.length===0&&<p className="small muted">Nenhum alerta nesta página.</p>}
   {page.items.map(a=><article className="panel" key={a.key} style={{padding:8}}><strong>{a.title}</strong><p className="small muted">{alertLabels[a.condition]||a.condition} · registro #{a.id}{a.when?" · "+a.when:""}</p>
    {a.snoozedUntil?<><p className="small">Adiado até {new Date(a.snoozedUntil).toLocaleString("pt-BR")}</p><button className="btn" disabled={busy} onClick={()=>change(a,0)}>Reativar</button></>:<div style={{display:"flex",gap:5,flexWrap:"wrap"}}>{[[60,"1 hora"],[1440,"1 dia"],[10080,"7 dias"]].map(([minutes,label])=><button className="btn" key={minutes} disabled={busy} onClick={()=>change(a,Number(minutes))}>Adiar {label}</button>)}</div>}
   </article>)}
   <div style={{display:"flex",gap:8}}><button className="btn" disabled={busy||offset===0} onClick={()=>void run(signal=>load(signal,Math.max(0,offset-25),show))}>Anterior</button><button className="btn" disabled={busy||page.nextOffset===null} onClick={()=>void run(signal=>load(signal,page.nextOffset??0,show))}>Próxima</button></div></>}
 </details>;
}

type ReviewImport={digest:string;items:{index:number;title:string;source:string;length:number;existingId:number|null;duplicateOf:number|null}[];skipped:number;omittedParts:number;alternativeNodes:number;totalMessages:number};
function ReviewedArchiveImport(){
 const [format,setFormat]=useState<"structured"|"text-files">("text-files"),[source,setSource]=useState("Importação local"),[files,setFiles]=useState<File[]>([]),[preview,setPreview]=useState<ReviewImport|null>(null),[selected,setSelected]=useState<number[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const op=useRef<AbortController|null>(null),reviewData=useRef<unknown>(null);
 useEffect(()=>()=>{op.current?.abort();reviewData.current=null;},[]);
 function reset(){setPreview(null);reviewData.current=null;setSelected([]);setError("");setNotice("");}
 async function run(commit:boolean){
  if(op.current||!files.length||!source.trim()||commit&&(!preview||!selected.length))return;
  if(commit&&!window.confirm("Importar "+selected.length+" texto(s) exclusivamente para o armazenamento local?"))return;
  const c=new AbortController();op.current=c;setBusy(true);setError("");setNotice("");
  try{
   if(commit){
    const r=await localRequest<{imported:number;duplicates:number}>("/api/conversationArchives/review-import",c.signal,{format,source,data:reviewData.current,digest:preview?.digest,selected,confirmed:true});
    if(!c.signal.aborted){reset();setNotice(r.imported+" novos · "+r.duplicates+" duplicados. Escolha os arquivos na memória histórica se quiser indexá-los.");}
   }else{
    if(files.length>100||files.reduce((n,f)=>n+f.size,0)>8*1024*1024)throw Error("Selecione até 100 arquivos com total de até 8 MiB");
    let data:unknown;
    if(format==="structured"){if(files.length!==1)throw Error("Selecione um arquivo JSON");data=JSON.parse(await files[0].text());}
    else{const rows=[];for(const f of files){if(f.size>1024*1024||!/\.(md|txt)$/i.test(f.name))throw Error("Somente TXT ou MD de até 1 MiB");rows.push({title:f.name.slice(0,200),text:await f.text()});}data=rows;}
    if(c.signal.aborted)return;
    if(new TextEncoder().encode(JSON.stringify({data,source,format})).byteLength>11*1024*1024)throw Error("Conteúdo codificado grande demais; divida a seleção");
    const p=await localRequest<ReviewImport>("/api/conversationArchives/review-preview",c.signal,{format,source,data});
    if(!c.signal.aborted){reviewData.current=data;setPreview(p);setSelected(p.items.filter(r=>r.existingId===null&&r.duplicateOf===null).map(r=>r.index));}
   }
  }catch(e){if(!c.signal.aborted){reset();setError(e instanceof Error?e.message:"Importação não concluída");}}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 return <details className="panel" style={{padding:8}}><summary>Importar documentos e históricos privados</summary>
  <p className="small muted">Arquivos locais TXT/MD ou exportação JSON de conversas. Prévia sem gravação; textos permanecem inertes e não são enviados a modelos. Anexos não textuais não são importados.</p>
  <label>Formato<select className="input" value={format} disabled={busy} onChange={e=>{setFormat(e.target.value as typeof format);setFiles([]);reset();}}><option value="text-files">Documentos TXT/MD</option><option value="structured">Histórico JSON</option></select></label>
  <label>Origem<input className="input" value={source} maxLength={80} disabled={busy} onChange={e=>{setSource(e.target.value);reset();}}/></label>
  <input key={format} type="file" accept={format==="structured"?".json":".txt,.md"} multiple={format==="text-files"} disabled={busy} onChange={e=>{setFiles(Array.from(e.target.files??[]));reset();}}/>
  <button className="btn" disabled={busy||!files.length||!source.trim()} onClick={()=>void run(false)}>Revisar {files.length} arquivo(s)</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {preview&&<><p className="small">{preview.items.length} reconhecidos · {preview.items.filter(r=>r.existingId!==null||r.duplicateOf!==null).length} duplicatas · {preview.skipped} ignorados · {preview.omittedParts} partes omitidas · {preview.alternativeNodes} nós alternativos omitidos</p>
   {preview.items.map(r=><label key={r.index} style={{display:"block",overflowWrap:"anywhere"}}><input type="checkbox" checked={selected.includes(r.index)} disabled={busy} onChange={e=>setSelected(old=>e.target.checked?[...old,r.index]:old.filter(x=>x!==r.index))}/> {r.title} · {r.source} · {r.length} caracteres {r.existingId!==null?"· já importado":r.duplicateOf!==null?"· repetido neste lote":""}</label>)}
   <button className="btn btn-accent" disabled={busy||!selected.length} onClick={()=>void run(true)}>Confirmar selecionados ({selected.length})</button><button className="btn" disabled={busy} onClick={reset}>Descartar prévia</button></>}
 </details>;
}
type ImportArchive={id:number;title:string;source:string;digest:string;length:number;included:boolean};
type ImportArchivePage={items:ImportArchive[];nextBefore:number|null};
function ArchiveOptIn({blocked}:{blocked:boolean}){
 const [page,setPage]=useState<ImportArchivePage|null>(null),[cursors,setCursors]=useState<(number|null)[]>([null]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [selected,setSelected]=useState<number[]>([]);
 const op=useRef<AbortController|null>(null);
 useEffect(()=>()=>op.current?.abort(),[]);
 async function run(fn:(signal:AbortSignal)=>Promise<void>){
  if(op.current||blocked)return;const c=new AbortController();op.current=c;setBusy(true);setError("");setNotice("");
  try{await fn(c.signal);}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Arquivos indisponíveis");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 async function list(stack:(number|null)[],signal:AbortSignal){
  const r=await localRequest<ImportArchivePage>("/api/semantic-archive-optin/list",signal,{before:stack.at(-1)??null});
  if(!signal.aborted){setPage(r);setCursors(stack);setSelected([]);}
 }
 function load(stack:(number|null)[]){void run(signal=>list(stack,signal));}
 function change(item:ImportArchive){
  if(!window.confirm(item.included?"Retirar este arquivo da indexação histórica? Os vetores históricos serão eliminados, mas o arquivo original e os dados de pesquisa geral permanecem.":"Incluir este arquivo na indexação histórica local, sem duplicar o texto? O conteúdo poderá ser processado pelo modelo local quando a indexação for autorizada na Central."))return;
  void run(async signal=>{await localRequest("/api/semantic-archive-optin/configure",signal,{id:item.id,digest:item.digest,include:!item.included,confirmed:true});if(!signal.aborted){setNotice(item.included?"Arquivo retirado do índice histórico.":"Arquivo incluído. Autorize a indexação na Central.");await list(cursors,signal);}});
 }
 function batch(include:boolean){
  const refs=(page?.items??[]).filter(r=>selected.includes(r.id)).map(({id,digest,included})=>({id,digest,included}));
  if(!refs.length||!window.confirm((include?"Incluir":"Retirar")+" "+refs.length+" arquivo(s) do índice histórico local? Os originais serão preservados."))return;
  void run(async signal=>{const r=await localRequest<{selected:number;changed:number}>("/api/semantic-archive-optin/batch",signal,{refs,include,confirmed:true});if(!signal.aborted){setNotice(r.changed+" de "+r.selected+" escolhas atualizadas.");await list(cursors,signal);}});
 }
 return <details className="panel" style={{padding:8}}>
  <summary>Arquivos importados na memória histórica</summary>
  <p className="small muted">Escolha arquivos de conversas já importados. Inclui o registro original sem criar cópia; alteração do arquivo revoga a inclusão. A pesquisa geral continua disponível mesmo se retirar do índice histórico.</p>
  <button className="btn" disabled={blocked||busy} onClick={()=>load([null])}>Carregar arquivos importados</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {page&&<><p className="small">Página {cursors.length} · {page.items.length} arquivos</p>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={blocked||busy||!page.items.length} onClick={()=>setSelected(selected.length===page.items.length?[]:page.items.map(r=>r.id))}>{selected.length===page.items.length?"Limpar seleção":"Selecionar página"}</button><button className="btn" disabled={blocked||busy||!selected.length} onClick={()=>batch(true)}>Incluir selecionados ({selected.length})</button><button className="btn" disabled={blocked||busy||!selected.length} onClick={()=>batch(false)}>Retirar selecionados</button></div>
   {page.items.map(r=><article className="panel" style={{padding:8}} key={r.id}><label><input type="checkbox" checked={selected.includes(r.id)} disabled={blocked||busy} onChange={e=>setSelected(old=>e.target.checked?[...old,r.id]:old.filter(id=>id!==r.id))}/> <strong>{r.title}</strong></label><p className="small muted">{r.source} · {r.length} caracteres · {r.included?"Incluído":"Não incluído"}</p><RecallSource archiveId={r.id} cardId={null} spaceId={null}/><button className="btn" disabled={blocked||busy} onClick={()=>change(r)}>{r.included?"Retirar do índice histórico":"Incluir no índice histórico"}</button></article>)}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={blocked||busy||cursors.length===1} onClick={()=>load(cursors.slice(0,-1))}>Anterior</button><button className="btn" disabled={blocked||busy||page.nextBefore===null} onClick={()=>load([...cursors,page.nextBefore])}>Próxima</button></div></>}
 </details>;
}

type CoverageItem={id:number;title:string;digest:string;total:number;indexed:number;reusable:number;missing:number;maxPage:number;nextPage:number|null;pageCount:number;batchMissing:number;batchReusable:number;truncated:boolean};
type CoverageResult={totalSources:number;items:CoverageItem[];nextBefore:number|null;capacity:number;cacheCount:number};
type NextBatch={scanned:number;pages:number;totalSources:number;candidate:CoverageItem|null;nextBefore:number|null;capacity:number;cacheCount:number;mayEvict:boolean};
type CacheCapacity={count:number;bytes:number;capacity:number;choices:number[];maxVectorBytes:number};
function HistoryCoverage({unavailable,savedQueue,continuous,onQueued}:{unavailable:boolean;savedQueue:IndexQueue|null;continuous:ContinuousIndex|null;onQueued:()=>void}){
 const hasQueue=!!savedQueue,canResume=!!savedQueue&&savedQueue.origin==="continuous"&&savedQueue.pending>0;
 const [models,setModels]=useState<{name:string}[]>([]),[model,setModel]=useState(""),[result,setResult]=useState<CoverageResult|null>(null),[cursors,setCursors]=useState<(number|null)[]>([null]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [nextBatch,setNextBatch]=useState<NextBatch|null>(null),[capacity,setCapacity]=useState<CacheCapacity|null>(null),[capacityChoice,setCapacityChoice]=useState(4096);
 const op=useRef<AbortController|null>(null),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;op.current?.abort();};},[]);
 async function run(fn:(signal:AbortSignal)=>Promise<void>,allowBusy=false){
  if(op.current||unavailable&&!allowBusy)return;const c=new AbortController();op.current=c;setBusy(true);setError("");setNotice("");
  try{await fn(c.signal);}catch(e){if(mounted.current&&!c.signal.aborted)setError(e instanceof Error?e.message:"Consulta local indisponível");}
  finally{if(op.current===c){op.current=null;if(mounted.current)setBusy(false);}}
 }
 function loadModels(){void run(async signal=>{const r=await localRequest<{models:{name:string}[]}>("/api/local-ai/models",signal);if(signal.aborted)return;setModels(r.models);setModel(r.models.find(m=>m.name===savedQueue?.model)?.name??r.models[0]?.name??"");setResult(null);setNextBatch(null);setCursors([null]);if(!r.models.length)setNotice("Nenhum modelo local disponível.");});}
 function loadCoverage(stack:(number|null)[]){
  if(!model)return;
  void run(async signal=>{setResult(null);const r=await localRequest<CoverageResult>("/api/local-ai/semantic-history-coverage",signal,{model,before:stack.at(-1)??null,confirmed:true,localOnlyConfirmed:true});if(!signal.aborted){setCursors(stack);setResult(r);}});
 }
 function discover(before:number|null){
  if(!model)return;
  void run(async signal=>{setNextBatch(null);const r=await localRequest<NextBatch>("/api/local-ai/semantic-history-next",signal,{model,before,confirmed:true,localOnlyConfirmed:true});if(!signal.aborted)setNextBatch(r);});
 }
 function loadCapacity(){void run(async signal=>{const r=await localRequest<CacheCapacity>("/api/semantic-cache-capacity",signal);if(!signal.aborted){setCapacity(r);setCapacityChoice(r.capacity);}});}
 function saveCapacity(){
  if(!capacity||capacityChoice===capacity.capacity||capacityChoice<capacity.count||continuous?.enabled)return;
  if(!window.confirm("Definir capacidade local de "+capacityChoice+" vetores? Nenhum vetor será excluído por esta alteração."))return;
  void run(async signal=>{const r=await localRequest<CacheCapacity>("/api/semantic-cache-capacity",signal,{expected:capacity.capacity,capacity:capacityChoice,confirmed:true});if(!signal.aborted){setCapacity(r);setCapacityChoice(r.capacity);setResult(null);setNextBatch(null);setNotice("Capacidade salva localmente.");}});
 }
 function continuousAction(action:"start"|"pause"){
  if(action==="start"&&(!model||hasQueue&&(!canResume||savedQueue?.model!==model)||continuous?.enabled||unavailable))return;
  if(action==="pause"&&!continuous?.enabled)return;
  if(action==="start"&&!window.confirm("Autorizar o Núcleo a localizar e indexar consultas históricas, capturas incorporadas e arquivos importados incluídos continuamente enquanto o servidor local estiver aberto, usando "+model+"? Não haverá envio à nuvem; a operação para antes de descartar vetores antigos e exige nova autorização após reiniciar."))return;
  void run(async signal=>{
   const body=action==="start"?{model,confirmed:true,localOnlyConfirmed:true}:{confirmed:true};
   await localRequest("/api/history-index-continuous/"+action,signal,body);
   if(!signal.aborted){setNotice(action==="start"?"Indexação contínua autorizada.":"Pausa solicitada; fila atual preservada.");setNextBatch(null);setResult(null);onQueued();}
  },action==="pause");
 }
 function queue(item:CoverageItem,mayEvict=false){
  if(hasQueue||continuous?.enabled||item.nextPage===null||!item.pageCount||!model)return;
  if(!window.confirm("Criar uma fila local para "+item.title+", páginas "+item.nextPage+"–"+(item.nextPage+item.pageCount-1)+"? Nenhum texto será enviado à nuvem. A execução requer Retomar indexação."+(mayEvict?" Atenção: o cache pode descartar vetores anteriores para abrir espaço.":"")))return;
  void run(async signal=>{await localRequest("/api/history-index-queue/create",signal,{model,historyRefs:[{id:item.id,digest:item.digest}],page:item.nextPage,pageCount:item.pageCount,confirmed:true,localOnlyConfirmed:true});if(!signal.aborted){setNotice("Fila criada. Use Retomar indexação acima.");setResult(null);setNextBatch(null);onQueued();}});
 }
 const disabled=busy||unavailable||!!continuous?.enabled;
 const pageTotal=result?.items.reduce((n,r)=>n+r.total,0)??0,pageIndexed=result?.items.reduce((n,r)=>n+r.indexed,0)??0;
 return <section style={{borderTop:"1px solid var(--border)",paddingTop:10,display:"grid",gap:6}}>
  <strong>Cobertura da memória histórica</strong>
  <p className="small muted">Consulta local, sem gerar vetores ou transmitir textos. Mede consultas arquivadas do Núcleo, cópias do Hub e arquivos importados incluídos explicitamente, por modelo; não toda a memória. O cache compartilhado pode perder entradas ao atingir o limite.</p>
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={disabled} onClick={loadModels}>Carregar modelos locais</button>{models.length>0&&<select aria-label="Modelo de embeddings para cobertura" className="input" disabled={disabled} value={model} onChange={e=>{setModel(e.target.value);setResult(null);setNextBatch(null);setCursors([null]);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select>}<button className="btn" disabled={disabled||!model} onClick={()=>loadCoverage([null])}>Ver cobertura local</button><button className="btn btn-accent" disabled={disabled||!model} onClick={()=>discover(null)}>Localizar próximo lote pendente</button></div>
  <article className="panel" style={{padding:8,display:"grid",gap:6}}>
   <strong>Capacidade da memória semântica</strong>
   <button className="btn" disabled={disabled} onClick={loadCapacity}>Consultar capacidade local</button>
   {capacity&&<><p className="small">{capacity.count}/{capacity.capacity} vetores · {(capacity.bytes/1048576).toFixed(2)} MiB de vetores atualmente armazenados.</p><progress aria-label="Ocupação do cache semântico" value={capacity.count} max={capacity.capacity} style={{width:"100%"}}/>
   <label>Limite de vetores <select className="input" disabled={disabled} value={capacityChoice} onChange={e=>setCapacityChoice(Number(e.target.value))}>{capacity.choices.map(n=><option key={n} value={n} disabled={n<capacity.count}>{n.toLocaleString("pt-BR")}</option>)}</select></label>
   <p className="small muted">Até {(capacityChoice*4096*4/1048576).toFixed(0)} MiB de vetores no pior caso, além do banco, índices e backups. Aumentar o limite não altera os dados existentes; redução abaixo da ocupação é bloqueada.</p>
   <button className="btn" disabled={disabled||capacityChoice===capacity.capacity||capacityChoice<capacity.count} onClick={saveCapacity}>Salvar capacidade</button></>}
  </article>
  <article className="panel" style={{padding:8,display:"grid",gap:6}}>
   <strong>Indexação contínua local</strong>
   <p className="small muted">Localiza e processa consultas e capturas incorporadas pendentes em segundo plano enquanto o servidor estiver aberto, respeitando a pressão do computador e a prioridade da voz. Para antes de descartar vetores por falta de espaço. Não reinicia automaticamente.</p>
   {continuous&&<p className="small" role="status">{continuous.enabled?(continuous.active?"Processando":"Habilitada"):"Parada"} · {continuous.model} · {continuous.completed} lotes concluídos · {continuous.computed} vetores novos · {continuous.reused} reutilizados · {continuous.scanned} fontes inspecionadas (podem se repetir){continuous.deferred?" · "+continuous.deferred:""}</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{continuous?.enabled?<button className="btn" disabled={busy} onClick={()=>continuousAction("pause")}><Pause size={15}/> Pausar contínua</button>:<button className="btn btn-accent" disabled={disabled||!model||hasQueue&&(!canResume||savedQueue?.model!==model)} onClick={()=>continuousAction("start")}><Play size={15}/> {canResume?"Autorizar retomada contínua":"Autorizar indexação contínua"}</button>}</div>
   {!continuous?.enabled&&hasQueue&&<p className="small muted">{canResume?"Fila contínua preservada. Selecione o mesmo modelo ("+savedQueue?.model+") e autorize a retomada; os lotes confirmados não serão repetidos.":"Há uma fila salva. Retome-a manualmente ou descarte-a antes de iniciar o modo contínuo."}</p>}
  </article>
  {nextBatch&&<article className="panel" style={{padding:8,display:"grid",gap:6}}>
   <strong>Descoberta de lotes pendentes</strong>
   <p className="small muted">{nextBatch.scanned} fontes inspecionadas nesta busca · {nextBatch.totalSources} consultas no total · cache {nextBatch.cacheCount}/{nextBatch.capacity}. Prioridade para as mais recentes.</p>
   {nextBatch.candidate?<><strong>{nextBatch.candidate.title}</strong><p className="small">Páginas {nextBatch.candidate.nextPage}–{(nextBatch.candidate.nextPage??1)+nextBatch.candidate.pageCount-1} · {nextBatch.candidate.batchMissing} novos vetores · {nextBatch.candidate.batchReusable} reutilizáveis</p>
    {nextBatch.mayEvict&&<p role="alert" className="small">Cache próximo do limite: processar este lote poderá remover vetores antigos. Os textos originais serão preservados.</p>}
    <button className="btn" disabled={disabled||hasQueue} onClick={()=>queue(nextBatch.candidate!,nextBatch.mayEvict)}>Criar fila sugerida</button></>:nextBatch.nextBefore!==null?<><p className="small">Nenhuma pendência no trecho examinado. Há arquivos mais antigos a verificar.</p><button className="btn" disabled={disabled} onClick={()=>discover(nextBatch.nextBefore)}>Continuar procura</button></>:<p className="small">Nenhum lote pendente no trecho examinado. Consulte novamente a partir das fontes recentes após alterações.</p>}
   {hasQueue&&<p className="small muted">Descarte a fila atual antes de criar outra.</p>}
  </article>}
  {busy&&<><p role="status" className="small">Consultando…</p><button className="btn" onClick={()=>op.current?.abort()}>Cancelar consulta</button></>}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {result&&<>
   <p className="small">{result.totalSources} consultas no total · cache {result.cacheCount}/{result.capacity} vetores (compartilhado)</p>
   {pageTotal>0&&<progress aria-label="Cobertura dos arquivos desta página" style={{width:"100%"}} value={pageIndexed} max={pageTotal}/>}
   <p className="small" role="status">Nesta página: {pageIndexed}/{pageTotal} trechos registrados · {result.items.length} consultas · página {cursors.length}. Atualize após processar ou excluir fontes.</p>
   {result.items.map(item=><article key={item.id} className="panel" style={{padding:8}}>
    <strong>{item.title}</strong>
    <p className="small muted">{item.indexed}/{item.total} registrados · {item.reusable} vetores antigos reutilizáveis · {item.missing} sem vetor{item.truncated?" · cobertura limitada a 1.000 páginas":""}</p>
    {item.total>0&&<progress aria-label={"Cobertura de "+item.title} style={{width:"100%"}} value={item.indexed} max={item.total}/>}
    {item.nextPage!==null?<><p className="small">Próximo lote pendente: páginas {item.nextPage}–{item.nextPage+item.pageCount-1} de {item.maxPage}</p><button className="btn" disabled={disabled||hasQueue} onClick={()=>queue(item,item.batchMissing>Math.max(0,result.capacity-result.cacheCount))}>Criar fila deste lote</button></>:<p className="small muted">{item.total?"Todos os trechos desta fonte estão registrados nesta consulta.":"Nenhum trecho não vazio."}</p>}
   </article>)}
   {hasQueue&&<p className="small muted">Conclua ou descarte a fila atual antes de criar outra.</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={disabled||cursors.length===1} onClick={()=>loadCoverage(cursors.slice(0,-1))}>Anterior</button><button className="btn" disabled={disabled} onClick={()=>loadCoverage(cursors)}>Atualizar página</button><button className="btn" disabled={disabled||result.nextBefore===null} onClick={()=>loadCoverage([...cursors,result.nextBefore])}>Próxima</button></div>
  </>}
 </section>;
}

type BackupItem={id:string;createdAt:string|null;bytes:number|null;status:"unverified"|"unavailable"};
type BackupCatalog={available:boolean;total:number;items:BackupItem[]};
type BackupReceipt={id:string;valid:true;createdAt:string|null;bytes:number;sameInstance:boolean;inventory:{records:number;attachments:number;audio:number;attachmentBytes:number;conversations:number;voiceJobs:number;reviewedVoice:number;memoryLinks:number;profile:boolean}};
const backupDate=(date:string|null)=>date?new Date(date).toLocaleString("pt-BR"):"data indisponível";
export function CentralBackups(){
 const [catalog,setCatalog]=useState<BackupCatalog|null>(null),[selected,setSelected]=useState(""),[receipt,setReceipt]=useState<BackupReceipt|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const op=useRef<AbortController|null>(null),mounted=useRef(false);
 async function run(fn:(signal:AbortSignal)=>Promise<void>){
  if(op.current)return;const c=new AbortController();op.current=c;setBusy(true);setError("");setReceipt(null);
  try{await fn(c.signal);}catch(e){if(mounted.current&&!c.signal.aborted)setError(e instanceof Error?e.message:"Backup indisponível");}
  finally{if(op.current===c){op.current=null;if(mounted.current)setBusy(false);}}
 }
 function refresh(){return run(async signal=>{
  setCatalog(null);setSelected("");
  const value=await localRequest<BackupCatalog>("/api/backup-catalog",signal);
  if(mounted.current&&!signal.aborted){setCatalog(value);setSelected(value.items.find(i=>i.status==="unverified")?.id??"");}
 });}
 useEffect(()=>{mounted.current=true;void refresh();return()=>{mounted.current=false;op.current?.abort();op.current=null;};},[]);
 const item=catalog?.items.find(i=>i.id===selected);
 function verify(){if(!item||item.status!=="unverified"||!window.confirm("Verificar este backup local? Não serão restaurados nem alterados dados."))return;
  return run(async signal=>{const result=await localRequest<BackupReceipt>("/api/backup-catalog/verify",signal,{id:item.id,confirmed:true});if(mounted.current&&!signal.aborted)setReceipt(result);});
 }
 return <section className="panel" style={{marginBottom:16}}>
  <header className="panel-head"><h3><Database size={17}/> Backups e recuperação</h3><button className="btn" disabled={busy} onClick={()=>void refresh()} aria-label="Atualizar lista de backups"><RefreshCw size={15}/></button></header>
  <div className="pad" style={{display:"grid",gap:8}}>
   {error&&<p role="alert">{error}</p>}
   {busy&&<p role="status" className="small muted">Consultando ou verificando backup local…</p>}
   {catalog&&!catalog.available&&<p className="small muted">Catálogo indisponível fora da instalação Desktop padrão. Use o Launcher.</p>}
   {catalog?.available&&<><p className="small">{catalog.total} pasta(s) de backup encontrada(s). {catalog.total>20?"Exibindo as 20 mais recentes.":""}</p>
    {catalog.items.length===0?<p className="muted">Nenhum backup nesta instalação. Feche o servidor e use a opção 4 do Launcher para criar um.</p>:<>
     <label>Backup local<select className="input" value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);setReceipt(null);setError("");}}><option value="">Selecione</option>{catalog.items.map(b=><option key={b.id} value={b.id}>{backupDate(b.createdAt)} · {b.id.slice(-8)} · {b.status==="unavailable"?"Indisponível":"Não verificado"}</option>)}</select></label>
     {item&&item.bytes!==null&&<p className="small muted">{(item.bytes/1048576).toFixed(1)} MiB · data declarada no manifesto, ainda não validada.</p>}
     <button className="btn" disabled={busy||item?.status!=="unverified"} onClick={()=>void verify()}>Verificar integridade</button>
    </>}
   </>}
   {receipt&&<div role="status"><strong>Integridade verificada nesta consulta</strong><p className="small">{receipt.sameInstance?"Mesma instalação":"Outra instalação — restaure somente em pasta nova."}</p>
    <p className="small">{receipt.inventory.records} registros · {receipt.inventory.attachments} anexos · {receipt.inventory.audio} áudios · {receipt.inventory.voiceJobs} trabalhos de voz · {receipt.inventory.reviewedVoice} revisões · {receipt.inventory.conversations} conversas · {receipt.inventory.memoryLinks} vínculos · perfil {receipt.inventory.profile?"presente":"ausente"}</p>
   </div>}
   <p className="small muted">Verificação não substitui restauração nem garante autoria. Para criar ou restaurar, feche o Plan-B e use as opções 4 ou 5 do Launcher. Os backups SQLite não são criptografados.</p>
  </div>
 </section>;
}

type EncryptedPreview={digest:string;version:string;cards:number;conversations:number;profile:boolean};
export function CentralEncryptedPortable(){
 const [pass,setPass]=useState(""),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<EncryptedPreview|null>(null),[includeProfile,setIncludeProfile]=useState(false),[restoreProfile,setRestoreProfile]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const op=useRef<AbortController|null>(null);
 useEffect(()=>()=>op.current?.abort(),[]);
 async function run(action:"export"|"preview"|"import"){
  if(op.current||pass.length<12)return;
  if(action==="export"&&!window.confirm("Crie uma senha exclusiva. Sem ela, o arquivo não poderá ser recuperado. Exportar registros?"))return;
  if(action==="import"&&(!preview||!window.confirm("Importar registros na instalação atual? Os ajustes do arquivo também serão importados. Para conferir sem misturar dados, use uma instalação nova.")))return;
  const c=new AbortController();op.current=c;setBusy(true);setNotice("");
  try{
   if(action==="export"){
    const envelope=await localRequest<unknown>("/api/portable-encrypted/export",c.signal,{passphrase:pass,includeProfile,confirmed:true});
    if(c.signal.aborted)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(envelope)],{type:"application/json"}));
    try{const a=document.createElement("a");a.href=url;a.download="plan-b-portatil-protegido.json";a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
    setNotice("Arquivo protegido preparado. Guarde a senha separadamente.");
   }else{
    if(!file||file.size>12*1024*1024)throw Error("Selecione um arquivo protegido de até 12 MiB");
    const envelope:unknown=JSON.parse(await file.text());if(c.signal.aborted)return;
    if(action==="preview"){setPreview(null);setRestoreProfile(false);const p=await localRequest<EncryptedPreview>("/api/portable-encrypted/preview",c.signal,{passphrase:pass,envelope});if(!c.signal.aborted){setPreview(p);setNotice("Senha e integridade verificadas; nenhuma gravação. A validação dos registros ocorrerá na importação.");}}
    else{await localRequest("/api/portable-encrypted/import",c.signal,{passphrase:pass,envelope,digest:preview?.digest,restoreProfile,confirmed:true});if(!c.signal.aborted){setNotice("Importação concluída. Atualize as áreas afetadas.");setFile(null);setPreview(null);setRestoreProfile(false);}}
   }
  }catch(e){if(!c.signal.aborted)setNotice(e instanceof Error?e.message:"Operação indisponível");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted){setBusy(false);setPass("");}}}
 }
 return <section className="panel">
  <header className="panel-head"><h3><Database size={17}/> Arquivo portátil protegido</h3></header>
  <div className="panel-body" style={{display:"grid",gap:10}}>
   <p className="small muted">Registros JSON até 8 MiB, protegidos por senha. Não inclui anexos, áudio bruto ou todos os metadados locais; não substitui o backup SQLite. Sem recuperação da senha.</p>
   <label>Senha exclusiva (mínimo 12 caracteres)<input className="input" type="password" autoComplete="off" value={pass} disabled={busy} maxLength={256} onChange={e=>setPass(e.target.value)}/></label>
   <label><input type="checkbox" checked={includeProfile} disabled={busy} onChange={e=>setIncludeProfile(e.target.checked)}/> Incluir perfil pessoal na exportação</label>
   <button className="btn" disabled={busy||pass.length<12} onClick={()=>void run("export")}>Exportar arquivo protegido</button>
   <label>Arquivo para restaurar<input className="input" type="file" accept=".json,application/json" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);setPreview(null);setRestoreProfile(false);}}/></label>
   <button className="btn" disabled={busy||!file||pass.length<12} onClick={()=>void run("preview")}>Verificar senha e integridade</button>
   {preview&&<><p className="small">Versão {preview.version} · {preview.cards} cartões · {preview.conversations} conversas · perfil {preview.profile?"presente":"ausente"}. Digite novamente a senha para importar.</p>
    {preview.profile&&<label><input type="checkbox" checked={restoreProfile} disabled={busy} onChange={e=>setRestoreProfile(e.target.checked)}/> Restaurar perfil (substitui o perfil atual)</label>}
    <button className="btn" disabled={busy||pass.length<12} onClick={()=>void run("import")}>Confirmar importação</button></>}
   {notice&&<p role="status" className="small">{notice}</p>}
  </div>
 </section>;
}
