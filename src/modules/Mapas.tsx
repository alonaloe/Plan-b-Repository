import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import { Plus, Pencil, Minus, Maximize2, List, Network, Search, Link2 } from "lucide-react";
import { api, type Card, type CardType, type Link, type Space } from "../api";
import { useApp } from "../store";
import { CARD_TYPES, Empty, Field, Modal, Skeleton, relDue, useToast } from "../ui";
import CardDrawer from "./CardDrawer";

const CW = 230;
const CH = 96;
const COLORS = ["#e0a458", "#6fb3a8", "#c98bb9", "#8fa8d6", "#d9826b", "#a3b86c", "#c9c0ae"];

export function SpaceModal({ space, onClose, onSaved }: { space?: Space; onClose: () => void; onSaved: (s: Space) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: space?.name ?? "", kind: space?.kind ?? "empresa", color: space?.color ?? COLORS[1], description: space?.description ?? "" });
  async function submit() {
    if (!f.name.trim()) return;
    try {
      const s = space ? await api.patch<Space>(`/api/spaces/${space.id}`, f) : await api.post<Space>("/api/spaces", f);
      onSaved(s);
    } catch (e) { toast((e as Error).message, "erro"); }
  }
  async function remove() {
    if (!space || !confirm(`Apagar o mapa "${space.name}" e TODOS os cartões dele?`)) return;
    try { await api.del(`/api/spaces/${space.id}`); onSaved({ ...space, id: -1 }); } catch (e) { toast((e as Error).message, "erro"); }
  }
  return (
    <Modal title={space ? "Editar mapa" : "Novo mapa"} onClose={onClose}>
      <Field label="Nome"><input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Bank Energy, Comunidade Católica São José" /></Field>
      <Field label="Tipo">
        <div className="seg">
          {["pessoal", "empresa", "comunidade", "projeto"].map((k) => <button key={k} type="button" className={f.kind === k ? "on" : ""} onClick={() => setF({ ...f, kind: k })}>{k}</button>)}
        </div>
      </Field>
      <Field label="Cor">
        <div className="swatches">{COLORS.map((c) => <button key={c} type="button" className={`swatch ${f.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => setF({ ...f, color: c })} aria-label={c} />)}</div>
      </Field>
      <Field label="Descrição"><textarea className="input" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Para que serve este mapa?" /></Field>
      <div className="modal-foot">
        {space && <button className="btn btn-danger-ghost" onClick={remove}>Apagar mapa</button>}
        <div className="spacer" />
        <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn-accent" onClick={submit} disabled={!f.name.trim()}>Salvar</button>
      </div>
    </Modal>
  );
}

export default function Mapas() {
  const { nav, go, spaces, reloadSpaces, pulse } = useApp();
  const toast = useToast();
  const wanted = nav.spaceId ? spaces.find((s) => s.id === nav.spaceId) : spaces[0];
  const waiting = !!nav.spaceId && !wanted;
  const space = wanted;
  const [cards, setCards] = useState<Card[] | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [view, setView] = useState<"mapa" | "lista">(() => (window.innerWidth < 760 ? "lista" : "mapa"));
  const [cam, setCam] = useState({ x: 0, y: 0, z: 1 });
  const [linking, setLinking] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const [modal, setModal] = useState<null | "new" | "edit">(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ kind: "pan" | "card"; id?: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  const load = async () => {
    if (!space) return;
    try {
      const [c, l] = await Promise.all([api.get<Card[]>(`/api/cards?space=${space.id}`), api.get<Link[]>(`/api/links?space=${space.id}`)]);
      setCards(c);
      setLinks(l);
    } catch (e) { toast((e as Error).message, "erro"); }
  };
  useEffect(() => { setCards(null); setCam({ x: 0, y: 0, z: 1 }); load(); /* eslint-disable-next-line */ }, [space?.id]);
  useEffect(() => { if (pulse) load(); /* eslint-disable-next-line */ }, [pulse]);

  // Centraliza o cartão aberto por link/Núcleo
  useEffect(() => {
    if (!nav.cardId || !cards || view !== "mapa" || !boardRef.current) return;
    const c = cards.find((x) => x.id === nav.cardId);
    if (!c) return;
    const r = boardRef.current.getBoundingClientRect();
    setCam((k) => ({ ...k, x: r.width / 2 - (c.x + CW / 2) * k.z - 180, y: r.height / 2 - (c.y + CH / 2) * k.z }));
    // eslint-disable-next-line
  }, [nav.cardId, cards?.length, view]);

  const shown = useMemo(() => {
    if (!cards) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((c) => (c.title + " " + c.body + " " + Object.values(c.data).join(" ")).toLowerCase().includes(q));
  }, [cards, filter]);
  const byId = useMemo(() => new Map((cards ?? []).map((c) => [c.id, c])), [cards]);

  async function create(type: CardType) {
    if (!space) return;
    // na lista (padrão no celular) não há quadro visível: posiciona perto dos outros cartões
    const r = boardRef.current?.getBoundingClientRect() ?? { width: 900, height: 600 };
    const n = cards?.length ?? 0;
    const x = boardRef.current ? (r.width / 2 - cam.x) / cam.z - CW / 2 + (Math.random() * 60 - 30) : 80 + (n % 5) * 250;
    const y = boardRef.current ? (r.height / 2 - cam.y) / cam.z - CH / 2 + (Math.random() * 60 - 30) : 80 + Math.floor(n / 5) * 170;
    try {
      const c = await api.post<Card>("/api/cards", { spaceId: space.id, type, title: `${CARD_TYPES[type].label} nova`, x, y });
      setCards((cs) => [c, ...(cs ?? [])]);
      go({ module: "mapas", spaceId: space.id, cardId: c.id });
      reloadSpaces();
    } catch (e) { toast((e as Error).message, "erro"); }
  }

  async function clickCard(c: Card) {
    if (linking && linking !== c.id) {
      try {
        const l = await api.post<Link>("/api/links", { fromId: linking, toId: c.id });
        setLinks((ls) => (ls.some((x) => x.id === l.id) ? ls : [...ls, l]));
        toast("Cartões conectados");
      } catch (e) { toast((e as Error).message, "erro"); }
      setLinking(null);
      return;
    }
    go({ module: "mapas", spaceId: c.spaceId, cardId: c.id });
  }

  function onDown(e: RPE, card?: Card) {
    if ((e.target as HTMLElement).closest("button,input,textarea,select,a")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.stopPropagation();
    dragRef.current = card
      ? { kind: "card", id: card.id, sx: e.clientX, sy: e.clientY, ox: card.x, oy: card.y, moved: false }
      : { kind: "pan", sx: e.clientX, sy: e.clientY, ox: cam.x, oy: cam.y, moved: false };
  }
  function onMove(e: RPE) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (d.kind === "pan") setCam((k) => ({ ...k, x: d.ox + dx, y: d.oy + dy }));
    else setCards((cs) => cs?.map((c) => (c.id === d.id ? { ...c, x: d.ox + dx / cam.z, y: d.oy + dy / cam.z } : c)) ?? cs);
  }
  async function onUp(card?: Card) {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.kind === "card" && card) {
      if (!d.moved) return clickCard(card);
      const c = byId.get(card.id);
      if (c) api.patch(`/api/cards/${c.id}`, { x: Math.round(c.x), y: Math.round(c.y) }).catch(() => {});
    } else if (d.kind === "pan" && !d.moved && nav.cardId) go({ module: "mapas", spaceId: space?.id });
  }
  function zoom(f: number, cx?: number, cy?: number) {
    const r = boardRef.current?.getBoundingClientRect();
    const px = cx ?? (r ? r.width / 2 : 0), py = cy ?? (r ? r.height / 2 : 0);
    setCam((k) => {
      const z = Math.min(2, Math.max(0.3, k.z * f));
      return { z, x: px - ((px - k.x) / k.z) * z, y: py - ((py - k.y) / k.z) * z };
    });
  }
  function fit() {
    if (!cards?.length || !boardRef.current) return setCam({ x: 0, y: 0, z: 1 });
    const r = boardRef.current.getBoundingClientRect();
    const xs = cards.map((c) => c.x), ys = cards.map((c) => c.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs) + CW, minY = Math.min(...ys), maxY = Math.max(...ys) + CH;
    const z = Math.min(1.2, Math.max(0.3, Math.min(r.width / (maxX - minX + 120), r.height / (maxY - minY + 120))));
    setCam({ z, x: (r.width - (maxX - minX) * z) / 2 - minX * z, y: (r.height - (maxY - minY) * z) / 2 - minY * z });
  }

  useEffect(() => {
    if (!waiting) return;
    reloadSpaces();
    const t = setTimeout(() => go({ module: "mapas" }), 4000);
    return () => clearTimeout(t);
  }, [waiting]); // eslint-disable-line
  if (waiting) return <div className="pad"><Skeleton rows={4} /></div>;
  if (!space) return <Empty icon={Network} title="Nenhum mapa" text="Crie seu primeiro mapa."><button className="btn btn-accent" onClick={() => setModal("new")}>Novo mapa</button></Empty>;

  return (
    <div className="mapas">
      <div className="mapas-top">
        <div className="space-tabs" role="tablist">
          {spaces.map((s) => (
            <button key={s.id} role="tab" aria-selected={s.id === space.id} className={`space-tab ${s.id === space.id ? "on" : ""}`} style={{ ["--c" as string]: s.color }} onClick={() => go({ module: "mapas", spaceId: s.id })}>
              <span className="map-dot" />{s.name}<span className="count">{s.cardCount ?? ""}</span>
            </button>
          ))}
          <button className="space-tab add" onClick={() => setModal("new")}><Plus size={14} /> Mapa</button>
        </div>
      </div>
      <div className="mapas-bar">
        <div className="space-title" style={{ ["--c" as string]: space.color }}>
          <span className="map-dot big" />
          <div>
            <h2>{space.name} <button className="icon-btn" onClick={() => setModal("edit")} aria-label="Editar mapa"><Pencil size={14} /></button></h2>
            {space.description && <p className="muted small">{space.description}</p>}
          </div>
        </div>
        <div className="spacer" />
        <div className="search-mini"><Search size={14} /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar cartões" /></div>
        <div className="seg">
          <button className={view === "mapa" ? "on" : ""} onClick={() => setView("mapa")}><Network size={14} /> Mapa</button>
          <button className={view === "lista" ? "on" : ""} onClick={() => setView("lista")}><List size={14} /> Lista</button>
        </div>
      </div>
      <div className="new-bar">
        {(Object.keys(CARD_TYPES) as CardType[]).map((t) => {
          const T = CARD_TYPES[t];
          return <button key={t} className="new-chip" style={{ ["--c" as string]: T.color }} onClick={() => create(t)}><T.icon size={14} /> {T.label}</button>;
        })}
        {linking && <div className="linking-hint"><Link2 size={14} /> Clique no cartão para conectar <button className="link" onClick={() => setLinking(null)}>cancelar</button></div>}
      </div>

      <div className={`mapas-main ${nav.cardId ? "with-drawer" : ""}`}>
        {view === "mapa" ? (
          <div
            ref={boardRef}
            className={`board ${linking ? "board-linking" : ""}`}
            onPointerDown={(e) => onDown(e)}
            onPointerMove={onMove}
            onPointerUp={() => onUp()}
            onWheel={(e) => { const r = boardRef.current!.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.1 : 0.9, e.clientX - r.left, e.clientY - r.top); }}
            style={{ backgroundPosition: `${cam.x}px ${cam.y}px`, backgroundSize: `${28 * cam.z}px ${28 * cam.z}px` }}
          >
            <div className="board-inner" style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})` }}>
              <svg className="board-links" width="8000" height="8000" style={{ left: -4000, top: -4000 }}>
                {links.map((l) => {
                  const a = byId.get(l.fromId), b = byId.get(l.toId);
                  if (!a || !b) return null;
                  const x1 = a.x + CW / 2 + 4000, y1 = a.y + CH / 2 + 4000, x2 = b.x + CW / 2 + 4000, y2 = b.y + CH / 2 + 4000;
                  const mx = (x1 + x2) / 2;
                  return <path key={l.id} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} className={nav.cardId === a.id || nav.cardId === b.id ? "hot" : ""} />;
                })}
              </svg>
              {shown.map((c, i) => {
                const T = CARD_TYPES[c.type] ?? CARD_TYPES.nota;
                const due = c.dueAt ? relDue(c.dueAt) : null;
                return (
                  <div
                    key={c.id}
                    className={`node ${nav.cardId === c.id ? "sel" : ""} ${c.status === "feita" ? "done" : ""}`}
                    style={{ left: c.x, top: c.y, width: CW, ["--c" as string]: T.color, animationDelay: `${Math.min(i, 20) * 25}ms` }}
                    onPointerDown={(e) => onDown(e, c)}
                    onPointerMove={onMove}
                    onPointerUp={(e) => { e.stopPropagation(); onUp(c); }}
                  >
                    <div className="node-type"><T.icon size={12} /> {T.label}{due && <span className={`due due-${due.tone}`}>{due.label}</span>}</div>
                    <div className="node-title">{c.title}</div>
                    {c.type === "contato" && (c.data.role || c.data.phone) && <div className="node-sub">{[c.data.role, c.data.phone].filter(Boolean).join(" · ")}</div>}
                    {c.type !== "contato" && c.body && <div className="node-sub">{c.body.slice(0, 80)}</div>}
                  </div>
                );
              })}
            </div>
            {cards && cards.length === 0 && (
              <div className="board-empty">
                <Empty icon={Network} title={`O mapa ${space.name} está vazio`} text="Crie cartões com os botões acima ou diga ao Núcleo: 'adicione o gerente Ricardo Matos neste mapa'." />
              </div>
            )}
            <div className="zoom">
              <button onClick={() => zoom(1.2)} aria-label="Aproximar"><Plus size={15} /></button>
              <span className="mono">{Math.round(cam.z * 100)}%</span>
              <button onClick={() => zoom(0.8)} aria-label="Afastar"><Minus size={15} /></button>
              <button onClick={fit} aria-label="Enquadrar tudo"><Maximize2 size={14} /></button>
            </div>
          </div>
        ) : (
          <div className="card-list">
            {!cards && <Skeleton rows={4} />}
            {cards && shown.length === 0 && <Empty icon={List} title="Nada aqui" text="Crie um cartão com os botões acima." />}
            {(Object.keys(CARD_TYPES) as CardType[]).map((t) => {
              const group = shown.filter((c) => c.type === t);
              if (!group.length) return null;
              const T = CARD_TYPES[t];
              return (
                <section key={t} className="list-group">
                  <h4 style={{ color: T.color }}><T.icon size={14} /> {T.label}s <span className="muted">{group.length}</span></h4>
                  {group.map((c) => (
                    <button key={c.id} className={`list-card ${nav.cardId === c.id ? "sel" : ""} ${c.status === "feita" ? "done" : ""}`} onClick={() => clickCard(c)}>
                      <span className="list-title">{c.title}</span>
                      <span className="muted small">{c.type === "contato" ? [c.data.role, c.data.phone].filter(Boolean).join(" · ") : c.body.slice(0, 70)}</span>
                      {links.some((l) => l.fromId === c.id || l.toId === c.id) && <Link2 size={12} className="muted" />}
                    </button>
                  ))}
                </section>
              );
            })}
          </div>
        )}
        {nav.cardId && (
          <CardDrawer
            cardId={nav.cardId}
            onClose={() => go({ module: "mapas", spaceId: space.id })}
            onChanged={() => { load(); reloadSpaces(); }}
            onStartLink={(id) => { setLinking(id); toast("Agora clique no cartão que deseja conectar"); }}
          />
        )}
      </div>
      {modal && (
        <SpaceModal
          space={modal === "edit" ? space : undefined}
          onClose={() => setModal(null)}
          onSaved={(s) => { setModal(null); reloadSpaces(); go({ module: "mapas", spaceId: s.id > 0 ? s.id : undefined }); }}
        />
      )}
    </div>
  );
}
