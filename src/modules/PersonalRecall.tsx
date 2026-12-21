import SemanticRecall from "./SemanticRecall";
import PersonalProfile from "./PersonalProfile";
import MemoryNeighborhood from "./MemoryNeighborhood";
import MemoryLinks from "./MemoryLinks";
import {useState} from "react";
import PersonalMemoryAI from "./PersonalMemoryAI";
import {Search,CalendarDays,Lightbulb,NotebookPen} from "lucide-react";
import {api} from "../api";
import RecallSource from "./RecallSource";
import {initialRecall,type RecallFilters,type RecallResult,type RecallKind,type RecallPeriod,type RecallCategory} from "../personalRecall";
const kinds:Record<string,string>={all:"Todos",capture:"Capturas e áudios",task:"Tarefas",event:"Compromissos",idea:"Ideias",note:"Notas",voice:"Transcrições",conversation:"Conversas arquivadas"};
const periods:Record<string,string>={all:"Qualquer data",today:"Criados hoje",week:"Esta semana",last7:"Últimos 7 dias",dueToday:"Prazo até hoje (inclui vencidos)"};
const presets:{label:string;icon:typeof Search;filters:RecallFilters}[]=[
 {label:"Resolver hoje",icon:CalendarDays,filters:{...initialRecall,kind:"task",period:"dueToday",openOnly:true}},
 {label:"Ideias da semana",icon:Lightbulb,filters:{...initialRecall,kind:"idea",period:"week"}},
 {label:"Pendências do trabalho",icon:NotebookPen,filters:{...initialRecall,kind:"task",category:"Trabalho",openOnly:true}},
 {label:"Família",icon:Search,filters:{...initialRecall,category:"Família"}}
];
export default function PersonalRecall(){
 const [filters,setFilters]=useState<RecallFilters>(initialRecall),[result,setResult]=useState<RecallResult|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function search(next:RecallFilters){
  if(busy)return;setFilters(next);setResult(null);setBusy(true);setMessage("");
  try{setResult(await api.post<RecallResult>("/api/personal-recall",next));}
  catch(e){setMessage(e instanceof Error?e.message:"Não foi possível consultar a memória.");}
  finally{setBusy(false);}
 }
 function change(patch:Partial<RecallFilters>){setFilters(f=>({...f,...patch}));setResult(null);}
 return <section className="panel" style={{display:"grid",gap:12,padding:16,minWidth:0}}>
  <h2><Search size={20}/> Memória pessoal</h2>
  <PersonalProfile/>
  <p className="small muted">Encontre suas anotações, ideias, tarefas, transcrições e conversas arquivadas no banco deste computador.</p>
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{presets.map(p=><button key={p.label} className="btn" disabled={busy} onClick={()=>void search(p.filters)}><p.icon size={15}/> {p.label}</button>)}</div>
  <form onSubmit={e=>{e.preventDefault();void search(filters);}} style={{display:"grid",gap:8}}>
   <input className="input" aria-label="Termos da memória" placeholder="Buscar palavras ou assunto" value={filters.query} maxLength={200} disabled={busy} onChange={e=>change({query:e.target.value})}/>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <label>Tipo<select className="input" value={filters.kind} disabled={busy} onChange={e=>{const kind=e.target.value as RecallKind;change({kind,...(kind==="conversation"?{category:"all" as const,openOnly:false}:{}),...(kind!=="task"&&kind!=="event"&&filters.period==="dueToday"?{period:"all" as const}:{})});}}>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>Período<select className="input" value={filters.period} disabled={busy} onChange={e=>change({period:e.target.value as RecallPeriod})}>{Object.entries(periods).filter(([k])=>k!=="dueToday"||["task","event"].includes(filters.kind)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>Categoria<select className="input" value={filters.category} disabled={busy||filters.kind==="conversation"} onChange={e=>change({category:e.target.value as RecallCategory})}>{["all","Ideia","Trabalho","Família","Projeto","Pessoal","Outro"].map(k=><option key={k} value={k}>{k==="all"?"Todas":k}</option>)}</select></label>
   </div>
   {filters.kind==="all"&&<label><input type="checkbox" checked={!!filters.includeArchives} disabled={busy} onChange={e=>change({includeArchives:e.target.checked})}/> Incluir conversas arquivadas</label>}
   <p className="small muted">Conversas usam a data de importação e não têm categoria, mapa, prazo ou estado aberto.</p>
   <label><input type="checkbox" checked={filters.openOnly} disabled={busy||filters.kind==="conversation"} onChange={e=>change({openOnly:e.target.checked})}/> Apenas registros abertos</label>
   <button type="submit" className="btn btn-accent" disabled={busy}>{busy?"Pesquisando…":"Pesquisar memória"}</button>
  </form>
  <SemanticRecall key={JSON.stringify({...filters,query:""})} filters={filters}/>
  {message&&<p role="status">{message}</p>}
  <MemoryLinks key={result?result.items.map(i=>i.digest).join(":"):"empty"} filters={filters} items={result?.items??[]}/>
  {result&&<div style={{display:"grid",gap:10}}>
   <p role="status">{result.total} resultado(s){result.total>result.limit?` · exibindo os primeiros ${result.limit}`:""}{result.from?` · ${result.from} a ${result.today} (data do computador)`:""}</p>
   {result.unscheduled>0&&<p className="small muted">{result.unscheduled} sem prazo ficaram de fora. Para consultar, selecione Qualquer data.</p>}
   {!result.items.length&&<p className="small muted">Nenhum registro corresponde à pesquisa.</p>}
   {result.items.length>0&&<PersonalMemoryAI filters={filters} items={result.items}/>}
   {result.items.map(i=><article key={i.archiveId!=null?"archive:"+i.archiveId:i.cardId+":"+(i.fileId??"card")} className="panel" style={{padding:12,display:"grid",gap:6}}><strong style={{overflowWrap:"anywhere"}}>{i.title}</strong><span className="small muted">{i.source} · {i.archiveId!=null?"arquivo #"+i.archiveId:(i.category??i.space)+" · cartão #"+i.cardId+(i.fileId!==null?" · áudio #"+i.fileId:"")}</span>
    {i.excerpt&&<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{i.excerpt}</p>}
    {i.dueAt&&<span className="small">Prazo: {new Date(i.dueAt).toLocaleString("pt-BR")}{i.overdue?" · vencido":""}</span>}
    <RecallSource archiveId={i.archiveId} cardId={i.cardId} spaceId={i.spaceId}/>
    <MemoryNeighborhood filters={filters} item={i}/>
   </article>)}
   <p className="small muted">Pesquisa literal; síntese opcional com modelo local. As transcrições automáticas podem conter erros; o texto revisado tem prioridade.</p>
  </div>}
 </section>;
}
