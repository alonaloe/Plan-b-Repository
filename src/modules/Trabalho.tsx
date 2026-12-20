import { useMemo, useState } from "react";
import { Plus, Trash2, Briefcase, CheckCircle2, Circle } from "lucide-react";
import { api, type WorkLog } from "../api";
import { useApp } from "../store";
import { Empty, PageHead, Skeleton, fmtMoney, useData, useToast } from "../ui";

export default function Trabalho() {
  const { pulse, currency, bump } = useApp();
  const toast = useToast();
  const { data, setData, loading } = useData<WorkLog[]>("/api/work", pulse);
  const lastRate = data?.[0]?.rateCents ? String(data[0].rateCents / 100).replace(".", ",") : "";
  const [f, setF] = useState({ date: new Date().toISOString().slice(0, 10), hours: "", rate: "", client: "", note: "" });
  const money = (c: number) => fmtMoney(c, currency);

  const stats = useMemo(() => {
    const now = new Date();
    const weekStart = new Date(now); weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7)); weekStart.setHours(0, 0, 0, 0);
    const monthKey = now.toISOString().slice(0, 7);
    let week = 0, month = 0, owed = 0, owedH = 0;
    for (const w of data ?? []) {
      const d = new Date(w.date);
      if (d >= weekStart) week += w.hours;
      if (w.date.startsWith(monthKey)) month += w.hours;
      if (!w.paid) { owed += w.hours * w.rateCents; owedH += w.hours; }
    }
    return { week, month, owed: Math.round(owed), owedH };
  }, [data]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const hours = parseFloat(f.hours.replace(",", "."));
    const rate = Math.round(parseFloat((f.rate || lastRate || "0").replace(",", ".")) * 100) || 0;
    if (!hours || hours <= 0) return toast("Informe as horas", "erro");
    try {
      const w = await api.post<WorkLog>("/api/work", { date: new Date(f.date + "T12:00:00").toISOString(), hours, rateCents: rate, client: f.client.trim(), note: f.note.trim() });
      setData((d) => [w, ...(d ?? [])]);
      setF({ ...f, hours: "", note: "" });
    } catch (err) { toast((err as Error).message, "erro"); }
  }
  async function togglePaid(w: WorkLog) {
    const paid = !w.paid;
    setData((d) => d?.map((x) => (x.id === w.id ? { ...x, paid } : x)) ?? d);
    await api.patch(`/api/work/${w.id}`, { paid });
    if (paid && w.rateCents > 0 && confirm(`Lançar ${money(Math.round(w.hours * w.rateCents))} como entrada nas Finanças?`)) {
      await api.post("/api/transactions", { kind: "entrada", amountCents: Math.round(w.hours * w.rateCents), description: `Pagamento ${w.client || "trabalho"} (${w.hours}h)`, category: "Salário", status: "pago" });
      toast("Entrada registrada nas Finanças");
      bump();
    }
  }
  async function remove(w: WorkLog) {
    if (!confirm("Apagar este registro de horas?")) return;
    setData((d) => d?.filter((x) => x.id !== w.id) ?? d);
    await api.del(`/api/work/${w.id}`);
  }

  return (
    <div>
      <PageHead kicker="Trabalho" title="Horas e pagamentos" />
      <section className="stats">
        <div className="stat"><span className="stat-label">Esta semana</span><strong>{stats.week.toLocaleString("pt-BR")} h</strong></div>
        <div className="stat"><span className="stat-label">Este mês</span><strong>{stats.month.toLocaleString("pt-BR")} h</strong></div>
        <div className="stat"><span className="stat-label">Pagamento pendente</span><strong className="accent">{money(stats.owed)}</strong><span className="stat-sub">{stats.owedH.toLocaleString("pt-BR")} h ainda não pagas</span></div>
      </section>
      <form className="quick-add panel" onSubmit={add}>
        <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Data" />
        <input className="input money-in mono" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} placeholder="Horas" inputMode="decimal" aria-label="Horas" />
        <input className="input money-in mono" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} placeholder={lastRate ? `Valor/h ${lastRate}` : "Valor/h"} inputMode="decimal" aria-label="Valor por hora" />
        <input className="input" value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} placeholder="Empresa / cliente" list="clients" />
        <datalist id="clients">{[...new Set((data ?? []).map((w) => w.client).filter(Boolean))].map((c) => <option key={c} value={c} />)}</datalist>
        <input className="input grow" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="O que foi feito" />
        <button className="btn btn-accent"><Plus size={15} /> Registrar</button>
      </form>
      <section className="panel">
        {loading && !data ? <Skeleton /> : (data ?? []).length === 0 ? <Empty icon={Briefcase} title="Nenhuma hora registrada" text="Registre acima ou diga: 'trabalhei 9 horas hoje na Bank Energy'." /> : (
          <table className="table">
            <thead><tr><th>Data</th><th>Empresa</th><th className="right">Horas</th><th className="right">Valor</th><th>Pago</th><th /></tr></thead>
            <tbody>
              {data!.map((w) => (
                <tr key={w.id}>
                  <td className="mono small">{new Date(w.date).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}</td>
                  <td><strong>{w.client || "—"}</strong>{w.note && <div className="muted small">{w.note}</div>}</td>
                  <td className="mono right">{w.hours.toLocaleString("pt-BR")}</td>
                  <td className="mono right">{w.rateCents ? money(Math.round(w.hours * w.rateCents)) : "—"}</td>
                  <td><button className={`paid-toggle ${w.paid ? "on" : ""}`} onClick={() => togglePaid(w)}>{w.paid ? <CheckCircle2 size={15} /> : <Circle size={15} />} {w.paid ? "pago" : "pendente"}</button></td>
                  <td className="right"><button className="icon-btn" onClick={() => remove(w)} aria-label="Apagar"><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
