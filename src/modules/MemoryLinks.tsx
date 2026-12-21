import {useState,useRef} from "react";
import {Link2} from "lucide-react";
import {api} from "../api";
import type {RecallFilters,RecallItem} from "../personalRecall";
import RecallSource from "./RecallSource";
type Source={key:string;title:string;archiveId?:number;cardId:number|null;spaceId:number|null;fileId:number|null};
type Pair={a:Source;b:Source;terms:string[];digest:string;existingId:number|null};
type Saved={id:number;a:Source|null;b:Source|null;terms:string[];status:"current"|"changed"|"missing";createdAt:string};
function SourceView({source}:{source:Source|null}){
 return source?<div style={{display:"grid",gap:4,overflowWrap:"anywhere"}}><strong>{source.title}</strong>{source.fileId!=null&&<span className="small muted">Transcrição #{source.fileId} · abrir cartão de origem</span>}<RecallSource archiveId={source.archiveId} cardId={source.cardId} spaceId={source.spaceId}/></div>:<span className="small muted">Fonte excluída ou indisponível</span>;
}
export default function MemoryLinks({filters,items}:{filters:RecallFilters;items:RecallItem[]}){
 const [selected,setSelected]=useState<string[]>([]),[pairs,setPairs]=useState<Pair[]|null>(null),[saved,setSaved]=useState<{items:Saved[];total:number}|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false);
 const refs=()=>selected.map(d=>items.find(i=>i.digest===d)).filter((i):i is RecallItem=>!!i).map(({archiveId,cardId,fileId,digest})=>archiveId!=null?{archiveId,digest}:{cardId,fileId,digest});
 async function run(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage("");
  try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Operação não concluída");}finally{lock.current=false;setBusy(false);}
 }
 const load=async()=>setSaved(await api.get<{items:Saved[];total:number}>("/api/memory-links/list"));
 async function suggest(){setPairs(null);await run(async()=>{const r=await api.post<{suggestions:Pair[]}>("/api/memory-links/preview",{filters,refs:refs()});setPairs(r.suggestions);});}
 async function accept(p:Pair){await run(async()=>{
  const r=await api.post<{id:number;duplicate:boolean}>("/api/memory-links/accept",{filters,refs:refs(),digest:p.digest,confirmed:true});
  setPairs(v=>v?.map(x=>x.digest===p.digest?{...x,existingId:r.id}:x)??null);setMessage(r.duplicate?"Vínculo já salvo.":"Vínculo salvo no computador.");await load();
 });}
 async function remove(id:number){await run(async()=>{
  await api.post("/api/memory-links/remove",{id,confirmed:true});setPairs(v=>v?.map(p=>p.existingId===id?{...p,existingId:null}:p)??null);await load();setMessage("Vínculo removido. Os registros originais foram preservados.");
 });}
 return <details className="panel" style={{padding:12,minWidth:0}}>
  <summary style={{cursor:"pointer"}}><Link2 size={16}/> Vínculos da memória</summary>
  <div style={{display:"grid",gap:10,marginTop:12}}>
   <p className="small muted">Selecione de 2 a 5 fontes de uma pesquisa. O Plan-B compara palavras relevantes em comum nos títulos e trechos. É uma sugestão textual, não uma confirmação de relação ou fatos. Nada é salvo sem sua escolha.</p>
   {items.map(i=><label key={i.digest} style={{overflowWrap:"anywhere"}}><input type="checkbox" checked={selected.includes(i.digest)} disabled={busy||!selected.includes(i.digest)&&selected.length>=5} onChange={e=>{setPairs(null);setSelected(v=>e.target.checked?[...v,i.digest]:v.filter(d=>d!==i.digest));}}/> {i.title} · {i.archiveId!=null?"arquivo #"+i.archiveId:"cartão #"+i.cardId+(i.fileId!=null?" · áudio #"+i.fileId:"")}</label>)}
   <button className="btn" disabled={busy||selected.length<2} onClick={()=>void suggest()}>Sugerir vínculos ({selected.length}/5)</button>
   {pairs?.length===0&&<p className="small muted">Não foram encontradas duas palavras relevantes em comum entre fontes distintas.</p>}
   {pairs?.map(p=><article className="panel" key={p.digest} style={{display:"grid",gap:8,padding:10}}><SourceView source={p.a}/><span className="small muted">Em comum: {p.terms.join(", ")}</span><SourceView source={p.b}/><button className="btn btn-accent" disabled={busy||p.existingId!=null} onClick={()=>void accept(p)}>{p.existingId!=null?"Vínculo já salvo":"Confirmar vínculo"}</button></article>)}
   <button className="btn" disabled={busy} onClick={()=>void run(load)}>Consultar vínculos salvos</button>
   {saved&&<><h3>{saved.total} vínculo(s) salvos</h3>{saved.items.map(r=><article className="panel" key={r.id} style={{padding:10,display:"grid",gap:6}}><SourceView source={r.a}/><span className="small muted">{r.status==="missing"?"Fonte indisponível":r.status==="changed"?"Fonte alterada — remova e confirme novamente":"Em comum: "+r.terms.join(", ")}</span><SourceView source={r.b}/><button className="btn" disabled={busy} onClick={()=>void remove(r.id)}>Remover vínculo #{r.id}</button></article>)}</>}
   {message&&<p role="status">{message}</p>}
  </div>
 </details>;
}
