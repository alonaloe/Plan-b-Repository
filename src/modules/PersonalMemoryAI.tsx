import {ProfileConsent} from "./PersonalProfile";
import {useEffect,useRef,useState} from "react";
import {Cpu} from "lucide-react";
import {api} from "../api";
import type {RecallFilters,RecallItem} from "../personalRecall";
import RecallSource from "./RecallSource";
type Model={name:string;size:number};
type Context={id:string;title:string;source:string;excerpt:string;archiveId?:number;cardId:number|null;fileId:number|null;spaceId:number|null};
type Answer={profileApplied?:boolean;model:string;text:string;truncated:boolean;context:Context[]};
export default function PersonalMemoryAI({filters,items}:{filters:RecallFilters;items:RecallItem[]}){
 const [models,setModels]=useState<Model[]>([]),[model,setModel]=useState(""),[localOnly,setLocalOnly]=useState(false),[selected,setSelected]=useState<string[]>([]),[prompt,setPrompt]=useState(""),[answer,setAnswer]=useState<Answer|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[asking,setAsking]=useState(false);
 const [profileDigest,setProfileDigest]=useState<string|null>(null);
 const lock=useRef(false),controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function detect(){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  try{const r=await api.get<{models:Model[]}>("/api/local-ai/models");setModels(r.models);setModel(m=>r.models.some(x=>x.name===m)?m:r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo GGUF local encontrado. Instale um modelo no Ollama.");}
  catch(e){setModels([]);setModel("");setError(e instanceof Error?e.message:"Ollama indisponível.");}
  finally{setBusy(false);lock.current=false;}
 }
 async function ask(){
  if(lock.current||!localOnly||!model||!prompt.trim()||!selected.length)return;
  lock.current=true;setBusy(true);setAsking(true);setError("");setAnswer(null);
  const abort=new AbortController();controller.current=abort;
  try{
   const refs=selected.map(digest=>items.find(i=>i.digest===digest)).filter((x):x is RecallItem=>!!x).map(({archiveId,cardId,fileId,digest})=>archiveId!=null?{archiveId,digest}:{cardId,fileId,digest});
   const r=await fetch("/api/local-ai/personal-chat",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:abort.signal,body:JSON.stringify({model,prompt,filters,refs,confirmed:true,localOnlyConfirmed:true,...(profileDigest?{profileDigest}:{})})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Consulta não concluída.");setAnswer(data as Answer);
  }catch(e){setError(abort.signal.aborted?"Consulta cancelada.":e instanceof Error?e.message:"Consulta não concluída.");}
  finally{controller.current=null;setAsking(false);setBusy(false);lock.current=false;}
 }
 return <details className="panel" style={{padding:12,minWidth:0}}>
  <summary style={{cursor:"pointer"}}><Cpu size={16}/> Consultar IA local com estas memórias</summary>
  <div style={{display:"grid",gap:10,marginTop:12}}>
   <p className="small muted">Selecione de 1 a 5 trechos. Só a pergunta e os trechos escolhidos são enviados ao Ollama neste computador. A resposta é consultiva, não executa ações e não é salva automaticamente.</p>
   {items.map(i=><label key={i.digest} style={{display:"grid",gap:4,overflowWrap:"anywhere"}}><span><input type="checkbox" checked={selected.includes(i.digest)} disabled={busy||(!selected.includes(i.digest)&&selected.length>=5)} onChange={e=>{setAnswer(null);setSelected(v=>e.target.checked?[...v,i.digest]:v.filter(x=>x!==i.digest));}}/> {i.title} · {i.archiveId!=null?"arquivo #"+i.archiveId:"cartão #"+i.cardId+(i.fileId!==null?" · áudio #"+i.fileId:"")}</span><span className="small muted">{i.source} · {i.archiveId!=null?"importado: "+i.createdAt:(i.category??"Sem categoria")+" · mapa: "+i.space+" · criado: "+i.createdAt+" · estado: "+i.status}{i.dueAt?` · prazo: ${i.dueAt}`:""}</span><span className="small" style={{whiteSpace:"pre-wrap"}}>{i.excerpt||"(sem texto adicional)"}</span></label>)}
   <span className="small muted">{selected.length}/5 fontes selecionadas</span>
   <button className="btn" disabled={busy} onClick={()=>void detect()}>Detectar modelos locais</button>
   {models.length>0&&<select className="input" aria-label="Modelo para consultar memória" disabled={busy} value={model} onChange={e=>{setModel(e.target.value);setAnswer(null);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name} ({(m.size/1e9).toFixed(1)} GB)</option>)}</select>}
   <label><input type="checkbox" checked={localOnly} disabled={busy} onChange={e=>setLocalOnly(e.target.checked)}/> Confirmei que o Ollama está configurado somente para execução local, sem recursos de nuvem.</label>
   <ProfileConsent digest={profileDigest} onChange={setProfileDigest} disabled={busy}/>
   <textarea className="input" aria-label="Pergunta sobre a memória" placeholder="Ex.: relacione minhas ideias de trabalho e proponha próximos passos" rows={3} maxLength={6000} value={prompt} disabled={busy} onChange={e=>{setPrompt(e.target.value);setAnswer(null);}}/>
   <button className="btn btn-accent" disabled={busy||!model||!localOnly||!prompt.trim()||!selected.length} onClick={()=>void ask()}>Consultar IA com fontes selecionadas</button>
   {asking&&<button className="btn" onClick={()=>controller.current?.abort()}>Cancelar consulta</button>}
   {error&&<p role="alert" className="small">{error}</p>}
   {answer&&<div style={{display:"grid",gap:8}}><strong>{answer.model}</strong>{answer.profileApplied&&<span className="small muted">Perfil pessoal incluído nesta consulta.</span>}<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{answer.text}</p>
    <p className="small muted">Resposta gerada: pode conter erros ou citar referências inexistentes. Confira nas fontes efetivamente enviadas.</p>
    {answer.truncated&&<p className="small muted">Resposta atingiu o limite de geração.</p>}
    <h3>Fontes enviadas</h3>
    {answer.context.map(c=><article key={c.id} style={{display:"grid",gap:4}}><strong>[{c.id}] {c.title}</strong><span className="small muted">{c.source}</span><p className="small" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{c.excerpt}</p><RecallSource archiveId={c.archiveId} cardId={c.cardId} spaceId={c.spaceId}/></article>)}
    <button className="btn" onClick={()=>setAnswer(null)}>Limpar resposta</button>
   </div>}
  </div>
 </details>;
}
