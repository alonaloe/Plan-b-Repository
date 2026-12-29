import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Feather, Search, Pencil, Plus, ArrowUpRight } from "lucide-react";
import { api, type Card, type Space } from "../api";
import { useApp } from "../store";
import { isAndroid, isDesktop } from "../net";
import { Empty, ErrorNote, fmtDate, PageHead, Skeleton, useData, useToast } from "../ui";
import { isSpiritualCard, prepareSpiritualCard, spiritualEntries, SPIRITUAL_TOPICS, type SpiritualDraft, type SpiritualTopic } from "../spirituality";

export default function Espiritualidade() {
  const { pulse, bump, go } = useApp();
  const {data: maps, error: mapsError, reload: reloadMaps} = useData<Space[]>("/api/spaces", pulse);
  const spaces = maps ?? [];
  const { data, setData, loading, error, reload } = useData<Card[]>("/api/cards?type=nota", pulse);
  const toast = useToast();
  const [draft,setDraft] = useState<SpiritualDraft>({title:"",body:"",topic:"Reflexões",reference:"",spaceId:spaces[0]?.id ?? 0});
  const [editing,setEditing] = useState<Card|null>(null);
  const [topic,setTopic] = useState("");
  const [search,setSearch] = useState("");
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const entries = useMemo(()=>spiritualEntries(data ?? [],topic,search),[data,topic,search]);
  useEffect(()=>{ if(!editing && maps?.length) setDraft(d=>maps.some(m=>m.id===d.spaceId)?d:{...d,spaceId:maps[0].id}); },[maps, editing]);
  const change = (patch: Partial<SpiritualDraft>) => setDraft(v=>({...v,...patch}));
  const reset = () => {setEditing(null);setDraft({title:"",body:"",topic:"Reflexões",reference:"",spaceId:spaces[0]?.id ?? 0});};
  function edit(entry: Card) {
    setEditing(entry); setDraft({title:entry.title,body:entry.body,reference:entry.data.spiritualReference ?? "",topic:SPIRITUAL_TOPICS.includes(entry.data.spiritualTopic as SpiritualTopic)?entry.data.spiritualTopic as SpiritualTopic:"Reflexões",spaceId:entry.spaceId});
    form.current?.scrollIntoView({block:"start",behavior:"auto"});
  }
  async function save(e:React.FormEvent) {
    e.preventDefault();
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try{
      if(!spaces.some(s=>s.id===draft.spaceId))throw Error("Selecione um mapa disponível.");
      let saved:Card;
      if(editing){
        const current=await api.get<Card>("/api/cards/"+editing.id);
        if(!isSpiritualCard(current)||current.updatedAt!==editing.updatedAt)throw Error("O registro mudou. Cancele a edição e atualize a lista antes de tentar novamente.");
        const response=await api.patch<Card & {offline?:boolean}>("/api/cards/"+editing.id,prepareSpiritualCard(draft,current.data));
        saved=response.offline?{...current,...response,id:current.id}:response;
      }else{
        saved=await api.post<Card>("/api/cards",prepareSpiritualCard(draft));
      }
      if(!saved || !isSpiritualCard(saved))throw Error("Gravação não confirmada. Atualize a lista antes de repetir.");
      setData(list=>[saved,...(list??[]).filter(c=>c.id!==saved.id)]);
      reset();bump();toast((saved.id<0||(saved as Card & {offline?:boolean}).offline)?"Registro colocado na fila offline.":"Registro salvo.");
    }catch(e){toast((e as Error).message,"erro");}
    finally{lock.current=false;setBusy(false);}
  }
  return <div className="spiritual-page">
    <PageHead kicker="A Sacerdotisa" title="Espiritualidade"/>
    <section className="panel spiritual-intro"><BookOpen size={24}/><div><h2>Diário e estudos</h2><p className="muted">Organize reflexões, práticas, anotações das conversas e referências das tradições que você estuda.</p><p className="small muted">{isAndroid?"Os registros são cartões no SQLite deste telefone e entram no backup do banco.":isDesktop?"Os registros ficam no banco do ambiente local conectado.":"Os registros usam o banco deste ambiente, com a fila offline quando disponível."} Nenhum texto é enviado automaticamente à IA por este módulo.</p></div></section>
    <form className="panel spiritual-form" ref={form} onSubmit={save} data-testid="spiritual-form">
      <h3><Feather size={17}/> {editing?"Editar registro":"Novo registro"}</h3>
      {mapsError&&<ErrorNote error={mapsError} onRetry={reloadMaps}/>}
      <label>Título<input className="input" data-testid="spiritual-title" required maxLength={180} value={draft.title} onChange={e=>change({title:e.target.value})} disabled={busy}/></label>
      <div className="spiritual-fields">
        <label>Tema<select className="input" data-testid="spiritual-topic" value={draft.topic} onChange={e=>change({topic:e.target.value as SpiritualTopic})} disabled={busy}>{SPIRITUAL_TOPICS.map(t=><option key={t}>{t}</option>)}</select></label>
        <label>Mapa<select className="input" required value={draft.spaceId||""} onChange={e=>change({spaceId:Number(e.target.value)})} disabled={busy}><option value="">Selecione um mapa</option>{spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <label>Referência (opcional)<input className="input" data-testid="spiritual-reference" maxLength={500} placeholder="Ex.: Bhagavad Gītā 2.47, livro ou conversa" value={draft.reference} onChange={e=>change({reference:e.target.value})} disabled={busy}/></label>
      <label>Reflexão ou estudo<textarea className="input" data-testid="spiritual-body" required maxLength={20000} rows={7} value={draft.body} onChange={e=>change({body:e.target.value})} placeholder="Escreva ou cole um trecho que deseja preservar." disabled={busy}/></label>
      <div className="spiritual-actions">{editing&&<button type="button" className="btn btn-ghost" disabled={busy} onClick={reset}>Cancelar</button>}<button className="btn btn-accent" data-testid="spiritual-save" disabled={busy||!draft.title.trim()||!draft.body.trim()||!draft.spaceId}><Plus size={15}/>{busy?"Salvando…":editing?"Salvar alterações":"Salvar registro"}</button></div>
    </form>
    <section className="panel spiritual-journal"><h3>Seus registros</h3>
      <div className="spiritual-fields"><label>Buscar<Search size={14}/><input className="input" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Título, texto ou referência"/></label><label>Filtrar por tema<select className="input" value={topic} onChange={e=>setTopic(e.target.value)}><option value="">Todos os temas</option>{SPIRITUAL_TOPICS.map(t=><option key={t}>{t}</option>)}</select></label></div>
      {error&&<ErrorNote error={error} onRetry={reload}/>}
      {loading&&!data?<Skeleton rows={3}/>:entries.length===0?<Empty icon={BookOpen} title="Nenhum registro encontrado" text="Salve uma reflexão ou altere os filtros."/>:<div className="spiritual-entries">{entries.map(c=><article className="spiritual-entry" key={c.id} data-testid="spiritual-entry"><div className="row-2"><span className="spiritual-topic">{c.data.spiritualTopic}</span><span className="small muted">{fmtDate(c.createdAt,true)}</span></div><h3>{c.title}</h3>{c.data.spiritualReference&&<p className="small muted">{c.data.spiritualReference}</p>}<p className="spiritual-body">{c.body}</p><div className="spiritual-actions"><button className="btn btn-ghost btn-sm" disabled={busy} onClick={()=>edit(c)}><Pencil size={13}/> Editar</button><button className="btn btn-ghost btn-sm" onClick={()=>go({module:"mapas",spaceId:c.spaceId,cardId:c.id})}><ArrowUpRight size={13}/> Abrir no mapa</button></div></article>)}</div>}
    </section>
  </div>;
}
