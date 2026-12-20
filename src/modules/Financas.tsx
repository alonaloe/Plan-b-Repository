import { parseAmount } from "../localNucleo";
import { useMemo, useState } from "react";
import { Plus, Trash2, ArrowDownLeft, ArrowUpRight, Wallet, Check } from "lucide-react";
import { api, type Tx } from "../api";
import { useApp } from "../store";
import { Empty, PageHead, Skeleton, fmtMoney, useData, useToast } from "../ui";

export default function Financas() {
  const { pulse, currency } = useApp();
  const toast = useToast();
  const { data, setData, loading } = useData<Tx[]>("/api/transactions", pulse);
  const [f, setF] = useState({ kind: "saida" as "entrada" | "saida", amount: "", description: "", category: "", status: "pago" as "pago" | "pendente", date: new Date().toISOString().slice(0, 10) });
  const [filter, setFilter] = useState<"todas" | "entrada" | "saida" | "pendente">("todas");
  const money = (c: number) => fmtMoney(c, currency);

  const sums = useMemo(() => {
    const s = { in: 0, out: 0, toPay: 0, toReceive: 0 };
    for (const t of data ?? []) {
      if (t.status === "pago") t.kind === "entrada" ? (s.in += t.amountCents) : (s.out += t.amountCents);
      else t.kind === "entrada" ? (s.toReceive += t.amountCents) : (s.toPay += t.amountCents);
    }
    return s;
  }, [data]);
  const months = useMemo(() => {
    const m = new Map<string, { in: number; out: number }>();
    for (const t of data ?? []) {
      if (t.status !== "pago") continue;
      const k = t.date.slice(0, 7);
      const v = m.get(k) ?? { in: 0, out: 0 };
      t.kind === "entrada" ? (v.in += t.amountCents) : (v.out += t.amountCents);
      m.set(k, v);
    }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6);
  }, [data]);
  const cats = useMemo(() => {
    const m = new Map<string, number>();
    const month = new Date().toISOString().slice(0, 7);
    for (const t of data ?? []) if (t.kind === "saida" && t.status === "pago" && t.date.startsWith(month)) m.set(t.category, (m.get(t.category) ?? 0) + t.amountCents);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);
  const shown = (data ?? []).filter((t) => filter === "todas" || (filter === "pendente" ? t.status === "pendente" : t.kind === filter));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseAmount(f.amount) ?? 0;
    if (!cents || cents < 0 || !f.description.trim()) return toast("Informe valor e descrição", "erro");
    try {
      const t = await api.post<Tx>("/api/transactions", { kind: f.kind, amountCents: cents, description: f.description.trim(), category: f.category.trim() || "Geral", status: f.status, date: new Date(f.date + "T12:00:00").toISOString() });
      setData((d) => [t, ...(d ?? [])]);
      setF({ ...f, amount: "", description: "" });
    } catch (err) { toast((err as Error).message, "erro"); }
  }
  async function settle(t: Tx) {
    setData((d) => d?.map((x) => (x.id === t.id ? { ...x, status: "pago" } : x)) ?? d);
    await api.patch(`/api/transactions/${t.id}`, { status: "pago" });
  }
  async function remove(t: Tx) {
    if (!confirm(`Apagar "${t.description}"?`)) return;
    setData((d) => d?.filter((x) => x.id !== t.id) ?? d);
    await api.del(`/api/transactions/${t.id}`);
  }

  return (
    <div>
      <PageHead kicker="Finanças" title="Dinheiro sob controle" />
      <section className="stats">
        <div className="stat"><Wallet size={16} /><span className="stat-label">Saldo</span><strong className={sums.in - sums.out < 0 ? "neg" : ""}>{money(sums.in - sums.out)}</strong><span className="stat-sub">entradas menos saídas pagas</span></div>
        <div className="stat"><ArrowDownLeft size={16} className="pos" /><span className="stat-label">Entradas</span><strong>{money(sums.in)}</strong><span className="stat-sub">a receber {money(sums.toReceive)}</span></div>
        <div className="stat"><ArrowUpRight size={16} className="neg" /><span className="stat-label">Saídas</span><strong>{money(sums.out)}</strong><span className="stat-sub">a pagar {money(sums.toPay)}</span></div>
      </section>
      <form className="quick-add panel" onSubmit={add}>
        <div className="seg">
          <button type="button" className={f.kind === "saida" ? "on" : ""} onClick={() => setF({ ...f, kind: "saida" })}>Saída</button>
          <button type="button" className={f.kind === "entrada" ? "on" : ""} onClick={() => setF({ ...f, kind: "entrada" })}>Entrada</button>
        </div>
        <input className="input money-in mono" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0,00" inputMode="decimal" aria-label="Valor" />
        <input className="input grow" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Descrição" />
        <input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Categoria" list="cats" />
        <datalist id="cats">{["Mercado", "Casa", "Transporte", "Combustível", "Salário", "Contas", "Lazer", "Saúde", "Igreja / Doações"].map((c) => <option key={c} value={c} />)}</datalist>
        <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Data" />
        <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as "pago" })} aria-label="Situação"><option value="pago">Pago</option><option value="pendente">Pendente</option></select>
        <button className="btn btn-accent"><Plus size={15} /> Lançar</button>
      </form>
      <div className="fin-grid">
        <section className="panel">
          <header className="panel-head">
            <h3>Lançamentos</h3>
            <div className="seg seg-sm">{(["todas", "entrada", "saida", "pendente"] as const).map((k) => <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{k === "saida" ? "saídas" : k === "entrada" ? "entradas" : k === "pendente" ? "pendentes" : "todas"}</button>)}</div>
          </header>
          {loading && !data ? <Skeleton /> : shown.length === 0 ? <Empty icon={Wallet} title="Sem lançamentos" text="Lance acima ou diga ao Núcleo: 'paguei 112,90 de luz'." /> : (
            <table className="table">
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className={t.status === "pendente" ? "pending" : ""}>
                    <td className="muted small mono">{new Date(t.date).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</td>
                    <td><strong>{t.description}</strong><div className="muted small">{t.category}{t.status === "pendente" ? " · pendente" : ""}</div></td>
                    <td className={`mono right ${t.kind === "entrada" ? "pos" : "neg"}`}>{t.kind === "entrada" ? "+" : "−"}{money(t.amountCents)}</td>
                    <td className="right nowrap">
                      {t.status === "pendente" && <button className="icon-btn" title="Marcar como pago" onClick={() => settle(t)}><Check size={14} /></button>}
                      <button className="icon-btn" title="Apagar" onClick={() => remove(t)}><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <div className="fin-side">
          <section className="panel">
            <header className="panel-head"><h3>Por mês</h3></header>
            {months.length === 0 ? <p className="muted pad small">Aparece quando houver lançamentos pagos.</p> : (
              <table className="table compact">
                <thead><tr><th>Mês</th><th className="right">Entradas</th><th className="right">Saídas</th><th className="right">Resultado</th></tr></thead>
                <tbody>{months.map(([k, v]) => (
                  <tr key={k}><td className="mono">{new Date(k + "-15").toLocaleDateString("pt-BR", { month: "short", year: "2-digit" })}</td><td className="mono right pos">{money(v.in)}</td><td className="mono right neg">{money(v.out)}</td><td className={`mono right ${v.in - v.out < 0 ? "neg" : ""}`}>{money(v.in - v.out)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
          <section className="panel">
            <header className="panel-head"><h3>Gastos do mês por categoria</h3></header>
            {cats.length === 0 ? <p className="muted pad small">Nenhum gasto pago neste mês.</p> : (
              <table className="table compact"><tbody>{cats.map(([c, v]) => <tr key={c}><td>{c}</td><td className="mono right">{money(v)}</td></tr>)}</tbody></table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
