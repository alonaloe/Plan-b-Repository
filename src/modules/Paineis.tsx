import { useEffect, useState } from "react";
import { Plus, Pencil, LayoutGrid, X, ExternalLink } from "lucide-react";
import { api, type Panel, type PanelField, type PanelRow } from "../api";
import { useApp } from "../store";
import { Empty, Field, Modal, PANEL_ICONS, PageHead, Skeleton, fmtMoney, useData, useToast } from "../ui";

const TYPES: Record<string, string> = { text: "Texto", longtext: "Texto longo", number: "Número", money: "Valor", date: "Data", phone: "Telefone", link: "Link" };
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "campo";

function PanelModal({ panel, onClose, onSaved }: { panel?: Panel; onClose: () => void; onSaved: (p: Panel | null) => void }) {
  const toast = useToast();
  const [name, setName] = useState(panel?.name ?? "");
  const [description, setDescription] = useState(panel?.description ?? "");
  const [icon, setIcon] = useState(panel?.icon ?? "layout-grid");
  const [fields, setFields] = useState<PanelField[]>(panel?.fields ?? [{ key: "titulo", label: "Título", type: "text" }]);
  async function save() {
    if (!name.trim()) return;
    const clean = fields.filter((f) => f.label.trim()).map((f) => ({ ...f, key: f.key || slug(f.label) }));
    try {
      const p = panel ? await api.patch<Panel>(`/api/panels/${panel.id}`, { name, description, icon, fields: clean }) : await api.post<Panel>("/api/panels", { name, description, icon, fields: clean });
      onSaved(p);
    } catch (e) { toast((e as Error).message, "erro"); }
  }
  async function remove() {
    if (!panel || !confirm(`Apagar o painel "${panel.name}" e todos os registros?`)) return;
    await api.del(`/api/panels/${panel.id}`);
    onSaved(null);
  }
  return (
    <Modal title={panel ? "Editar painel" : "Novo painel"} onClose={onClose} wide>
      <div className="row-2">
        <Field label="Nome"><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Academia, Leituras, Igreja" /></Field>
        <Field label="Descrição"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
      <Field label="Ícone">
        <div className="icon-pick">{Object.entries(PANEL_ICONS).map(([k, I]) => <button key={k} type="button" className={icon === k ? "on" : ""} onClick={() => setIcon(k)} aria-label={k}><I size={16} /></button>)}</div>
      </Field>
      <div className="field-label">Campos</div>
      <div className="field-builder">
        {fields.map((f, i) => (
          <div key={i} className="fb-row">
            <input className="input" value={f.label} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, label: e.target.value, key: panel && x.key ? x.key : slug(e.target.value) } : x)))} placeholder="Nome do campo" />
            <select className="input" value={f.type} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}>
              {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="icon-btn" onClick={() => setFields(fields.filter((_, j) => j !== i))} aria-label="Remover campo"><X size={14} /></button>
          </div>
        ))}
        <button className="btn btn-ghost btn-sm" onClick={() => setFields([...fields, { key: "", label: "", type: "text" }])}><Plus size={13} /> Campo</button>
      </div>
      <div className="modal-foot">
        {panel && <button className="btn btn-danger-ghost" onClick={remove}>Apagar painel</button>}
        <div className="spacer" />
        <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn-accent" onClick={save} disabled={!name.trim()}>Salvar</button>
      </div>
    </Modal>
  );
}

function RowModal({ panel, row, onClose, onSaved }: { panel: Panel; row?: PanelRow; onClose: () => void; onSaved: () => void }) {
  const [data, setData] = useState<Record<string, string>>(row?.data ?? {});
  async function save() {
    if (row) await api.patch(`/api/rows/${row.id}`, { data });
    else await api.post(`/api/panels/${panel.id}/rows`, { data });
    onSaved();
  }
  async function remove() {
    if (!row || !confirm("Apagar este registro?")) return;
    await api.del(`/api/rows/${row.id}`);
    onSaved();
  }
  return (
    <Modal title={row ? `Editar · ${panel.name}` : `Novo · ${panel.name}`} onClose={onClose}>
      {panel.fields.map((f) => (
        <Field key={f.key} label={f.label}>
          {f.type === "longtext" ? <textarea className="input" rows={4} value={data[f.key] ?? ""} onChange={(e) => setData({ ...data, [f.key]: e.target.value })} /> :
            <input className="input" type={f.type === "date" ? "date" : f.type === "number" || f.type === "money" ? "number" : f.type === "phone" ? "tel" : f.type === "link" ? "url" : "text"} step={f.type === "money" ? "0.01" : undefined} value={data[f.key] ?? ""} onChange={(e) => setData({ ...data, [f.key]: e.target.value })} />}
        </Field>
      ))}
      <div className="modal-foot">
        {row && <button className="btn btn-danger-ghost" onClick={remove}>Apagar</button>}
        <div className="spacer" />
        <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn-accent" onClick={save}>Salvar</button>
      </div>
    </Modal>
  );
}

export default function Paineis() {
  const { nav, go, pulse, currency, bump } = useApp();
  const { data: panels, reload } = useData<Panel[]>("/api/panels", pulse);
  const panel = nav.panelId ? panels?.find((p) => p.id === nav.panelId) : panels?.[0];
  const waiting = !!nav.panelId && !!panels && !panel;
  useEffect(() => {
    if (!waiting) return;
    reload();
    const t = setTimeout(() => go({ module: "paineis" }), 4000);
    return () => clearTimeout(t);
  }, [waiting]); // eslint-disable-line
  const { data: rows, reload: reloadRows } = useData<PanelRow[]>(panel ? `/api/panels/${panel.id}/rows` : null, pulse);
  const [modal, setModal] = useState<null | "new" | "edit">(null);
  const [rowModal, setRowModal] = useState<null | { row?: PanelRow }>(null);
  useEffect(() => { if (panel && !nav.panelId) go({ module: "paineis", panelId: panel.id }); }, [panel?.id]); // eslint-disable-line

  const show = (f: PanelField, v: string | undefined) => {
    if (!v) return <span className="muted">—</span>;
    if (f.type === "money") return <span className="mono">{fmtMoney(Math.round(Number(v) * 100), currency)}</span>;
    if (f.type === "date") return <span className="mono">{new Date(v + "T12:00:00").toLocaleDateString("pt-BR")}</span>;
    if (f.type === "link") return <a href={v} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>abrir <ExternalLink size={11} /></a>;
    if (f.type === "phone") return <a className="mono" href={`tel:${v}`} onClick={(e) => e.stopPropagation()}>{v}</a>;
    if (f.type === "longtext") return <span className="clamp">{v}</span>;
    return v;
  };

  return (
    <div className="paineis">
      <PageHead kicker="Studio" title="Painéis personalizados">
        <button className="btn btn-accent" onClick={() => setModal("new")}><Plus size={15} /> Novo painel</button>
      </PageHead>
      <p className="muted lead">Cada painel é uma aba sua, com os campos que quiser. Peça ao Núcleo: "crie uma aba de Leituras com livro, autor, página e o que aprendi".</p>
      <div className="panel-tabs">
        {panels?.map((p) => {
          const I = PANEL_ICONS[p.icon] ?? LayoutGrid;
          return <button key={p.id} className={`space-tab ${panel?.id === p.id ? "on" : ""}`} onClick={() => go({ module: "paineis", panelId: p.id })}><I size={14} /> {p.name} <span className="count">{p.rowCount}</span></button>;
        })}
      </div>
      {waiting ? <Skeleton rows={3} /> : !panel ? (panels && <Empty icon={LayoutGrid} title="Nenhum painel" text="Crie um painel para organizar qualquer área da vida." />) : (
        <section className="panel">
          <header className="panel-head">
            <div><h3>{panel.name}</h3>{panel.description && <p className="muted small">{panel.description}</p>}</div>
            <div className="spacer" />
            <button className="icon-btn" onClick={() => setModal("edit")} aria-label="Editar painel"><Pencil size={15} /></button>
            <button className="btn btn-accent btn-sm" onClick={() => setRowModal({})}><Plus size={14} /> Registro</button>
          </header>
          {rows?.length === 0 ? <p className="muted pad">Nenhum registro em {panel.name} ainda.</p> : (
            <div className="table-wrap">
              <table className="table clickable">
                <thead><tr>{panel.fields.map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
                <tbody>{rows?.map((r) => <tr key={r.id} onClick={() => setRowModal({ row: r })}>{panel.fields.map((f) => <td key={f.key}>{show(f, r.data[f.key])}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {modal && <PanelModal panel={modal === "edit" ? panel : undefined} onClose={() => setModal(null)} onSaved={(p) => { setModal(null); reload(); bump(); go({ module: "paineis", panelId: p?.id }); }} />}
      {rowModal && panel && <RowModal panel={panel} row={rowModal.row} onClose={() => setRowModal(null)} onSaved={() => { setRowModal(null); reloadRows(); reload(); bump(); }} />}
    </div>
  );
}
