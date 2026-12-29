import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Download, Upload, MonitorDown, Smartphone, Trash2, Brain, Activity, History, Settings2, Plus, AlertCircle, Info, Volume2, CheckCircle2, FolderDown, Sparkles, Lightbulb, GraduationCap, WifiOff, RefreshCw, BarChart3, Palette } from "lucide-react";
import { api, type Improvement, type JobView, type Lesson, type LogEntry, type Memory, type Settings, type Status } from "../api";
import { MODEL_LABEL, useApp } from "../store";
import { Field, PageHead, fmtDate, useData, useToast } from "../ui";
import { speak } from "../voice";
import { deviceInstall, registerSW } from "../pwa";
import { installMessages, installResults } from "../device-install.mjs";
import { prepareOfflineData } from "../prepareOffline";
import { downloadDesktop, productionUrl } from "../desktop";
import { isDesktop, useNet } from "../net";
import { onOutbox, syncOutbox } from "../offline";
import { followJob } from "./Nucleo";

const MODULE_NAMES: Array<[string, string]> = [["mapas", "Mapas"], ["contatos", "Contatos"], ["obrigacoes", "Obrigações"], ["financas", "Finanças"], ["trabalho", "Trabalho"], ["conversas", "Conversas"], ["espiritualidade", "Espiritualidade"], ["musica", "Música"], ["paineis", "Studio"], ["apps", "Apps"]];
const ACCENTS = ["#e0a458", "#6fb3a8", "#8fa8d6", "#c98bb9", "#d9826b", "#a3b86c", "#5fb4d9", "#e6c35c"];
const USAGE_NAMES: Record<string, string> = { "nucleo:mensagem": "Mensagens ao Núcleo", "nucleo:resposta": "Respostas do Núcleo", "avaliacao:boa": "Respostas aprovadas", "avaliacao:ruim": "Respostas corrigidas" };

function Personalizar() {
  const { settings, saveSettings } = useApp();
  const toast = useToast();
  const [f, setF] = useState<Settings>(settings);
  useEffect(() => setF(settings), [settings]);
  const save = async (patch: Partial<Settings>) => {
    setF((x) => ({ ...x, ...patch }));
    try { await saveSettings(patch); } catch (e) { toast((e as Error).message, "erro"); setF(settings); }
  };
  return (
    <section className="panel">
      <header className="panel-head"><h3><Palette size={16} /> Personalizar</h3></header>
      <div className="pad">
        <p className="muted small" style={{ marginTop: 0 }}>Tudo aqui também pode ser mudado falando com o Núcleo, ex.: “mude a cor para azul” ou “esconda o módulo Música”.</p>
        <div className="row-2">
          <Field label="Seu nome"><input className="input" value={f.userName} onChange={(e) => setF({ ...f, userName: e.target.value })} onBlur={() => f.userName.trim() && f.userName !== settings.userName && save({ userName: f.userName.trim() })} /></Field>
          <Field label="Nome da assistente"><input className="input" value={f.assistantName} onChange={(e) => setF({ ...f, assistantName: e.target.value })} onBlur={() => f.assistantName.trim() && f.assistantName !== settings.assistantName && save({ assistantName: f.assistantName.trim() })} /></Field>
        </div>
        <Field label="Cor do sistema">
          <div className="swatches">
            {ACCENTS.map((c) => <button key={c} className={`swatch ${f.accent === c ? "on" : ""}`} style={{ background: c }} onClick={() => save({ accent: c })} aria-label={c} />)}
            <input type="color" value={f.accent} onChange={(e) => save({ accent: e.target.value })} aria-label="Outra cor" />
          </div>
        </Field>
        <Field label="Inteligência padrão do Núcleo" hint="Máximo pensa mais fundo; Rápido responde em segundos. Você também escolhe por mensagem, no chat.">
          <div className="seg">{(["maximo", "equilibrado", "rapido"] as const).map((k) => <button key={k} className={f.model === k ? "on" : ""} onClick={() => save({ model: k })}>{{ maximo: "Máximo", equilibrado: "Equilibrado", rapido: "Rápido" }[k]} <span className="muted xs">{MODEL_LABEL[k]}</span></button>)}</div>
        </Field>
        <Field label="Estilo das respostas">
          <div className="seg">{(["curto", "equilibrado", "detalhado"] as const).map((k) => <button key={k} className={f.style === k ? "on" : ""} onClick={() => save({ style: k })}>{k}</button>)}</div>
        </Field>
        <Field label={`Velocidade da voz · ${f.voiceRate.toFixed(2)}×`}>
          <div className="row-2">
            <input type="range" min={0.7} max={1.5} step={0.02} value={f.voiceRate} onChange={(e) => setF({ ...f, voiceRate: Number(e.target.value) })} onMouseUp={() => save({ voiceRate: f.voiceRate })} onTouchEnd={() => save({ voiceRate: f.voiceRate })} className="grow" />
            <button className="btn btn-ghost btn-sm" onClick={() => speak(`Olá, ${f.userName}. O Plan-B está pronto.`)}><Volume2 size={14} /> Testar</button>
          </div>
        </Field>
        <Field label="Recursos do Núcleo">
          <div className="toggles">
            <label><input type="checkbox" checked={f.webSearch} onChange={(e) => save({ webSearch: e.target.checked })} /> Pesquisar na internet quando precisar</label>
            <label><input type="checkbox" checked={f.autoEvolve} onChange={(e) => save({ autoEvolve: e.target.checked })} /> Evolução automática toda madrugada</label>
          </div>
        </Field>
        <Field label="Módulos no menu">
          <div className="toggles toggles-grid">
            {MODULE_NAMES.map(([id, label]) => (
              <label key={id}><input type="checkbox" checked={!f.hiddenModules.includes(id)} onChange={(e) => save({ hiddenModules: e.target.checked ? f.hiddenModules.filter((x) => x !== id) : [...f.hiddenModules, id] })} /> {label}</label>
            ))}
          </div>
        </Field>
      </div>
    </section>
  );
}

function Evolucao() {
  const { pulse, settings, reloadSettings, bump, openNucleo } = useApp();
  const toast = useToast();
  const net = useNet();
  const { data: lessons, setData: setLessons } = useData<Lesson[]>("/api/lessons", pulse);
  const { data: imps, setData: setImps } = useData<Improvement[]>("/api/improvements", pulse);
  const { data: use } = useData<Array<{ key: string; total: number }>>("/api/usage", pulse);
  const [job, setJob] = useState<JobView | null>(null);
  const [lesson, setLesson] = useState("");
  const [idea, setIdea] = useState("");
  async function run() {
    try {
      const { id } = await api.post<{ id: string }>("/api/chat/evolve");
      setJob({ id, kind: "evolve", status: "queued", steps: [], partial: "", thinking: "", updatedAt: Date.now() });
      const j = await followJob(id, setJob);
      if (j.status === "error") throw new Error(j.error);
      const r = j.result as { memorias: number; licoes: number; melhorias: number };
      toast(`Evolução concluída: ${r.memorias} memórias, ${r.licoes} lições, ${r.melhorias} melhorias`);
      reloadSettings(); bump();
    } catch (e) { toast((e as Error).message, "erro"); }
    setJob(null);
  }
  async function addLesson(e: React.FormEvent) {
    e.preventDefault();
    if (!lesson.trim()) return;
    const l = await api.post<Lesson>("/api/lessons", { text: lesson.trim() });
    setLessons((x) => [l, ...(x ?? [])]); setLesson("");
  }
  async function addIdea(e: React.FormEvent) {
    e.preventDefault();
    if (!idea.trim()) return;
    const i = await api.post<Improvement>("/api/improvements", { title: idea.trim() });
    setImps((x) => [i, ...(x ?? [])]); setIdea("");
  }
  const setStatus = async (i: Improvement, status: string) => {
    setImps((x) => x?.map((y) => (y.id === i.id ? { ...y, status } : y)) ?? x);
    await api.patch(`/api/improvements/${i.id}`, { status });
  };
  const max = Math.max(1, ...(use ?? []).map((u) => u.total));
  const usageRows = (use ?? []).filter((u) => u.key.startsWith("modulo:") || USAGE_NAMES[u.key]).slice(0, 10);
  const last = settings.lastEvolution;
  return (
    <section className="panel span-2 evolution">
      <header className="panel-head">
        <h3><Sparkles size={16} /> Evolução do Núcleo</h3>
        <div className="spacer" />
        <button className="btn btn-accent btn-sm" onClick={run} disabled={!!job || !net.online}>{job ? (job.steps.at(-1)?.label ?? "Analisando…") : <><Sparkles size={14} /> Evoluir agora</>}</button>
      </header>
      <div className="evo-grid">
        <div className="pad">
          <div className="kicker">Como o Núcleo aprende</div>
          <p className="small muted">Ele colhe dados de cada conversa, das suas avaliações (de gostei e não gostei), dos erros do sistema e de quais módulos você mais usa. Com isso cria memórias sobre você, lições de comportamento e propostas de melhoria para o próprio Plan-B.{settings.autoEvolve ? " A evolução roda sozinha toda madrugada." : ""}</p>
          {last ? (
            <div className="evo-last">
              <div className="muted xs">Última evolução · {fmtDate(last.at, true)}</div>
              <p>{last.summary}</p>
            </div>
          ) : <p className="small muted">Ainda não houve evolução. Converse com o Núcleo e clique em “Evoluir agora”.</p>}
          <div className="kicker" style={{ marginTop: 14 }}><BarChart3 size={12} /> Uso nos últimos 30 dias</div>
          <ul className="usage-bars">
            {usageRows.length === 0 && <li className="muted small">Sem dados ainda.</li>}
            {usageRows.map((u) => (
              <li key={u.key}><span>{USAGE_NAMES[u.key] ?? u.key.replace("modulo:", "")}</span><span className="bar"><span style={{ width: `${(u.total / max) * 100}%` }} /></span><span className="mono xs">{u.total}</span></li>
            ))}
          </ul>
        </div>
        <div className="pad">
          <div className="kicker"><GraduationCap size={12} /> Lições aprendidas ({lessons?.filter((l) => l.active).length ?? 0})</div>
          <form className="row-2" onSubmit={addLesson}>
            <input className="input grow" value={lesson} onChange={(e) => setLesson(e.target.value)} placeholder="Ensine uma regra: ex. 'gasolina é categoria Transporte'" />
            <button className="btn btn-ghost btn-sm"><Plus size={14} /></button>
          </form>
          <ul className="memory-list">
            {lessons?.length === 0 && <li className="muted small">Quando você corrigir o Núcleo, a correção vira lição aqui.</li>}
            {lessons?.map((l) => (
              <li key={l.id} className={l.active ? "" : "off"}>
                <input type="checkbox" checked={l.active} title="Ativa" onChange={async (e) => { setLessons((x) => x?.map((y) => (y.id === l.id ? { ...y, active: e.target.checked } : y)) ?? x); await api.patch(`/api/lessons/${l.id}`, { active: e.target.checked }); }} />
                <span className="grow">{l.text}</span><span className="tag">{l.source}</span>
                <button className="icon-btn" onClick={async () => { setLessons((x) => x?.filter((y) => y.id !== l.id) ?? x); await api.del(`/api/lessons/${l.id}`); }} aria-label="Apagar"><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
        <div className="pad">
          <div className="kicker"><Lightbulb size={12} /> Melhorias do sistema</div>
          <form className="row-2" onSubmit={addIdea}>
            <input className="input grow" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Ideia do caderno para o Plan-B…" />
            <button className="btn btn-ghost btn-sm"><Plus size={14} /></button>
          </form>
          <ul className="memory-list">
            {imps?.length === 0 && <li className="muted small">Ideias suas e sugestões do Núcleo aparecem aqui.</li>}
            {imps?.map((i) => (
              <li key={i.id} className={i.status === "feita" || i.status === "descartada" ? "off" : ""}>
                <span className={`prio prio-${i.priority}`} title={`prioridade ${i.priority}`} />
                <span className="grow"><strong>{i.title}</strong>{i.description && <span className="muted small"> — {i.description}</span>}</span>
                <select className="input input-xs" value={i.status} onChange={(e) => setStatus(i, e.target.value)}>
                  {["proposta", "fazendo", "feita", "descartada"].map((s) => <option key={s}>{s}</option>)}
                </select>
                {i.status === "proposta" && <button className="icon-btn" title="Pedir ao Núcleo para fazer" onClick={() => openNucleo(`Implemente a melhoria #${i.id}: ${i.title}. ${i.description}. Use painéis, apps ou configurações; quando terminar, marque como feita.`)}><Sparkles size={13} /></button>}
                <button className="icon-btn" onClick={async () => { setImps((x) => x?.filter((y) => y.id !== i.id) ?? x); await api.del(`/api/improvements/${i.id}`); }} aria-label="Apagar"><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Conexao() {
  const net = useNet();
  const toast = useToast();
  const { bump } = useApp();
  const [pending, setPending] = useState(0);
  useEffect(() => onOutbox(setPending), []);
  return (
    <div className={`check-row ${net.online ? "ok" : "warn"}`}>
      {net.online ? <CheckCircle2 size={15} /> : <WifiOff size={15} />} {isDesktop ? "Desktop · SQLite local" : net.online ? "Online · IA completa" : "Offline · modo local"}
      <span className="mono">{isDesktop ? "dados neste PC" : pending ? `${pending} na fila` : "sincronizado"}</span>
      {pending > 0 && net.online && <button className="icon-btn xs" title="Sincronizar agora" onClick={async () => { const n = await syncOutbox(); toast(`${n} alteração(ões) sincronizada(s)`); bump(); }}><RefreshCw size={12} /></button>}
    </div>
  );
}

export const VERSIONS = [
  {
    v: "2.1", name: "Núcleo IA · online e offline", date: "18 dez 2026", current: true,
    items: [
      "Pasta “Plan-B” para Windows: abre em janela própria com ícone, como programa, e cria atalhos na Área de Trabalho e no Menu Iniciar.",
      "Online e offline: a tela sempre mostra o estado; sem internet os dados vêm da cópia local, as alterações entram na fila e sobem sozinhas depois.",
      "Núcleo local: sem internet entende gastos, lembretes, notas, horas, contatos e navegação.",
      "Núcleo mais forte: escolha entre Opus 5.5, Sonnet 5.5 e Haiku 5.5, raciocínio visível ao vivo, pesquisa na internet, leitura de fotos e PDFs e pedidos longos de até ~14 minutos.",
      "Apps: o Núcleo programa mini-programas (calculadoras, rastreadores, jogos) que rodam dentro do Plan-B, com desfazer e edição por conversa.",
      "O Núcleo altera o próprio sistema: cor, nomes, estilo das respostas, voz, módulos visíveis e modelo de IA.",
      "Aprendizado: avaliações de gostei e não gostei viram lições; a Evolução analisa conversas, erros e uso e cria memórias, lições e melhorias (automática toda madrugada).",
      "Correções: valores como 112.90 eram lidos errado em Finanças; botões de novo cartão não funcionavam na lista do mapa (celular); apagar cartão pelo Núcleo agora apaga também os anexos.",
    ],
  },
  {
    v: "2.0", name: "Plan-B 2 · Netlify", date: "dez 2026",
    items: [
      "Reconstruído do zero, com banco de dados Postgres permanente na nuvem e o mesmo endereço no PC e no celular.",
      "Núcleo: IA que executa de verdade (cria mapas, cartões, contatos, tarefas, finanças, horas, cifras e painéis), com voz em português e conversa contínua.",
      "Memória permanente: o Núcleo guarda seus objetivos e preferências entre conversas.",
      "Mapas com cartões conectados, arrastáveis, e anexos de PDF, Word, imagem, vídeo e áudio.",
      "Discador com histórico, anotações por ligação e gravação de áudio anexada ao contato.",
      "Música: acordes mais bonitos com som real, criador de acordes, cifras com transposição e rolagem.",
      "Studio: painéis personalizados (Espiritualidade, Veículos e RMV e quantos mais quiser).",
      "Instala como programa no Windows e no celular, e atualiza sozinho a cada nova versão.",
      "Diagnósticos automáticos de erros e backup completo para baixar e restaurar.",
    ],
  },
  { v: "OS Protótipo", name: "Plan-B_OS_Prototipo_amd64.iso", date: "12 dez 2026", items: ["Sistema Linux “live” (PLANB_LIVE) que inicializa por GRUB, com usuário planb e uma camada de sessão própria do Plan-B.", "Ideia aproveitada na 2.1: o Plan-B abrindo como programa dedicado, agora sem precisar reiniciar o computador."] },
  { v: "Launcher Java", name: "PlanBLauncher-Java.jar + Diagnósticos", date: "13 dez 2026", items: ["Primeira versão do launcher que abriu no Windows.", "Histórico de diagnósticos por tentativa de abertura."] },
  { v: "102 / 103", name: "ChatGPT Sites", date: "dez 2026", items: ["Painel para receber alterações de outras ferramentas.", "Busca de contatos, cartões e anexos por comando (versão não publicada)."] },
  { v: "100", name: "ChatGPT Sites", date: "dez 2026", items: ["Botão para baixar o código-fonte.", "Navegação entre mapas pelo Chat Central."] },
];

export default function Sistema() {
  const { pulse, currency, setCurrency, bump, reloadSpaces, settings, go } = useApp();
  const toast = useToast();
  const { data: status, reload: reloadStatus } = useData<Status>("/api/status", pulse);
  const [level, setLevel] = useState<"" | "erro" | "info">("");
  const { data: logs, reload: reloadLogs } = useData<LogEntry[]>(`/api/logs${level ? `?level=${level}` : ""}`, pulse);
  const { data: memories, setData: setMemories } = useData<Memory[]>("/api/memories", pulse);
  const [mem, setMem] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [includeProfile, setIncludeProfile] = useState(false);
  const [importing, setImporting] = useState(false);
  const [backupReceipt, setBackupReceipt] = useState("");
  const installState = useSyncExternalStore(deviceInstall.subscribe, deviceInstall.state);
  const [installStatus, setInstallStatus] = useState("");
  const net = useNet();
  const [preparing, setPreparing] = useState(false);
  const [offlineStatus, setOfflineStatus] = useState("");
  async function prepareOffline() {
    setPreparing(true);
    setOfflineStatus("Verificando arquivos do programa…");
    try {
      if (!await registerSW()) throw new Error("Cache do programa ainda não ativo. Abra novamente com internet.");
      const r = await prepareOfflineData((n, total) => setOfflineStatus(`Guardando dados: ${n}/${total}`));
      setOfflineStatus(r.done === r.total ? `Cópia de leituras preparada (${r.done}). Desconecte a internet e teste reabrir o programa. Anexos continuam na nuvem.` : `Cópia parcial: ${r.done}/${r.total}. Mantenha a internet e tente novamente.`);
    } catch (e) { setOfflineStatus((e as Error).message); }
    finally { setPreparing(false); }
  }

  async function addMemory(e: React.FormEvent) {
    e.preventDefault();
    if (!mem.trim()) return;
    const m = await api.post<Memory>("/api/memories", { text: mem.trim(), category: "Geral" });
    setMemories((x) => [m, ...(x ?? [])]);
    setMem("");
  }
  async function delMemory(m: Memory) {
    setMemories((x) => x?.filter((y) => y.id !== m.id) ?? x);
    await api.del(`/api/memories/${m.id}`);
  }
  async function importBackup(file: File) {
    if (importing || !confirm("Importar este backup? Os registros serão ADICIONADOS aos atuais (nada é apagado).")) return;
    setImporting(true); setBackupReceipt("");
    try {
      if (isDesktop && file.size > 12 * 1024 * 1024) throw Error("Backup JSON acima de 12 MiB. Use o backup físico local.");
      const json = JSON.parse(await file.text());
      const hasProfile = json && Object.prototype.hasOwnProperty.call(json, "personalProfile");
      if (hasProfile && !isDesktop) throw Error("Backup com perfil pessoal: restaure somente no Plan-B Desktop local.");
      const restoreProfile = hasProfile && confirm("Este backup contém preferências pessoais. Restaurar o perfil apenas se ainda não houver um perfil salvo neste computador? Cancelar importa somente os registros.");
      const r = await api.post<{ spaces: number; cards: number; personalProfile?: "restored"|"unchanged"|"conflict"|"skipped" }>(restoreProfile ? "/api/import?restoreProfile=1" : "/api/import", json);
      const profileNotes = {restored:"Perfil restaurado no computador.",unchanged:"Perfil idêntico já existente.",conflict:"Perfil atual preservado; revise o perfil do backup separadamente em Memória pessoal.",skipped:"Perfil não importado."};
      const receipt = `Backup importado: ${r.spaces} mapas e ${r.cards} cartões${r.personalProfile ? ". "+profileNotes[r.personalProfile] : ""}`;
      setBackupReceipt(receipt); toast(receipt);
      bump(); reloadSpaces();
    } catch (e) { toast((e as Error).message, "erro"); }
    finally { setImporting(false); }
  }

  async function clearLogs() {
    if (!confirm("Limpar todo o diário de diagnósticos?")) return;
    await api.del("/api/logs");
    reloadLogs(); reloadStatus();
  }
  function exportReport() {
    const text = [`Plan-B ${status?.version} · relatório de diagnóstico · ${new Date().toLocaleString("pt-BR")}`, navigator.userAgent, "",
      ...(logs ?? []).map((l) => `[${new Date(l.createdAt).toLocaleString("pt-BR")}] ${l.level.toUpperCase()} ${l.source}: ${l.message}${l.detail ? "\n" + l.detail : ""}`)].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = `plan-b-diagnostico-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
  }

  return (
    <div className="sistema">
      <PageHead kicker="Sistema" title="Launcher do Plan-B" />
      <section className="launcher-hero panel">
        <div className="launcher-brand">
          <div className="logo-mark big">B</div>
          <div>
            <div className="kicker">Versão instalada</div>
            <h2 className="display">Plan-B {status?.version ?? "2.1"}</h2>
            <p className="muted small">{isDesktop ? "Versão local: os dados ficam nesta pasta; atualizações e sincronização com a nuvem ainda são manuais." : "Usa a mesma interface no computador e no celular. Atualizações do navegador são aplicadas quando a nova versão estiver disponível e as janelas antigas forem fechadas."}</p>
          </div>
        </div>
        <div className="checks">
          <Conexao />
          <div className={`check-row ${status?.ok ? "ok" : ""}`}><CheckCircle2 size={15} /> Banco de dados <span className="mono">{status ? `${status.dbMs} ms` : "…"}</span></div>
          <div className="check-row ok"><CheckCircle2 size={15} /> Cartões <span className="mono">{status?.cards ?? "…"}</span></div>
          <div className="check-row ok"><CheckCircle2 size={15} /> Memórias do {settings.assistantName} <span className="mono">{status?.memories ?? "…"}</span></div>
          <div className={`check-row ${status && status.errors > 0 ? "warn" : "ok"}`}>{status && status.errors > 0 ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />} Erros registrados <span className="mono">{status?.errors ?? "…"}</span></div>
        </div>
      </section>

      <div className="sys-grid">
        <section className="panel">
          <header className="panel-head"><h3><MonitorDown size={16} /> Plan-B neste dispositivo</h3></header>
          <div className="pad universal-install">
            <div className="desk-box">
              <Smartphone size={24} className="accent" />
              <div className="grow">
                <strong>{isDesktop ? "Núcleo central neste computador" : "Plan-B pelo navegador"}</strong>
                <p className="muted small" role="status" data-testid="device-install-status">{installMessages[installState]}</p>
              </div>
            </div>
            {isDesktop ? <>
              <p className="muted small">Os dados e a IA local pertencem a esta instalação. O telefone pode acessar as funções autorizadas do PC pela ponte privada, sem instalar outra versão executável. A interface da ponte ainda oferece apenas parte dos módulos.</p>
              <button className="btn btn-accent" onClick={() => go({module:"captura"})}><Smartphone size={15} /> Abrir Captura rápida e ponte celular</button>
              <p className="muted small">O PC deve estar ligado e a conexão privada configurada. A fila do telefone não é a mesma base de dados da versão web.</p>
            </> : <>
              <p className="muted small">Abra o mesmo endereço da versão web nos seus dispositivos e use o acesso autorizado. O modo web e o servidor local do PC ainda são separados; instalar o atalho não sincroniza os dois bancos.</p>
              {(installState==="prompt"||installState==="busy") && <button className="btn btn-accent" disabled={installState==="busy"} onClick={async()=>setInstallStatus(installResults[await deviceInstall.install()])}><MonitorDown size={15} /> Instalar o Plan-B neste dispositivo</button>}
              {installStatus && <p className="muted small" role="status">{installStatus}</p>}
              {["manual","prompt","busy"].includes(installState)&&<details className="install-help"><summary>Instalar pelo menu do navegador</summary>
                <ol className="steps">
                  <li><strong>Windows, Mac ou Linux:</strong> procure Instalar app no menu do navegador compatível.</li>
                  <li><strong>Android:</strong> menu do Chrome → Adicionar à tela inicial / Instalar app.</li>
                  <li><strong>iPhone/iPad:</strong> Safari → Compartilhar → Adicionar à Tela de Início.</li>
                </ol>
              </details>}
              <div className="kicker" style={{ marginTop: 14 }}>Preparar para uso offline</div>
              <p className="muted small">Guarde os dados dos módulos neste aparelho antes de desconectar. O Núcleo offline usa comandos locais; os modelos online precisam de internet.</p>
              <button className="btn btn-ghost" disabled={preparing || !net.online} onClick={prepareOffline}><Download size={15} /> {preparing ? "Preparando…" : "Preparar cópia offline"}</button>
              {offlineStatus && <p role="status" className="muted small">{offlineStatus}</p>}
              <details className="install-help">
                <summary>Alternativa antiga para Windows (atalho web)</summary>
                <p className="muted small">Este ZIP antigo abre a versão web em uma janela. Não instala a IA local, nem o servidor Desktop. O navegador é a opção principal para todos os dispositivos.</p>
                <button className="btn btn-ghost" onClick={() => downloadDesktop().catch((e) => toast((e as Error).message, "erro"))}><FolderDown size={15} /> Baixar atalho web (.zip)</button>
                <p className="muted xs">Abre: <span className="mono">{productionUrl()}</span></p>
              </details>
            </>}
          </div>
        </section>

        <section className="panel">
          <header className="panel-head"><h3><History size={16} /> Versões</h3></header>
          <ul className="versions">
            {VERSIONS.map((v, i) => (
              <li key={v.v} className={v.current ? "current" : ""}>
                <button className="version-head" onClick={() => setOpen(open === i ? null : i)}>
                  <span className="mono v">{v.v}</span><span>{v.name}</span><span className="muted small">{v.date}</span>{v.current && <span className="badge">em uso</span>}
                </button>
                {(open === i || (open === null && v.current)) && <ul className="version-items">{v.items.map((t) => <li key={t}>{t}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <header className="panel-head"><h3><Brain size={16} /> Memória do Núcleo</h3></header>
          <form className="row-2 pad" onSubmit={addMemory}>
            <input className="input grow" value={mem} onChange={(e) => setMem(e.target.value)} placeholder="Algo que o Núcleo deve sempre lembrar sobre você" />
            <button className="btn btn-accent btn-sm"><Plus size={14} /></button>
          </form>
          <ul className="memory-list">
            {memories?.length === 0 && <li className="muted small">Vazia. O Núcleo guarda aqui o que aprender sobre você.</li>}
            {memories?.map((m) => <li key={m.id}><span className="tag">{m.category}</span><span className="grow">{m.text}</span><button className="icon-btn" onClick={() => delMemory(m)} aria-label="Esquecer"><Trash2 size={13} /></button></li>)}
          </ul>
        </section>

        <section className="panel">
          <header className="panel-head"><h3><Settings2 size={16} /> Preferências e backup</h3></header>
          <div className="pad">
            <Field label="Moeda">
              <div className="seg">{[["BRL", "Real (R$)"], ["USD", "Dólar (US$)"]].map(([k, l]) => <button key={k} className={currency === k ? "on" : ""} onClick={() => setCurrency(k)}>{l}</button>)}</div>
            </Field>
            {isDesktop && <label><input type="checkbox" checked={includeProfile} onChange={e=>setIncludeProfile(e.target.checked)} /> Incluir perfil pessoal no backup privado (não criptografado)</label>}
            <Field label={isDesktop ? "Backup de registros" : "Backup completo"} hint={isDesktop ? "Exporta os registros. Anexos ficam no arquivo SQLite local; para backup integral, encerre o servidor e copie a pasta Dados." : "Inclui mapas, cartões, conexões, finanças, horas, cifras, acordes, painéis, apps, memórias, lições, melhorias e configurações. Os arquivos anexados continuam guardados na nuvem."}>
              <div className="row-2">
                <a className="btn btn-ghost btn-sm" href={isDesktop && includeProfile ? "/api/export?includeProfile=1" : "/api/export"}><Download size={14} /> Baixar backup</a>
                <button className="btn btn-ghost btn-sm" disabled={importing} onClick={() => fileRef.current?.click()}><Upload size={14} /> Restaurar backup</button>
                <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => {const f=e.target.files?.[0];e.target.value="";if(f)void importBackup(f);}} />
              </div>
              {backupReceipt && <p className="small muted" role="status">{backupReceipt}</p>}
            </Field>
          </div>
        </section>

        <Personalizar />
        <Evolucao />

        <section className="panel span-2">
          <header className="panel-head">
            <h3><Activity size={16} /> Diagnósticos e atividade</h3>
            <div className="spacer" />
            <div className="seg seg-sm">{([["", "tudo"], ["erro", "erros"], ["info", "atividade"]] as const).map(([k, l]) => <button key={k} className={level === k ? "on" : ""} onClick={() => setLevel(k)}>{l}</button>)}</div>
            <button className="btn btn-ghost btn-sm" onClick={exportReport}><Download size={13} /> Relatório</button>
            <button className="icon-btn" onClick={clearLogs} aria-label="Limpar"><Trash2 size={14} /></button>
          </header>
          <ul className="log-list">
            {logs?.length === 0 && <li className="muted small">Nenhum registro.</li>}
            {logs?.map((l) => (
              <li key={l.id} className={`log-${l.level}`}>
                {l.level === "erro" ? <AlertCircle size={13} /> : <Info size={13} />}
                <span className="mono small muted">{new Date(l.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                <span className="log-src">{l.source}</span>
                <span className="grow">{l.message}</span>
                {l.detail && <details><summary>detalhes</summary><pre>{l.detail}</pre></details>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
