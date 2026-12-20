import { useEffect, useMemo, useRef, useState } from "react";
import { Phone, Delete, Search, UserPlus, Mic, Square, PhoneOutgoing, MessageSquareText, UserRound } from "lucide-react";
import { api, type Call, type Card } from "../api";
import { useApp } from "../store";
import { Empty, PageHead, Skeleton, useData, useToast } from "../ui";

const KEYS: Array<[string, string]> = [["1", ""], ["2", "ABC"], ["3", "DEF"], ["4", "GHI"], ["5", "JKL"], ["6", "MNO"], ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"], ["*", ""], ["0", "+"], ["#", ""]];

function tone(key: string) {
  const f: Record<string, [number, number]> = {
    "1": [697, 1209], "2": [697, 1336], "3": [697, 1477], "4": [770, 1209], "5": [770, 1336], "6": [770, 1477],
    "7": [852, 1209], "8": [852, 1336], "9": [852, 1477], "*": [941, 1209], "0": [941, 1336], "#": [941, 1477],
  };
  try {
    const ctx = new AudioContext();
    const g = ctx.createGain();
    g.gain.value = 0.06;
    g.connect(ctx.destination);
    for (const hz of f[key] ?? []) {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      o.connect(g);
      o.start();
      o.stop(ctx.currentTime + 0.12);
    }
    setTimeout(() => ctx.close(), 300);
  } catch { /* sem áudio */ }
}
const digits = (s: string) => s.replace(/[^\d+*#]/g, "");

export default function Contatos() {
  const { nav, go, pulse, spaces, bump } = useApp();
  const toast = useToast();
  const { data: contacts } = useData<Card[]>("/api/cards?type=contato", pulse);
  const { data: calls, reload: reloadCalls } = useData<Call[]>("/api/calls", pulse);
  const [q, setQ] = useState("");
  const [spaceFilter, setSpaceFilter] = useState<number | "">("");
  const [number, setNumber] = useState("");
  const [selected, setSelected] = useState<Card | null>(null);
  const [lastCall, setLastCall] = useState<Call | null>(null);
  const [rec, setRec] = useState<{ mr: MediaRecorder; started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const chunks = useRef<Blob[]>([]);

  useEffect(() => {
    if (!nav.cardId || !contacts) return;
    const c = contacts.find((x) => x.id === nav.cardId);
    if (c) { setSelected(c); setNumber(c.data.phone ?? ""); }
  }, [nav.cardId, contacts]);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - rec.started) / 1000)), 500);
    return () => clearInterval(t);
  }, [rec]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (contacts ?? []).filter((c) =>
      (spaceFilter === "" || c.spaceId === spaceFilter) &&
      (!s || (c.title + " " + Object.values(c.data).join(" ")).toLowerCase().includes(s) || digits(c.data.phone ?? "").includes(digits(s) || "§")));
  }, [contacts, q, spaceFilter]);

  const match = useMemo(() => {
    const n = digits(number);
    if (n.length < 3) return null;
    return (contacts ?? []).find((c) => digits(c.data.phone ?? "").endsWith(n) || digits(c.data.phone ?? "").includes(n)) ?? null;
  }, [number, contacts]);
  const target = selected && digits(selected.data.phone ?? "") === digits(number) ? selected : match;

  function press(k: string) {
    tone(k);
    setNumber((n) => n + k);
    setSelected(null);
  }
  async function call() {
    const n = digits(number);
    if (!n) return;
    try {
      const c = await api.post<Call>("/api/calls", { number: n, name: target?.title ?? "", cardId: target?.id ?? null });
      setLastCall(c);
      reloadCalls();
    } catch { /* o registro não impede a ligação */ }
    window.location.href = `tel:${n}`;
  }
  async function saveNotes(notes: string) {
    if (!lastCall) return;
    await api.patch(`/api/calls/${lastCall.id}`, { notes });
    toast("Anotação da ligação salva");
    reloadCalls();
  }
  async function newContact() {
    const n = digits(number);
    try {
      const c = await api.post<Card>("/api/cards", { type: "contato", title: "Novo contato", data: n ? { phone: number } : {}, spaceId: spaceFilter || undefined });
      bump();
      go({ module: "mapas", spaceId: c.spaceId, cardId: c.id });
    } catch (e) { toast((e as Error).message, "erro"); }
  }
  async function toggleRec() {
    if (rec) { rec.mr.stop(); return; }
    if (!target) return toast("Escolha um contato para guardar a gravação no cartão dele.", "erro");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      chunks.current = [];
      mr.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const blob = new Blob(chunks.current, { type: mr.mimeType || "audio/webm" });
        const ext = (mr.mimeType || "").includes("mp4") ? "m4a" : "webm";
        const file = new File([blob], `Gravação ${new Date().toLocaleString("pt-BR").replace(/[/:]/g, "-")}.${ext}`, { type: blob.type });
        try {
          await api.upload(target.id, file);
          toast(`Gravação anexada ao cartão de ${target.title}`);
        } catch (e) { toast((e as Error).message, "erro"); }
      };
      mr.start(1000);
      setElapsed(0);
      setRec({ mr, started: Date.now() });
    } catch {
      toast("Permita o microfone para gravar.", "erro");
    }
  }

  return (
    <div className="contatos">
      <PageHead kicker="Rede de contatos" title="Contatos e discador">
        <button className="btn btn-accent" onClick={newContact}><UserPlus size={15} /> Novo contato</button>
      </PageHead>
      <div className="contatos-grid">
        <section className="panel contact-list-panel">
          <div className="contact-filters">
            <div className="search-mini"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, cargo, número…" /></div>
            <select className="input input-sm" value={spaceFilter} onChange={(e) => setSpaceFilter(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Todos os mapas</option>
              {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          {!contacts && <div className="pad"><Skeleton rows={4} /></div>}
          {contacts && list.length === 0 && <Empty icon={UserRound} title="Nenhum contato" text="Crie contatos aqui, num mapa, ou diga ao Núcleo: 'salve o Pastor Elias, 774 555 0198, na comunidade evangélica'." />}
          <ul className="contact-list">
            {list.map((c) => {
              const sp = spaces.find((s) => s.id === c.spaceId);
              return (
                <li key={c.id} className={selected?.id === c.id ? "on" : ""}>
                  <button className="contact-main" onClick={() => { setSelected(c); setNumber(c.data.phone ?? ""); }}>
                    <span className="avatar" style={{ ["--c" as string]: sp?.color }}>{c.title.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                    <span className="contact-text">
                      <strong>{c.title}</strong>
                      <span className="muted small">{[c.data.role, sp?.name].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="mono small">{c.data.phone}</span>
                  </button>
                  <button className="icon-btn" title="Abrir cartão" onClick={() => go({ module: "mapas", spaceId: c.spaceId, cardId: c.id })}><MessageSquareText size={15} /></button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="panel dialer">
          <div className="dial-display">
            <input className="dial-number mono" value={number} onChange={(e) => { setNumber(e.target.value); setSelected(null); }} placeholder="Digite o número" inputMode="tel" aria-label="Número" />
            <div className="dial-who">{target ? <><UserRound size={13} /> {target.title}{target.data.role ? ` · ${target.data.role}` : ""}</> : number ? "Número sem contato" : " "}</div>
          </div>
          <div className="keypad">
            {KEYS.map(([k, sub]) => (
              <button key={k} className="key" onClick={() => press(k)}>
                <span>{k}</span><small>{sub}</small>
              </button>
            ))}
          </div>
          <div className="dial-actions">
            <button className={`rec-btn ${rec ? "on" : ""}`} onClick={toggleRec} title="Gravar áudio e anexar ao contato">
              {rec ? <><Square size={15} /> {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</> : <><Mic size={15} /> Gravar</>}
            </button>
            <button className="call-btn" onClick={call} disabled={!digits(number)} aria-label="Ligar"><Phone size={24} /></button>
            <button className="icon-btn big" onClick={() => setNumber((n) => n.slice(0, -1))} aria-label="Apagar dígito"><Delete size={20} /></button>
          </div>
          <p className="muted small center">No celular abre o discador. No PC abre o app de chamadas configurado (Link to Windows, Skype, Teams).</p>
          {lastCall && (
            <div className="call-notes">
              <div className="kicker">Anotações da ligação com {lastCall.name || lastCall.number}</div>
              <textarea className="input" rows={3} placeholder="O que foi conversado?" onBlur={(e) => e.target.value && saveNotes(e.target.value)} />
            </div>
          )}
        </section>

        <section className="panel call-log">
          <header className="panel-head"><h3>Histórico de ligações</h3></header>
          {calls?.length === 0 && <p className="muted pad small">As ligações feitas pelo Plan-B ficam registradas aqui.</p>}
          <ul>
            {calls?.map((c) => (
              <li key={c.id}>
                <PhoneOutgoing size={14} className="muted" />
                <button className="link" onClick={() => setNumber(c.number)}>{c.name || c.number}</button>
                <span className="muted small">{new Date(c.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                {c.notes && <p className="small call-note">{c.notes}</p>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
