import { useEffect, useMemo, useRef, useState } from "react";
import { AppWindow, Undo2, Code2, Maximize2, Minimize2, Trash2, Wand2, ArrowLeft, Sparkles, Save } from "lucide-react";
import { api, type AppDetail, type AppItem } from "../api";
import { useApp } from "../store";
import { Empty, ErrorNote, Modal, PageHead, PANEL_ICONS, Skeleton, fmtDate, useData, useToast } from "../ui";
import { cachePut } from "../offline";

/* Ponte entre o app (janela isolada) e o Plan-B. */
const BRIDGE = `<script>
window.PlanB=(function(){var s=0,p={};addEventListener("message",function(e){var d=e.data;if(d&&d.__pb&&p[d.id]){d.ok?p[d.id][0](d.data):p[d.id][1](new Error(d.error));delete p[d.id];}});
function c(op,args){return new Promise(function(r,j){var id=++s;p[id]=[r,j];parent.postMessage({__pb:true,id:id,op:op,args:args},"*");});}
return{api:function(m,path,body){return c("api",{method:m,path:path,body:body});},load:function(){return c("load");},save:function(o){return c("save",o);},toast:function(t){return c("toast",String(t));}};})();
window.addEventListener("error",function(e){parent.postMessage({__pb:true,op:"error",args:String(e.message)},"*");});
</script>`;

function withBridge(html: string) {
  const base = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${BRIDGE}`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + base);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${base}</head>`);
  return `<!doctype html><html><head>${base}</head><body>${html}</body></html>`;
}

const BLOCKED = /^\/api\/(chat|nucleo-run|import|export|messages|settings)/;

function Runner({ app, onError }: { app: AppDetail; onError: (m: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const state = useRef(app.state);
  const toast = useToast();
  const { bump } = useApp();
  useEffect(() => { state.current = app.state; }, [app.id, app.state]);
  useEffect(() => {
    const on = async (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.__pb) return;
      const { id, op, args } = e.data as { id: number; op: string; args: any };
      const reply = (ok: boolean, data?: unknown, error?: string) => frame.current?.contentWindow?.postMessage({ __pb: true, id, ok, data, error }, "*");
      try {
        if (op === "error") return onError(String(args));
        if (op === "toast") { toast(String(args).slice(0, 200)); return reply(true); }
        if (op === "load") return reply(true, state.current ?? {});
        if (op === "save") {
          state.current = args ?? {};
          await api.put(`/api/apps/${app.id}/state`, state.current);
          cachePut(`/api/apps/${app.id}`, { ...app, state: state.current });
          return reply(true, { ok: true });
        }
        if (op === "api") {
          const method = String(args?.method ?? "GET").toUpperCase();
          const path = String(args?.path ?? "");
          if (!path.startsWith("/api/") || BLOCKED.test(path)) throw new Error("Rota não permitida para apps");
          let out: unknown;
          if (method === "GET") out = await api.get(path);
          else if (method === "POST") out = await api.post(path, args.body);
          else if (method === "PATCH") out = await api.patch(path, args.body);
          else if (method === "PUT") out = await api.put(path, args.body);
          else if (method === "DELETE") out = await api.del(path);
          else throw new Error("Método inválido");
          if (method !== "GET") bump();
          return reply(true, out);
        }
        reply(false, undefined, "Operação desconhecida");
      } catch (err) {
        reply(false, undefined, (err as Error).message);
      }
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [app, onError, toast, bump]);
  const doc = useMemo(() => withBridge(app.html), [app.html]);
  return <iframe ref={frame} className="app-frame" title={app.name} sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads" srcDoc={doc} />;
}

function AppView({ id }: { id: number }) {
  const { go, openNucleo, pulse, bump } = useApp();
  const toast = useToast();
  const { data: app, error, reload, setData } = useData<AppDetail>(`/api/apps/${id}`, pulse);
  const [ask, setAsk] = useState("");
  const [full, setFull] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [appErr, setAppErr] = useState<string | null>(null);
  useEffect(() => setAppErr(null), [app?.html]);
  if (error) return <ErrorNote error={error} onRetry={reload} />;
  if (!app) return <Skeleton rows={5} />;
  const I = PANEL_ICONS[app.icon] ?? AppWindow;
  async function undo() {
    try { const r = await api.post<AppDetail>(`/api/apps/${id}/undo`); setData({ ...app!, ...r, versions: app!.versions.slice(0, -1) }); toast("Versão anterior restaurada"); }
    catch (e) { toast((e as Error).message, "erro"); }
  }
  async function remove() {
    if (!confirm(`Apagar o app "${app!.name}"?`)) return;
    await api.del(`/api/apps/${id}`);
    bump();
    go({ module: "apps" });
  }
  async function saveCode() {
    if (code === null) return;
    const r = await api.patch<AppDetail>(`/api/apps/${id}`, { html: code });
    setData({ ...app!, ...r, versions: [...app!.versions, { at: new Date().toISOString(), note: "edição manual" }] });
    setCode(null);
    toast("Código salvo");
  }
  const askChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ask.trim()) return;
    openNucleo(`Altere o app "${app.name}" (id ${app.id}): ${ask.trim()}. Use ler_app antes de editar.`);
    setAsk("");
  };
  return (
    <div className={`app-view ${full ? "app-full" : ""}`}>
      <header className="app-bar">
        <button className="icon-btn" onClick={() => go({ module: "apps" })} aria-label="Voltar"><ArrowLeft size={17} /></button>
        <I size={17} className="accent" />
        <div className="grow">
          <strong>{app.name}</strong>
          <div className="muted small ellipsis">{app.description || "App criado pelo Núcleo"} · atualizado {fmtDate(app.updatedAt, true)}</div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={undo} disabled={!app.versions.length} title="Desfazer a última mudança"><Undo2 size={14} /> Desfazer</button>
        <button className="icon-btn" onClick={() => setCode(app.html)} title="Ver código"><Code2 size={16} /></button>
        <button className="icon-btn" onClick={() => setFull((f) => !f)} title="Tela cheia">{full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        <button className="icon-btn" onClick={remove} title="Apagar"><Trash2 size={16} /></button>
      </header>
      {appErr && (
        <div className="error-note">
          <strong>O app encontrou um erro:</strong> {appErr}
          <button className="btn btn-ghost btn-sm" onClick={() => openNucleo(`O app "${app.name}" (id ${app.id}) deu este erro: ${appErr}. Leia o código e corrija.`)}><Wand2 size={13} /> Pedir correção ao Núcleo</button>
        </div>
      )}
      <div className="app-stage"><Runner app={app} onError={setAppErr} /></div>
      <form className="app-ask" onSubmit={askChange}>
        <Sparkles size={15} className="accent" />
        <input className="input grow" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Peça uma mudança: ex. 'adicione um gráfico por semana' ou 'deixe os botões maiores'" />
        <button className="btn btn-accent btn-sm">Pedir ao Núcleo</button>
      </form>
      {code !== null && (
        <Modal title={`Código · ${app.name}`} onClose={() => setCode(null)} wide>
          <textarea className="input code-area" value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} />
          <div className="row-2" style={{ marginTop: 12 }}>
            <span className="muted small grow">A versão atual fica guardada para desfazer.</span>
            <button className="btn btn-accent btn-sm" onClick={saveCode}><Save size={14} /> Salvar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

const IDEAS = [
  "Um controle de hábitos com check diário e sequência de dias",
  "Uma calculadora de orçamento mensal que usa minhas transações",
  "Um cronômetro Pomodoro com sons e histórico",
  "Um afinador de violão por referência (toca as notas das cordas)",
];

export default function Apps() {
  const { nav, go, openNucleo, pulse } = useApp();
  const { data, error, reload } = useData<AppItem[]>("/api/apps", pulse);
  const [idea, setIdea] = useState("");
  if (nav.appId) return <AppView id={nav.appId} />;
  const create = (t: string) => { if (t.trim()) openNucleo(`Crie um app: ${t.trim()}`); setIdea(""); };
  return (
    <div>
      <PageHead kicker="Apps" title="Programas que o Núcleo cria para você" />
      <form className="panel app-create" onSubmit={(e) => { e.preventDefault(); create(idea); }}>
        <Wand2 size={18} className="accent" />
        <input className="input grow" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Descreva um app: o que ele faz, que dados usa, como deve parecer…" />
        <button className="btn btn-accent">Criar com o Núcleo</button>
      </form>
      <div className="chips-row">
        {IDEAS.map((i) => <button key={i} className="suggestion" onClick={() => create(i)}><Sparkles size={13} /> {i}</button>)}
      </div>
      {error && <ErrorNote error={error} onRetry={reload} />}
      {!data && !error && <Skeleton rows={3} />}
      {data?.length === 0 && <Empty icon={AppWindow} title="Nenhum app ainda" text="Peça ao Núcleo qualquer ferramenta: ele programa, testa e coloca aqui. Funciona também sem internet depois de aberto uma vez." />}
      <div className="app-grid">
        {data?.map((a) => {
          const I = PANEL_ICONS[a.icon] ?? AppWindow;
          return (
            <button key={a.id} className="app-tile panel" onClick={() => go({ module: "apps", appId: a.id })}>
              <span className="app-ico"><I size={20} /></span>
              <strong>{a.name}</strong>
              <span className="muted small">{a.description || "App do Núcleo"}</span>
              <span className="muted xs">v{a.versions + 1} · {fmtDate(a.updatedAt)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
