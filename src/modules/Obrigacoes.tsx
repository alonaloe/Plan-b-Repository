import { useMemo, useState } from "react";
import { Check, Plus, CalendarClock, RotateCcw, ListChecks } from "lucide-react";
import { api, type Card } from "../api";
import { useApp } from "../store";
import { Empty, PageHead, Skeleton, fromLocalInput, relDue, useData, useToast } from "../ui";

export default function Obrigacoes() {
  const { pulse, spaces, go, bump } = useApp();
  const toast = useToast();
  const { data, setData, loading } = useData<Card[]>("/api/cards?type=tarefa,evento", pulse);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [type, setType] = useState<"tarefa" | "evento">("tarefa");
  const [spaceId, setSpaceId] = useState<number | "">("");
  const [showDone, setShowDone] = useState(false);

  const groups = useMemo(() => {
    const now = new Date();
    const end = new Date(now); end.setHours(23, 59, 59, 999);
    const week = new Date(end); week.setDate(week.getDate() + 7);
    const open = (data ?? []).filter((c) => c.status !== "feita").sort((a, b) => (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9"));
    const g = (f: (d: Date | null) => boolean) => open.filter((c) => f(c.dueAt ? new Date(c.dueAt) : null));
    return [
      { key: "atrasadas", label: "Atrasadas", items: g((d) => !!d && d < now && d.toDateString() !== now.toDateString()), tone: "danger" },
      { key: "hoje", label: "Hoje", items: g((d) => !!d && d.toDateString() === now.toDateString()), tone: "accent" },
      { key: "semana", label: "Próximos 7 dias", items: g((d) => !!d && d > end && d <= week), tone: "" },
      { key: "depois", label: "Mais adiante", items: g((d) => !!d && d > week), tone: "" },
      { key: "sem", label: "Sem prazo", items: g((d) => !d), tone: "" },
    ];
  }, [data]);
  const done = (data ?? []).filter((c) => c.status === "feita");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      const c = await api.post<Card>("/api/cards", { type, title: title.trim(), dueAt: fromLocalInput(due), spaceId: spaceId || undefined });
      setData((d) => [c, ...(d ?? [])]);
      setTitle(""); setDue("");
      bump();
    } catch (err) { toast((err as Error).message, "erro"); }
  }
  async function toggle(c: Card) {
    const status = c.status === "feita" ? "aberta" : "feita";
    setData((d) => d?.map((x) => (x.id === c.id ? { ...x, status } : x)) ?? d);
    try { await api.patch(`/api/cards/${c.id}`, { status }); if (status === "feita") toast(`Feito: ${c.title}`); }
    catch (err) { toast((err as Error).message, "erro"); }
  }

  const Row = ({ c }: { c: Card }) => {
    const d = relDue(c.dueAt);
    const sp = spaces.find((s) => s.id === c.spaceId);
    return (
      <li className={c.status === "feita" ? "done" : ""}>
        <button className="check" onClick={() => toggle(c)} aria-label={c.status === "feita" ? "Reabrir" : "Concluir"}>{c.status === "feita" ? <RotateCcw size={12} /> : <Check size={13} />}</button>
        {c.type === "evento" && <CalendarClock size={14} className="muted" />}
        <button className="task-title" onClick={() => go({ module: "mapas", spaceId: c.spaceId, cardId: c.id })}>{c.title}</button>
        <span className="space-pill" style={{ ["--c" as string]: sp?.color }}>{sp?.name}</span>
        {c.dueAt && <span className={`due due-${d.tone}`}>{d.label}</span>}
      </li>
    );
  };

  return (
    <div>
      <PageHead kicker="Obrigações" title="O que precisa ser feito" />
      <form className="quick-add panel" onSubmit={add}>
        <div className="seg">
          <button type="button" className={type === "tarefa" ? "on" : ""} onClick={() => setType("tarefa")}>Tarefa</button>
          <button type="button" className={type === "evento" ? "on" : ""} onClick={() => setType("evento")}>Evento</button>
        </div>
        <input className="input grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Renovar registro do carro no RMV" />
        <input className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Prazo" />
        <select className="input" value={spaceId} onChange={(e) => setSpaceId(e.target.value ? Number(e.target.value) : "")} aria-label="Mapa">
          <option value="">Mapa: Pessoal</option>
          {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button className="btn btn-accent" disabled={!title.trim()}><Plus size={15} /> Adicionar</button>
      </form>
      {loading && !data ? <Skeleton rows={5} /> : (
        <>
          {groups.every((g) => g.items.length === 0) && <Empty icon={ListChecks} title="Tudo em dia" text="Nenhuma obrigação aberta. Adicione acima ou fale com o Núcleo." />}
          {groups.filter((g) => g.items.length).map((g) => (
            <section key={g.key} className="task-group">
              <h4 className={g.tone}>{g.label} <span className="muted">{g.items.length}</span></h4>
              <ul className="task-list">{g.items.map((c) => <Row key={c.id} c={c} />)}</ul>
            </section>
          ))}
          {done.length > 0 && (
            <section className="task-group">
              <button className="link" onClick={() => setShowDone((s) => !s)}>{showDone ? "Ocultar" : "Mostrar"} concluídas ({done.length})</button>
              {showDone && <ul className="task-list">{done.map((c) => <Row key={c.id} c={c} />)}</ul>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
