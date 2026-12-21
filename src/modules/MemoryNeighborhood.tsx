import {useState,useRef} from "react";
import {Network} from "lucide-react";
import {api} from "../api";
import type {RecallFilters,RecallItem} from "../personalRecall";
import RecallSource from "./RecallSource";
type Node={key:string;depth:number;title:string;archiveId?:number;cardId:number|null;spaceId:number|null;fileId:number|null};
type Edge={id:number;a:string;b:string;terms:string[];semantic:{model:string;reason:string;quoteA:string;quoteB:string}|null};
type Graph={root:string;nodes:Node[];edges:Edge[];unavailable:number;truncated:boolean};
export default function MemoryNeighborhood({filters,item}:{filters:RecallFilters;item:RecallItem}){
 const [depth,setDepth]=useState(1),[includeArchives,setIncludeArchives]=useState(item.archiveId!=null||!!filters.includeArchives&&filters.kind==="all"),[graph,setGraph]=useState<Graph|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 async function explore(){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");setGraph(null);
  const {archiveId,cardId,fileId,digest}=item;
  try{setGraph(await api.post<Graph>("/api/memory-links/neighborhood",{filters,ref:archiveId!=null?{archiveId,digest}:{cardId,fileId,digest},depth,includeArchives}));}
  catch(e){setError(e instanceof Error?e.message:"Não foi possível explorar vínculos");}
  finally{lock.current=false;setBusy(false);}
 }
 return <details className="panel" style={{padding:10,minWidth:0}}>
  <summary style={{cursor:"pointer"}}><Network size={16}/> Explorar conexões salvas</summary>
  <div style={{display:"grid",gap:8,marginTop:8}}>
   <p className="small muted">Consulte fontes ligadas a este resultado, mesmo que não correspondam aos termos da pesquisa. Apenas vínculos confirmados e com fontes atualizadas.</p>
   <label>Distância<select className="input" value={depth} disabled={busy} onChange={e=>{setDepth(Number(e.target.value));setGraph(null);}}><option value={1}>Diretas</option><option value={2}>Diretas e segundo nível</option></select></label>
   <label><input type="checkbox" checked={includeArchives} disabled={busy||item.archiveId!=null} onChange={e=>{setIncludeArchives(e.target.checked);setGraph(null);}}/> Incluir conversas arquivadas conectadas</label>
   <button className="btn" disabled={busy} onClick={()=>void explore()}>{busy?"Explorando…":"Mostrar conexões"}</button>
   {error&&<p role="alert">{error}</p>}
   {graph&&<>
    <p role="status">{graph.nodes.length-1} fonte(s) conectada(s) · {graph.edges.length} vínculo(s)</p>
    {graph.unavailable>0&&<p className="small muted">{graph.unavailable} vínculo(s) omitido(s) por fonte alterada ou indisponível.</p>}
    {graph.truncated&&<p className="small muted">Limite de 25 fontes ou 50 vínculos atingido.</p>}
    {graph.nodes.filter(n=>n.key!==graph.root).map(n=><article className="panel" key={n.key} style={{padding:10,display:"grid",gap:6,overflowWrap:"anywhere"}}>
     <span className="small muted">{n.depth===1?"Conexão direta":"Segundo nível — caminho indireto"}{n.fileId!=null?" · transcrição #"+n.fileId:""}</span><strong>{n.title}</strong>
     {graph.edges.filter(e=>e.a===n.key||e.b===n.key).map(e=>{const related=graph.nodes.find(x=>x.key===(e.a===n.key?e.b:e.a));return <div key={e.id} className="small"><strong>Vínculo #{e.id} com {related?.title}</strong><p>{e.semantic?"Hipótese da IA: "+e.semantic.reason:"Palavras em comum: "+e.terms.join(", ")}</p></div>;})}
     <RecallSource archiveId={n.archiveId} cardId={n.cardId} spaceId={n.spaceId}/>
    </article>)}
    <p className="small muted">Uma conexão indireta indica um caminho por vínculos salvos; não comprova que as duas fontes tratam do mesmo fato. Nenhuma nova associação foi criada.</p>
   </>}
  </div>
 </details>;
}
