import {useEffect,useRef,useState} from "react";
import {Mic,Square,Save,Paperclip,NotebookPen,Inbox} from "lucide-react";
import {api,type Card} from "../api";
import {useApp} from "../store";
import MobileBridge from "./MobileBridge";
import VoicePanel from "./VoicePanel";
import CaptureOrganizer from "./CaptureOrganizer";
import PersonalRecall from "./PersonalRecall";
import RecallSource from "./RecallSource";
import {MAX_TRIAGE_ITEMS,type TriageTarget} from "./hub-triage";
type Attachment={id:number;name:string;mime:string;size:number};
type Captured={card:Card;attachments:Attachment[];duplicate?:boolean};
const categories=["Ideia","Trabalho","Família","Projeto","Pessoal","Outro"];
const formats=["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4","audio/webm"];
const types=["audio/webm","audio/ogg","audio/mp4","audio/wav"];
const max=5*1024*1024;
const panel={padding:16,display:"grid",gap:12,minWidth:0} as const;
const toBase64=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(Error("Não foi possível ler o áudio"));r.onload=()=>resolve(String(r.result).split(",")[1]);r.readAsDataURL(blob);});
type HubState="pendente"|"estudar"|"guardar"|"arquivado";
type HubItem={id:number;title:string;text:string;createdAt:string;spaceId:number;spaceName:string;category:string;hasAudio:boolean;importOrigin:string|null;links:number;digest:string;state:HubState;topic:string;note:string};
type HubAnalysis={id:number;digest:string;model:string;text:string;truncated:boolean;inputTruncated:boolean;duplicates:{count:number;ids:number[]};related?:{method:"lexical";scanned:number;total:number;items:{id:number;title:string;shared:number}[]};externalVerified:false};
type SavedTriageItem=TriageTarget&{title:string;status:"pending"|"done"|"error"|"stale";fresh:boolean;answer?:HubAnalysis;message?:string};
type SavedTriageQueue={id:string;revision:number;model:string;createdAt:string;items:SavedTriageItem[]};
type QueueResponse={queue:SavedTriageQueue|null};
type HubResult={counts:Record<HubState|"todos",number>;total:number;page:number;items:HubItem[];spaces:{id:number;name:string}[]};
const hubLabels={pendente:"A avaliar",estudar:"Estudar",guardar:"Guardar",arquivado:"Arquivado",todos:"Todos"};
type BatchFormat="lines"|"blocks"|"json";
type BatchPreview={digest:string;origin:string;duplicatesInBatch:number;items:{key:string;text:string;existingId:number|null}[]};
function BatchImport({onImported}:{onImported:()=>void}){
 const [origin,setOrigin]=useState(""),[format,setFormat]=useState<BatchFormat>("blocks"),[raw,setRaw]=useState(""),[preview,setPreview]=useState<BatchPreview|null>(null),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 const lock=useRef(false);
 function reset(){setPreview(null);setSelected([]);setMessage("");setError("");}
 async function readFile(file:File){
  if(lock.current)return;reset();if(file.size>512*1024){setError("Arquivo maior que 512 KiB.");return;}
  lock.current=true;setBusy(true);
  try{
   const name=file.name.toLowerCase();if(!name.endsWith(".txt")&&!name.endsWith(".json"))throw Error("Escolha TXT ou JSON.");
   const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());setRaw(text);setFormat(name.endsWith(".json")?"json":"blocks");
   if(!origin.trim())setOrigin(Array.from(file.name).slice(0,80).join(""));
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível ler o arquivo UTF-8");}
  finally{lock.current=false;setBusy(false);}
 }
 async function prepare(){
  if(lock.current||!origin.trim()||!raw.trim())return;lock.current=true;setBusy(true);reset();
  try{const p=await api.post<BatchPreview>("/api/capture-hub/import-preview",{origin,format,raw});setPreview(p);setSelected(p.items.filter(i=>i.existingId===null).map(i=>i.key));}
  catch(e){setError(e instanceof Error?e.message:"Prévia indisponível");}
  finally{lock.current=false;setBusy(false);}
 }
 async function commit(){
  if(lock.current||!preview||!selected.length||!window.confirm("Importar os textos marcados para o Hub local? Textos idênticos já existentes serão ignorados. Nenhum arquivo original será alterado."))return;
  lock.current=true;setBusy(true);setMessage("");setError("");
  try{const r=await api.post<{imported:number;duplicates:number}>("/api/capture-hub/import",{origin,format,raw,digest:preview.digest,selected,confirmed:true});setMessage(r.imported+" novos registros · "+r.duplicates+" já existentes.");setPreview(null);setSelected([]);onImported();}
  catch(e){setError(e instanceof Error?e.message:"Importação não concluída; você pode tentar novamente.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <details className="panel" style={panel}>
  <summary><strong>Importar informações em lote</strong></summary>
  <p className="small muted">Cole textos ou carregue TXT/JSON UTF-8 de até 512 KiB. Até 100 entradas de 8.000 caracteres por lote. Nenhum aplicativo externo é acessado.</p>
  <label>Origem (informada por você)<input className="input" value={origin} maxLength={120} disabled={busy} placeholder="Ex.: notas pessoais, exportação manual" onChange={e=>{reset();setOrigin(e.target.value);}}/></label>
  <label>Arquivo opcional<input type="file" accept=".txt,.json,text/plain,application/json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void readFile(f);e.target.value="";}}/></label>
  <label>Separação<select className="input" value={format} disabled={busy} onChange={e=>{reset();setFormat(e.target.value as BatchFormat);}}><option value="blocks">Linha em branco entre registros</option><option value="lines">Um registro por linha</option><option value="json">JSON: lista de strings</option></select></label>
  <textarea className="input" rows={5} value={raw} maxLength={512*1024} disabled={busy} placeholder="Cole as informações aqui" onChange={e=>{reset();setRaw(e.target.value);}}/>
  <button className="btn" disabled={busy||!origin.trim()||!raw.trim()} onClick={()=>void prepare()}>Prévia e detecção de duplicatas</button>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{busy&&<p role="status">Processando…</p>}
  {preview&&<><p role="status">{preview.items.length} textos distintos · {preview.duplicatesInBatch} repetições no lote · {selected.length} selecionados</p>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={busy} onClick={()=>setSelected(preview.items.filter(i=>i.existingId===null).map(i=>i.key))}>Marcar novos</button><button className="btn" disabled={busy} onClick={()=>setSelected([])}>Desmarcar todos</button></div>
   <div style={{maxHeight:400,overflow:"auto",display:"grid",gap:8}}>{preview.items.map(i=><label key={i.key} className="panel" style={{padding:8,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}><input type="checkbox" checked={selected.includes(i.key)} disabled={busy||i.existingId!==null} onChange={e=>setSelected(v=>e.target.checked?[...v,i.key]:v.filter(k=>k!==i.key))}/> {i.existingId!==null?"Já existe #"+i.existingId+" — ":"Novo — "}{i.text}</label>)}</div>
   <button className="btn btn-accent" disabled={busy||!selected.length} onClick={()=>void commit()}>Confirmar importação ({selected.length})</button>
  </>}
 </details>;
}
type RelatedMemory={id:number;digest:string;model:string;queryTruncated:boolean;includeArchives:boolean;total:number;scanned:number;passages:number;partial:number;page:number;items:{cardId:number|null;spaceId:number|null;fileId:number|null;archiveId?:number;digest:string;title:string;source:string;excerpt:string;score:number;linkTicket:string|null;existingLinkId:number|null}[]};
function HubRelatedMemory({item,parentBusy}:{item:HubItem;parentBusy:boolean}){
 const [models,setModels]=useState<{name:string}[]>([]),[model,setModel]=useState(""),[includeArchives,setIncludeArchives]=useState(false),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[page,setPage]=useState(1),[result,setResult]=useState<RelatedMemory|null>(null),[error,setError]=useState("");
 const lock=useRef(false),controller=useRef<AbortController|null>(null),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();};},[]);
 const reset=()=>{setConsent(false);setResult(null);setPage(1);setError("");};
 async function detect(){
  if(lock.current||parentBusy)return;lock.current=true;setBusy(true);reset();
  try{const r=await api.get<{models:{name:string}[]}>("/api/local-ai/models");if(mounted.current){setModels(r.models);setModel(r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo local encontrado.");}}
  catch(e){if(mounted.current)setError(e instanceof Error?e.message:"Ollama indisponível");}
  finally{lock.current=false;if(mounted.current)setBusy(false);}
 }
 async function search(){
  if(lock.current||parentBusy||!consent||!model||!item.text.trim())return;
  lock.current=true;setBusy(true);setConsent(false);setResult(null);setError("");
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/capture-hub/related-memory",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},signal:c.signal,body:JSON.stringify({id:item.id,digest:item.digest,model,page,includeArchives,confirmed:true,localOnlyConfirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Pesquisa indisponível");
   if(data.id!==item.id||data.digest!==item.digest||data.externalVerified!==false)throw Error("Resultado incompatível");
   if(mounted.current&&!c.signal.aborted)setResult(data);
  }catch(e){if(mounted.current)setError(c.signal.aborted?"Pesquisa cancelada.":e instanceof Error?e.message:"Pesquisa indisponível");}
  finally{lock.current=false;controller.current=null;if(mounted.current)setBusy(false);}
 }
 async function saveLink(ticket:string){
  if(lock.current||parentBusy||!window.confirm("Salvar esta relação na rede de memória local? A relação expressa semelhança, não confirmação de fatos."))return;
  lock.current=true;setBusy(true);setError("");
  try{
   const r=await api.post<{id:number;duplicate:boolean}>("/api/capture-hub/related-memory-link",{ticket,confirmed:true});
   if(mounted.current)setResult(prev=>prev?{...prev,items:prev.items.map(i=>i.linkTicket===ticket?{...i,existingLinkId:r.id}:i)}:null);
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:"Vínculo não salvo");}
  finally{lock.current=false;if(mounted.current)setBusy(false);}
 }
 const query=item.text.trim().slice(0,500).replace(/[\uD800-\uDBFF]$/,"");
 return <details className="panel" style={{padding:10}}><summary>Relacionar com minha memória (IA local)</summary><div style={{display:"grid",gap:8,marginTop:8}}>
  <p className="small muted">Compara o começo da informação aos cartões e transcrições de outros registros, até 60 fontes por página e quatro trechos por fonte. Nenhum vínculo é criado até você confirmar um resultado. Arquivos de conversas são opcionais.</p>
  <label>Trecho usado para pesquisar</label><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{query||"Nenhum texto disponível"}</div>
  {item.text.trim().length>query.length&&<p className="small muted">Consulta parcial: primeiros 500 caracteres.</p>}
  <button className="btn" disabled={busy||parentBusy} onClick={()=>void detect()}>Detectar modelos locais</button>
  {models.length>0&&<label>Modelo de embeddings<select className="input" disabled={busy||parentBusy} value={model} onChange={e=>{setModel(e.target.value);reset();}}>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>}
  <label><input type="checkbox" checked={includeArchives} disabled={busy||parentBusy} onChange={e=>{setIncludeArchives(e.target.checked);reset();}}/> Incluir arquivos de conversas locais</label>
  <label>Página de fontes <input className="input" type="number" min={1} max={1000} value={page} disabled={busy||parentBusy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=1000){setPage(n);setResult(null);setConsent(false);}}}/></label>
  <label><input type="checkbox" checked={consent} disabled={busy||parentBusy||!query} onChange={e=>setConsent(e.target.checked)}/> Autorizo comparar a captura e as fontes do escopo no modelo local, sem nuvem.</label>
  <button className="btn btn-accent" disabled={busy||parentBusy||!query||!model||!consent} onClick={()=>void search()}>Buscar relações por significado</button>
  {busy&&controller.current&&<button className="btn" onClick={()=>controller.current?.abort()}>Cancelar pesquisa</button>}
  {error&&<p role="alert">{error}</p>}
  {result&&<><p role="status">{result.scanned}/{result.total} fontes nesta página · {result.passages} trechos · {result.partial} fontes parcialmente cobertas</p>
   <p className="small muted">Semelhança de vetores, não probabilidade, confirmação de fatos ou relação comprovada. O ranking é somente desta página.</p>
   {result.items.length?result.items.map(r=><article key={r.digest} className="panel" style={{padding:8,overflowWrap:"anywhere"}}><strong>{r.title}</strong><p className="small muted">{r.source} · similaridade {r.score.toFixed(3)}{r.fileId!==null?" · áudio #"+r.fileId:""}</p><p style={{whiteSpace:"pre-wrap"}}>{r.excerpt}</p><RecallSource archiveId={r.archiveId} cardId={r.cardId} spaceId={r.spaceId}/>{r.existingLinkId!==null?<p role="status" className="small muted">Vínculo registrado #{r.existingLinkId} · consulte a rede de memória para revisar ou remover.</p>:<button className="btn" disabled={busy||parentBusy||!r.linkTicket} onClick={()=>r.linkTicket&&void saveLink(r.linkTicket)}>Salvar conexão na memória</button>}</article>):<p>Nenhuma outra fonte nesta página.</p>}
   {page*60<result.total&&<button className="btn" disabled={busy||parentBusy} onClick={()=>{setPage(n=>n+1);setResult(null);setConsent(false);}}>Preparar próxima página</button>}</>}
 </div></details>;
}
type MemoryBatchPreview={items:{id:number;digest:string;title:string;bytes:number;existingId:number|null}[];bytes:number;existing:number;newCount:number;reviewDigest:string};
function CaptureHub({refreshKey,onReviewed,focusQueue}:{refreshKey:number;onReviewed:()=>void;focusQueue:boolean}){
 const {go}=useApp();
 const [filter,setFilter]=useState<HubState|"todos">("pendente"),[query,setQuery]=useState(""),[applied,setApplied]=useState(""),[page,setPage]=useState(1),[reload,setReload]=useState(0),[result,setResult]=useState<HubResult|null>(null),[selected,setSelected]=useState<HubItem|null>(null),[state,setState]=useState<HubState>("pendente"),[topic,setTopic]=useState(""),[note,setNote]=useState(""),[space,setSpace]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [models,setModels]=useState<{name:string}[]>([]),[aiModel,setAiModel]=useState(""),[consent,setConsent]=useState(false),[analysis,setAnalysis]=useState<HubAnalysis|null>(null);
 const [batchIds,setBatchIds]=useState<number[]>([]),[batchConsent,setBatchConsent]=useState(false),[queue,setQueue]=useState<SavedTriageQueue|null>(null),[queueLoaded,setQueueLoaded]=useState(false),[batchRunning,setBatchRunning]=useState(false);
 const [memoryIds,setMemoryIds]=useState<number[]>([]),[memoryPreview,setMemoryPreview]=useState<MemoryBatchPreview|null>(null);
 const queueDetails=useRef<HTMLDetailsElement|null>(null),focused=useRef(false);
 useEffect(()=>{if(!focusQueue){focused.current=false;return;}if(result&&queueDetails.current&&!focused.current){focused.current=true;queueDetails.current.open=true;queueDetails.current.scrollIntoView({behavior:"smooth",block:"start"});}},[focusQueue,result]);
 const lock=useRef(false),analysisController=useRef<AbortController|null>(null),reviewRef=useRef<HTMLElement|null>(null),mounted=useRef(true);
 useEffect(()=>{if(selected)reviewRef.current?.scrollIntoView({behavior:"smooth",block:"start"});},[selected?.id]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;analysisController.current?.abort();};},[]);
 useEffect(()=>{if(!lock.current)void refreshQueue();},[refreshKey]);
 async function refreshQueue(){
  try{const r=await api.post<QueueResponse>("/api/capture-hub/queue-status",{});if(mounted.current){setQueue(r.queue);setQueueLoaded(true);}}
  catch(e){if(mounted.current){setQueueLoaded(false);setError(e instanceof Error?e.message:"Fila salva indisponível");}}
 }

 useEffect(()=>{let current=true;analysisController.current?.abort();analysisController.current=null;setSelected(null);setAnalysis(null);setConsent(false);setMemoryIds([]);setMemoryPreview(null);setBatchIds([]);setBatchConsent(false);setBatchRunning(false);setResult(null);setError("");setBusy(true);
  void api.post<HubResult>("/api/capture-hub/list",{state:filter,query:applied,page}).then(r=>{if(current)setResult(r);}).catch(e=>{if(current)setError(e instanceof Error?e.message:"Hub indisponível");}).finally(()=>{if(current)setBusy(false);});
  return()=>{current=false;};
 },[filter,applied,page,reload,refreshKey]);
 function open(i:HubItem,answer:HubAnalysis|null=null){setAnalysis(answer);setConsent(false);setSelected(i);setState(i.state);setTopic(i.topic);setNote(i.note);setSpace("");setNotice("");setError("");}
 async function loadModels(){
  if(busy||lock.current)return;lock.current=true;setBusy(true);setError("");setConsent(false);setBatchConsent(false);setAnalysis(null);
  try{const r=await api.get<{models:{name:string}[]}>("/api/local-ai/models");setModels(r.models);setAiModel(r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo conversacional local instalado.");}
  catch(e){setError(e instanceof Error?e.message:"Ollama indisponível");}
  finally{lock.current=false;setBusy(false);}
 }
 async function requestAnalysis(target:TriageTarget,model:string,signal:AbortSignal):Promise<HubAnalysis>{
  const r=await fetch("/api/capture-hub/analyze",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},signal,body:JSON.stringify({...target,model,confirmed:true,localOnlyConfirmed:true})});
  const data=await r.json();if(!r.ok)throw Error(data.error||"Análise não concluída");
  if(data.id!==target.id||data.digest!==target.digest||typeof data.text!=="string"||data.externalVerified!==false)throw Error("Resposta de análise incompatível");
  return data;
 }
 async function queueAction(action:"create"|"resume"|"retry"|"clear"|"refresh"){
  if(busy||lock.current)return;
  if(action==="create"&&(!result||queue||!queueLoaded||!aiModel||!batchConsent))return;
  if(action==="resume"&&(!queue||!queueLoaded||!batchConsent))return;
  if((action==="retry"||action==="clear")&&(!queue||!queueLoaded))return;
  if(action==="clear"&&!window.confirm("Excluir a fila salva e suas sugestões? As capturas e avaliações originais não serão alteradas."))return;
  if(action==="retry"&&!window.confirm("Colocar novamente na fila os itens com falha e conteúdo ainda atual?"))return;
  lock.current=true;setBusy(true);setError("");setNotice("");setBatchConsent(false);
  const c=new AbortController();analysisController.current=c;
  async function call(operation:string,body:unknown):Promise<SavedTriageQueue|null>{
   const r=await fetch("/api/capture-hub/queue-"+operation,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},signal:c.signal,body:JSON.stringify(body)});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Fila indisponível");
   if(!c.signal.aborted&&mounted.current){setQueue(data.queue);setQueueLoaded(true);}
   return data.queue;
  }
  try{
   let q=queue;
   if(action==="refresh"){await call("status",{});return;}
   if(action==="clear"||action==="retry"){if(q)await call(action,{id:q.id,revision:q.revision,confirmed:true});return;}
   if(action==="create"){
    const targets=result!.items.filter(i=>batchIds.includes(i.id)&&i.text.trim()).map(({id,digest})=>({id,digest}));
    q=await call("create",{targets,model:aiModel,confirmed:true,localOnlyConfirmed:true});
   }
   setBatchRunning(true);setSelected(null);
   while(q&&q.items.some(i=>i.status==="pending")&&!c.signal.aborted){
    q=await call("step",{id:q.id,revision:q.revision,confirmed:true,localOnlyConfirmed:true});
   }
   if(!c.signal.aborted)setNotice("Fila processada. Sugestões e falhas salvas no computador.");
  }catch(e){if(!c.signal.aborted&&mounted.current)setError(e instanceof Error?e.message:"Fila não concluída");}
  finally{
   if(mounted.current)await refreshQueue();
   lock.current=false;if(analysisController.current===c){analysisController.current=null;setBusy(false);setBatchRunning(false);if(c.signal.aborted)setNotice("Fila pausada. Consulte a fila salva para retomar.");}
  }
 }
 async function openQueued(i:SavedTriageItem){
  if(busy||lock.current||!i.fresh||!i.answer)return;
  lock.current=true;setBusy(true);setError("");
  try{const item=await api.post<HubItem>("/api/capture-hub/item",{id:i.id,digest:i.digest});open(item,i.answer);}
  catch(e){setError(e instanceof Error?e.message:"Captura indisponível");await refreshQueue();}
  finally{lock.current=false;setBusy(false);}
 }
 async function analyze(){
  if(!selected||!aiModel||!selected.text.trim()||!consent||busy||lock.current)return;
  lock.current=true;setBusy(true);setConsent(false);setError("");setAnalysis(null);
  const c=new AbortController();analysisController.current=c;
  try{
   const data=await requestAnalysis({id:selected.id,digest:selected.digest},aiModel,c.signal);if(!c.signal.aborted)setAnalysis(data);
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Análise não concluída");else if(analysisController.current===c)setNotice("Análise cancelada.");}
  finally{lock.current=false;if(analysisController.current===c){analysisController.current=null;setBusy(false);}}
 }
 function addAnalysisNote(){
  if(!analysis||analysis.id!==selected?.id||analysis.digest!==selected.digest)return;
  const prefix=(note?note+"\n\n":"")+"Sugestão da IA ("+analysis.model+", não verificada): ";
  const room=2000-prefix.length;if(room<30)return;
  let excerpt=analysis.text;
  if(excerpt.length>room)excerpt=excerpt.slice(0,room-1).replace(/[\uD800-\uDBFF]$/,"")+"…";
  setNote(prefix+excerpt);
 }
 async function memoryBatch(action:"preview"|"commit"){
  if(busy||lock.current||!result||!memoryIds.length)return;
  if(action==="commit"&&!memoryPreview)return;
  if(action==="commit"&&!window.confirm("Incorporar as capturas selecionadas como cópias históricas locais? A exclusão dos cartões não exclui essas cópias. Nenhum texto será enviado à nuvem."))return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   if(action==="preview"){
    setMemoryPreview(null);
    const refs=result.items.filter(i=>memoryIds.includes(i.id)).map(({id,digest})=>({id,digest}));
    setMemoryPreview(await api.post<MemoryBatchPreview>("/api/capture-hub/memory-batch-preview",{refs}));
   }else if(memoryPreview){
    const refs=memoryPreview.items.map(({id,digest})=>({id,digest}));
    const r=await api.post<{created:number;reused:number}>("/api/capture-hub/memory-batch",{refs,reviewDigest:memoryPreview.reviewDigest,confirmed:true});
    setNotice(r.created+" cópias incorporadas · "+r.reused+" já existentes. Autorize a indexação na Central.");setMemoryPreview(null);setMemoryIds([]);
   }
  }catch(e){setMemoryPreview(null);setError(e instanceof Error?e.message:"Lote de memória indisponível");}
  finally{lock.current=false;setBusy(false);}
 }
 async function archiveMemory(){
  if(!selected||busy||lock.current||!selected.text.trim())return;
  if(!window.confirm("Incorporar uma cópia do texto desta captura à memória histórica local? A cópia inclui título, origem e identificador histórico. Ela continuará existindo mesmo se o cartão original for excluído; poderá ser removida separadamente em Arquivos de conversas. Nenhum áudio ou dado será enviado à nuvem."))return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   const r=await api.post<{id:number;duplicate:boolean;cardId:number}>("/api/capture-hub/memory-archive",{id:selected.id,digest:selected.digest,confirmed:true});
   setNotice((r.duplicate?"Cópia histórica já existe":"Captura incorporada à memória")+" · arquivo #"+r.id+". A indexação usa o modelo local quando autorizada na Central.");
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível incorporar a captura");}
  finally{lock.current=false;setBusy(false);}
 }
 async function review(){
  if(!selected||busy||lock.current)return;
  if(space&&!window.confirm("Encaminhar esta captura ao mapa escolhido? O cartão, texto e áudio continuam sendo o mesmo registro e serão visíveis no hub."))return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   await api.post("/api/capture-hub/review",{id:selected.id,digest:selected.digest,state,topic,note,spaceId:space?Number(space):null,confirmed:true});
   setNotice("Classificação salva. A captura original foi preservada.");setSelected(null);setReload(n=>n+1);onReviewed();await refreshQueue();
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível classificar");}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="panel" style={panel}>
  <h2><Inbox size={20}/> Hub de informações</h2>
  <p className="muted">Receba tudo primeiro. Avalie, marque um assunto e encaminhe quando quiser. Nenhum link é aberto automaticamente.</p>
  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{(Object.keys(hubLabels) as (HubState|"todos")[]).map(k=><button key={k} className={filter===k?"btn btn-accent":"btn"} disabled={busy} onClick={()=>{setFilter(k);setPage(1);setNotice("");}}>{hubLabels[k]} {result?result.counts[k]:""}</button>)}</div>
  <form style={{display:"flex",gap:8,flexWrap:"wrap"}} onSubmit={e=>{e.preventDefault();setApplied(query.trim());setPage(1);setReload(n=>n+1);}}><input aria-label="Pesquisar no hub" className="input" value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} placeholder="Assunto, conteúdo ou observação" disabled={busy}/><button className="btn" disabled={busy}>Pesquisar</button></form>
  <button className="btn" disabled={busy} onClick={()=>setReload(n=>n+1)}>Atualizar hub</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{busy&&<p role="status">Processando…</p>}{busy&&analysisController.current&&<button className="btn" onClick={()=>analysisController.current?.abort()}>Cancelar análise</button>}
  {result&&<><p className="small muted">{result.total} registros · página {page} de {Math.max(1,Math.ceil(result.total/20))}</p>
   {!result.items.length&&<p>Nenhuma captura neste filtro.</p>}
   <details className="panel" style={{padding:10}}><summary>Incorporar capturas à memória em lote · {memoryIds.length} selecionada(s)</summary>
    <div style={{display:"grid",gap:8,marginTop:8}}>
     <p className="small muted">Selecione até 20 textos desta página (máximo 2 MiB). Revisão prévia mostra cópias novas e existentes. Nenhum cartão é alterado; cópias históricas permanecem após a exclusão do original.</p>
     <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={busy} onClick={()=>{setMemoryIds(result.items.filter(i=>i.text.trim()).map(i=>i.id));setMemoryPreview(null);}}>Marcar textos da página</button><button className="btn" disabled={busy} onClick={()=>{setMemoryIds([]);setMemoryPreview(null);}}>Limpar seleção</button></div>
     {result.items.map(i=><label key={i.id} className="small"><input type="checkbox" disabled={busy||!i.text.trim()} checked={memoryIds.includes(i.id)} onChange={e=>{setMemoryIds(v=>e.target.checked?[...v,i.id]:v.filter(id=>id!==i.id));setMemoryPreview(null);}}/> {i.title} {i.text.trim()?"":" · sem texto"}</label>)}
     <button className="btn" disabled={busy||!memoryIds.length} onClick={()=>void memoryBatch("preview")}>Revisar lote</button>
     {memoryPreview&&<><p role="status" className="small">{memoryPreview.newCount} novas cópias · {memoryPreview.existing} existentes · {(memoryPreview.bytes/1024).toFixed(1)} KiB</p>{memoryPreview.items.map(i=><p key={i.id} className="small">{i.title} · {i.existingId===null?"Nova cópia":"Já existe arquivo #"+i.existingId}</p>)}<button className="btn btn-accent" disabled={busy} onClick={()=>void memoryBatch("commit")}>Confirmar incorporação do lote</button></>}
    </div>
   </details>
   <details ref={queueDetails} className="panel" style={{padding:10}}><summary>Fila de triagem salva · {queue?queue.items.filter(i=>i.status==="pending").length+" pendentes":batchIds.length+" selecionada(s)"}</summary>
    <div style={{display:"grid",gap:8,marginTop:8}}>
     <p className="small muted">A fila é salva no SQLite deste computador. Analisa um registro por vez; cada conclusão fica disponível após reiniciar. Nenhuma avaliação do cartão é aplicada automaticamente.</p>
     <button className="btn" disabled={busy} onClick={()=>void queueAction("refresh")}>Recarregar fila salva</button>
     {!queueLoaded&&<p className="small muted">Aguardando confirmação da fila local.</p>}
     {!queue&&queueLoaded&&<>
      <p className="small muted">Marque até {MAX_TRIAGE_ITEMS} textos desta página.</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={busy} onClick={()=>{setBatchIds(result.items.filter(i=>i.text.trim()).map(i=>i.id));setBatchConsent(false);}}>Marcar textos desta página</button><button className="btn" disabled={busy} onClick={()=>{setBatchIds([]);setBatchConsent(false);}}>Desmarcar todos</button><button className="btn" disabled={busy} onClick={()=>void loadModels()}>Detectar modelos locais</button></div>
      {models.length>0&&<label>Modelo local<select className="input" disabled={busy} value={aiModel} onChange={e=>{setAiModel(e.target.value);setBatchConsent(false);setConsent(false);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>}
      <label><input type="checkbox" checked={batchConsent} disabled={busy||!batchIds.length} onChange={e=>setBatchConsent(e.target.checked)}/> Autorizo o processamento local e armazenamento das sugestões.</label>
      <button className="btn btn-accent" disabled={busy||!batchConsent||!aiModel||!batchIds.length} onClick={()=>void queueAction("create")}>Criar e analisar fila ({batchIds.length})</button>
     </>}
     {queue&&<>
      <p className="small muted">Modelo: {queue.model} · Criada em {new Date(queue.createdAt).toLocaleString()}</p>
      <progress aria-label="Progresso da triagem" max={queue.items.length} value={queue.items.filter(i=>i.status!=="pending").length}/>
      <p role="status">{queue.items.filter(i=>i.status==="done").length} sugestões · {queue.items.filter(i=>i.status==="pending").length} pendentes · {queue.items.filter(i=>i.status==="error").length} falhas · {queue.items.filter(i=>i.status==="stale"||i.status==="done"&&!i.fresh).length} desatualizados {batchRunning?"· processando":""}</p>
      <label><input type="checkbox" checked={batchConsent} disabled={busy||!queue.items.some(i=>i.status==="pending")} onChange={e=>setBatchConsent(e.target.checked)}/> Autorizo retomar a fila no modelo local indicado.</label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-accent" disabled={busy||!queueLoaded||!batchConsent||!queue.items.some(i=>i.status==="pending")} onClick={()=>void queueAction("resume")}>Retomar fila</button><button className="btn" disabled={busy||!queueLoaded||!queue.items.some(i=>i.status==="error"&&i.fresh)} onClick={()=>void queueAction("retry")}>Recolocar falhas na fila</button><button className="btn" disabled={busy||!queueLoaded} onClick={()=>void queueAction("clear")}>Excluir fila salva</button></div>
      {queue.items.map(i=><article key={i.id} className="panel" style={{padding:8,overflowWrap:"anywhere"}}><strong>{i.title}</strong><p className="small muted">{!i.fresh?"Fonte alterada ou removida":i.status==="pending"?"Pendente":i.status==="done"?"Sugestão salva":i.status==="error"?"Falha":"Desatualizada"}</p>{i.message&&<p>{i.message}</p>}{i.answer&&<><p style={{whiteSpace:"pre-wrap"}}>{i.answer.text}</p><button className="btn" disabled={busy||!i.fresh} onClick={()=>void openQueued(i)}>Revisar e organizar</button></>}</article>)}
     </>}
    </div></details>

   {result.items.map(i=><article key={i.id} className="panel" style={{padding:10,display:"grid",gap:5,overflowWrap:"anywhere"}}><label><input type="checkbox" checked={batchIds.includes(i.id)} disabled={busy||!!queue||!queueLoaded||!i.text.trim()} onChange={e=>{setBatchConsent(false);setBatchIds(v=>e.target.checked?[...v,i.id]:v.filter(id=>id!==i.id));}}/> Incluir na triagem em lote</label><strong>{i.title}</strong><span className="small muted">{hubLabels[i.state]} · {i.topic||i.category} · {i.spaceName}{i.importOrigin?" · Origem: "+i.importOrigin:""}</span><span style={{whiteSpace:"pre-wrap"}}>{i.text.slice(0,250)}{i.text.length>250?"…":""}</span><span className="small muted">{i.hasAudio?"Áudio anexado · ":""}{i.links?i.links+" possível(is) link(s) não verificado(s)":"Sem link identificado"}</span><button className="btn" disabled={busy} onClick={()=>open(i)}>Avaliar informação</button></article>)}
   <div style={{display:"flex",gap:8}}><button className="btn" disabled={busy||page<=1} onClick={()=>setPage(n=>n-1)}>Anterior</button><button className="btn" disabled={busy||page*20>=result.total} onClick={()=>setPage(n=>n+1)}>Próxima</button></div>
   {selected&&<section ref={reviewRef} className="panel" style={panel}>
    <strong>Avaliar: {selected.title}</strong><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:280,overflow:"auto"}}>{selected.text||"Captura de áudio; abra o cartão ou o histórico para ouvir."}</div>
    <button className="btn" disabled={busy} onClick={()=>go({module:"mapas",spaceId:selected.spaceId,cardId:selected.id})}>Abrir cartão original</button>
    <button className="btn" disabled={busy||!selected.text.trim()} onClick={()=>void archiveMemory()}>Incorporar texto à memória histórica</button>
    <p className="small muted">Cria uma cópia independente, com origem histórica, que poderá ser indexada na Central. Não altera o cartão, não verifica a informação e não copia áudio.</p>
    <details className="panel" style={{padding:10}}><summary>Triagem assistida pelo Núcleo (IA local)</summary>
     <div style={{display:"grid",gap:8,marginTop:8}}>
      <p className="small muted">A IA analisa somente o título e os primeiros 8.000 caracteres desta captura. Não acessa links, Signal, outros registros ou anexos. A sugestão não determina a veracidade.</p>
      <button className="btn" disabled={busy} onClick={()=>void loadModels()}>Detectar modelos locais</button>
      {models.length>0&&<label>Modelo conversacional<select className="input" disabled={busy} value={aiModel} onChange={e=>{setAiModel(e.target.value);setConsent(false);setBatchConsent(false);setAnalysis(null);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>}
      {!selected.text.trim()&&<p className="small muted">Escreva uma nota ou transcreva o áudio e cole o texto antes de analisar.</p>}
      <label><input type="checkbox" checked={consent} disabled={busy||!selected.text.trim()} onChange={e=>setConsent(e.target.checked)}/> Autorizo analisar esta captura no Ollama local, sem nuvem.</label>
      <button className="btn btn-accent" disabled={busy||!consent||!aiModel||!selected.text.trim()} onClick={()=>void analyze()}>Analisar informação</button>
      {analysis&&<><strong>Sugestão do Núcleo · {analysis.model}</strong><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{analysis.text}</div><p className="small muted">{analysis.inputTruncated?"Texto de origem parcial. ":""}{analysis.truncated?"Resposta truncada. ":""}Nenhuma fonte externa verificada. {analysis.duplicates.count?analysis.duplicates.count+" outra(s) captura(s) com texto equivalente após normalizar espaços; IDs: "+analysis.duplicates.ids.join(", "):"Nenhuma cópia textual equivalente detectada."} Áudios não comparados.</p>{analysis.related&&<><strong>Possíveis registros relacionados (palavras em comum)</strong><p className="small muted">{analysis.related.scanned}/{analysis.related.total} outras capturas comparadas localmente. Não é comparação semântica.</p>{analysis.related.items.length?analysis.related.items.map(i=><p key={i.id} className="small">#{i.id} · {i.title} ({i.shared} palavras em comum)</p>):<p className="small muted">Nenhuma relação lexical encontrada.</p>}</>}<button className="btn" disabled={busy||note.length+analysis.model.length+85>=2000} onClick={addAnalysisNote}>Acrescentar sugestão à minha avaliação (até 2.000 caracteres)</button></>}
     </div>
    </details>
    <HubRelatedMemory key={selected.id+":"+selected.digest} item={selected} parentBusy={busy}/>
    <label>Decisão<select className="input" disabled={busy} value={state} onChange={e=>setState(e.target.value as HubState)}>{(["pendente","estudar","guardar","arquivado"] as HubState[]).map(k=><option key={k} value={k}>{hubLabels[k]}</option>)}</select></label>
    <label>Assunto livre<input className="input" maxLength={100} disabled={busy} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="Ex.: estudo, produto, pesquisa"/></label>
    <label>Minha avaliação<textarea className="input" rows={3} maxLength={2000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)} placeholder="Por que vale a pena? Fonte confiável? O que verificar?"/></label>
    <label>Encaminhar ao mapa<select className="input" disabled={busy} value={space} onChange={e=>setSpace(e.target.value)}><option value="">Manter mapa atual</option>{result.spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <p className="small muted">Arquivar não exclui. Uma classificação não verifica a veracidade nem a segurança. Mover mantém o cartão e seus anexos.</p>
    <div style={{display:"flex",gap:8}}><button className="btn btn-accent" disabled={busy} onClick={()=>void review()}>Salvar avaliação</button><button className="btn" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button></div>
   </section>}
  </>}
 </section>;
}
function DocumentOcr({cardId,fileId,pdf,onSaved}:{cardId:number;fileId:number;pdf:boolean;onSaved:()=>void}){
 const [page,setPage]=useState(1),[language,setLanguage]=useState("eng"),[ticket,setTicket]=useState(""),[text,setText]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const op=useRef<AbortController|null>(null);useEffect(()=>()=>op.current?.abort(),[]);
 function reset(){setTicket("");setText("");}
 async function run(action:"status"|"preview"|"save"){
  if(op.current)return;
  if(action==="preview"&&!window.confirm("Executar OCR local deste arquivo, sem enviar à nuvem?"))return;
  if(action==="save"&&(!ticket||!text.trim()||!window.confirm("Guardar texto OCR revisado como arquivo pesquisável?")))return;
  const c=new AbortController();op.current=c;setBusy(true);setNotice("");
  try{
   if(action==="status"){const r=await api.get<{available:boolean;pdfAvailable:boolean}>("/api/document-ocr/status");if(!c.signal.aborted)setNotice((pdf?r.pdfAvailable:r.available)?"Motor disponível; confirme também o idioma instalado.":"Prepare Tesseract"+(pdf?" e Poppler":"")+" em Dados/Documentos ou configure as variáveis locais. Atualize o diagnóstico.");return;}
   if(action==="preview")reset();
   const r=await fetch("/api/document-ocr/"+action,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},signal:c.signal,body:JSON.stringify(action==="preview"?{cardId,fileId,page:pdf?page:null,language,confirmed:true}:{ticket,text,confirmed:true})});const data=await r.json();
   if(!r.ok)throw Error(data.error||"OCR indisponível");if(c.signal.aborted)return;
   if(action==="preview"){setTicket(data.ticket);setText(data.text);setNotice(data.text?"Confira a transcrição contra o original.":"Nenhum texto reconhecido; corrija a captura ou digite a transcrição.");}
   else{reset();setNotice(data.duplicate?"Texto já estava na memória.":"Texto OCR incorporado à memória; inclua arquivos na pesquisa.");onSaved();}
  }catch(e){if(!c.signal.aborted)setNotice(e instanceof Error?e.message:"OCR indisponível");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 return <div style={{display:"grid",gap:8,marginTop:8}}>
  <button className="btn" disabled={busy} onClick={()=>void run("status")}>Verificar OCR local</button>
  {pdf&&<label>Página para OCR<input className="input" type="number" min={1} max={100000} value={page} disabled={busy} onChange={e=>{setPage(Number(e.target.value));reset();}}/></label>}
  <label>Idioma instalado<select className="input" value={language} disabled={busy} onChange={e=>{setLanguage(e.target.value);reset();}}><option value="eng">Inglês</option><option value="por">Português</option><option value="por+eng">Português e inglês</option></select></label>
  <button className="btn" disabled={busy||pdf&&(!Number.isInteger(page)||page<1||page>100000)} onClick={()=>void run("preview")}>Reconhecer texto por OCR</button>
  {ticket&&<><textarea className="input" aria-label="Texto OCR revisado" rows={8} value={text} disabled={busy} onChange={e=>setText(e.target.value)}/><button className="btn btn-accent" disabled={busy||!text.trim()} onClick={()=>void run("save")}>Guardar transcrição revisada</button></>}
  {notice&&<p role="status" className="small">{notice}</p>}
 </div>;
}
type PdfPreview={ticket:string;pages:{page:number;text:string}[];first:number;last:number;requestedLast:number;empty:number};
function DocumentPdf({cardId,fileId,onSaved}:{cardId:number;fileId:number;onSaved:()=>void}){
 const [first,setFirst]=useState(1),[last,setLast]=useState(50),[preview,setPreview]=useState<PdfPreview|null>(null),[selected,setSelected]=useState<number[]>([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[engine,setEngine]=useState<boolean|null>(null);
 const op=useRef<AbortController|null>(null);
 useEffect(()=>()=>op.current?.abort(),[]);
 function clear(){setPreview(null);setSelected([]);}
 async function run(action:"status"|"preview"|"save"){
  if(op.current)return;
  if(action==="save"&&(!preview||!selected.length||!window.confirm("Incorporar as páginas selecionadas como arquivos pesquisáveis na memória local?")))return;
  if(action==="preview"&&!window.confirm("Extrair texto deste PDF com o motor instalado, sem enviar à nuvem?"))return;
  const c=new AbortController();op.current=c;setBusy(true);setNotice("");
  try{
   if(action==="status"){const r=await api.get<{available:boolean}>("/api/document-pdf/status");if(!c.signal.aborted){setEngine(r.available);setNotice(r.available?"Extrator local disponível.":"Prepare Poppler em Dados/Documentos/Poppler/bin ou configure PLAN_B_PDFTOTEXT. Atualize o diagnóstico.");}return;}
   if(action==="preview")clear();
   const r=await fetch("/api/document-pdf/"+action,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},signal:c.signal,body:JSON.stringify(action==="preview"?{cardId,fileId,first,last,confirmed:true}:{ticket:preview?.ticket,selected,confirmed:true})});const data=await r.json();if(!r.ok)throw Error(data.error||"Operação PDF indisponível");if(c.signal.aborted)return;
   if(action==="preview"){const p=data as PdfPreview;setPreview(p);setSelected(p.pages.filter(x=>x.text.trim()).map(x=>x.page));setNotice("Prévia local. Páginas sem texto podem precisar de OCR.");}
   else{clear();setNotice(data.imported+" página(s) incorporada(s), "+data.duplicates+" duplicata(s). Pesquise na memória incluindo arquivos de conversa.");onSaved();}
  }catch(e){if(!c.signal.aborted)setNotice(e instanceof Error?e.message:"Operação PDF indisponível");}
  finally{if(op.current===c){op.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 return <div style={{display:"grid",gap:8,marginTop:8}}>
  <button className="btn" disabled={busy} onClick={()=>void run("status")}>Verificar leitor PDF local</button>
  <label>Primeira página<input className="input" type="number" min={1} max={100000} value={first} disabled={busy} onChange={e=>{setFirst(Number(e.target.value));clear();}}/></label>
  <label>Última página (até 50 por vez)<input className="input" type="number" min={first} max={Math.min(first+49,100000)} value={last} disabled={busy} onChange={e=>{setLast(Number(e.target.value));clear();}}/></label>
  <button className="btn" disabled={busy||engine===false||!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last-first>=50||last>100000} onClick={()=>void run("preview")}>Extrair e revisar páginas</button>
  {preview&&<><p className="small">Páginas retornadas: {preview.first}–{preview.last} · {preview.empty} sem texto</p>{preview.pages.map(p=><details key={p.page}><summary>Página {p.page} · {p.text.length} caracteres</summary><label><input type="checkbox" checked={selected.includes(p.page)} disabled={busy||!p.text.trim()} onChange={e=>setSelected(v=>e.target.checked?[...v,p.page]:v.filter(n=>n!==p.page))}/> Incluir na memória</label><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:240,overflow:"auto"}}>{p.text||"Sem texto extraível."}</pre></details>)}<button className="btn btn-accent" disabled={busy||!selected.length} onClick={()=>void run("save")}>Guardar {selected.length} página(s) selecionada(s)</button></>}
  {notice&&<p role="status" className="small">{notice}</p>}
 </div>;
}
function DocumentVision({cardId,fileId,onSaved}:{cardId:number;fileId:number;onSaved:()=>void}){
 const [models,setModels]=useState<{name:string}[]>([]),[model,setModel]=useState(""),[ticket,setTicket]=useState(""),[draft,setDraft]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(false),op=useRef<AbortController|null>(null);
 useEffect(()=>()=>op.current?.abort(),[]);
 async function run(action:"models"|"analyze"|"save"){
  if(lock.current)return;
  if(action==="analyze"&&(!model||!window.confirm("Analisar esta imagem com o modelo instalado neste computador? Nenhum resultado será salvo sem sua revisão.")))return;
  if(action==="save"&&(!ticket||!draft.trim()||!window.confirm("Adicionar o texto revisado à memória pesquisável deste documento, identificado como análise não verificada?")))return;
  lock.current=true;setBusy(true);setStatus("");const c=new AbortController();op.current=c;
  try{
   if(action==="models"){const res=await api.get<{models:{name:string}[]}>("/api/local-ai/models");if(!c.signal.aborted){setModels(res.models);setModel(res.models[0]?.name??"");if(!res.models.length)setStatus("Nenhum modelo local instalado.");}}
   else{
    if(action==="analyze"){setTicket("");setDraft("");}
    const r=await fetch("/api/document-vision/"+action,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},signal:c.signal,body:JSON.stringify(action==="analyze"?{cardId,fileId,model,confirmed:true,localOnlyConfirmed:true}:{ticket,text:draft,confirmed:true})});
    const result=await r.json();if(!r.ok)throw Error(result.error||"Operação visual indisponível");if(c.signal.aborted)return;
    if(action==="analyze"){setTicket(result.ticket);setDraft(String(result.text).slice(0,4000).replace(/[\uD800-\uDBFF]$/,""));setStatus(result.truncated||String(result.text).length>4000?"Resposta parcial. Revise o trecho antes de salvar.":"Sugestão do modelo, não verificada. Revise e corrija antes de salvar.");}
    else{setTicket("");setDraft("");setStatus("Texto revisado adicionado ao documento.");onSaved();}
   }
  }catch(e){if(!c.signal.aborted)setStatus(e instanceof Error?e.message:"Operação visual indisponível");}
  finally{if(op.current===c){op.current=null;lock.current=false;if(!c.signal.aborted)setBusy(false);}}
 }
 return <div style={{display:"grid",gap:8,marginTop:8}}>
  <button className="btn" disabled={busy} onClick={()=>void run("models")}>Carregar modelos para visão local</button>
  {!!models.length&&<><label>Modelo local (deve suportar visão)<select className="input" value={model} disabled={busy} onChange={e=>{setModel(e.target.value);setTicket("");setDraft("");}}>{models.map(m=><option key={m.name}>{m.name}</option>)}</select></label><button className="btn" disabled={busy||!model} onClick={()=>void run("analyze")}>Analisar imagem</button></>}
  {ticket&&<><label>Revise o texto sugerido<textarea className="input" rows={5} maxLength={4000} value={draft} disabled={busy} onChange={e=>setDraft(e.target.value)}/></label><button className="btn btn-accent" disabled={busy||!draft.trim()} onClick={()=>void run("save")}>Guardar texto revisado</button></>}
  {status&&<p role="status" className="small">{status}</p>}
 </div>;
}
function DocumentCapture({onSaved}:{onSaved:()=>void}){
 const [file,setFile]=useState<File|null>(null),[category,setCategory]=useState("Outro"),[note,setNote]=useState(""),[busy,setBusy]=useState(false),[status,setStatus]=useState("");
 const lock=useRef(false),input=useRef<HTMLInputElement>(null);
 async function save(){
  if(lock.current||!file)return;
  if(file.size<1||file.size>max){setStatus("Escolha um arquivo não vazio de até 5 MiB.");return;}
  if(!window.confirm("Guardar o arquivo original e as observações no Plan-B local? Nenhum arquivo será executado ou enviado à nuvem."))return;
  lock.current=true;setBusy(true);setStatus("");
  try{
   const r=await api.post<Captured>("/api/document-capture",{name:file.name,category,note,base64:await toBase64(file),confirmed:true});
   setStatus(r.duplicate?"Este arquivo já existe no Hub. A captura original e o texto foram preservados.":"Documento guardado no Hub. Consulte Últimas capturas para baixar o original.");
   setFile(null);setNote("");if(input.current)input.current.value="";onSaved();
  }catch(e){setStatus(e instanceof Error?e.message:"Não foi possível salvar o documento.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="panel" style={panel}>
  <h2><Paperclip size={17}/> Receber documento</h2>
  <p className="small muted">PDF, PNG, JPEG, TXT ou MD até 5 MiB. TXT/MD em UTF-8 geram um trecho pesquisável; PDF e imagens ficam anexados, sem OCR. Escreva uma descrição para a triagem.</p>
  <label>Arquivo<input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.md" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);setStatus("");}}/></label>
  <label>Categoria<select className="input" value={category} disabled={busy} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
  <label>Descrição ou texto transcrito<textarea className="input" rows={3} maxLength={1800} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
  <button className="btn btn-accent" disabled={busy||!file} onClick={()=>void save()}>{busy?"Salvando…":"Guardar documento no Hub"}</button>
  {status&&<p role="status">{status}</p>}
 </section>;
}
export default function QuickCapture(){
 const {bump,nav}=useApp(),[category,setCategory]=useState("Outro"),[text,setText]=useState(""),[audio,setAudio]=useState<Blob|null>(null),[url,setUrl]=useState(""),[recording,setRecording]=useState(false),[busy,setBusy]=useState(false),[requesting,setRequesting]=useState(false),[seconds,setSeconds]=useState(0),[message,setMessage]=useState(""),[history,setHistory]=useState<Captured[]>([]),[hubRefresh,setHubRefresh]=useState(0);
 const recordingRef=useRef<MediaRecorder|null>(null),streamRef=useRef<MediaStream|null>(null),timerRef=useRef<number|undefined>(undefined),active=useRef(true),captureId=useRef(crypto.randomUUID()),lock=useRef(false);
 async function refresh(){const rows=await api.get<Captured[]>("/api/quick-capture");if(active.current)setHistory(rows);}
 useEffect(()=>{active.current=true;void refresh().catch(()=>setMessage("Não foi possível carregar o histórico."));const poll=window.setInterval(()=>{if(!lock.current)void refresh().catch(()=>{});},10000);return()=>{clearInterval(poll);active.current=false;clearInterval(timerRef.current);if(recordingRef.current&&recordingRef.current.state!=="inactive")recordingRef.current.stop();streamRef.current?.getTracks().forEach(t=>t.stop());};},[]);
 useEffect(()=>{if(!audio){setUrl("");return;}const u=URL.createObjectURL(audio);setUrl(u);return()=>URL.revokeObjectURL(u);},[audio]);
 async function start(){
  if(recording||requesting||busy)return;setMessage("");setRequesting(true);
  try{
   if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined")throw Error("Gravação indisponível neste navegador. Você pode anexar um arquivo de áudio.");
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(!active.current){stream.getTracks().forEach(t=>t.stop());return;}streamRef.current=stream;
   const selected=formats.find(f=>MediaRecorder.isTypeSupported(f));const recorder=new MediaRecorder(stream,{...(selected?{mimeType:selected}:{}),audioBitsPerSecond:64000});recordingRef.current=recorder;
   let size=0;const chunks:Blob[]=[];const started=Date.now();
   recorder.ondataavailable=e=>{if(e.data.size){size+=e.data.size;if(size<=max)chunks.push(e.data);else if(recorder.state!=="inactive")recorder.stop();}};
   recorder.onstop=()=>{clearInterval(timerRef.current);stream.getTracks().forEach(t=>t.stop());streamRef.current=null;recordingRef.current=null;if(!active.current)return;setRecording(false);const mime=(recorder.mimeType||chunks[0]?.type||"").split(";")[0];if(size>max||!types.includes(mime)||!size){setMessage("Áudio vazio, muito grande ou em formato indisponível. Tente novamente.");return;}setAudio(new Blob(chunks,{type:mime}));setMessage("Gravação pronta. Salve para guardar no banco local.");};
   recorder.onerror=()=>{if(recorder.state!=="inactive")recorder.stop();if(active.current)setMessage("Erro durante a gravação.");};
   recorder.start(1000);setRecording(true);setSeconds(0);timerRef.current=window.setInterval(()=>{const elapsed=Math.floor((Date.now()-started)/1000);setSeconds(elapsed);if(elapsed>=180&&recorder.state!=="inactive")recorder.stop();},250);
  }catch(e){streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;if(active.current)setMessage(e instanceof Error?e.message:"Não foi possível acessar o microfone");}finally{if(active.current)setRequesting(false);}
 }
 async function save(){
  if(lock.current||recording||requesting||(!text.trim()&&!audio))return;lock.current=true;setBusy(true);setMessage("");
  try{const payload={captureId:captureId.current,category,text,audio:audio?{mime:audio.type,base64:await toBase64(audio)}:null};const r=await api.post<Captured>("/api/quick-capture",payload);if(!active.current)return;setText("");setAudio(null);captureId.current=crypto.randomUUID();setHistory(h=>[{card:r.card,attachments:r.attachments},...h.filter(x=>x.card.id!==r.card.id)].slice(0,200));bump();setHubRefresh(n=>n+1);setMessage(r.duplicate?"Captura já estava salva.":"Salvo no seu Plan-B.");}
  catch(e){if(active.current)setMessage(e instanceof Error?e.message:"Não foi possível salvar; mantenha esta tela e tente novamente.");}finally{lock.current=false;if(active.current)setBusy(false);}
 }
 return <div style={{display:"grid",gap:16,maxWidth:900}}>
 <div><h1><NotebookPen size={24}/> Captura rápida</h1><p className="muted">Fale, cole um link ou escreva agora. Avalie e organize depois.</p></div>
 <section className="panel" style={panel}>
 <label>Categoria<select className="input" style={{width:"100%"}} value={category} disabled={busy} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
 <textarea aria-label="Sua ideia" className="input" maxLength={8000} rows={4} value={text} disabled={busy} onChange={e=>setText(e.target.value)} placeholder="O que você quer lembrar? (opcional se gravar áudio)"/>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
 <button className="btn btn-accent" disabled={busy||requesting} onClick={()=>recording?recordingRef.current?.stop():void start()}>{recording?<Square size={17}/>:<Mic size={17}/>} {recording?`Parar · ${seconds}s`:requesting?"Aguardando microfone…":"Gravar ideia"}</button>
 <label className="btn"><Paperclip size={16}/> Anexar áudio<input type="file" accept="audio/webm,audio/ogg,audio/mp4,audio/wav" disabled={recording||requesting||busy} style={{maxWidth:180}} onChange={e=>{const f=e.target.files?.[0];if(f){const mime=f.type.split(";")[0];if(f.size>max||!types.includes(mime))setMessage("Use WebM, Ogg, M4A ou WAV de até 5 MiB.");else{setAudio(new Blob([f],{type:mime}));setMessage("Áudio pronto para salvar.");}}e.target.value="";}}/></label></div>
 {url&&<><audio controls src={url} style={{maxWidth:"100%"}}/><button className="chip" disabled={busy||recording} onClick={()=>setAudio(null)}>Remover áudio do rascunho</button></>}
 <button className="btn btn-accent" disabled={busy||recording||requesting||(!text.trim()&&!audio)} onClick={()=>void save()}><Save size={17}/> {busy?"Salvando…":"Salvar captura"}</button>
 <p className="small muted">Até 3 minutos de gravação e 5 MiB por áudio. O áudio original é armazenado localmente. A transcrição opcional usa o motor local abaixo. Salve antes de fechar esta tela. Backup integral do Launcher inclui áudio; exportação JSON não.</p>
 {message&&<p role="status">{message}</p>}
 </section>
 <DocumentCapture onSaved={()=>{void refresh().catch(()=>{});bump();setHubRefresh(n=>n+1);}}/>
 <BatchImport onImported={()=>{void refresh().catch(()=>{});bump();setHubRefresh(n=>n+1);}}/>
 <CaptureHub focusQueue={nav.triage===true} refreshKey={hubRefresh} onReviewed={()=>{void refresh().catch(()=>{});bump();}}/>
 <PersonalRecall/>
 <VoicePanel onSentToHub={()=>{void refresh().catch(()=>{});bump();setHubRefresh(n=>n+1);}} focusVoice={nav.voice===true} audios={history.flatMap(({card,attachments})=>attachments.filter(a=>types.includes(a.mime)).map(a=>({id:a.id,title:card.title,name:a.name})))}/>
 <MobileBridge onImport={()=>{void refresh();bump();setHubRefresh(n=>n+1);}}/>
 <section className="panel" style={panel}><h2>Últimas capturas ({history.length})</h2>{!history.length&&<p className="small muted">Nenhuma captura registrada.</p>}
 {history.map(({card,attachments})=><article key={card.id} className="panel" style={panel}><strong>{card.title}</strong><span className="small muted">{new Date(card.createdAt).toLocaleString("pt-BR")}</span>{card.body&&<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{card.body}</p>}{attachments.map(a=><div key={a.id}>{types.includes(a.mime)&&<audio controls preload="none" src={"/api/quick-capture/audio/"+a.id} style={{maxWidth:"100%"}}/>}<a href={"/api/files/"+a.id} download={a.name}>Baixar · {a.name}</a>{["image/png","image/jpeg"].includes(a.mime)&&card.data?.captureDocument&&<DocumentVision cardId={card.id} fileId={a.id} onSaved={()=>{void refresh().catch(()=>{});bump();setHubRefresh(n=>n+1);}}/>}{a.mime==="application/pdf"&&card.data?.captureDocument&&<DocumentPdf cardId={card.id} fileId={a.id} onSaved={()=>{void refresh().catch(()=>{});bump();setHubRefresh(n=>n+1);}}/>}{["application/pdf","image/png","image/jpeg"].includes(a.mime)&&card.data?.captureDocument&&<DocumentOcr cardId={card.id} fileId={a.id} pdf={a.mime==="application/pdf"} onSaved={()=>{void refresh().catch(()=>{});bump();setHubRefresh(n=>n+1);}}/>}</div>)}<CaptureOrganizer card={card} files={attachments.filter(a=>types.includes(a.mime))} onCreated={()=>bump()}/></article>)}</section>
 </div>;
}
