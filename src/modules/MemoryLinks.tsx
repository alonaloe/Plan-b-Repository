import {useState,useRef} from "react";
import {Link2} from "lucide-react";
import {api} from "../api";
import type {RecallFilters,RecallItem} from "../personalRecall";
import RecallSource from "./RecallSource";
type Source={key:string;title:string;archiveId?:number;cardId:number|null;spaceId:number|null;fileId:number|null};
type Semantic={method?:string;score?:number;model:string;reason:string;quoteA:string;quoteB:string};
type Pair={a:Source;b:Source;terms:string[];semantic?:Semantic;digest:string;existingId:number|null};
type ImportReport={imported:number;duplicates:number;skippedVoice:number;skippedMissing:number;skippedChanged:number};
type Saved={id:number;a:Source|null;b:Source|null;terms:string[];semantic?:Semantic|null;status:"current"|"changed"|"missing";createdAt:string};
function Evidence({semantic,terms}:{semantic?:Semantic|null;terms:string[]}){return semantic?<div style={{display:"grid",gap:4,overflowWrap:"anywhere"}}><span className="small muted">{semantic.method==="embedding"?"Similaridade "+semantic.score?.toFixed(3):"Hipótese da IA local"} · {semantic.model}</span><p>{semantic.reason}</p><span className="small">Fonte A: “{semantic.quoteA}”</span><span className="small">Fonte B: “{semantic.quoteB}”</span></div>:<span className="small muted">Em comum: {terms.join(", ")}</span>;}
function SourceView({source}:{source:Source|null}){
 return source?<div style={{display:"grid",gap:4,overflowWrap:"anywhere"}}><strong>{source.title}</strong>{source.fileId!=null&&<span className="small muted">Transcrição #{source.fileId} · abrir cartão de origem</span>}<RecallSource archiveId={source.archiveId} cardId={source.cardId} spaceId={source.spaceId}/></div>:<span className="small muted">Fonte excluída ou indisponível</span>;
}
export default function MemoryLinks({filters,items}:{filters:RecallFilters;items:RecallItem[]}){
 const [selected,setSelected]=useState<string[]>([]),[pairs,setPairs]=useState<Pair[]|null>(null),[saved,setSaved]=useState<{items:Saved[];total:number;page:number;pageSize:number;capacity:number;lastImport?:ImportReport|null}|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [models,setModels]=useState<{name:string;size:number}[]>([]),[model,setModel]=useState(""),[localOnly,setLocalOnly]=useState(false);
 const lock=useRef(false);
 const refs=()=>selected.map(d=>items.find(i=>i.digest===d)).filter((i):i is RecallItem=>!!i).map(({archiveId,cardId,fileId,digest})=>archiveId!=null?{archiveId,digest}:{cardId,fileId,digest});
 async function run(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage("");
  try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Operação não concluída");}finally{lock.current=false;setBusy(false);}
 }
 const load=async(page=1)=>setSaved(await api.get<{items:Saved[];total:number;page:number;pageSize:number;capacity:number;lastImport?:ImportReport|null}>("/api/memory-links/list?page="+page));
 async function suggest(){setPairs(null);await run(async()=>{const r=await api.post<{suggestions:Pair[]}>("/api/memory-links/preview",{filters,refs:refs()});setPairs(r.suggestions);});}
 async function detect(){await run(async()=>{const r=await api.get<{models:{name:string;size:number}[]}>("/api/local-ai/models");setModels(r.models);setModel(r.models[0]?.name??"");if(!r.models.length)setMessage("Nenhum modelo local instalado.");});}
 async function semantic(){setPairs(null);await run(async()=>{
  const r=await api.post<{suggestions:Pair[];discarded:number}>("/api/memory-links/semantic",{filters,refs:refs(),model,confirmed:true,localOnlyConfirmed:true});
  setPairs(r.suggestions);setMessage(r.suggestions.length?"Confira os trechos e as hipóteses da IA antes de confirmar.":"Nenhuma hipótese válida sugerida."+(r.discarded?" Algumas foram descartadas por evidência inválida.":""));
 });}
 async function accept(p:Pair){await run(async()=>{
  const r=await api.post<{id:number;duplicate:boolean}>("/api/memory-links/accept",{filters,refs:refs(),digest:p.digest,confirmed:true,...(p.semantic?{semantic:true}:{})});
  setPairs(v=>v?.map(x=>x.digest===p.digest?{...x,existingId:r.id}:x)??null);setMessage(r.duplicate?"Vínculo já salvo.":"Vínculo salvo no computador.");await load();
 });}
 async function remove(id:number){await run(async()=>{
  await api.post("/api/memory-links/remove",{id,confirmed:true});setPairs(v=>v?.map(p=>p.existingId===id?{...p,existingId:null}:p)??null);await load(saved?.page??1);setMessage("Vínculo removido. Os registros originais foram preservados.");
 });}
 return <details className="panel" style={{padding:12,minWidth:0}}>
  <summary style={{cursor:"pointer"}}><Link2 size={16}/> Vínculos da memória</summary>
  <div style={{display:"grid",gap:10,marginTop:12}}>
   <p className="small muted">Selecione de 2 a 5 fontes de uma pesquisa. O Plan-B compara palavras relevantes em comum nos títulos e trechos. É uma sugestão textual, não uma confirmação de relação ou fatos. Nada é salvo sem sua escolha.</p>
   {items.map(i=><label key={i.digest} style={{overflowWrap:"anywhere"}}><input type="checkbox" checked={selected.includes(i.digest)} disabled={busy||!selected.includes(i.digest)&&selected.length>=5} onChange={e=>{setPairs(null);setSelected(v=>e.target.checked?[...v,i.digest]:v.filter(d=>d!==i.digest));}}/> {i.title} · {i.archiveId!=null?"arquivo #"+i.archiveId:"cartão #"+i.cardId+(i.fileId!=null?" · áudio #"+i.fileId:"")}</label>)}
   <button className="btn" disabled={busy||selected.length<2} onClick={()=>void suggest()}>Sugerir vínculos ({selected.length}/5)</button>
   <div style={{display:"grid",gap:8}} className="panel">
    <strong>Análise semântica opcional</strong>
    <p className="small muted">O modelo local avalia possíveis relações pelo significado dos trechos. A interpretação pode estar errada. As sugestões expiram em dez minutos; só sua confirmação salva o vínculo.</p>
    <button className="btn" disabled={busy} onClick={()=>void detect()}>Detectar modelos locais</button>
    {models.length>0&&<select className="input" aria-label="Modelo semântico" value={model} disabled={busy} onChange={e=>{setModel(e.target.value);setPairs(null);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name} ({(m.size/1e9).toFixed(1)} GB)</option>)}</select>}
    <label><input type="checkbox" checked={localOnly} disabled={busy} onChange={e=>setLocalOnly(e.target.checked)}/> Confirmo Ollama somente local, sem recursos de nuvem.</label>
    <button className="btn btn-accent" disabled={busy||selected.length<2||!model||!localOnly} onClick={()=>void semantic()}>Analisar significado com IA local</button>
   </div>
   {pairs?.length===0&&<p className="small muted">Nenhum vínculo sugerido nesta análise.</p>}
   {pairs?.map(p=><article className="panel" key={p.digest} style={{display:"grid",gap:8,padding:10}}><SourceView source={p.a}/><Evidence semantic={p.semantic} terms={p.terms}/><SourceView source={p.b}/><button className="btn btn-accent" disabled={busy||p.existingId!=null} onClick={()=>void accept(p)}>{p.existingId!=null?"Vínculo já salvo":"Confirmar vínculo"}</button></article>)}
   <button className="btn" disabled={busy} onClick={()=>void run(()=>load())}>Consultar vínculos salvos</button>
   {saved&&<><h3>{saved.total} de {saved.capacity??200} vínculos salvos</h3><p className="small muted">Página {saved.page??1} de {Math.max(1,Math.ceil(saved.total/(saved.pageSize??200)))}. O backup JSON restaura vínculos de cartões e conversas com fontes intactas; para áudio use backup físico.</p>{saved.lastImport&&<p role="status" className="small">Última importação: {saved.lastImport.imported} restaurados · {saved.lastImport.duplicates} existentes · {saved.lastImport.skippedVoice} áudio · {saved.lastImport.skippedMissing} fontes ausentes · {saved.lastImport.skippedChanged} fontes alteradas (não restaurados).</p>}<div style={{display:"flex",gap:8}}><button className="btn" disabled={busy||!(saved.page>1)} onClick={()=>void run(()=>load(saved.page-1))}>Anterior</button><button className="btn" disabled={busy||!(saved.page*saved.pageSize<saved.total)} onClick={()=>void run(()=>load(saved.page+1))}>Próxima</button></div>{saved.items.map(r=><article className="panel" key={r.id} style={{padding:10,display:"grid",gap:6}}><SourceView source={r.a}/>{r.status==="current"?<Evidence semantic={r.semantic} terms={r.terms}/>:<span className="small muted">{r.status==="missing"?"Fonte indisponível":"Fonte alterada — remova e confirme novamente"}</span>}<SourceView source={r.b}/><button className="btn" disabled={busy} onClick={()=>void remove(r.id)}>Remover vínculo #{r.id}</button></article>)}</>}
   {message&&<p role="status">{message}</p>}
  </div>
 </details>;
}
