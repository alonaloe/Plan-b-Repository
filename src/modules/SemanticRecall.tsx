import {useEffect,useRef,useState} from "react";
import {Brain} from "lucide-react";
import {api} from "../api";
import type {RecallFilters,RecallItem} from "../personalRecall";
import RecallSource from "./RecallSource";
import {ProfileConsent} from "./PersonalProfile";
type Depth="preview"|"deep"|"continuous";
type Result={evidenceTicket:string|null;sourcePages:number;sourcePageEnd:number;passagePages:number;passagePageEnd:number;sourceCount:number;passagePage:number;maxPassagePage:number;remaining:number;reused:number;computed:number;total:number;scanned:number;passages:number;partial:number;page:number;depth:Depth;truncated:boolean;items:(RecallItem&{score:number;passageStart:number;passageEnd:number;sourceLength:number})[]};
type HistoryPreview={id:number;title:string;digest:string;text:string;truncated:boolean};
type RelatedItem={id:number;title:string;digest:string;score:number;relatedTo:number;linkTicket:string|null;existingLinkId:number|null};
type SavedHistoryLinks={items:{linkId:number;relatedTo:number;id:number;title:string;digest:string}[];unavailable:number;truncated:boolean};
type PathSpec={refs:{id:number;digest:string}[];linkIds:number[]};
type PathReview={spec:PathSpec;previews:HistoryPreview[];linkIds:number[]};
type HistoryPaths={depth:number;items:{id:number;title:string;digest:string;relatedTo:number;distance:number;path:{id:number;title:string;digest:string}[];linkIds:number[]}[];unavailable:number;truncated:boolean};
type RelatedHistory={page:number;total:number;scanned:number;hasMore:boolean;items:RelatedItem[]};
type HistoricalPassage={id:number;digest:string;index:number;title:string;text:string;start:number;end:number;sourceLength:number;score:number};
type HistoryIndexResult={reused:number;computed:number;page:number;pageEnd:number;maxPage:number;scanned:number;nextPage:number|null;hasMore:boolean};
type GlobalHistoryResult={indexed:number;scanned:number;sourceCount:number;skipped:number;items:HistoricalPassage[]};
type PassageResult={reused:number;computed:number;page:number;maxPage:number;scanned:number;hasMore:boolean;items:HistoricalPassage[]};
type Answer={path?:{linkIds:number[];sequence:string[]};histories?:{id:number;reference:string;title:string;truncated:boolean;start?:number;end?:number;sourceLength?:number}[];profileApplied?:boolean;history?:{id:number;title:string;truncated:boolean};archiveTicket:string|null;model:string;text:string;truncated:boolean;context:{id:string;title:string;source:string;excerpt:string;archiveId?:number;cardId:number|null;spaceId:number|null;passageStart:number;passageEnd:number;sourceLength:number}[]};
const depthKey="plan-b:semantic-depth";
function preferredDepth():Depth{try{const d=localStorage.getItem(depthKey);return d==="deep"||d==="continuous"?d:"preview";}catch{return "preview";}}
export default function SemanticRecall({filters}:{filters:RecallFilters}){
 const [models,setModels]=useState<{name:string;size:number}[]>([]),[model,setModel]=useState(""),[query,setQuery]=useState(""),[localOnly,setLocalOnly]=useState(false),[busy,setBusy]=useState(false),[result,setResult]=useState<Result|null>(null),[error,setError]=useState("");
 const [selected,setSelected]=useState<string[]>([]),[chatModel,setChatModel]=useState(""),[prompt,setPrompt]=useState(""),[chatConfirmed,setChatConfirmed]=useState(false),[answer,setAnswer]=useState<Answer|null>(null);
 const [chatProfileDigest,setChatProfileDigest]=useState<string|null>(null),[resumeProfileDigest,setResumeProfileDigest]=useState<string|null>(null);
 const [archived,setArchived]=useState<{id:number;duplicate:boolean}|null>(null);
 useEffect(()=>setArchived(null),[answer]);
 const [historyList,setHistoryList]=useState<{id:number;title:string;createdAt:string}[]|null>(null),[historyPreviews,setHistoryPreviews]=useState<HistoryPreview[]>([]),[resumePrompt,setResumePrompt]=useState(""),[resumeModel,setResumeModel]=useState(""),[resumeConfirm,setResumeConfirm]=useState(false),[resumeAnswer,setResumeAnswer]=useState<Answer|null>(null),[resumeSaved,setResumeSaved]=useState<{id:number;duplicate:boolean}|null>(null);
 const [related,setRelated]=useState<RelatedHistory|null>(null),[relatedPage,setRelatedPage]=useState(1),[relatedConsent,setRelatedConsent]=useState(false);
 const [historyLinks,setHistoryLinks]=useState<SavedHistoryLinks|null>(null),[linkReview,setLinkReview]=useState<{item:RelatedItem;preview:HistoryPreview}|null>(null),[linkMessage,setLinkMessage]=useState("");
 const [historyPaths,setHistoryPaths]=useState<HistoryPaths|null>(null),[pathDepth,setPathDepth]=useState(2);
 const [pathReview,setPathReview]=useState<PathReview|null>(null);
 const [queuePages,setQueuePages]=useState(8),[queueNotice,setQueueNotice]=useState("");
 const [historyIndex,setHistoryIndex]=useState<HistoryIndexResult|null>(null),[indexPages,setIndexPages]=useState(1);
 const [historyCache,setHistoryCache]=useState(false);
 const [globalQuery,setGlobalQuery]=useState(""),[globalConsent,setGlobalConsent]=useState(false),[globalResults,setGlobalResults]=useState<GlobalHistoryResult|null>(null);
 const [historyQuery,setHistoryQuery]=useState(""),[historyPage,setHistoryPage]=useState(1),[historyConsent,setHistoryConsent]=useState(false),[historyResults,setHistoryResults]=useState<PassageResult|null>(null),[historySelected,setHistorySelected]=useState<HistoricalPassage[]>([]);
 function resetPassages(){setQueueNotice("");setHistoryIndex(null);setHistoryResults(null);setHistorySelected([]);setHistoryConsent(false);setResumeConfirm(false);setResumeAnswer(null);}

 useEffect(()=>{setGlobalResults(null);setGlobalConsent(false);},[model]);
 useEffect(()=>{setRelated(null);setRelatedPage(1);setRelatedConsent(false);setHistoryLinks(null);setHistoryPaths(null);setPathReview(null);setResumeConfirm(false);setLinkReview(null);setLinkMessage("");resetPassages();setHistoryPage(1);},[historyPreviews,model]);
 const [cache,setCache]=useState(false),[cacheStatus,setCacheStatus]=useState<{count:number;bytes:number}|null>(null);
 const [depth,setDepth]=useState<Depth>(preferredDepth),[page,setPage]=useState(1),[passagePage,setPassagePage]=useState(1),[sourcePages,setSourcePages]=useState(1),[passagePages,setPassagePages]=useState(1);
 const scopeKey=JSON.stringify({...filters,query:""});
 const guard=useRef(false),controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{controller.current?.abort();setPage(1);setPassagePage(1);setSourcePages(1);setPassagePages(1);setResult(null);setLocalOnly(false);},[scopeKey]);
 useEffect(()=>{setSelected([]);setChatProfileDigest(null);setPrompt(query);setChatConfirmed(false);setAnswer(null);},[result?.evidenceTicket]);
 function toggleSource(digest:string,checked:boolean){
  setSelected(prev=>checked?prev.length<5?[...prev,digest]:prev:prev.filter(x=>x!==digest));setChatConfirmed(false);setAnswer(null);
 }
 async function askNucleo(){
  if(guard.current||!result?.evidenceTicket||!chatModel||!chatConfirmed||!prompt.trim()||!selected.length)return;
  guard.current=true;setBusy(true);setError("");setAnswer(null);setChatConfirmed(false);setChatProfileDigest(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/local-ai/semantic-chat",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({model:chatModel,prompt,ticket:result.evidenceTicket,selected,confirmed:true,localOnlyConfirmed:true,...(chatProfileDigest?{profileDigest:chatProfileDigest}:{})})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Resposta não concluída");if(!c.signal.aborted)setAnswer(data as Answer);
  }catch(e){setError(c.signal.aborted?"Consulta cancelada.":e instanceof Error?e.message:"Resposta não concluída");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function saveAnswer(){
  if(guard.current||!answer?.archiveTicket||archived||!window.confirm("Salvar pergunta, resposta e cópias dos trechos selecionados no arquivo local? As cópias permanecem mesmo se as fontes originais forem apagadas. Incluído nos backups. A resposta pode refletir preferências pessoais."))return;
  guard.current=true;setBusy(true);setError("");
  try{
   const r=await fetch("/api/local-ai/semantic-archive",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify({ticket:answer.archiveTicket,confirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Arquivo não salvo");setArchived(data);
  }catch(e){setError(e instanceof Error?e.message:"Arquivo não salvo");}
  finally{guard.current=false;setBusy(false);}
 }
 async function historyAction(id?:number,expectedDigest?:string){
  if(guard.current||id!==undefined&&(historyPreviews.length>=3||historyPreviews.some(p=>p.id===id)))return;
  guard.current=true;setBusy(true);setError("");setResumeProfileDigest(null);setResumeConfirm(false);setResumeAnswer(null);setResumeSaved(null);
  try{
   if(id===undefined){setHistoryPreviews([]);setHistoryList(await api.get<{id:number;title:string;createdAt:string}[]>("/api/local-ai/semantic-history"));}
   else{
    const r=await fetch("/api/local-ai/semantic-history",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify({id})});
    const data=await r.json();if(!r.ok)throw Error(data.error||"Consulta não encontrada");if(expectedDigest&&data.digest!==expectedDigest)throw Error("Consulta alterada; refaça a pesquisa relacionada.");setHistoryPreviews(prev=>[...prev,data]);
   }
  }catch(e){setError(e instanceof Error?e.message:"Histórico indisponível");}
  finally{guard.current=false;setBusy(false);}
 }
 async function findGlobalHistory(){
  if(guard.current||!model||!globalConsent||!globalQuery.trim())return;
  guard.current=true;setBusy(true);setError("");setGlobalResults(null);setGlobalConsent(false);setHistoryResults(null);setHistorySelected([]);setPathReview(null);setResumeConfirm(false);setResumeAnswer(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/local-ai/semantic-history-global",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({model,query:globalQuery,confirmed:true,localOnlyConfirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Pesquisa indisponível");if(!c.signal.aborted)setGlobalResults(data);
  }catch(e){setError(c.signal.aborted?"Pesquisa cancelada.":e instanceof Error?e.message:"Pesquisa indisponível");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function findHistoryPassages(){
  if(guard.current||!model||!historyConsent||!historyQuery.trim()||!historyPreviews.length)return;
  guard.current=true;setBusy(true);setError("");setGlobalResults(null);setHistoryResults(null);setHistorySelected([]);setPathReview(null);setHistoryConsent(false);setResumeConfirm(false);setResumeAnswer(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/local-ai/semantic-history-passages",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({model,query:historyQuery,historyRefs:historyPreviews.map(({id,digest})=>({id,digest})),page:historyPage,confirmed:true,localOnlyConfirmed:true,cache:historyCache})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Pesquisa indisponível");if(!c.signal.aborted)setHistoryResults(data);
  }catch(e){setError(c.signal.aborted?"Pesquisa cancelada.":e instanceof Error?e.message:"Pesquisa indisponível");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function prepareHistoryIndex(){
  if(guard.current||!model||!historyConsent||!historyCache||!historyPreviews.length)return;
  guard.current=true;setBusy(true);setError("");setHistoryIndex(null);setHistoryConsent(false);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/local-ai/semantic-history-index",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({model,historyRefs:historyPreviews.map(({id,digest})=>({id,digest})),page:historyPage,pageCount:indexPages,confirmed:true,localOnlyConfirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Indexação indisponível");if(!c.signal.aborted)setHistoryIndex(data);
  }catch(e){setError(c.signal.aborted?"Indexação cancelada.":e instanceof Error?e.message:"Indexação indisponível");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function createIndexQueue(){
  if(guard.current||!model||!historyConsent||!historyCache||!historyPreviews.length)return;
  guard.current=true;setBusy(true);setError("");setQueueNotice("");setHistoryConsent(false);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/history-index-queue/create",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({model,historyRefs:historyPreviews.map(({id,digest})=>({id,digest})),page:historyPage,pageCount:queuePages,confirmed:true,localOnlyConfirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Fila indisponível");if(!c.signal.aborted)setQueueNotice("Fila salva: "+data.queue.total+" página(s). Abra a Central de Comando para retomar.");
  }catch(e){setError(c.signal.aborted?"Criação cancelada.":e instanceof Error?e.message:"Fila indisponível");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 function toggleHistoryPassage(p:HistoricalPassage,checked:boolean){
  setHistorySelected(prev=>checked?prev.length<4?[...prev,p]:prev:prev.filter(v=>v.id!==p.id||v.index!==p.index));
  setPathReview(null);setResumeConfirm(false);setResumeAnswer(null);setResumeSaved(null);
 }
 async function findRelated(){
  if(guard.current||!historyPreviews.length||!model||!relatedConsent)return;
  guard.current=true;setBusy(true);setError("");setRelated(null);setRelatedConsent(false);setLinkReview(null);setLinkMessage("");
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/local-ai/semantic-history-related",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({model,historyRefs:historyPreviews.map(p=>({id:p.id,digest:p.digest})),page:relatedPage,confirmed:true,localOnlyConfirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Pesquisa relacionada indisponível");if(!c.signal.aborted)setRelated(data);
  }catch(e){setError(c.signal.aborted?"Pesquisa cancelada.":e instanceof Error?e.message:"Pesquisa relacionada indisponível");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function loadHistoryLinks(){
  if(guard.current||!historyPreviews.length)return;
  guard.current=true;setBusy(true);setError("");setHistoryLinks(null);
  try{setHistoryLinks(await api.post<SavedHistoryLinks>("/api/local-ai/semantic-history-links",{historyRefs:historyPreviews.map(p=>({id:p.id,digest:p.digest}))}));}
  catch(e){setError(e instanceof Error?e.message:"Vínculos indisponíveis");}finally{guard.current=false;setBusy(false);}
 }
 async function loadHistoryPaths(){
  if(guard.current||!historyPreviews.length)return;
  guard.current=true;setBusy(true);setError("");setHistoryPaths(null);setPathReview(null);setResumeConfirm(false);
  try{setHistoryPaths(await api.post<HistoryPaths>("/api/local-ai/semantic-history-paths",{historyRefs:historyPreviews.map(p=>({id:p.id,digest:p.digest})),depth:pathDepth}));}
  catch(e){setError(e instanceof Error?e.message:"Caminhos indisponíveis");}finally{guard.current=false;setBusy(false);}
 }
 async function reviewHistoryPath(item:HistoryPaths["items"][number]){
  if(guard.current)return;
  guard.current=true;setBusy(true);setError("");setPathReview(null);setHistorySelected([]);setResumeConfirm(false);setResumeProfileDigest(null);setResumeAnswer(null);setResumeSaved(null);
  try{
   const spec={refs:item.path.map(({id,digest})=>({id,digest})),linkIds:item.linkIds};
   const data=await api.post<Omit<PathReview,"spec">>("/api/local-ai/semantic-history-path-preview",spec);
   setPathReview({...data,spec});
  }catch(e){setError(e instanceof Error?e.message:"Caminho indisponível");}finally{guard.current=false;setBusy(false);}
 }
 async function reviewLink(item:RelatedItem){
  if(guard.current||!item.linkTicket||!historyPreviews.some(p=>p.id===item.relatedTo))return;
  guard.current=true;setBusy(true);setError("");setLinkReview(null);setLinkMessage("");
  try{
   const preview=await api.post<HistoryPreview>("/api/local-ai/semantic-history",{id:item.id});
   if(preview.digest!==item.digest)throw Error("Consulta alterada; compare novamente.");
   setLinkReview({item,preview});
  }catch(e){setError(e instanceof Error?e.message:"Revisão indisponível");}finally{guard.current=false;setBusy(false);}
 }
 async function saveHistoryLink(){
  if(guard.current||!linkReview?.item.linkTicket||!window.confirm("Salvar a relação entre as duas consultas na rede de memória local? Não altera os arquivos originais."))return;
  guard.current=true;setBusy(true);setError("");
  try{
   const r=await api.post<{id:number;duplicate:boolean}>("/api/local-ai/semantic-history-link",{ticket:linkReview.item.linkTicket,confirmed:true});
   setRelated(v=>v?{...v,items:v.items.map(h=>h.id===linkReview.item.id?{...h,existingLinkId:r.id}:h)}:null);
   setLinkMessage(r.duplicate?"Vínculo já existente.":"Vínculo salvo na rede de memória.");setLinkReview(null);setHistoryLinks(null);setHistoryPaths(null);
  }catch(e){setError(e instanceof Error?e.message:"Vínculo não salvo");}finally{guard.current=false;setBusy(false);}
 }
 async function continueHistory(){
  if(guard.current||(!historyPreviews.length&&!historySelected.length)||!resumeModel||!resumePrompt.trim()||!resumeConfirm)return;
  guard.current=true;setBusy(true);setError("");setResumeConfirm(false);setResumeAnswer(null);setResumeSaved(null);setResumeProfileDigest(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/local-ai/semantic-continue",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({model:resumeModel,prompt:resumePrompt,...(historySelected.length?{historyPassages:historySelected.map(({id,digest,index})=>({id,digest,index}))}:pathReview?{historyPath:pathReview.spec}:{historyRefs:historyPreviews.map(p=>({id:p.id,digest:p.digest}))}),confirmed:true,localOnlyConfirmed:true,...(resumeProfileDigest?{profileDigest:resumeProfileDigest}:{})})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Continuação indisponível");if(!c.signal.aborted)setResumeAnswer(data);
  }catch(e){setError(c.signal.aborted?"Consulta cancelada.":e instanceof Error?e.message:"Continuação indisponível");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function saveContinuation(){
  if(guard.current||!resumeAnswer?.archiveTicket||resumeSaved||!window.confirm("Salvar nova pergunta, resposta e referências aos arquivos anteriores no histórico local? Não modifica nem duplica o texto dos arquivos anteriores. A resposta pode refletir preferências pessoais."))return;
  guard.current=true;setBusy(true);setError("");
  try{
   const r=await fetch("/api/local-ai/semantic-archive",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify({ticket:resumeAnswer.archiveTicket,confirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Arquivo não salvo");setResumeSaved(data);
  }catch(e){setError(e instanceof Error?e.message:"Arquivo não salvo");}
  finally{guard.current=false;setBusy(false);}
 }
 function chooseDepth(d:Depth){setDepth(d);setPage(1);setPassagePage(1);setSourcePages(1);setPassagePages(1);setResult(null);setLocalOnly(false);try{localStorage.setItem(depthKey,d);}catch{/* browser storage unavailable */}}
 async function detect(){
  if(guard.current)return;guard.current=true;setBusy(true);setError("");
  try{const r=await api.get<{models:{name:string;size:number}[]}>("/api/local-ai/models");setModels(r.models);setModel(r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo GGUF local encontrado.");}
  catch(e){setError(e instanceof Error?e.message:"Ollama indisponível");}finally{guard.current=false;setBusy(false);}
 }
 async function search(){
  if(guard.current||!model||!localOnly||!query.trim())return;guard.current=true;setBusy(true);setError("");setResult(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/semantic-recall",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({query,filters:{...filters,query:""},model,confirmed:true,localOnlyConfirmed:true,depth,page,cache,passagePage,sourcePages,passagePages})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Busca não concluída");setResult(data as Result);setCacheStatus(null);
  }catch(e){setError(c.signal.aborted?"Busca cancelada.":e instanceof Error?e.message:"Busca não concluída");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function manageCache(clear:boolean){
  if(guard.current||clear&&!window.confirm("Limpar todos os vetores derivados locais? Os registros originais serão preservados."))return;
  guard.current=true;setBusy(true);setError("");
  try{const r=await fetch("/api/semantic-cache",{method:clear?"POST":"GET",headers:{"content-type":"application/json"},credentials:"same-origin",...(clear?{body:JSON.stringify({confirmed:true})}:{})});const data=await r.json();if(!r.ok)throw Error(data.error||"Cache indisponível");setCacheStatus(data);if(clear){setResult(null);setGlobalResults(null);setHistoryIndex(null);}}
  catch(e){setError(e instanceof Error?e.message:"Cache indisponível");}finally{guard.current=false;setBusy(false);}
 }
 return <details className="panel" style={{padding:12,minWidth:0}}>
  <summary style={{cursor:"pointer"}}><Brain size={16}/> Pesquisa por significado (IA local)</summary>
  <div style={{display:"grid",gap:8,marginTop:10}}>
   <p className="small muted">Compara sua pergunta a até 60 fontes por página (até quatro combinações de páginas por consulta), dentro dos filtros acima (exceto palavras-chave). Use um modelo de embeddings instalado no Ollama. Nenhum registro original é alterado. O cache opcional guarda apenas vetores derivados no banco local.</p>
   <p className="small muted">Escopo: {filters.kind} · {filters.period} · {filters.category}{filters.openOnly?" · apenas abertos":""}{filters.kind==="conversation"||filters.kind==="all"&&filters.includeArchives?" · com arquivos quando compatíveis com os filtros":" · sem arquivos"}</p>
   <button className="btn" disabled={busy} onClick={()=>void detect()}>Detectar modelos locais</button>
   {models.length>0&&<select className="input" aria-label="Modelo de embeddings" value={model} disabled={busy} onChange={e=>{setModel(e.target.value);setResult(null);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name} ({(m.size/1e9).toFixed(1)} GB)</option>)}</select>}
   <section className="panel" style={{padding:12,display:"grid",gap:8}}>
    <strong>Consultar memória histórica local</strong>
    <p className="small muted">Escolha até três arquivos históricos (consultas, capturas do Hub ou arquivos importados incluídos), revise as prévias e consulte sem nova busca por embeddings. As prévias exibidas, sua pergunta e, se autorizado, o perfil pessoal serão enviados ao modelo local.</p>
    <section className="panel" style={{padding:8,display:"grid",gap:8}}>
     <strong>Pesquisar todos os trechos históricos indexados</strong>
     <p className="small muted">Compara somente os vetores já registrados no cache compartilhado para o modelo selecionado, sem analisar novamente os textos no Ollama. Não é busca em todos os arquivos. Para índices anteriores à Alpha 69, repita a preparação para registrá-los sem recalcular vetores válidos.</p>
     <input className="input" value={globalQuery} maxLength={500} disabled={busy} placeholder="O que você quer recuperar de toda a memória indexada?" onChange={e=>{setGlobalQuery(e.target.value);setGlobalResults(null);setGlobalConsent(false);setHistorySelected([]);setResumeConfirm(false);setResumeAnswer(null);}}/>
     <label><input type="checkbox" checked={globalConsent} disabled={busy||!model} onChange={e=>setGlobalConsent(e.target.checked)}/> Autorizo a pesquisa no índice local e o envio da pergunta ao modelo de embeddings local.</label>
     <button className="btn" disabled={busy||!model||!globalConsent||!globalQuery.trim()} onClick={()=>void findGlobalHistory()}>Pesquisar índice histórico</button>
     {globalResults&&<><p role="status" className="small">{globalResults.scanned} trechos válidos de {globalResults.sourceCount} arquivos · {globalResults.indexed} entradas registradas · {globalResults.skipped} ignoradas. {globalResults.items.length===0?"Nenhum trecho disponível para este modelo.":"Até 12 resultados com maior similaridade."}</p>{globalResults.items.map(p=>{const checked=historySelected.some(v=>v.id===p.id&&v.index===p.index);return <article className="panel" key={p.id+":"+p.index} style={{padding:8}}><strong>{p.title}</strong><p className="small muted">Posições {p.start}–{p.end} de {p.sourceLength} · similaridade {p.score.toFixed(3)}</p><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{p.text}</div><label><input type="checkbox" checked={checked} disabled={busy||!checked&&historySelected.length>=4} onChange={e=>toggleHistoryPassage(p,e.target.checked)}/> Usar trecho na resposta</label></article>})}</>}
    </section>
    <button className="btn" disabled={busy} onClick={()=>void historyAction()}>Carregar consultas recentes</button>
    {historyList&&<>{historyList.length===0?<p>Nenhuma consulta semântica arquivada.</p>:<select aria-label="Adicionar consulta anterior" className="input" value="" disabled={busy||historyPreviews.length>=3} onChange={e=>{if(e.target.value)void historyAction(Number(e.target.value));}}><option value="">Adicionar consulta ({historyPreviews.length}/3)</option>{historyList.filter(h=>!historyPreviews.some(p=>p.id===h.id)).map(h=><option key={h.id} value={h.id}>{h.title} (#{h.id})</option>)}</select>}</>}
    {historyPreviews.length>0&&<>{historyPreviews.map((p,i)=><article className="panel" key={p.id} style={{padding:8,display:"grid",gap:6}}><strong>[H{i+1}] {p.title}</strong><div style={{maxHeight:240,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{p.text}</div>{p.truncated&&<p className="small muted">Prévia parcial de até 8.000 caracteres. Abra o arquivo completo para conferir.</p>}<RecallSource archiveId={p.id} cardId={null} spaceId={null}/><button className="btn" disabled={busy} onClick={()=>{setHistoryPreviews(prev=>prev.filter(v=>v.id!==p.id));setResumeProfileDigest(null);setResumeConfirm(false);setResumeAnswer(null);setResumeSaved(null);}}>Remover consulta</button></article>)}
     <section className="panel" style={{padding:8,display:"grid",gap:6}}>
      <strong>Buscar trechos profundos nas consultas selecionadas</strong>
      <p className="small muted">Pesquisa por significado em páginas de até 12 trechos por arquivo, inclusive além da prévia inicial. Escolha até quatro trechos para substituir as prévias históricas na próxima resposta. O cache é opcional e compartilha o limite da pesquisa por significado.</p>
      <input className="input" value={historyQuery} maxLength={500} disabled={busy} placeholder="O que você deseja recuperar?" onChange={e=>{setHistoryQuery(e.target.value);setHistoryPage(1);resetPassages();}}/>
      <label>Página de trechos <input className="input" type="number" min={1} max={1000} value={historyPage} disabled={busy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=1000){setHistoryPage(n);if(n===1000)setIndexPages(1);resetPassages();}}}/></label>
      <label><input type="checkbox" checked={historyConsent} disabled={busy||!model} onChange={e=>setHistoryConsent(e.target.checked)}/> Autorizo analisar os trechos desta página no modelo de embeddings local.</label>
      <label><input type="checkbox" checked={historyCache} disabled={busy} onChange={e=>{setHistoryCache(e.target.checked);resetPassages();}}/> Reutilizar e salvar vetores dos trechos no SQLite local (incluídos nos backups físicos).</label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={busy} onClick={()=>void manageCache(false)}>Ver cache compartilhado</button><button className="btn" disabled={busy} onClick={()=>void manageCache(true)}>Limpar cache compartilhado</button></div>
      {cacheStatus&&<p className="small muted">{cacheStatus.count} vetores locais · {(cacheStatus.bytes/1048576).toFixed(2)} MiB</p>}
      <div className="panel" style={{padding:8,display:"grid",gap:6}}>
       <strong>Preparar índice local de trechos</strong>
       <p className="small muted">Sem pergunta: calcula somente os vetores ausentes das consultas escolhidas. Marque a autorização e o cache acima. Cada lote prepara até 24 trechos por arquivo (72 no total); pode cancelar. Não altera os textos.</p>
       <label>Páginas no lote <select className="input" disabled={busy} value={indexPages} onChange={e=>{setIndexPages(Number(e.target.value));setHistoryIndex(null);setHistoryConsent(false);}}><option value={1}>1</option><option value={2} disabled={historyPage===1000}>2</option></select></label>
       <button className="btn" disabled={busy||!model||!historyConsent||!historyCache||historyPage+indexPages-1>1000} onClick={()=>void prepareHistoryIndex()}>Preparar lote sem pesquisa</button>
       <label>Páginas da fila (1–32) <input type="number" className="input" min={1} max={32} value={queuePages} disabled={busy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=32){setQueuePages(n);setHistoryConsent(false);}}}/></label>
       <button className="btn" disabled={busy||!model||!historyConsent||!historyCache} onClick={()=>void createIndexQueue()}>Salvar fila de preparação</button>
       {queueNotice&&<p role="status">{queueNotice}</p>}
       {historyIndex&&<><p role="status">Páginas {historyIndex.page}–{historyIndex.pageEnd} de {historyIndex.maxPage} · {historyIndex.scanned} trechos · {historyIndex.computed} novos · {historyIndex.reused} já preparados.</p>{historyIndex.nextPage!==null&&<button className="btn" disabled={busy} onClick={()=>{setHistoryPage(historyIndex.nextPage!);resetPassages();if(historyIndex.nextPage===1000)setIndexPages(1);}}>Selecionar próximo lote</button>}</>}
      </div>
      <button className="btn" disabled={busy||!model||!historyConsent||!historyQuery.trim()} onClick={()=>void findHistoryPassages()}>Pesquisar trechos históricos</button>
      {historyResults&&<><p className="small muted">{historyResults.scanned} trechos analisados · {historyResults.reused} reutilizados · {historyResults.computed} calculados · página {historyResults.page} de {historyResults.maxPage} · {historySelected.length}/4 selecionados. {historyResults.hasMore?"Há mais páginas.":""}</p>{historyResults.items.map(p=>{const checked=historySelected.some(v=>v.id===p.id&&v.index===p.index);return <article className="panel" key={p.id+":"+p.index} style={{padding:8}}><strong>{p.title}</strong><p className="small muted">Posições {p.start}–{p.end} de {p.sourceLength} · similaridade {p.score.toFixed(3)}</p><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{p.text}</div><label><input type="checkbox" checked={checked} disabled={busy||!checked&&historySelected.length>=4} onChange={e=>toggleHistoryPassage(p,e.target.checked)}/> Usar trecho na resposta</label></article>})}</>}
      {historySelected.length>0&&<button className="btn" disabled={busy} onClick={()=>{setHistorySelected([]);setResumeConfirm(false);setResumeAnswer(null);}}>Voltar às prévias individuais</button>}
     </section>
     <section className="panel" style={{padding:8,display:"grid",gap:6}}>
      <strong>Descobrir consultas relacionadas</strong>
      <p className="small muted">Usa o modelo de embeddings selecionado acima para comparar amostras das consultas escolhidas e até 30 outros arquivos do Núcleo por página, sem perfil, sem nuvem e sem salvar vetores. Resultados são sugestões, não confirmação de relação.</p>
      <label>Página <input className="input" type="number" min={1} max={1000} value={relatedPage} disabled={busy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=1000){setRelatedPage(n);setRelated(null);setRelatedConsent(false);setLinkReview(null);}}}/></label>
      <label><input type="checkbox" checked={relatedConsent} disabled={busy||!model} onChange={e=>setRelatedConsent(e.target.checked)}/> Autorizo comparar amostras dos arquivos desta página no Ollama local.</label>
      <button className="btn" disabled={busy||!model||!relatedConsent} onClick={()=>void findRelated()}>Buscar consultas relacionadas</button>
      {related&&<><p className="small muted">{related.scanned} de {related.total} outros arquivos comparados nesta página.{related.hasMore?" Há outras páginas.":""} Similaridade de -1 a 1.</p>{related.items.length===0?<p>Sem outros arquivos nesta página.</p>:related.items.map(h=><article key={h.id} className="panel" style={{padding:8}}><strong>{h.title}</strong><p className="small muted">Similaridade {h.score.toFixed(3)} · aproximação a H{historyPreviews.findIndex(p=>p.id===h.relatedTo)+1}</p><button className="btn" disabled={busy||historyPreviews.length>=3} onClick={()=>void historyAction(h.id,h.digest)}>Revisar e adicionar</button>{h.existingLinkId?<p className="small muted">Vínculo existente #{h.existingLinkId}</p>:<button className="btn" disabled={busy||!h.linkTicket} onClick={()=>void reviewLink(h)}>Revisar vínculo permanente</button>}</article>)}</>}
      {linkReview&&<article className="panel" style={{padding:8,display:"grid",gap:6}}><strong>Revisar relação com H{historyPreviews.findIndex(p=>p.id===linkReview.item.relatedTo)+1}: {linkReview.preview.title}</strong><div style={{maxHeight:240,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{linkReview.preview.text}</div>{linkReview.preview.truncated&&<p className="small muted">Prévia parcial.</p>}<p className="small muted">Similaridade não é comprovação de fatos. A relação ficará na rede de memória e nos backups.</p><button className="btn btn-accent" disabled={busy} onClick={()=>void saveHistoryLink()}>Confirmar vínculo permanente</button><button className="btn" disabled={busy} onClick={()=>setLinkReview(null)}>Cancelar revisão</button></article>}
      {linkMessage&&<p role="status">{linkMessage}</p>}
      <button className="btn" disabled={busy} onClick={()=>void loadHistoryLinks()}>Ver vínculos já salvos (offline)</button>
      {historyLinks&&<><p className="small muted">{historyLinks.items.length} vínculos atuais · {historyLinks.unavailable} indisponíveis.{historyLinks.truncated?" Lista limitada a 30.":""}</p>{historyLinks.items.map(h=><article className="panel" style={{padding:8}} key={h.linkId}><strong>{h.title}</strong><p className="small muted">Vínculo #{h.linkId} com H{historyPreviews.findIndex(p=>p.id===h.relatedTo)+1}</p><button className="btn" disabled={busy||historyPreviews.length>=3||historyPreviews.some(p=>p.id===h.id)} onClick={()=>void historyAction(h.id,h.digest)}>Revisar e adicionar</button></article>)}</>}
      <div style={{display:"grid",gap:6,borderTop:"1px solid var(--border)",paddingTop:8}}>
       <strong>Explorar caminhos da memória (offline)</strong>
       <p className="small muted">Segue somente vínculos atuais entre consultas do Núcleo. Uma cadeia indireta não comprova relação direta nem cria novos vínculos. Cada resultado pode ser revisado antes de entrar no contexto.</p>
       <label>Profundidade <select className="input" value={pathDepth} disabled={busy} onChange={e=>{setPathDepth(Number(e.target.value));setHistoryPaths(null);setPathReview(null);setResumeConfirm(false);}}>{[1,2,3].map(d=><option key={d} value={d}>{d} {d===1?"vínculo":"vínculos"}</option>)}</select></label>
       <button className="btn" disabled={busy} onClick={()=>void loadHistoryPaths()}>Explorar caminhos registrados</button>
       {historyPaths&&<><p className="small muted">{historyPaths.items.length} consultas alcançadas · {historyPaths.unavailable} vínculos indisponíveis.{historyPaths.truncated?" Limite de 30 consultas atingido.":""} Caminhos verificados no momento da busca.</p>{historyPaths.items.length===0?<p>Nenhum caminho atual encontrado.</p>:historyPaths.items.map(h=><article className="panel" style={{padding:8}} key={h.id}><strong>{h.title}</strong><p className="small muted">{h.distance===1?"Relação direta":"Relação indireta"} · {h.distance} {h.distance===1?"vínculo":"vínculos"}</p><ol style={{paddingLeft:20,margin:"6px 0"}}>{h.path.map((p,i)=><li key={p.id}>{p.title}{i>0&&<span className="small muted"> · vínculo #{h.linkIds[i-1]}</span>}</li>)}</ol><button className="btn" disabled={busy||historyPreviews.length>=3||historyPreviews.some(p=>p.id===h.id)} onClick={()=>void historyAction(h.id,h.digest)}>Revisar e adicionar</button><button className="btn" disabled={busy} onClick={()=>void reviewHistoryPath(h)}>Usar caminho completo</button></article>)}</>}
      {pathReview&&<article className="panel" style={{padding:8,display:"grid",gap:6}}><strong>Caminho selecionado como contexto (substitui a seleção individual nesta consulta)</strong><p className="small muted">Até 4.000 caracteres por fonte. Revise cada prévia. Vínculos não comprovam fatos.</p>{pathReview.previews.map((p,i)=><article key={p.id} className="panel" style={{padding:8}}><strong>[H{i+1}] {p.title}</strong>{i>0&&<p className="small muted">Vínculo #{pathReview.linkIds[i-1]}</p>}<div style={{maxHeight:200,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{p.text}</div>{p.truncated&&<p className="small muted">Prévia parcial</p>}</article>)}<button className="btn" disabled={busy} onClick={()=>{setPathReview(null);setResumeConfirm(false);setResumeAnswer(null);}}>Voltar à seleção individual</button></article>}
      </div>
     </section>
    </>}
    {(historyPreviews.length>0||historySelected.length>0)&&<>
     {historySelected.length>0&&<div className="panel" style={{padding:8}}><strong>Trechos selecionados ({historySelected.length}/4)</strong>{historySelected.map(p=><div key={p.id+":"+p.index} className="small">{p.title} · posições {p.start}–{p.end}</div>)}<button className="btn" disabled={busy} onClick={()=>{setHistorySelected([]);setResumeConfirm(false);setResumeAnswer(null);}}>Limpar seleção de trechos</button></div>}
     <label>Modelo conversacional local <select className="input" value={resumeModel} disabled={busy} onChange={e=>{setResumeModel(e.target.value);setResumeConfirm(false);setResumeAnswer(null);}}><option value="">Escolha um modelo</option>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>
     <textarea className="input" rows={3} maxLength={6000} value={resumePrompt} disabled={busy} placeholder="Continue sua conversa com uma nova pergunta" onChange={e=>{setResumePrompt(e.target.value);setResumeConfirm(false);setResumeAnswer(null);}}/>
     <ProfileConsent digest={resumeProfileDigest} onChange={d=>{setResumeProfileDigest(d);setResumeConfirm(false);setResumeAnswer(null);}} disabled={busy}/>
     <label><input type="checkbox" checked={resumeConfirm} disabled={busy} onChange={e=>setResumeConfirm(e.target.checked)}/> Autorizo o envio do contexto histórico selecionado (prévias, trechos ou caminho), da nova pergunta e do perfil se selecionado ao Ollama local, sem nuvem.</label>
     <button className="btn btn-accent" disabled={busy||!resumeModel||!resumeConfirm||!resumePrompt.trim()} onClick={()=>void continueHistory()}>{historySelected.length?"Consultar trechos selecionados":pathReview?"Consultar caminho completo":"Consultar histórico selecionado"}</button>
     {resumeAnswer&&<><p role="status">Resposta · {resumeAnswer.model}{resumeAnswer.truncated?" · truncada":""}{resumeAnswer.profileApplied?" · perfil aplicado":""}</p><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{resumeAnswer.text}</div>{resumeAnswer.histories?.map(h=><div key={h.reference} className="small muted">[{h.reference}] {h.title}{h.start!==undefined?" · posições "+h.start+"–"+h.end+" de "+h.sourceLength:h.truncated?" · prévia parcial":""}<RecallSource archiveId={h.id} cardId={null} spaceId={null}/></div>)}{resumeAnswer.path&&<p className="small muted">Caminho registrado: {resumeAnswer.path.sequence.join(" → ")} · vínculos {resumeAnswer.path.linkIds.join(", ")}</p>}<p className="small muted">Contexto histórico, não confirmação de fatos. A resposta não é salva automaticamente.</p>{resumeSaved?<div role="status">Consulta salva · arquivo #{resumeSaved.id}<RecallSource archiveId={resumeSaved.id} cardId={null} spaceId={null}/></div>:<button className="btn" disabled={busy||!resumeAnswer.archiveTicket} onClick={()=>void saveContinuation()}>Salvar continuação</button>}</>}
    </>}
   </section>
   <label>Profundidade (preferência deste navegador)<select className="input" value={depth} disabled={busy} onChange={e=>chooseDepth(e.target.value as Depth)}><option value="preview">Rápida — início da fonte</option><option value="deep">Ampliada — até quatro trechos distribuídos</option><option value="continuous">Contínua — páginas de trechos consecutivos</option></select></label>
   <label>Página de fontes <input className="input" type="number" min={1} max={1000} value={page} disabled={busy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=1000){setPage(n);setPassagePage(1);setSourcePages(1);setPassagePages(1);setResult(null);setLocalOnly(false);}}}/></label>
   <label>Quantidade de páginas de fontes <select className="input" value={sourcePages} disabled={busy} onChange={e=>{setSourcePages(Number(e.target.value));setPassagePages(1);setResult(null);setLocalOnly(false);}}>{[1,2,3,4].filter(n=>page+n-1<=1000).map(n=><option key={n} value={n}>{n}</option>)}</select></label>
   {depth==="continuous"&&<><label>Página de trechos <input className="input" type="number" min={1} max={4096} value={passagePage} disabled={busy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=4096){setPassagePage(n);setPassagePages(1);setResult(null);setLocalOnly(false);}}}/></label><label>Quantidade de páginas de trechos <select className="input" value={passagePages} disabled={busy} onChange={e=>{setPassagePages(Number(e.target.value));setResult(null);setLocalOnly(false);}}>{[1,2,3,4].filter(n=>n*sourcePages<=4&&passagePage+n-1<=4096).map(n=><option key={n} value={n}>{n}</option>)}</select></label><p className="small muted">Até quatro trechos por fonte por página, com sobreposição. O ranking combina todas as páginas selecionadas. Lotes maiores podem levar mais tempo.</p></>}
   <label><input type="checkbox" checked={localOnly} disabled={busy} onChange={e=>setLocalOnly(e.target.checked)}/> Confirmo Ollama local, sem nuvem, e autorizo comparar os trechos neste lote de páginas e profundidade.</label>
   <label><input type="checkbox" checked={cache} disabled={busy} onChange={e=>{setCache(e.target.checked);setResult(null);}}/> Reutilizar e salvar vetores localmente nesta consulta (incluídos nos backups SQLite).</label>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={busy} onClick={()=>void manageCache(false)}>Ver cache</button><button className="btn" disabled={busy} onClick={()=>void manageCache(true)}>Limpar cache</button></div>
   {cacheStatus&&<p className="small muted">{cacheStatus.count} vetores locais · {(cacheStatus.bytes/1048576).toFixed(2)} MiB de vetores</p>}
   <textarea className="input" rows={3} maxLength={500} value={query} disabled={busy} onChange={e=>{setQuery(e.target.value);setResult(null);}} placeholder="Descreva a lembrança ou o assunto que procura"/>
   <button className="btn btn-accent" disabled={busy||!model||!localOnly||!query.trim()} onClick={()=>void search()}>{busy?"Processando…":"Pesquisar por significado"}</button>
   {busy&&controller.current&&<button className="btn" onClick={()=>controller.current?.abort()}>Cancelar consulta</button>}
   {error&&<p role="alert">{error}</p>}
   {result&&<><p role="status">Fontes: páginas {result.page}–{result.sourcePageEnd} · {result.scanned} de {result.sourceCount} fontes do lote · {result.passages} trechos comparados · {result.items.length} resultados</p>
    <p className="small muted">{result.reused} trechos reutilizados · {result.computed} calculados nesta consulta</p>
    {result.depth==="continuous"?<><p className="small muted">Trechos: páginas {result.passagePage}–{result.passagePageEnd} de {result.maxPassagePage} · {result.remaining} fontes com trechos posteriores.</p>{result.maxPassagePage>0&&<div style={{display:"flex",gap:8}}><button className="btn" disabled={busy||passagePage<=1} onClick={()=>{setPassagePage(p=>Math.max(1,p-passagePages));setResult(null);setLocalOnly(false);}}>Trechos anteriores</button><button className="btn" disabled={busy||result.passagePageEnd>=result.maxPassagePage||result.passagePageEnd>=4096} onClick={()=>{setPassagePage(result.passagePageEnd+1);setPassagePages(n=>Math.min(n,4096-result.passagePageEnd));setResult(null);setLocalOnly(false);}}>Próximos trechos</button></div>}</>:result.partial>0&&<p className="small muted">{result.partial} fontes longas examinadas parcialmente. Abra a fonte para ler tudo.</p>}
    {result.total>result.sourceCount&&<p className="small muted">Há {Math.ceil(result.total/60)} páginas no escopo. Altere a página para comparar outras fontes; resultados são classificados somente dentro do lote selecionado.</p>}
    {result.items.map(i=><article className="panel" style={{padding:10,display:"grid",gap:6,overflowWrap:"anywhere"}} key={i.digest}><strong>{i.title}</strong><span className="small muted">{i.source} · similaridade: {i.score.toFixed(3)}</span><span style={{whiteSpace:"pre-wrap"}}>{i.excerpt}</span><span className="small muted">{i.sourceLength?`Trecho ${i.passageStart+1}–${i.passageEnd} de ${i.sourceLength} caracteres`:"Sem corpo textual"}</span><RecallSource archiveId={i.archiveId} cardId={i.cardId} spaceId={i.spaceId}/>{result.evidenceTicket&&<label><input type="checkbox" checked={selected.includes(i.digest)} disabled={busy||!selected.includes(i.digest)&&selected.length>=5} onChange={e=>toggleSource(i.digest,e.target.checked)}/> Usar este trecho na resposta do Núcleo</label>}</article>)}
    {result.evidenceTicket&&<section className="panel" style={{padding:12,display:"grid",gap:8}}>
     <strong>Consultar Núcleo com os trechos selecionados ({selected.length}/5)</strong>
     <label>Modelo conversacional local <select className="input" value={chatModel} disabled={busy} onChange={e=>{setChatModel(e.target.value);setChatConfirmed(false);setAnswer(null);}}><option value="">Escolha um modelo de conversa</option>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>
     <textarea className="input" rows={3} value={prompt} maxLength={6000} disabled={busy} placeholder="Pergunte ao Núcleo sobre os trechos" onChange={e=>{setPrompt(e.target.value);setChatConfirmed(false);setAnswer(null);}}/>
     <ProfileConsent digest={chatProfileDigest} onChange={d=>{setChatProfileDigest(d);setChatConfirmed(false);setAnswer(null);}} disabled={busy}/>
     <label><input type="checkbox" checked={chatConfirmed} disabled={busy||selected.length===0} onChange={e=>setChatConfirmed(e.target.checked)}/> Autorizo enviar os trechos marcados, a pergunta e o perfil se selecionado ao Ollama local, sem nuvem.</label>
     <button className="btn btn-accent" disabled={busy||!chatModel||!prompt.trim()||!chatConfirmed||selected.length===0} onClick={()=>void askNucleo()}>Consultar Núcleo</button>
     {answer&&<><p role="status">Resposta do Núcleo · {answer.model}{answer.truncated?" · resposta truncada":""}{answer.profileApplied?" · perfil aplicado":""}</p><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{answer.text}</div><strong>Fontes selecionadas e conferidas</strong>{answer.context.map(ref=><article key={ref.id} className="panel" style={{padding:8}}><strong>[{ref.id}] {ref.title}</strong><p className="small muted">{ref.source}</p><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{ref.excerpt}</p><RecallSource archiveId={ref.archiveId} cardId={ref.cardId} spaceId={ref.spaceId}/></article>)}<p className="small muted">A IA pode errar ou atribuir conclusões incorretas às fontes; confira as evidências.</p>{archived?<div role="status">{archived.duplicate?"Já estava no histórico":"Salvo no histórico local"} · arquivo #{archived.id}<RecallSource archiveId={archived.id} cardId={null} spaceId={null}/></div>:answer.archiveTicket?<button className="btn" disabled={busy} onClick={()=>void saveAnswer()}>Salvar consulta na memória permanente</button>:<p className="small muted">Resposta indisponível para arquivamento.</p>}</>}
     <p className="small muted">A seleção expira após dez minutos ou reinício do servidor. Nenhum diálogo é salvo automaticamente. Se desejar, salve antes de a pesquisa expirar; o arquivo pode ser reaberto em Conversas.</p>
    </section>}
    <p className="small muted">Similaridade de -1 a 1, não probabilidade de acerto. Confira as fontes, particularmente conversas históricas. A pesquisa literal continua disponível.</p></>}
  </div>
 </details>;
}
