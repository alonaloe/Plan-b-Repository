import {useEffect,useRef,useState} from "react";
import {Brain} from "lucide-react";
import {api} from "../api";
import type {RecallFilters,RecallItem} from "../personalRecall";
import RecallSource from "./RecallSource";
type Depth="preview"|"deep"|"continuous";
type Result={sourceCount:number;passagePage:number;maxPassagePage:number;remaining:number;reused:number;computed:number;total:number;scanned:number;passages:number;partial:number;page:number;depth:Depth;truncated:boolean;items:(RecallItem&{score:number;passageStart:number;passageEnd:number;sourceLength:number})[]};
const depthKey="plan-b:semantic-depth";
function preferredDepth():Depth{try{const d=localStorage.getItem(depthKey);return d==="deep"||d==="continuous"?d:"preview";}catch{return "preview";}}
export default function SemanticRecall({filters}:{filters:RecallFilters}){
 const [models,setModels]=useState<{name:string;size:number}[]>([]),[model,setModel]=useState(""),[query,setQuery]=useState(""),[localOnly,setLocalOnly]=useState(false),[busy,setBusy]=useState(false),[result,setResult]=useState<Result|null>(null),[error,setError]=useState("");
 const [cache,setCache]=useState(false),[cacheStatus,setCacheStatus]=useState<{count:number;bytes:number}|null>(null);
 const [depth,setDepth]=useState<Depth>(preferredDepth),[page,setPage]=useState(1),[passagePage,setPassagePage]=useState(1);
 const scopeKey=JSON.stringify({...filters,query:""});
 const guard=useRef(false),controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{controller.current?.abort();setPage(1);setPassagePage(1);setResult(null);setLocalOnly(false);},[scopeKey]);
 function chooseDepth(d:Depth){setDepth(d);setPage(1);setPassagePage(1);setResult(null);setLocalOnly(false);try{localStorage.setItem(depthKey,d);}catch{/* browser storage unavailable */}}
 async function detect(){
  if(guard.current)return;guard.current=true;setBusy(true);setError("");
  try{const r=await api.get<{models:{name:string;size:number}[]}>("/api/local-ai/models");setModels(r.models);setModel(r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo GGUF local encontrado.");}
  catch(e){setError(e instanceof Error?e.message:"Ollama indisponível");}finally{guard.current=false;setBusy(false);}
 }
 async function search(){
  if(guard.current||!model||!localOnly||!query.trim())return;guard.current=true;setBusy(true);setError("");setResult(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/semantic-recall",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({query,filters:{...filters,query:""},model,confirmed:true,localOnlyConfirmed:true,depth,page,cache,passagePage})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Busca não concluída");setResult(data as Result);setCacheStatus(null);
  }catch(e){setError(c.signal.aborted?"Busca cancelada.":e instanceof Error?e.message:"Busca não concluída");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 async function manageCache(clear:boolean){
  if(guard.current||clear&&!window.confirm("Limpar todos os vetores derivados locais? Os registros originais serão preservados."))return;
  guard.current=true;setBusy(true);setError("");
  try{const r=await fetch("/api/semantic-cache",{method:clear?"POST":"GET",headers:{"content-type":"application/json"},credentials:"same-origin",...(clear?{body:JSON.stringify({confirmed:true})}:{})});const data=await r.json();if(!r.ok)throw Error(data.error||"Cache indisponível");setCacheStatus(data);if(clear)setResult(null);}
  catch(e){setError(e instanceof Error?e.message:"Cache indisponível");}finally{guard.current=false;setBusy(false);}
 }
 return <details className="panel" style={{padding:12,minWidth:0}}>
  <summary style={{cursor:"pointer"}}><Brain size={16}/> Pesquisa por significado (IA local)</summary>
  <div style={{display:"grid",gap:8,marginTop:10}}>
   <p className="small muted">Compara sua pergunta a até 60 fontes por página, dentro dos filtros acima (exceto palavras-chave). Use um modelo de embeddings instalado no Ollama. Nenhum registro original é alterado. O cache opcional guarda apenas vetores derivados no banco local.</p>
   <p className="small muted">Escopo: {filters.kind} · {filters.period} · {filters.category}{filters.openOnly?" · apenas abertos":""}{filters.kind==="conversation"||filters.kind==="all"&&filters.includeArchives?" · com arquivos quando compatíveis com os filtros":" · sem arquivos"}</p>
   <button className="btn" disabled={busy} onClick={()=>void detect()}>Detectar modelos locais</button>
   {models.length>0&&<select className="input" aria-label="Modelo de embeddings" value={model} disabled={busy} onChange={e=>{setModel(e.target.value);setResult(null);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name} ({(m.size/1e9).toFixed(1)} GB)</option>)}</select>}
   <label>Profundidade (preferência deste navegador)<select className="input" value={depth} disabled={busy} onChange={e=>chooseDepth(e.target.value as Depth)}><option value="preview">Rápida — início da fonte</option><option value="deep">Ampliada — até quatro trechos distribuídos</option><option value="continuous">Contínua — páginas de trechos consecutivos</option></select></label>
   <label>Página de fontes <input className="input" type="number" min={1} max={1000} value={page} disabled={busy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=1000){setPage(n);setPassagePage(1);setResult(null);setLocalOnly(false);}}}/></label>
   {depth==="continuous"&&<><label>Página de trechos <input className="input" type="number" min={1} max={4096} value={passagePage} disabled={busy} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=4096){setPassagePage(n);setResult(null);setLocalOnly(false);}}}/></label><p className="small muted">Até quatro trechos consecutivos por fonte, com sobreposição. Avance as páginas de trechos para pesquisar o texto completo; cada consulta classifica só os trechos daquela página.</p></>}
   <label><input type="checkbox" checked={localOnly} disabled={busy} onChange={e=>setLocalOnly(e.target.checked)}/> Confirmo Ollama local, sem nuvem, e autorizo comparar os trechos nesta página e profundidade.</label>
   <label><input type="checkbox" checked={cache} disabled={busy} onChange={e=>{setCache(e.target.checked);setResult(null);}}/> Reutilizar e salvar vetores localmente nesta consulta (incluídos nos backups SQLite).</label>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={busy} onClick={()=>void manageCache(false)}>Ver cache</button><button className="btn" disabled={busy} onClick={()=>void manageCache(true)}>Limpar cache</button></div>
   {cacheStatus&&<p className="small muted">{cacheStatus.count} vetores locais · {(cacheStatus.bytes/1048576).toFixed(2)} MiB de vetores</p>}
   <textarea className="input" rows={3} maxLength={500} value={query} disabled={busy} onChange={e=>{setQuery(e.target.value);setResult(null);}} placeholder="Descreva a lembrança ou o assunto que procura"/>
   <button className="btn btn-accent" disabled={busy||!model||!localOnly||!query.trim()} onClick={()=>void search()}>{busy?"Processando…":"Pesquisar por significado"}</button>
   {busy&&controller.current&&<button className="btn" onClick={()=>controller.current?.abort()}>Cancelar busca</button>}
   {error&&<p role="alert">{error}</p>}
   {result&&<><p role="status">Página {result.page} · {result.scanned} de {result.sourceCount} fontes desta página · {result.passages} trechos comparados · {result.items.length} resultados</p>
    <p className="small muted">{result.reused} trechos reutilizados · {result.computed} calculados nesta consulta</p>
    {result.depth==="continuous"?<><p className="small muted">Página de trechos {result.passagePage} de {result.maxPassagePage} · {result.remaining} fontes com trechos posteriores.</p>{result.maxPassagePage>0&&<div style={{display:"flex",gap:8}}><button className="btn" disabled={busy||passagePage<=1} onClick={()=>{setPassagePage(p=>p-1);setResult(null);setLocalOnly(false);}}>Trechos anteriores</button><button className="btn" disabled={busy||passagePage>=result.maxPassagePage} onClick={()=>{setPassagePage(p=>p+1);setResult(null);setLocalOnly(false);}}>Próximos trechos</button></div>}</>:result.partial>0&&<p className="small muted">{result.partial} fontes longas examinadas parcialmente. Abra a fonte para ler tudo.</p>}
    {result.total>result.sourceCount&&<p className="small muted">Há {Math.ceil(result.total/60)} páginas no escopo. Altere a página para comparar outras fontes; resultados são classificados somente dentro da página.</p>}
    {result.items.map(i=><article className="panel" style={{padding:10,display:"grid",gap:6,overflowWrap:"anywhere"}} key={i.digest}><strong>{i.title}</strong><span className="small muted">{i.source} · similaridade: {i.score.toFixed(3)}</span><span style={{whiteSpace:"pre-wrap"}}>{i.excerpt}</span><span className="small muted">{i.sourceLength?`Trecho ${i.passageStart+1}–${i.passageEnd} de ${i.sourceLength} caracteres`:"Sem corpo textual"}</span><RecallSource archiveId={i.archiveId} cardId={i.cardId} spaceId={i.spaceId}/></article>)}
    <p className="small muted">Similaridade de -1 a 1, não probabilidade de acerto. Confira as fontes, particularmente conversas históricas. A pesquisa literal continua disponível.</p></>}
  </div>
 </details>;
}
