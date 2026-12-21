import {useEffect,useRef,useState} from "react";
import {Brain} from "lucide-react";
import {api} from "../api";
import type {RecallFilters,RecallItem} from "../personalRecall";
import RecallSource from "./RecallSource";
type Result={total:number;scanned:number;truncated:boolean;items:(RecallItem&{score:number})[]};
export default function SemanticRecall({filters}:{filters:RecallFilters}){
 const [models,setModels]=useState<{name:string;size:number}[]>([]),[model,setModel]=useState(""),[query,setQuery]=useState(""),[localOnly,setLocalOnly]=useState(false),[busy,setBusy]=useState(false),[result,setResult]=useState<Result|null>(null),[error,setError]=useState("");
 const guard=useRef(false),controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function detect(){
  if(guard.current)return;guard.current=true;setBusy(true);setError("");
  try{const r=await api.get<{models:{name:string;size:number}[]}>("/api/local-ai/models");setModels(r.models);setModel(r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo GGUF local encontrado.");}
  catch(e){setError(e instanceof Error?e.message:"Ollama indisponível");}finally{guard.current=false;setBusy(false);}
 }
 async function search(){
  if(guard.current||!model||!localOnly||!query.trim())return;guard.current=true;setBusy(true);setError("");setResult(null);
  const c=new AbortController();controller.current=c;
  try{
   const r=await fetch("/api/semantic-recall",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:c.signal,body:JSON.stringify({query,filters:{...filters,query:""},model,confirmed:true,localOnlyConfirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Busca não concluída");setResult(data as Result);
  }catch(e){setError(c.signal.aborted?"Busca cancelada.":e instanceof Error?e.message:"Busca não concluída");}
  finally{controller.current=null;guard.current=false;setBusy(false);}
 }
 return <details className="panel" style={{padding:12,minWidth:0}}>
  <summary style={{cursor:"pointer"}}><Brain size={16}/> Pesquisa por significado (IA local)</summary>
  <div style={{display:"grid",gap:8,marginTop:10}}>
   <p className="small muted">Compara a pergunta aos títulos e primeiros trechos de até 60 registros que passam nos filtros selecionados acima (exceto palavras-chave). Usa um modelo de embeddings instalado no Ollama. Nenhum registro é alterado e nenhum vetor fica salvo.</p>
   <p className="small muted">Escopo: {filters.kind} · {filters.period} · {filters.category}{filters.openOnly?" · apenas abertos":""}{filters.kind==="conversation"||filters.kind==="all"&&filters.includeArchives?" · com arquivos quando compatíveis com os filtros":" · sem arquivos"}</p>
   <button className="btn" disabled={busy} onClick={()=>void detect()}>Detectar modelos locais</button>
   {models.length>0&&<select className="input" aria-label="Modelo de embeddings" value={model} disabled={busy} onChange={e=>{setModel(e.target.value);setResult(null);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name} ({(m.size/1e9).toFixed(1)} GB)</option>)}</select>}
   <label><input type="checkbox" checked={localOnly} disabled={busy} onChange={e=>setLocalOnly(e.target.checked)}/> Confirmo Ollama local, sem nuvem, e autorizo comparar as prévias dentro deste escopo.</label>
   <textarea className="input" rows={3} maxLength={500} value={query} disabled={busy} onChange={e=>{setQuery(e.target.value);setResult(null);}} placeholder="Descreva a lembrança ou o assunto que procura"/>
   <button className="btn btn-accent" disabled={busy||!model||!localOnly||!query.trim()} onClick={()=>void search()}>{busy?"Processando…":"Pesquisar por significado"}</button>
   {busy&&controller.current&&<button className="btn" onClick={()=>controller.current?.abort()}>Cancelar busca</button>}
   {error&&<p role="alert">{error}</p>}
   {result&&<><p role="status">{result.scanned} de {result.total} fontes comparadas · {result.items.length} exibidas</p>
    {result.truncated&&<p className="small muted">A busca não cobre todos os registros. Ajuste data/categoria/tipo para pesquisar outras fontes.</p>}
    {result.items.map(i=><article className="panel" style={{padding:10,display:"grid",gap:6,overflowWrap:"anywhere"}} key={i.digest}><strong>{i.title}</strong><span className="small muted">{i.source} · similaridade: {i.score.toFixed(3)}</span><span style={{whiteSpace:"pre-wrap"}}>{i.excerpt}</span><RecallSource archiveId={i.archiveId} cardId={i.cardId} spaceId={i.spaceId}/></article>)}
    <p className="small muted">Similaridade de -1 a 1, não probabilidade de acerto. Confira as fontes, particularmente conversas históricas. A pesquisa literal continua disponível.</p></>}
  </div>
 </details>;
}
