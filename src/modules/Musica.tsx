import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Play, Music2, Trash2, Minus, ArrowDownToLine, Guitar, Save, Pencil, Eye } from "lucide-react";
import { api, type Song } from "../api";
import { useApp } from "../store";
import { Empty, Field, Modal, PageHead, useData, useToast } from "../ui";
import { BASICS, BEAUTIFUL, chordsIn, parseFrets, parseSong, strum, transposeChord, transposeText, type ChordShape } from "./music";

type CustomChord = { id: number; name: string; frets: string; notes: string };

export function ChordDiagram({ frets, name, size = 1, onClick }: { frets: string; name?: string; size?: number; onClick?: () => void }) {
  const f = parseFrets(frets);
  const played = f.filter((x): x is number => x !== null && x > 0);
  const max = played.length ? Math.max(...played) : 0;
  const base = max > 4 ? Math.min(...played) : 1;
  const W = 92 * size, H = 112 * size, left = 16 * size, top = 24 * size, gw = 60 * size, gh = 76 * size;
  const sx = gw / 5, fy = gh / 5;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="chord-svg" onClick={onClick} role="img" aria-label={`Acorde ${name ?? ""} ${frets}`}>
      {base === 1 ? <rect x={left} y={top - 3 * size} width={gw} height={3.5 * size} rx={1} className="nut" /> : <text x={left - 4 * size} y={top + fy * 0.65} className="base-fret" textAnchor="end" fontSize={9 * size}>{base}</text>}
      {Array.from({ length: 6 }).map((_, i) => <line key={`f${i}`} x1={left} x2={left + gw} y1={top + i * fy} y2={top + i * fy} className="fret" />)}
      {Array.from({ length: 6 }).map((_, i) => <line key={`s${i}`} x1={left + i * sx} x2={left + i * sx} y1={top} y2={top + gh} className="string" strokeWidth={0.6 + (5 - i) * 0.22} />)}
      {f.map((v, i) => {
        const x = left + i * sx;
        if (v === null || isNaN(v as number)) return <text key={i} x={x} y={top - 8 * size} textAnchor="middle" className="mute" fontSize={9 * size}>×</text>;
        if (v === 0) return <circle key={i} cx={x} cy={top - 10 * size} r={3 * size} className="open" />;
        return <circle key={i} cx={x} cy={top + (v - base + 0.5) * fy} r={5.6 * size} className="dot" />;
      })}
    </svg>
  );
}

function ChordTile({ c, capo = 0, onDelete }: { c: ChordShape; capo?: number; onDelete?: () => void }) {
  return (
    <div className="chord-tile">
      <button className="chord-play" onClick={() => strum(c.frets, capo)} aria-label={`Tocar ${c.name}`}>
        <div className="chord-name">{c.name}</div>
        <ChordDiagram frets={c.frets} name={c.name} />
        <span className="chord-hint"><Play size={11} /> tocar</span>
      </button>
      {c.mood && <p className="chord-mood">{c.mood}</p>}
      {onDelete && <button className="icon-btn chord-del" onClick={onDelete} aria-label="Apagar acorde"><Trash2 size={13} /></button>}
    </div>
  );
}

function ChordBuilder({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [f, setF] = useState<Array<number | null>>([null, 0, 0, 0, 0, 0]);
  const [start, setStart] = useState(1);
  const fretsStr = f.map((v) => (v === null ? "x" : String(v))).join(f.some((v) => (v ?? 0) > 9) ? " " : "");
  const set = (s: number, v: number | null) => setF((a) => a.map((x, i) => (i === s ? (x === v ? (v === 0 ? null : 0) : v) : x)));
  async function save() {
    if (!name.trim()) return toast("Dê um nome ao acorde", "erro");
    await api.post("/api/chords", { name: name.trim(), frets: fretsStr, notes });
    toast(`Acorde ${name} salvo`);
    onSaved();
  }
  return (
    <Modal title="Criar acorde" onClose={onClose} wide>
      <div className="builder">
        <div className="builder-board">
          <div className="builder-row head">
            {f.map((v, s) => <button key={s} className={`open-btn ${v === null ? "x" : v === 0 ? "o" : ""}`} onClick={() => set(s, v === null ? 0 : null)}>{v === null ? "×" : v === 0 ? "○" : "·"}</button>)}
          </div>
          {Array.from({ length: 5 }).map((_, r) => {
            const fret = start + r;
            return (
              <div key={r} className="builder-row">
                <span className="fret-num mono">{fret}</span>
                {f.map((v, s) => <button key={s} className={`cell ${v === fret ? "on" : ""}`} onClick={() => set(s, fret)} aria-label={`Corda ${6 - s}, casa ${fret}`} />)}
              </div>
            );
          })}
          <div className="row-2">
            <button className="btn btn-ghost btn-sm" onClick={() => setStart((s) => Math.max(1, s - 1))}><Minus size={13} /></button>
            <span className="muted small">a partir da casa {start}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setStart((s) => Math.min(15, s + 1))}><Plus size={13} /></button>
          </div>
        </div>
        <div className="builder-side">
          <ChordDiagram frets={fretsStr} size={1.5} />
          <button className="btn btn-ghost" onClick={() => strum(fretsStr)}><Play size={14} /> Ouvir</button>
          <Field label="Nome"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Shiva Drone, Am7(11)" /></Field>
          <Field label="Como usar / método"><textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Dedilhado, contexto, sensação…" /></Field>
          <div className="mono small muted">{fretsStr}</div>
        </div>
      </div>
      <div className="modal-foot"><div className="spacer" /><button className="btn btn-ghost" onClick={onClose}>Cancelar</button><button className="btn btn-accent" onClick={save}><Save size={14} /> Salvar acorde</button></div>
    </Modal>
  );
}

const SAMPLE = `{Intro}
[Cmaj7] [Fmaj7] [Cmaj7] [Fmaj7]

{Verso}
[Am9]Quando o dia [Fmaj7]chega devagar
[Cmaj7]tudo que eu pre[G6]ciso está aqui

{Refrão}
[Fmaj7]Plano [G6]B, [Em9]meu lugar
[Am(add9)]sigo em [Fmaj7#11]frente sem parar`;

function SongView({ song, shift, capo, lookup }: { song: Song; shift: number; capo: number; lookup: (n: string) => ChordShape | undefined }) {
  const lines = useMemo(() => parseSong(transposeText(song.content, shift)), [song.content, shift]);
  const [active, setActive] = useState<string | null>(null);
  const shape = active ? lookup(active) : undefined;
  return (
    <div className="song-view">
      <div className="song-sheet">
        {lines.map((l, i) =>
          l.kind === "blank" ? <div key={i} className="sheet-gap" /> :
          l.kind === "section" ? <div key={i} className="sheet-section">{l.text}</div> :
          <div key={i} className="sheet-line">
            {l.segs.map((s, j) => (
              <span key={j} className="seg-wrap">
                <button className={`sheet-chord ${s.chord ? "" : "ghost"}`} onClick={() => { if (!s.chord) return; setActive(s.chord); const sh = lookup(s.chord); if (sh) strum(sh.frets, capo); }} tabIndex={s.chord ? 0 : -1}>{s.chord ?? "\u00a0"}</button>
                <span className="sheet-text">{s.text || "\u00a0"}</span>
              </span>
            ))}
          </div>,
        )}
      </div>
      <aside className="song-chords">
        <div className="kicker">Acordes desta música</div>
        <div className="mini-chords">
          {chordsIn(transposeText(song.content, shift)).map((c) => {
            const sh = lookup(c);
            return (
              <button key={c} className={`mini-chord ${active === c ? "on" : ""}`} onClick={() => { setActive(c); if (sh) strum(sh.frets, capo); }}>
                <span>{c}</span>
                {sh ? <ChordDiagram frets={sh.frets} size={0.62} /> : <span className="muted small">sem diagrama</span>}
              </button>
            );
          })}
        </div>
        {active && !shape && <p className="muted small">Crie o acorde {active} na aba Acordes para ver o diagrama.</p>}
      </aside>
    </div>
  );
}

export default function Musica() {
  const { pulse } = useApp();
  const toast = useToast();
  const [tab, setTab] = useState<"acordes" | "cifras">("acordes");
  const { data: songs, reload: reloadSongs } = useData<Song[]>("/api/songs", pulse);
  const { data: custom, reload: reloadChords } = useData<CustomChord[]>("/api/chords", pulse);
  const [sel, setSel] = useState<number | null>(null);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Song | null>(null);
  const [shift, setShift] = useState(0);
  const [scroll, setScroll] = useState(false);
  const [builder, setBuilder] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  const song = songs?.find((s) => s.id === sel) ?? null;
  useEffect(() => { setDraft(song ? { ...song } : null); setShift(0); }, [song?.id]); // eslint-disable-line
  useEffect(() => {
    if (!scroll) return;
    const t = setInterval(() => { const el = sheetRef.current; if (el) el.scrollTop += 1; }, 60);
    return () => clearInterval(t);
  }, [scroll]);

  const all: ChordShape[] = useMemo(() => [...(custom ?? []).map((c) => ({ name: c.name, frets: c.frets, mood: c.notes })), ...BEAUTIFUL, ...BASICS], [custom]);
  const lookup = (n: string) => all.find((c) => c.name === n) ?? all.find((c) => c.name.toLowerCase() === n.toLowerCase());

  async function newSong() {
    const s = await api.post<Song>("/api/songs", { title: "Nova música", content: SAMPLE });
    await reloadSongs();
    setTab("cifras"); setSel(s.id); setEdit(true);
  }
  async function saveSong() {
    if (!draft) return;
    try {
      await api.patch(`/api/songs/${draft.id}`, { title: draft.title, artist: draft.artist, key: draft.key, capo: Number(draft.capo) || 0, content: draft.content, notes: draft.notes });
      await reloadSongs();
      setEdit(false);
      toast("Cifra salva");
    } catch (e) { toast((e as Error).message, "erro"); }
  }
  async function applyTranspose() {
    if (!draft || !shift) return;
    const content = transposeText(draft.content, shift);
    await api.patch(`/api/songs/${draft.id}`, { content, key: draft.key ? transposeChord(draft.key, shift) : "" });
    setShift(0);
    reloadSongs();
    toast("Transposição salva");
  }
  async function removeSong() {
    if (!song || !confirm(`Apagar a cifra "${song.title}"?`)) return;
    await api.del(`/api/songs/${song.id}`);
    setSel(null);
    reloadSongs();
  }

  return (
    <div className="musica">
      <PageHead kicker="Música" title="Violão, cifras e método próprio">
        <div className="seg">
          <button className={tab === "acordes" ? "on" : ""} onClick={() => setTab("acordes")}><Guitar size={14} /> Acordes</button>
          <button className={tab === "cifras" ? "on" : ""} onClick={() => setTab("cifras")}><Music2 size={14} /> Cifras</button>
        </div>
      </PageHead>

      {tab === "acordes" ? (
        <>
          <section className="chord-section">
            <header className="section-head"><h3>Seus acordes</h3><button className="btn btn-accent btn-sm" onClick={() => setBuilder(true)}><Plus size={14} /> Criar acorde</button></header>
            {(custom ?? []).length === 0 ? <p className="muted small">Monte acordes clicando no braço do violão e guarde seus próprios métodos.</p> : (
              <div className="chord-grid">{custom!.map((c) => <ChordTile key={c.id} c={{ name: c.name, frets: c.frets, mood: c.notes }} onDelete={async () => { if (confirm(`Apagar ${c.name}?`)) { await api.del(`/api/chords/${c.id}`); reloadChords(); } }} />)}</div>
            )}
          </section>
          <section className="chord-section">
            <header className="section-head"><h3>Os acordes mais bonitos do violão</h3><span className="muted small">Clique para ouvir</span></header>
            <div className="chord-grid">{BEAUTIFUL.map((c) => <ChordTile key={c.name} c={c} />)}</div>
          </section>
          <section className="chord-section">
            <header className="section-head"><h3>Base</h3></header>
            <div className="chord-grid compact">{BASICS.map((c) => <ChordTile key={c.name} c={c} />)}</div>
          </section>
        </>
      ) : (
        <div className="songs-layout">
          <aside className="song-list panel">
            <button className="btn btn-accent wide" onClick={newSong}><Plus size={14} /> Nova cifra</button>
            {songs?.length === 0 && <p className="muted small pad">Nenhuma cifra ainda.</p>}
            <ul>{songs?.map((s) => <li key={s.id}><button className={sel === s.id ? "on" : ""} onClick={() => { setSel(s.id); setEdit(false); }}><strong>{s.title}</strong><span className="muted small">{[s.artist, s.key && `tom ${s.key}`].filter(Boolean).join(" · ")}</span></button></li>)}</ul>
          </aside>
          <section className="song-main panel" ref={sheetRef}>
            {!song || !draft ? <Empty icon={Music2} title="Escolha ou crie uma cifra" text="Escreva acordes entre colchetes antes da sílaba: [G]Hoje eu [D]sei. Seções entre chaves: {Refrão}." /> : (
              <>
                <header className="song-head">
                  {edit ? (
                    <div className="song-edit-head">
                      <input className="title-input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                      <div className="row-2">
                        <input className="input" value={draft.artist} onChange={(e) => setDraft({ ...draft, artist: e.target.value })} placeholder="Artista" />
                        <input className="input input-xs" value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} placeholder="Tom" />
                        <input className="input input-xs" type="number" min={0} max={12} value={draft.capo} onChange={(e) => setDraft({ ...draft, capo: Number(e.target.value) })} title="Capotraste" />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h2>{song.title}</h2>
                      <p className="muted small">{[song.artist, song.key && `tom ${transposeChord(song.key, shift)}`, song.capo ? `capo ${song.capo}` : ""].filter(Boolean).join(" · ")}</p>
                    </div>
                  )}
                  <div className="spacer" />
                  {!edit && (
                    <div className="transpose">
                      <button className="icon-btn" onClick={() => setShift((s) => s - 1)} aria-label="Meio tom abaixo"><Minus size={14} /></button>
                      <span className="mono">{shift > 0 ? `+${shift}` : shift}</span>
                      <button className="icon-btn" onClick={() => setShift((s) => s + 1)} aria-label="Meio tom acima"><Plus size={14} /></button>
                      {shift !== 0 && <button className="btn btn-ghost btn-sm" onClick={applyTranspose}>Salvar tom</button>}
                    </div>
                  )}
                  {!edit && <button className={`chip ${scroll ? "chip-on" : ""}`} onClick={() => setScroll((s) => !s)}><ArrowDownToLine size={13} /> Rolar</button>}
                  {edit ? <button className="btn btn-accent btn-sm" onClick={saveSong}><Save size={14} /> Salvar</button> : <button className="btn btn-ghost btn-sm" onClick={() => setEdit(true)}><Pencil size={14} /> Editar</button>}
                  {edit && <button className="btn btn-ghost btn-sm" onClick={() => { setDraft({ ...song }); setEdit(false); }}><Eye size={14} /> Ver</button>}
                  <button className="icon-btn" onClick={removeSong} aria-label="Apagar cifra"><Trash2 size={15} /></button>
                </header>
                {edit ? (
                  <div className="song-editor">
                    <textarea className="code-input mono" value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} spellCheck={false} />
                    <Field label="Meu método (dedilhado, batida, observações)"><textarea className="input" rows={3} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Ex.: batida ↓ ↓↑ ↑↓↑, polegar alterna entre 5ª e 4ª corda" /></Field>
                  </div>
                ) : (
                  <>
                    <SongView song={song} shift={shift} capo={song.capo} lookup={lookup} />
                    {song.notes && <div className="method"><div className="kicker">Meu método</div><p>{song.notes}</p></div>}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
      {builder && <ChordBuilder onClose={() => setBuilder(false)} onSaved={() => { setBuilder(false); reloadChords(); }} />}
    </div>
  );
}
