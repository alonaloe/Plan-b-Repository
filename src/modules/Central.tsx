import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Clock, Map as MapIcon, Sparkles, Wallet, Briefcase, AlertTriangle, CircleDot } from "lucide-react";
import { api, type Card, type Overview } from "../api";
import { useApp } from "../store";
import {isDesktop,isAndroid} from "../net";
import TarotDeck from "./TarotDeck";
import CentralScreenOcr from "./CentralScreenOcr";
import CentralWork, {CentralBackups,CentralEncryptedPortable} from "./CentralWork";
import { CARD_TYPES, ErrorNote, Skeleton, fmtMoney, relDue, useData, useToast } from "../ui";

function greeting(h: number) {
  if (h < 5) return "Boa madrugada";
  if (h < 12) return "Bom dia";
  if (h < 18) return "Boa tarde";
  return "Boa noite";
}

export default function Central() {
  const { nav,pulse, go, openNucleo, currency, bump, settings } = useApp();
  const toast = useToast();
  const { data, error, loading, reload, setData } = useData<Overview>("/api/overview", pulse);
  const [now, setNow] = useState(new Date());
  const [capture, setCapture] = useState("");
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  async function done(t: Card) {
    setData((d) => (d ? { ...d, tasks: d.tasks.filter((x) => x.id !== t.id) } : d));
    try {
      await api.patch(`/api/cards/${t.id}`, { status: "feita" });
      toast(`Concluída: ${t.title}`);
      bump();
    } catch (e) {
      toast((e as Error).message, "erro");
      reload();
    }
  }
  const money = (c: number) => fmtMoney(c, currency);

  return (
    <div className="central">
      <section className="hero">
        <div className="hero-time">
          <div className="kicker">{now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</div>
          <h1 className="display">{greeting(now.getHours())}, {settings.userName || "Proprietário"}.</h1>
          <div className="clock">{now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div>
        </div>
        {!(isAndroid&&nav.module==="central")&&<form className="capture" onSubmit={(e) => { e.preventDefault(); if (capture.trim()) { openNucleo(capture.trim()); setCapture(""); } }}>
          <Sparkles size={18} className="capture-icon" />
          <input value={capture} onChange={(e) => setCapture(e.target.value)} placeholder="Capture qualquer coisa: um contato, um gasto, uma ideia, um compromisso…" aria-label="Captura rápida" />
          <button className="btn btn-accent" disabled={!capture.trim()}>Enviar ao Núcleo</button>
        </form>}
      </section>

      <TarotDeck />
      {isDesktop&&<><CentralWork/><CentralScreenOcr/><CentralBackups/><CentralEncryptedPortable/></>}
      {error && <ErrorNote error={error} onRetry={reload} />}
      {loading && !data ? <Skeleton rows={5} /> : data && (
        <>
          <section className="stats">
            <button className="stat" onClick={() => go({ module: "financas" })}>
              <Wallet size={16} /><span className="stat-label">Saldo</span>
              <strong className={data.balanceCents < 0 ? "neg" : ""}>{money(data.balanceCents)}</strong>
              <span className="stat-sub">{data.pendingTx.length} pendência(s)</span>
            </button>
            <button className="stat" onClick={() => go({ module: "trabalho" })}>
              <Briefcase size={16} /><span className="stat-label">A receber por horas</span>
              <strong>{money(data.workOwedCents)}</strong>
              <span className="stat-sub">{data.workHours.toLocaleString("pt-BR")} h registradas</span>
            </button>
            <button className="stat" onClick={() => go({ module: "obrigacoes" })}>
              {data.overdue ? <AlertTriangle size={16} /> : <Clock size={16} />}<span className="stat-label">Obrigações</span>
              <strong>{data.tasks.length}</strong>
              <span className={`stat-sub ${data.overdue ? "danger" : ""}`}>{data.overdue ? `${data.overdue} atrasada(s)` : `${data.today} para hoje`}</span>
            </button>
            <button className="stat" onClick={() => go({ module: "mapas" })}>
              <MapIcon size={16} /><span className="stat-label">Mapas</span>
              <strong>{data.spaces.length}</strong>
              <span className="stat-sub">empresas, comunidades e projetos</span>
            </button>
          </section>

          <div className="central-grid">
            <section className="panel tasks-panel">
              <header className="panel-head"><h3>Próximas obrigações</h3><button className="link" onClick={() => go({ module: "obrigacoes" })}>Ver todas <ArrowUpRight size={14} /></button></header>
              {data.tasks.length === 0 ? (
                <p className="muted pad">Nada pendente. Diga ao Núcleo: "me lembre de pagar o seguro sexta às 10h".</p>
              ) : (
                <ul className="task-list">
                  {data.tasks.map((t) => {
                    const due = relDue(t.dueAt);
                    return (
                      <li key={t.id}>
                        <button className="check" onClick={() => done(t)} aria-label={`Concluir ${t.title}`}><Check size={13} /></button>
                        <button className="task-title" onClick={() => go({ module: "mapas", spaceId: t.spaceId, cardId: t.id })}>{t.title}</button>
                        <span className={`due due-${due.tone}`}>{due.label}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="panel maps-panel">
              <header className="panel-head"><h3>Seus mapas</h3></header>
              <div className="map-tiles">
                {data.spaces.map((s) => (
                  <button key={s.id} className="map-tile" style={{ ["--c" as string]: s.color }} onClick={() => go({ module: "mapas", spaceId: s.id })}>
                    <span className="map-dot" />
                    <span className="map-name">{s.name}</span>
                    <span className="map-kind">{s.kind}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="panel recent-panel">
              <header className="panel-head"><h3>Mexido recentemente</h3></header>
              {data.recent.length === 0 ? <p className="muted pad">Os cartões que você criar aparecem aqui.</p> : (
                <ul className="recent-list">
                  {data.recent.map((c) => {
                    const T = CARD_TYPES[c.type] ?? CARD_TYPES.nota;
                    const sp = data.spaces.find((s) => s.id === c.spaceId);
                    return (
                      <li key={c.id}>
                        <button onClick={() => go({ module: "mapas", spaceId: c.spaceId, cardId: c.id })}>
                          <T.icon size={15} style={{ color: T.color }} />
                          <span className="recent-title">{c.title}</span>
                          <span className="recent-space">{sp?.name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {data.pendingTx.length > 0 && (
              <section className="panel">
                <header className="panel-head"><h3>Pagamentos pendentes</h3></header>
                <ul className="recent-list">
                  {data.pendingTx.map((t) => (
                    <li key={t.id}><button onClick={() => go({ module: "financas" })}><CircleDot size={14} className={t.kind === "entrada" ? "pos" : "neg"} /><span className="recent-title">{t.description}</span><span className="mono">{money(t.amountCents)}</span></button></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
