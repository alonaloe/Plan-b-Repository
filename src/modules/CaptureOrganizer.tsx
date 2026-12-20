import {useState} from "react";
import {ListChecks} from "lucide-react";
import {api,type Card} from "../api";
type Kind="tarefa"|"evento"|"ideia";
type Item={kind:Kind;reason:string;excerpt:string;title:string;key:string;createdCardId:number|null};
type Preview={cardId:number;fileId:number|null;origin:string;digest:string;omitted:number;items:Item[]};
export default function CaptureOrganizer({card,files,onCreated}:{card:Card;files:{id:number;name:string}[];onCreated:()=>void}){
 const [fileId,setFileId]=useState<number|null>(null),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[choices,setChoices]=useState<Record<string,Kind>>({});
 async function analyze(){
  setBusy(true);setMessage("");setPreview(null);setChoices({});
  try{setPreview(await api.post<Preview>("/api/capture-organizer/preview",{cardId:card.id,fileId}));}
  catch(e){setMessage(e instanceof Error?e.message:"Não foi possível analisar.");}
  finally{setBusy(false);}
 }
 async function accept(item:Item){
  if(!preview)return;setBusy(true);setMessage("");
  try{const r=await api.post<{card:Card;duplicate:boolean}>("/api/capture-organizer/accept",{cardId:preview.cardId,fileId:preview.fileId,digest:preview.digest,key:item.key,kind:choices[item.key]??item.kind,confirmed:true});setPreview(p=>p?{...p,items:p.items.map(x=>x.key===item.key?{...x,createdCardId:r.card.id}:x)}:p);setMessage(r.duplicate?"Cartão já criado.":"Cartão criado no mapa de origem; captura preservada.");onCreated();}
  catch(e){setMessage(e instanceof Error?e.message:"Não foi possível criar o cartão.");}
  finally{setBusy(false);}
 }
 return <div style={{display:"grid",gap:8,borderTop:"1px solid var(--border)",paddingTop:10}}>
  <strong><ListChecks size={16}/> Organizar captura</strong>
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
   <select aria-label="Fonte para organizar" className="input" value={fileId??""} disabled={busy} onChange={e=>{setFileId(e.target.value?Number(e.target.value):null);setPreview(null);setMessage("");}}><option value="">Texto da nota</option>{files.map(f=><option key={f.id} value={f.id}>Transcrição de {f.name} #{f.id}</option>)}</select>
   <button className="btn" disabled={busy} onClick={()=>void analyze()}>{busy?"Aguarde…":"Encontrar sugestões"}</button>
  </div>
  {preview&&<><p className="small muted">Fonte: {preview.origin}. Regras locais, não IA generativa. Revise antes de criar; não são definidos datas nem alarmes automaticamente.</p>
   {!preview.items.length&&<p className="small">Nenhuma intenção explícita identificada. A captura permanece salva.</p>}
   {preview.items.map(item=><div key={item.key} className="panel" style={{padding:10,display:"grid",gap:8}}><span className="small muted">{item.reason}</span><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{item.excerpt}</p>
    {item.createdCardId?<span className="small">Cartão criado #{item.createdCardId}</span>:<div style={{display:"flex",gap:8,flexWrap:"wrap"}}><select aria-label="Tipo de cartão" className="input" disabled={busy} value={choices[item.key]??item.kind} onChange={e=>setChoices(v=>({...v,[item.key]:e.target.value as Kind}))}><option value="tarefa">Tarefa / lembrete</option><option value="evento">Compromisso sem data</option><option value="ideia">Ideia / projeto</option></select><button className="btn btn-accent" disabled={busy} onClick={()=>void accept(item)}>Criar cartão</button></div>}</div>)}
   {preview.omitted>0&&<p className="small muted">{preview.omitted} sugestões omitidas pelo limite de tamanho ou quantidade.</p>}</>}
  {message&&<p className="small" role="status">{message}</p>}
 </div>;
}
