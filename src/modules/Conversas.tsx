import {useEffect,useMemo,useRef,useState} from "react";
import {MessagesSquare,ArrowUpRight,Plus} from "lucide-react";
import {api,type Card,type Space} from "../api";
import {useApp} from "../store";
import {isAndroid} from "../net";
import {Empty,ErrorNote,fmtDate,PageHead,Skeleton,useData,useToast} from "../ui";
import {conversationDraft,conversationEntries,conversationLabel,duplicateConversation,importConversation,isConversation,MAX_CONVERSATION,parseConversationList,prepareConversation,type Conversation} from "../conversationArchive";
export default function Conversas(){
  const {pulse,bump,go,openNucleoDraft}=useApp();
  const {data:maps,error:mapsError,reload:reloadMaps}=useData<Space[]>("/api/spaces",pulse);
  const {data,setData,loading,error,reload}=useData<Card[]>("/api/cards?type=nota",pulse);
  const toast=useToast();
  const [spaceId,setSpaceId]=useState(0);
  const [title,setTitle]=useState("");const [body,setBody]=useState("");
  const [mode,setMode]=useState<"manual"|"json">("manual");
  const [json,setJson]=useState("");const [items,setItems]=useState<unknown[]>([]);
  const [choice,setChoice]=useState(0);const [preview,setPreview]=useState<Conversation|null>(null);
  const [problem,setProblem]=useState("");const [search,setSearch]=useState("");const [selected,setSelected]=useState<number|null>(null);
  const [busy,setBusy]=useState(false);const lock=useRef(false);
  const entries=useMemo(()=>conversationEntries(data??[],search),[data,search]);
  const active=entries.find(x=>x.id===selected);
  useEffect(()=>{if(maps?.length&&!maps.some(m=>m.id===spaceId))setSpaceId(maps[0].id);},[maps,spaceId]);
  function show(list:unknown[],i:number){setChoice(i);setPreview(null);setProblem("");try{setPreview(importConversation(list[i]));}catch(e){setProblem((e as Error).message);}}
  function load(){setItems([]);setPreview(null);setProblem("");try{const list=parseConversationList(json);setItems(list);show(list,0);}catch(e){setProblem((e as Error).message);}}
  async function save(e:React.FormEvent){
    e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);
    try{
      const c:Conversation|null=mode==="manual"?{title,body,source:"manual"}:preview;
      if(!c||!maps?.some(m=>m.id===spaceId))throw Error("Confira a prévia e o mapa.");
      const payload=prepareConversation(c,spaceId);
      const fresh=await api.get<Card[]>("/api/cards?type=nota");
      if(duplicateConversation(fresh,c))throw Error("Já existe um registro com esse conteúdo ou identificador. Nada foi sobrescrito.");
      const saved=await api.post<Card>("/api/cards",payload);
      if(!saved||!isConversation(saved))throw Error("Gravação não confirmada. Atualize a lista antes de repetir.");
      setData(list=>[saved,...(list??[]).filter(x=>x.id!==saved.id)]);setSelected(saved.id);setSearch("");
      if(mode==="manual"){setTitle("");setBody("");}
      bump();toast(saved.id<0?"Registro na fila offline.":"Conversa guardada.");
    }catch(e){toast((e as Error).message,"erro");}finally{lock.current=false;setBusy(false);}
  }
  return <div className="spiritual-page">
    <PageHead kicker="A Força" title="Conversas"/>
    <section className="panel spiritual-intro"><MessagesSquare size={24}/><div><h2>Arquivo de conversas</h2><p className="muted">Preserve históricos escolhidos por você e prepare referências para o Núcleo.</p><p className="small muted">{isAndroid?"Registros no SQLite do telefone, incluídos no backup.":"Registros no banco deste ambiente."} Sem acesso automático à sua conta ChatGPT ou envio automático à IA.</p></div></section>
    <form className="panel spiritual-form" onSubmit={save} data-testid="conversation-form">
      <h3>Guardar conversa</h3>
      <div className="spiritual-actions"><button type="button" className={"btn "+(mode==="manual"?"btn-accent":"btn-ghost")} disabled={busy} onClick={()=>setMode("manual")}>Colar texto</button><button type="button" className={"btn "+(mode==="json"?"btn-accent":"btn-ghost")} disabled={busy} data-testid="conversation-json-mode" onClick={()=>setMode("json")}>Importar JSON</button></div>
      {mapsError&&<ErrorNote error={mapsError} onRetry={reloadMaps}/>}
      <label>Mapa<select className="input" required value={spaceId||""} onChange={e=>setSpaceId(Number(e.target.value))} disabled={busy}><option value="">Selecione um mapa</option>{maps?.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      {mode==="manual"?<><label>Título<input className="input" required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} disabled={busy} data-testid="conversation-title"/></label><label>Histórico<textarea className="input" required rows={7} maxLength={MAX_CONVERSATION} value={body} onChange={e=>setBody(e.target.value)} disabled={busy} data-testid="conversation-body"/></label></>:<>
        <label>JSON exportado<textarea className="input" rows={5} value={json} data-testid="conversation-json" disabled={busy} onChange={e=>{setJson(e.target.value);setItems([]);setPreview(null);setProblem("");}}/></label>
        <p className="small muted">Cole o JSON do Lado-B ou uma parte da exportação ChatGPT (até 100 conversas, 2 milhões de caracteres). Apenas o ramo atual e conteúdo textual; anexos e alternativas não são importados.</p>
        <button type="button" className="btn btn-ghost" disabled={busy||!json.trim()} data-testid="conversation-preview" onClick={load}>Ver prévia</button>
        {items.length>0&&<label>Escolher conversa<select className="input" value={choice} disabled={busy} onChange={e=>show(items,Number(e.target.value))}>{items.map((item,i)=><option key={i} value={i}>{conversationLabel(item,i)}</option>)}</select></label>}
        {problem&&<p role="alert">{problem}</p>}
        {preview&&<article className="spiritual-entry" data-testid="conversation-preview-result"><h3>{preview.title}</h3><p className="small muted">{preview.source} · {preview.body.length} caracteres{preview.omitted?" · Partes não textuais omitidas: "+preview.omitted:""}</p><textarea aria-label="Prévia somente leitura" className="input" readOnly rows={6} value={preview.body}/></article>}
      </>}
      <div className="spiritual-actions"><button className="btn btn-accent" data-testid="conversation-save" disabled={busy||!spaceId||(mode==="manual"?(!title.trim()||!body.trim()):!preview)}><Plus size={15}/>{busy?"Salvando…":"Guardar conversa"}</button></div>
    </form>
    <section className="panel spiritual-journal"><h3>Históricos guardados</h3><label>Buscar<input className="input" placeholder="Título ou trecho" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {error&&<ErrorNote error={error} onRetry={reload}/>}
      {loading&&!data?<Skeleton rows={3}/>:entries.length===0?<Empty icon={MessagesSquare} title="Nenhuma conversa encontrada" text="Guarde um histórico ou altere a busca."/>:<div className="spiritual-entries">{entries.map(c=><button type="button" className="btn btn-ghost" style={{justifyContent:"flex-start",textAlign:"left",whiteSpace:"normal",overflowWrap:"anywhere"}} key={c.id} aria-pressed={selected===c.id} data-testid="conversation-entry" onClick={()=>setSelected(c.id)}>{c.title} · {fmtDate(c.createdAt,true)}</button>)}</div>}
      {active&&<article className="spiritual-entry"><h3>{active.title}</h3><textarea className="input" aria-label="Histórico guardado" readOnly rows={9} value={active.body}/><p className="small muted">O Núcleo receberá um rascunho de até 4.000 caracteres. Revise antes de enviar; o modo consulta não altera registros.</p><div className="spiritual-actions"><button className="btn btn-ghost" data-testid="conversation-draft" onClick={()=>openNucleoDraft(conversationDraft(active))}>Preparar trecho no Núcleo</button><button className="btn btn-ghost" onClick={()=>go({module:"mapas",spaceId:active.spaceId,cardId:active.id})}><ArrowUpRight size={14}/> Abrir no mapa</button></div></article>}
    </section>
  </div>;
}
