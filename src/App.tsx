import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LayoutDashboard, Network, MapPin, Phone, ListChecks, Wallet, Briefcase, Guitar, LayoutGrid, Settings, Search, X, MoreHorizontal, ArrowRight, Sparkles, CornerDownLeft, AppWindow, WifiOff, RefreshCw, Car, ChartPie, Activity, NotebookPen, BookOpen, MessagesSquare } from "lucide-react";
import { api, androidBridge, reportError, type Card, type Panel, type Settings as Cfg, type Space, type Status } from "./api";
import { readTheme, saveTheme, type VisualTheme } from "./tarot";
import { AppCtx, DEFAULT_SETTINGS, MODEL_LABEL, parseHash, toHash, type ModuleId, type Nav } from "./store";
import { CARD_TYPES, PANEL_ICONS, ToastProvider, useData, useToast } from "./ui";
import Nucleo, { Orb } from "./modules/Nucleo";
import { registerSW } from "./pwa";
import { setVoiceRate, voiceSupported } from "./voice";
import { isAndroid, isDesktop, isOnline, ping, useNet } from "./net";
import { onOutbox, syncOfflineChat, syncOutbox } from "./offline";
/* Interface compartilhada; os recursos dependem das APIs e dos dados disponíveis no host. */
import Central from "./modules/Central";
import Mapas from "./modules/Mapas";
import Mamon from "./modules/Mamon";
import Veiculos from "./modules/Veiculos";
import Geografia from "./modules/Geografia";
import Contatos from "./modules/Contatos";
import Obrigacoes from "./modules/Obrigacoes";
import Financas from "./modules/Financas";
import Trabalho from "./modules/Trabalho";
import Conversas from "./modules/Conversas";
import Espiritualidade from "./modules/Espiritualidade";
import Musica from "./modules/Musica";
import Paineis from "./modules/Paineis";
import Apps from "./modules/Apps";
import Sistema from "./modules/Sistema";
import Autopilot,{DesktopModeBadge} from "./modules/Autopilot";
import QuickCapture from "./modules/QuickCapture";
import AndroidCapture from "./modules/AndroidCapture";

const remoteWorkspace = document.querySelector('meta[name="planb-workspace"]') !== null;

const MODULES: Array<{ id: ModuleId; label: string; icon: typeof Network; mobile?: boolean }> = [
  { id: "central", label: "Central", icon: LayoutDashboard, mobile: true },
  { id: "nucleo", label: "Núcleo", icon: Sparkles, mobile: true },
  { id: "mapas", label: "Mapas", icon: Network, mobile: true },
  ...(isDesktop ? [{id:"geografia" as const,label:"Geografia e Google",icon:MapPin},{id:"veiculos" as const,label:"Veículos e seguros",icon:Car},{id:"mamon" as const,label:"Mamon",icon:ChartPie},{id:"autopilot" as const,label:"Autopilot",icon:Activity},{id:"captura" as const,label:"Captura rápida",icon:NotebookPen,mobile:true}] : []),
  { id: "contatos", label: "Contatos", icon: Phone, mobile: true },
  { id: "obrigacoes", label: "Obrigações", icon: ListChecks },
  { id: "financas", label: "Finanças", icon: Wallet },
  { id: "trabalho", label: "Trabalho", icon: Briefcase },
  { id: "conversas", label: "Conversas", icon: MessagesSquare },
  { id: "espiritualidade", label: "Espiritualidade", icon: BookOpen },
  { id: "musica", label: "Música", icon: Guitar },
  { id: "paineis", label: "Studio", icon: LayoutGrid },
  { id: "apps", label: "Apps", icon: AppWindow },
  { id: "sistema", label: "Sistema", icon: Settings },
];

/** Aplica a cor de destaque escolhida no sistema inteiro. */
function applyAccent(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255];
  const light = (c: number) => Math.round(c + (255 - c) * 0.28);
  const root = document.documentElement.style;
  root.setProperty("--accent", hex);
  root.setProperty("--accent-2", `rgb(${light(r)}, ${light(g)}, ${light(b)})`);
  root.setProperty("--accent-soft", `rgba(${r}, ${g}, ${b}, 0.13)`);
  root.setProperty("--accent-line", `rgba(${r}, ${g}, ${b}, 0.35)`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#14120f");
}

/** Indicador de conexão: sempre visível. */
export function NetBadge({ compact }: { compact?: boolean }) {
  return isAndroid?<span className="net-badge" title="Android · banco local">{compact?"Local":"Android · local"}</span>:remoteWorkspace?<span className="net-badge">PC · privado</span>:isDesktop?<DesktopModeBadge compact={compact}/>:<CloudNetBadge compact={compact}/>;
}
function CloudNetBadge({compact}:{compact?:boolean}){
  const net = useNet();
  const [pending, setPending] = useState(0);
  useEffect(() => onOutbox(setPending), []);
  return (
    <button className={`net-badge ${net.online ? "is-on" : "is-off"} ${compact ? "compact" : ""}`} onClick={() => { ping(); if (net.online) syncOutbox(); }}
      title={net.online ? "Núcleo online: IA completa e dados na nuvem. Clique para verificar." : "Sem conexão com a nuvem: modo local. Clique para tentar reconectar."}>
      {net.online ? <span className="live-dot" /> : <WifiOff size={12} />}
      <span>{isDesktop ? (compact ? "Local" : "Desktop · local") : net.online ? (compact ? "Online" : "Núcleo online") : compact ? "Offline" : net.reason === "login" ? "Offline · entrar de novo" : "Offline · modo local"}</span>
      {pending > 0 && <span className="pending-pill" title="Alterações aguardando sincronização"><RefreshCw size={10} /> {pending}</span>}
    </button>
  );
}

/* ---------- Tela de inicialização (estilo launcher) ---------- */
type Step = { label: string; state: "wait" | "run" | "ok" | "fail"; info?: string };
function Boot({ onReady }: { onReady: (spaces: Space[]) => void }) {
  const fast = sessionStorage.getItem("pb.booted") === "1";
  const [steps, setSteps] = useState<Step[]>([
    { label: "Iniciando o núcleo do sistema", state: "wait" },
    { label: isDesktop ? "Conectando ao banco de dados local" : "Conectando ao banco de dados na nuvem", state: "wait" },
    { label: "Carregando mapas e módulos", state: "wait" },
    { label: "Verificando voz e microfone", state: "wait" },
    { label: "Preparando instalação e atualizações", state: "wait" },
  ]);
  const [failed, setFailed] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const run = useCallback(async () => {
    setFailed(null);
    const set = (i: number, s: Partial<Step>) => setSteps((a) => a.map((x, j) => (j === i ? { ...x, ...s } : x)));
    const pause = (ms: number) => new Promise((r) => setTimeout(r, fast ? ms / 4 : ms));
    try {
      set(0, { state: "run" }); await pause(220); set(0, { state: "ok", info: "v2.5" });
      set(1, { state: "run" });
      await ping();
      const st = await api.get<Status>("/api/status");
      set(1, { state: "ok", info: isDesktop ? isAndroid ? "SQLite do telefone" : remoteWorkspace ? "SQLite do PC" : "SQLite local" : isOnline() ? `${st.dbMs} ms` : "offline · usando cópia local" });
      set(2, { state: "run" });
      const spaces = await api.get<Space[]>("/api/spaces");
      set(2, { state: "ok", info: `${spaces.length} mapas · ${st.cards} cartões` });
      set(3, { state: "run" }); await pause(160);
      set(3, { state: "ok", info: isDesktop ? "voz local sob demanda · consulte a preparação do Núcleo" : voiceSupported() ? "voz pronta" : "voz indisponível neste navegador" });
      set(4, { state: "run" });
      const sw = await registerSW();
      set(4, { state: "ok", info: isDesktop ? "arquivos instalados na pasta" : sw ? "cache do programa ativo" : "cache ainda não confirmado" });
      await pause(260);
      sessionStorage.setItem("pb.booted", "1");
      setLeaving(true);
      setTimeout(() => onReady(spaces), fast ? 120 : 420);
    } catch (e) {
      const msg = (e as Error).message;
      setSteps((a) => a.map((x) => (x.state === "run" ? { ...x, state: "fail", info: msg } : x)));
      setFailed(msg);
      reportError("inicialização", e);
    }
  }, [onReady, fast]);
  useEffect(() => { run(); }, [run]);
  const done = steps.filter((s) => s.state === "ok").length;
  return (
    <div className={`boot ${leaving ? "boot-out" : ""}`}>
      <div className="boot-grid" aria-hidden />
      <div className="boot-card">
        <div className="boot-brand">
          <div className="logo-mark big">B</div>
          <div>
            <div className="display boot-title">Plan-B</div>
            <div className="kicker">Sistema pessoal · versão 2.5</div>
          </div>
        </div>
        <div className="boot-bar"><span style={{ transform: `scaleX(${done / steps.length})` }} /></div>
        <ul className="boot-steps">
          {steps.map((s) => (
            <li key={s.label} className={`st-${s.state}`}>
              <span className="st-dot" />
              <span>{s.label}</span>
              <span className="mono st-info">{s.info ?? (s.state === "run" ? "…" : "")}</span>
            </li>
          ))}
        </ul>
        {failed && (
          <div className="boot-fail">
            <p>Não foi possível iniciar. {failed.includes("relation") ? "O banco de dados ainda está sendo preparado; aguarde a publicação terminar." : isDesktop ? "Verifique se o servidor da pasta está em execução." : isOnline() ? "Tente de novo em instantes." : "Sem internet e ainda sem cópia local neste aparelho: abra uma vez com internet para o Plan-B funcionar offline depois."}</p>
            <button className="btn btn-accent" onClick={() => { setSteps((a) => a.map((x) => ({ ...x, state: "wait", info: undefined }))); run(); }}>Tentar de novo</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- Paleta de comandos ---------- */
function Palette({ onClose, spaces, panels }: { onClose: () => void; spaces: Space[]; panels: Panel[] }) {
  const { go, openNucleo } = useAppLocal();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Card[]>([]);
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    const t = setTimeout(() => api.get<Card[]>(`/api/cards?q=${encodeURIComponent(q.trim())}`).then((r) => setHits(r.slice(0, 8))).catch(() => {}), 180);
    return () => clearTimeout(t);
  }, [q]);
  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const m = (t: string) => !s || t.toLowerCase().includes(s);
    const out: Array<{ key: string; label: string; sub: string; icon: typeof Network; color?: string; run: () => void }> = [];
    if (s) out.push({ key: "ask", label: `Pedir ao Núcleo: "${q.trim()}"`, sub: "executa o comando", icon: Sparkles, run: () => openNucleo(q.trim()) });
    for (const mod of MODULES) if (m(mod.label)) out.push({ key: mod.id, label: mod.label, sub: "módulo", icon: mod.icon, run: () => go({ module: mod.id }) });
    for (const sp of spaces) if (m(sp.name)) out.push({ key: `s${sp.id}`, label: sp.name, sub: `mapa · ${sp.kind}`, icon: Network, color: sp.color, run: () => go({ module: "mapas", spaceId: sp.id }) });
    for (const p of panels) if (m(p.name)) out.push({ key: `p${p.id}`, label: p.name, sub: "painel", icon: PANEL_ICONS[p.icon] ?? LayoutGrid, run: () => go({ module: "paineis", panelId: p.id }) });
    for (const c of hits) {
      const T = CARD_TYPES[c.type] ?? CARD_TYPES.nota;
      out.push({ key: `c${c.id}`, label: c.title, sub: `${T.label.toLowerCase()} · ${spaces.find((x) => x.id === c.spaceId)?.name ?? ""}`, icon: T.icon, color: T.color, run: () => go({ module: "mapas", spaceId: c.spaceId, cardId: c.id }) });
    }
    return out.slice(0, 14);
  }, [q, hits, spaces, panels, go, openNucleo]);
  useEffect(() => setIdx(0), [q]);
  const pick = (i: number) => { items[i]?.run(); onClose(); };
  return (
    <div className="modal-backdrop palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Paleta de comandos">
        <div className="palette-input">
          <Search size={17} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ir para, buscar ou mandar um comando…"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(items.length - 1, i + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
              if (e.key === "Enter") pick(idx);
              if (e.key === "Escape") onClose();
            }} />
          <kbd>esc</kbd>
        </div>
        <ul className="palette-list">
          {items.map((it, i) => (
            <li key={it.key}>
              <button className={i === idx ? "on" : ""} onMouseEnter={() => setIdx(i)} onClick={() => pick(i)}>
                <it.icon size={16} style={it.color ? { color: it.color } : undefined} />
                <span className="grow">{it.label}</span>
                <span className="muted small">{it.sub}</span>
                {i === idx && <CornerDownLeft size={13} className="muted" />}
              </button>
            </li>
          ))}
          {items.length === 0 && <li className="muted pad small">Nada encontrado.</li>}
        </ul>
      </div>
    </div>
  );
}

let localCtx: { go: (n: Nav) => void; openNucleo: (p?: string) => void } = { go: () => {}, openNucleo: () => {} };
const useAppLocal = () => localCtx;

/* ---------- Shell ---------- */
export default function App({ownerButton}:{ownerButton?:ReactNode}={}) {
  const [booted, setBooted] = useState(false);
  const [nav, setNav] = useState<Nav>(() => parseHash(location.hash));
  const [pulse, setPulse] = useState(0);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [prefill, setPrefill] = useState<string | undefined>();
  const [draftPrefill, setDraftPrefill] = useState<string | undefined>();
  const [palette, setPalette] = useState(false);
  const [more, setMore] = useState(false);
  const [currency, setCurrencyState] = useState(() => localStorage.getItem("pb.moeda") ?? "BRL");
  const [settings, setSettings] = useState<Cfg>(() => {
    try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("pb.config") ?? "{}") }; } catch { return DEFAULT_SETTINGS; }
  });
  const [theme, setThemeState] = useState<VisualTheme>(() => readTheme(localStorage));
  useEffect(() => { document.documentElement.dataset.pbTheme = theme; }, [theme]);
  const setTheme = useCallback((next: VisualTheme) => { saveTheme(localStorage, next); setThemeState(next); }, []);
  const mainRef = useRef<HTMLElement>(null);
  const net = useNet();
  const toast = useToast();
  const bootReady = useCallback((s: Space[]) => { setSpaces(s); setBooted(true); }, []);

  const reloadSettings = useCallback(() => { api.get<Cfg>("/api/settings").then((c) => setSettings({ ...DEFAULT_SETTINGS, ...c })).catch(() => {}); }, []);
  const saveSettings = useCallback(async (patch: Partial<Cfg>) => {
    const next = await api.patch<Cfg>("/api/settings", patch);
    setSettings({ ...DEFAULT_SETTINGS, ...next });
  }, []);
  useEffect(() => {
    localStorage.setItem("pb.config", JSON.stringify(settings));
    applyAccent(settings.accent);
    setVoiceRate(settings.voiceRate);
  }, [settings]);
  useEffect(() => { if (booted) reloadSettings(); }, [booted, reloadSettings]);

  // ao voltar a internet: sobe a fila de alterações e as conversas feitas offline
  const wasOnline = useRef(net.online);
  useEffect(() => {
    if (!booted) return;
    if (net.online) {
      Promise.all([syncOutbox(), syncOfflineChat().catch(() => 0)]).then(([n, c]) => {
        if (n || c) { toast(`Sincronizado: ${n} alteração(ões)${c ? ` e ${c} mensagem(ns) do modo local` : ""}`); setPulse((p) => p + 1); api.get<Space[]>("/api/spaces").then(setSpaces).catch(() => {}); }
      });
      if (!wasOnline.current) toast("Conexão restabelecida: Núcleo online.");
    } else if (wasOnline.current) toast("Sem internet: o Plan-B continua no modo local.", "erro");
    wasOnline.current = net.online;
  }, [net.online, booted, toast]);

  // aprende o que você mais usa
  useEffect(() => {
    if (!booted || !net.online) return;
    fetch("/api/usage", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: `modulo:${nav.module}` }) }).catch(() => {});
  }, [nav.module, booted]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const on = () => setNav(parseHash(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    const onErr = (e: ErrorEvent) => reportError("interface", e.error ?? e.message);
    const onRej = (e: PromiseRejectionEvent) => reportError("interface (promessa)", e.reason);
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, []);

  const go = useCallback((n: Nav) => {
    const h = toHash(n);
    if (location.hash !== h) location.hash = h;
    setNav(n);
    setMore(false);
  }, []);
  const bump = useCallback(() => setPulse((p) => p + 1), []);
  const reloadSpaces = useCallback(() => { api.get<Space[]>("/api/spaces").then(setSpaces).catch(() => {}); }, []);
  const openNucleo = useCallback((p?: string) => {
    if (p) setPrefill(p);
    setDrawer(true);
  }, []);
  const closeNucleo = useCallback(() => setDrawer(false), []);
  const openNucleoDraft = useCallback((p: string) => { setDraftPrefill(p); setDrawer(true); }, []);
  const setCurrency = useCallback((c: string) => { localStorage.setItem("pb.moeda", c); setCurrencyState(c); }, []);
  localCtx = { go, openNucleo };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
      if (mod && e.key.toLowerCase() === "j") { e.preventDefault(); setDrawer((d) => !d); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [nav.module]);

  const { data: panels } = useData<Panel[]>(booted ? "/api/panels" : null, pulse);
  const ctx = useMemo(() => ({ nav, go, pulse, bump, spaces, reloadSpaces, openNucleo, closeNucleo, openNucleoDraft, currency, setCurrency, settings, saveSettings, reloadSettings, theme, setTheme }), [nav, go, pulse, bump, spaces, reloadSpaces, openNucleo, closeNucleo, openNucleoDraft, currency, setCurrency, settings, saveSettings, reloadSettings, theme, setTheme]);
  const visible = MODULES.filter((m) => m.id === "central" || m.id === "nucleo" || m.id === "sistema" || !settings.hiddenModules.includes(m.id));

  if (!booted) return <Boot onReady={bootReady} />;

  const page = (() => {
    switch (nav.module) {
      case "nucleo": return null;
      case "mapas": return <Mapas />;
      case "captura": return isAndroid ? <AndroidCapture /> : isDesktop ? <QuickCapture /> : <Central />;
      case "autopilot": return isAndroid ? <><section className="panel" style={{padding:15}}><h2>Autopilot · revisão local</h2><p className="small muted">Pendências e registros do telefone. A execução automática e o agendamento em segundo plano ainda não foram migrados.</p></section><Central /></> : isDesktop ? <Autopilot /> : <Central />;
      case "mamon": return isDesktop ? <Mamon /> : <Central />;
      case "veiculos": return isDesktop ? <Veiculos /> : <Central />;
      case "geografia": return isDesktop ? <Geografia /> : <Central />;
      case "contatos": return <Contatos />;
      case "obrigacoes": return <Obrigacoes />;
      case "financas": return <Financas />;
      case "trabalho": return <Trabalho />;
      case "conversas": return <Conversas />;
      case "espiritualidade": return <Espiritualidade />;
      case "musica": return <Musica />;
      case "paineis": return <Paineis />;
      case "apps": return isAndroid ? <section className="panel"><h2>Apps</h2><p>Os registros de seus apps podem ser migrados; a execução de HTML de terceiros aguarda isolamento específico para Android.</p></section> : <Apps />;
      case "sistema": return isAndroid ? <section className="panel"><h2>Sistema Android</h2><p>Banco local do telefone. A barra superior disponibiliza importação e exportação de registros, captura e navegador interno. Motores do Windows, conectores e automações de navegador ainda não foram migrados.</p></section> : <Sistema />;
      default: return <Central />;
    }
  })();
  const centralVoice = isAndroid && nav.module==="central" && !drawer;
  const current = MODULES.find((m) => m.id === nav.module) ?? MODULES[0];

  return (
    <AppCtx.Provider value={ctx}>
      <div className={`shell mod-${nav.module}${isAndroid?" android-shell":""}`}>
        <aside className="rail">
          <button className="brand" onClick={() => go({ module: "central" })}>
            <div className="logo-mark">B</div>
            <div className="brand-text"><strong className="display">Plan-B</strong><span>sistema pessoal</span></div>
          </button>
          <button className="rail-search" onClick={() => setPalette(true)}><Search size={15} /> <span>Buscar ou comandar</span> <kbd>Ctrl K</kbd></button>
          <nav className="rail-nav">
            {visible.map((m) => (
              <div key={m.id}>
                <button className={`rail-item ${nav.module === m.id ? "on" : ""}`} onClick={() => go({ module: m.id })}>
                  {m.id === "nucleo" ? <span className="rail-orb"><Orb state="idle" size={16} offline={!net.online} /></span> : <m.icon size={17} strokeWidth={1.7} />}
                  <span>{m.id === "nucleo" ? settings.assistantName || m.label : m.label}</span>
                </button>
                {m.id === "paineis" && panels && panels.length > 0 && (
                  <div className="rail-sub">
                    {panels.map((p) => {
                      const I = PANEL_ICONS[p.icon] ?? LayoutGrid;
                      return <button key={p.id} className={`rail-subitem ${nav.module === "paineis" && nav.panelId === p.id ? "on" : ""}`} onClick={() => go({ module: "paineis", panelId: p.id })}><I size={13} /> {p.name}</button>;
                    })}
                  </div>
                )}
              </div>
            ))}
            {isAndroid ? <button className="rail-item" onClick={()=>androidBridge()?.openBrowser()}><AppWindow size={17}/><span>ChatGPT · navegador interno</span></button> : isDesktop && <a className="rail-item" href="/chatgpt-workspace.html"><AppWindow size={17} strokeWidth={1.7}/><span>ChatGPT · conversa vinculada</span></a>}
          </nav>
          <div className="rail-foot">{ownerButton}<NetBadge /><span className="muted xs mono">{net.online ? MODEL_LABEL[settings.model] : "local"}</span></div>
        </aside>

        <main className="main" ref={mainRef}>
          <div className="topbar-mobile">
            <button className="brand" onClick={() => go({ module: "central" })}><div className="logo-mark">B</div><strong className="display">{current.label}</strong></button>
            <div className="spacer" />
            {!isAndroid&&ownerButton}<NetBadge compact />
            <button className="icon-btn" onClick={() => setPalette(true)} aria-label="Buscar"><Search size={19} /></button>
          </div>
          <div key="persistent-nucleo" className={centralVoice?"central-voice-wrap":nav.module === "nucleo" ? "page" : "nucleo-drawer"} data-testid={centralVoice?"central-nucleo":undefined} style={nav.module !== "nucleo" && !drawer && !centralVoice ? {display:"none"} : undefined}>
            {nav.module !== "nucleo" && !centralVoice && <header>
              <Orb state="idle" size={20} offline={!net.online} />
              <strong>{settings.assistantName || "Núcleo"}</strong>
              <NetBadge compact />
              <div className="spacer" />
              <button className="icon-btn" onClick={() => { setDrawer(false); go({ module: "nucleo" }); }} title="Abrir em tela cheia"><ArrowRight size={16} /></button>
              <button className="icon-btn" onClick={() => setDrawer(false)} aria-label="Fechar"><X size={17} /></button>
            </header>}
            {centralVoice&&<button type="button" className="btn btn-ghost btn-sm central-voice-expand" onClick={()=>go({module:"nucleo"})}>Abrir conversa completa <ArrowRight size={14}/></button>}
            <Nucleo key="chat" central={centralVoice} compact={nav.module !== "nucleo"} draftPrefill={draftPrefill} onDraftUsed={() => setDraftPrefill(undefined)} prefill={prefill} onPrefillUsed={() => setPrefill(undefined)} />
          </div>
          {nav.module !== "nucleo" && <div className="page" key={nav.module}>{page}</div>}
        </main>

        {nav.module !== "nucleo" && !drawer && !centralVoice && (
          <button className="fab" onClick={() => setDrawer(true)} aria-label="Abrir o Núcleo (Ctrl+J)" title="Núcleo (Ctrl+J)">
            <Orb state="idle" size={30} offline={!net.online} />
            <span className={`fab-dot ${net.online ? "on" : "off"}`} />
          </button>
        )}

        <nav className="bottom-nav" style={isAndroid?{gridTemplateColumns:`repeat(${visible.filter(m=>m.mobile).length+1}, minmax(0, 1fr))`}:undefined}>
          {visible.filter((m) => m.mobile).map((m) => (
            <button key={m.id} className={nav.module === m.id ? "on" : ""} onClick={() => go({ module: m.id })}>
              {m.id === "nucleo" ? <Orb state="idle" size={20} offline={!net.online} /> : <m.icon size={20} strokeWidth={1.7} />}<span>{m.id === "nucleo" ? settings.assistantName || m.label : isAndroid&&m.id==="captura"?"Captura":m.label}</span>
            </button>
          ))}
          <button className={more ? "on" : ""} onClick={() => setMore((x) => !x)}><MoreHorizontal size={20} /><span>Mais</span></button>
        </nav>
        {more && (
          <div className="more-sheet" onClick={() => setMore(false)}>
            <div className="more-grid" onClick={(e) => e.stopPropagation()}>
              {visible.filter((m) => !m.mobile).map((m) => <button key={m.id} onClick={() => go({ module: m.id })}><m.icon size={20} /> {m.label}</button>)}
              {panels?.map((p) => { const I = PANEL_ICONS[p.icon] ?? LayoutGrid; return <button key={`p${p.id}`} onClick={() => go({ module: "paineis", panelId: p.id })}><I size={20} /> {p.name}</button>; })}
            </div>
          </div>
        )}
        {palette && <Palette onClose={() => setPalette(false)} spaces={spaces} panels={panels ?? []} />}
      </div>
    </AppCtx.Provider>
  );
}

type OwnerStatus={enabled:boolean;unlocked:boolean};
function DesktopOwnerGate(){
 const [status,setStatus]=useState<OwnerStatus|null>(null),[manage,setManage]=useState(false),[username,setUsername]=useState(""),[password,setPassword]=useState(""),[repeat,setRepeat]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const actionRef=useRef(false),generation=useRef(0);
 useEffect(()=>{
  let live=true;const ctl=new AbortController();
  async function poll(){if(actionRef.current)return;const g=generation.current;try{const r=await fetch("/api/owner-access/status",{cache:"no-store",credentials:"same-origin",signal:ctl.signal});if(!r.ok)throw Error("Acesso indisponível");const v:OwnerStatus=await r.json();if(live&&!actionRef.current&&g===generation.current)setStatus(v);}
   catch{if(live&&!actionRef.current&&g===generation.current)setStatus(null);}}
  void poll();const timer=window.setInterval(poll,2000);return()=>{live=false;ctl.abort();window.clearInterval(timer);};
 },[]);
 async function act(action:"setup"|"unlock"|"lock"|"disable"){
  if(actionRef.current)return;
  if(action==="setup"&&password!==repeat){setError("As senhas não coincidem.");return;}
  if((action==="setup"||action==="disable"||action==="lock")&&!window.confirm(action==="setup"?"Ativar senha local? Sem a senha você não conseguirá abrir a interface. Faça backup antes.":action==="disable"?"Desativar proteção de acesso local?":"Bloquear a interface e desligar a ponte e conectores online?"))return;
  actionRef.current=true;generation.current++;setBusy(true);setError("");
  try{const body=action==="lock"?{confirmed:true}:action==="unlock"?{username,password}:{username,password,confirmed:true};const r=await fetch("/api/owner-access/"+action,{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const v=await r.json();if(!r.ok)throw Error(v.error||"Operação recusada");setStatus(v);setManage(false);}
  catch(e){setError(e instanceof Error?e.message:"Operação indisponível");}
  finally{setPassword("");setRepeat("");actionRef.current=false;setBusy(false);}
 }
 const panel=(locked:boolean)=><section className="panel" style={{width:"min(440px, 95vw)",padding:24,display:"grid",gap:12}}><div className="logo-mark">B</div><h2>{locked?"Desbloquear Plan-B":"Acesso local do proprietário"}</h2><p className="small muted">Proteção opcional da interface e API local. Não criptografa arquivos SQLite, backups ou o Windows. Sessão termina ao reiniciar o servidor; não há recuperação automática de senha. Mantenha sua senha em local seguro.</p>
  {!locked&&status?.enabled&&<button className="btn" disabled={busy} onClick={()=>void act("lock")}>Bloquear agora</button>}
  <form style={{display:"grid",gap:8}} onSubmit={e=>{e.preventDefault();void act(locked?"unlock":status?.enabled?"disable":"setup");}}>
   <label>Usuário<input className="input" autoComplete="username" value={username} required maxLength={64} disabled={busy} onChange={e=>setUsername(e.target.value)}/></label>
   <label>Senha<input className="input" type="password" autoComplete={locked||status?.enabled?"current-password":"new-password"} value={password} required minLength={12} maxLength={128} disabled={busy} onChange={e=>setPassword(e.target.value)}/></label>
   {!locked&&!status?.enabled&&<label>Confirmar senha<input className="input" type="password" autoComplete="new-password" value={repeat} required disabled={busy} onChange={e=>setRepeat(e.target.value)}/></label>}
   <button className="btn btn-accent" disabled={busy} type="submit">{locked?"Entrar":status?.enabled?"Desativar proteção":"Ativar proteção"}</button>
  </form>{error&&<p role="alert">{error}</p>}{!locked&&<button className="btn" disabled={busy} onClick={()=>{setManage(false);setPassword("");setRepeat("");setError("");}}>Fechar</button>}</section>;
 if(!status)return <main style={{minHeight:"100vh",display:"grid",placeItems:"center"}}><p role="status">Verificando o acesso local…</p></main>;
 if(status.enabled&&!status.unlocked)return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:12}}>{panel(true)}</main>;
 return <><App ownerButton={<button className="chip" onClick={()=>{setManage(true);setError("");}}>{status.enabled?"Acesso protegido":"Acesso local"}</button>}/>{manage&&<div role="dialog" aria-modal="true" aria-label="Acesso local" style={{position:"fixed",inset:0,zIndex:9999,display:"grid",placeItems:"center",background:"rgba(0,0,0,.65)",padding:12}}>{panel(false)}</div>}</>;
}
export function Root() {
  return <ToastProvider>{isDesktop&&!remoteWorkspace&&!isAndroid?<DesktopOwnerGate/>:<App ownerButton={isAndroid?<span className="chip">Telefone · banco central</span>:remoteWorkspace?<span className="chip">Android · banco do PC</span>:undefined}/>}</ToastProvider>;
}
