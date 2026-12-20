import { useEffect, useRef, useState } from "react";
import { X, Paperclip, Phone, Mail, Trash2, Link2, Unlink, Download, ExternalLink, Upload, Check, RotateCcw } from "lucide-react";
import { api, type CardDetail, type CardType } from "../api";
import { useApp } from "../store";
import { CARD_TYPES, bytes, fromLocalInput, toLocalInput, useToast } from "../ui";

export default function CardDrawer({ cardId, onClose, onChanged, onStartLink }: {
  cardId: number; onClose: () => void; onChanged: () => void; onStartLink?: (id: number) => void;
}) {
  const { spaces, go } = useApp();
  const toast = useToast();
  const [card, setCard] = useState<CardDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => api.get<CardDetail>(`/api/cards/${cardId}`).then((c) => { setCard(c); setErr(null); }).catch((e) => setErr(e.message));
  useEffect(() => { setCard(null); load(); /* eslint-disable-next-line */ }, [cardId]);

  async function save(patch: Record<string, unknown>) {
    if (!card) return;
    setCard({ ...card, ...patch } as CardDetail);
    try {
      await api.patch(`/api/cards/${card.id}`, patch);
      onChanged();
    } catch (e) {
      toast((e as Error).message, "erro");
    }
  }
  const saveData = (k: string, v: string) => card && save({ data: { ...card.data, [k]: v } });

  async function upload(files: FileList | File[]) {
    if (!card) return;
    const list = Array.from(files);
    setUploading(list.length);
    for (const f of list) {
      try {
        if (f.size > 5 * 1024 * 1024) throw new Error(`${f.name}: maior que 5 MB`);
        await api.upload(card.id, f);
      } catch (e) {
        toast((e as Error).message, "erro");
      }
      setUploading((n) => n - 1);
    }
    load();
    onChanged();
  }
  async function removeFile(id: number) {
    if (!confirm("Remover este anexo?")) return;
    await api.del(`/api/files/${id}`);
    load();
  }
  async function unlink(id: number) {
    await api.del(`/api/links/${id}`);
    load();
    onChanged();
  }
  async function remove() {
    if (!card || !confirm(`Apagar "${card.title}" e seus anexos?`)) return;
    await api.del(`/api/cards/${card.id}`);
    toast("Cartão apagado");
    onChanged();
    onClose();
  }

  if (err) return <aside className="drawer"><div className="pad">{err}</div></aside>;
  if (!card) return <aside className="drawer"><div className="pad muted">Abrindo cartão…</div></aside>;
  const T = CARD_TYPES[card.type] ?? CARD_TYPES.nota;
  const isTask = card.type === "tarefa" || card.type === "evento";

  return (
    <aside
      className={`drawer ${drag ? "drawer-drop" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) upload(e.dataTransfer.files); }}
    >
      <header className="drawer-head" style={{ ["--c" as string]: T.color }}>
        <select className="type-select" value={card.type} onChange={(e) => save({ type: e.target.value as CardType })} aria-label="Tipo">
          {Object.entries(CARD_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <div className="spacer" />
        {onStartLink && <button className="icon-btn" title="Conectar a outro cartão" onClick={() => onStartLink(card.id)}><Link2 size={17} /></button>}
        <button className="icon-btn" title="Apagar" onClick={remove}><Trash2 size={17} /></button>
        <button className="icon-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
      </header>

      <div className="drawer-body">
        <input className="title-input" defaultValue={card.title} key={`t${card.id}`} onBlur={(e) => e.target.value.trim() && e.target.value !== card.title && save({ title: e.target.value.trim() })} aria-label="Título" />

        {isTask && (
          <div className="row-2">
            <button className={`btn btn-sm ${card.status === "feita" ? "btn-ghost" : "btn-accent"}`} onClick={() => save({ status: card.status === "feita" ? "aberta" : "feita" })}>
              {card.status === "feita" ? <><RotateCcw size={14} /> Reabrir</> : <><Check size={14} /> Concluir</>}
            </button>
            <input type="datetime-local" className="input" value={toLocalInput(card.dueAt)} onChange={(e) => save({ dueAt: fromLocalInput(e.target.value) })} aria-label="Prazo" />
          </div>
        )}

        {card.type === "contato" && (
          <div className="contact-fields">
            {([["phone", "Telefone", "tel"], ["email", "E-mail", "email"], ["role", "Cargo / função", "text"], ["place", "Local / endereço", "text"]] as const).map(([k, l, t]) => (
              <label key={k} className="mini-field">
                <span>{l}</span>
                <input type={t} defaultValue={card.data[k] ?? ""} key={`${k}${card.id}`} onBlur={(e) => e.target.value !== (card.data[k] ?? "") && saveData(k, e.target.value)} />
              </label>
            ))}
            <div className="row-2">
              {card.data.phone && (
                <button className="btn btn-accent btn-sm" onClick={() => go({ module: "contatos", cardId: card.id })}><Phone size={14} /> Ligar</button>
              )}
              {card.data.email && <a className="btn btn-ghost btn-sm" href={`mailto:${card.data.email}`}><Mail size={14} /> E-mail</a>}
            </div>
          </div>
        )}

        <textarea className="body-input" defaultValue={card.body} key={`b${card.id}`} placeholder="Escreva aqui. Detalhes, contexto, próximos passos…" onBlur={(e) => e.target.value !== card.body && save({ body: e.target.value })} />

        <label className="mini-field">
          <span>Mapa</span>
          <select value={card.spaceId} onChange={(e) => save({ spaceId: Number(e.target.value) })}>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>

        <section className="drawer-section">
          <header><Paperclip size={14} /> Anexos <span className="muted">({card.attachments.length})</span>
            <div className="spacer" />
            <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}><Upload size={13} /> Anexar</button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
          </header>
          {uploading > 0 && <div className="uploading">Enviando {uploading} arquivo(s)…</div>}
          {card.attachments.length === 0 && !uploading && <p className="muted small">Arraste PDF, Word, imagem ou vídeo para cá (até 5 MB cada).</p>}
          <ul className="files">
            {card.attachments.map((f) => (
              <li key={f.id} className="file">
                {f.mime.startsWith("image/") ? <img src={`/api/files/${f.id}`} alt={f.name} loading="lazy" /> : f.mime.startsWith("video/") ? <video src={`/api/files/${f.id}`} controls preload="metadata" /> : null}
                <div className="file-row">
                  <span className="file-name">{f.name}</span>
                  <span className="muted small">{bytes(f.size)}</span>
                  <a className="icon-btn" href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" title="Abrir"><ExternalLink size={14} /></a>
                  <a className="icon-btn" href={`/api/files/${f.id}?download=1`} title="Baixar"><Download size={14} /></a>
                  <button className="icon-btn" onClick={() => removeFile(f.id)} title="Remover"><Trash2 size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="drawer-section">
          <header><Link2 size={14} /> Conexões <span className="muted">({card.links.length})</span></header>
          {card.links.length === 0 && <p className="muted small">Use o botão de corrente no topo para ligar este cartão a outro.</p>}
          <ul className="conn-list">
            {card.links.map((l) => {
              const OT = l.other ? CARD_TYPES[l.other.type] ?? CARD_TYPES.nota : CARD_TYPES.nota;
              return (
                <li key={l.id}>
                  <OT.icon size={14} style={{ color: OT.color }} />
                  <button className="link" onClick={() => l.other && go({ module: "mapas", spaceId: l.other.spaceId, cardId: l.other.id })}>{l.other?.title ?? "?"}</button>
                  {l.other && l.other.spaceId !== card.spaceId && <span className="muted small">outro mapa</span>}
                  <div className="spacer" />
                  <button className="icon-btn" onClick={() => unlink(l.id)} title="Desconectar"><Unlink size={13} /></button>
                </li>
              );
            })}
          </ul>
        </section>
        <p className="muted small">Criado em {new Date(card.createdAt).toLocaleString("pt-BR")}</p>
      </div>
    </aside>
  );
}
