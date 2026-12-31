import {ProfileConsent} from "./PersonalProfile";
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, VolumeX, Trash2, Repeat, Wand2, Paperclip, X, ThumbsUp, ThumbsDown, Copy, FileText, Globe, WifiOff, Cpu, Check, Settings2, ArrowLeft } from "lucide-react";
import "./NucleoDesktop.css";
import AISetupPanel from "./AISetupPanel";
import {DesktopModeBadge} from "./Autopilot";
import PersonalRecall from "./PersonalRecall";
import { api, OfflineError, type JobView, type Message, type Card } from "../api";
import { MODEL_LABEL, useApp, type Nav } from "../store";
import { listen, speak, stopSpeaking, voiceSupported } from "../voice";
import { useToast } from "../ui";
import { useNet, ping, isDesktop, isAndroid } from "../net";
import { Markdown } from "../md";
import { localNucleo,type LocalReply } from "../localNucleo";
import { parsePermission, type PermissionMode } from "../nucleoPermissions";
import { consumeToolEvents, validatedNav, type ToolEvent } from "../nucleoEvents";
import {validMemorySources,memoryQueryPath,formatAndroidMemory,type MemorySource} from "../androidMemory";
import {isModelCommand,parseModelCommand,modelPrompt,askAndroidModel} from "../androidModel";
import { offlineChat } from "../offline";
const desktopHost=isDesktop&&!isAndroid;

type AutoSummary = { history: string; windowsInventory: boolean; recent: {completed: number; blockedOrFailed: number; cancelled: number} };
type AutoCount = { kind: "processes" | "windows"; count: number; limit: number; limitReached: boolean; at: string };

type ScreenCapture = {width:number;height:number;screenWidth:number;screenHeight:number;x:number;y:number;png:string;at:string};
type LocalModel = {name:string;size:number};
type LocalEngineStatus={installed:boolean;managed:boolean;starting:boolean;result:string;autoStart:boolean;recovery?:{enabled:boolean;state:string;attempts:number;limit:number;nextAt:string|null};onDemand?:{state:string;attempts:number;limit:number;nextAt:string|null}};
type EngineResources={at:string;cpuPercent:number|null;memoryFreeMiB:number;memoryTotalMiB:number;memoryUsedPercent:number|null;serverRssMiB:number;diskFreeMiB:number|null;pressure:string[]};
const RECOVERY_LABELS:Record<string,string>={waiting:"Nova tentativa programada",busy:"Aguardando fim da operação local",recovering:"Recuperando motor local",recovered:"Motor recuperado",blocked:"Recuperação suspensa por falta de recursos; tente manualmente",limit:"Limite de recuperação desta sessão atingido",failed:"Recuperação não concluída; revise o motor",external:"Serviço externo encontrado; não gerenciado",cancelled:"Recuperação cancelada"};
const DEMAND_LABELS:Record<string,string>={preparing:"Verificando e preparando antes da pergunta",ready:"Motor respondeu após preparação do chat",unavailable:"Tentativa de preparação do chat não concluiu",disabled:"Preparação automática desativada",pressure:"Preparação suspensa por falta de recursos",cooldown:"Aguarde o intervalo da próxima tentativa automática",limit:"Limite de preparação automática do chat atingido",cancelled:"Preparação automática do chat cancelada","managed-unresponsive":"Processo local não respondeu; não foi reiniciado à força"};
const LOCAL_ENGINE_LABEL:Record<string,string>={cancelled:"Preparação cancelada",checking:"Verificando motor local",starting:"Iniciando Ollama",running:"Motor iniciado pelo Plan-B",external:"Ollama já estava aberto",exited:"O motor encerrou; você pode tentar novamente",unresponsive:"Motor não respondeu; confira Ollama",failed:"Não foi possível iniciar o motor","not-installed":"Instalação padrão do Ollama não encontrada","port-in-use":"Porta local ocupada; confira o Ollama"};
type LocalMetrics={totalMs:number|null;loadMs:number|null;promptTokens:number|null;promptMs:number|null;outputTokens:number|null;generationMs:number|null;tokensPerSecond:number|null};
type PerformanceSample={at:string;model:string;elapsedMs:number;metrics:LocalMetrics|null};
type LoadedPerformance={at:string;loaded:{state:"available"|"unavailable";models:{name:string;sizeBytes:number;vramBytes:number|null;contextTokens:number|null}[]};recent:PerformanceSample[]};
const seconds=(v:number|null|undefined)=>v==null?"indisponível":(v/1000).toFixed(2)+" s";
const gib=(v:number|null)=>v==null?"indisponível":(v/1073741824).toFixed(2)+" GiB";
type BenchmarkRow={model:string;status:"completed"|"error"|"skipped";elapsedMs?:number;score?:number;total?:number;formatValid?:boolean;truncated?:boolean;metrics?:LocalMetrics;reason?:string};
type BenchmarkResult={id:string;at:string;rows:BenchmarkRow[]};
type AssistantStatus = {latestPerformance?:PerformanceSample|null;engine?:LocalEngineStatus;resources?:EngineResources;mode:"offline"|"online";models:LocalModel[];state:"ready"|"no-model"|"unavailable"};
type CloudStatus={configured:boolean;models:string[];verifiedAt:string|null;mode:"offline"|"online";busy:boolean};
type AssistantAnswer={model:string;text:string;truncated:boolean;usage?:{inputTokens:number|null;outputTokens:number|null};historyMessages?:number;performance?:PerformanceSample};
const CLAUDE_LABEL:Record<string,string>={"claude-haiku-5-5":"Haiku 5.5 · rápido","claude-sonnet-5-5":"Sonnet 5.5 · equilibrado","claude-opus-5-5":"Opus 5.5 · avançado"};
type ContextRef = {id:number;title:string;source:string;start:number;excerpt:string;digest:string};
type LocalAiReply = {profileApplied?:boolean;model:string;text:string;references:Array<{id:number;title:string;source:string}>;truncated:boolean};

function LocalAiPanel({screen}:{screen?:ScreenCapture}){
  const [models,setModels]=useState<LocalModel[]>([]),[model,setModel]=useState("");
  const [prompt,setPrompt]=useState(screen?"Descreva o que está visível nesta tela e indique, sem executar, os próximos passos.":""),[query,setQuery]=useState("");
  const [refs,setRefs]=useState<ContextRef[]>([]),[selected,setSelected]=useState<number[]>([]);
  const [localOnly,setLocalOnly]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[reply,setReply]=useState<LocalAiReply|null>(null);
  const [profileDigest,setProfileDigest]=useState<string|null>(null);
  const lock=useRef(false),controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError("");try{await fn();}catch(e){setError(e instanceof Error?e.message:"IA local indisponível");}finally{lock.current=false;setBusy(false);}}
  async function refresh(){
    const r=await api.get<{models:LocalModel[]}>("/api/local-ai/models");setModels(r.models);setModel(old=>r.models.some(m=>m.name===old)?old:r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo GGUF local encontrado. Instale um modelo no Ollama primeiro.");
  }
  async function ask(){
    if(!model||!localOnly||!prompt.trim()||lock.current)return;
    if(!confirm(`Enviar esta pergunta${screen?" e a imagem capturada":selected.length?` e ${selected.length} trechos selecionados`:""}${profileDigest?" e o perfil selecionado":""} ao Ollama local? Nenhuma ação será executada.`))return;
    setReply(null);
    await task(async()=>{
      const abort=new AbortController();controller.current=abort;
      try{
        const r=await fetch("/api/local-ai/chat",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",signal:abort.signal,body:JSON.stringify({model,prompt,refs:refs.filter(x=>selected.includes(x.id)).map(({id,start,digest})=>({id,start,digest})),...(screen?{image:screen}:{}),confirmed:true,localOnlyConfirmed:true,...(profileDigest?{profileDigest}:{})})});
        const data=await r.json();if(!r.ok)throw Error(data.error||"Consulta local não concluída");setReply(data as LocalAiReply);
      }finally{controller.current=null;}
    });
  }
  return <details className="net-strip" style={{display:"block"}}>
    <summary style={{cursor:"pointer"}}><Cpu size={14}/> <strong>{screen?"Analisar imagem com IA local":"Núcleo · IA generativa local"}</strong></summary>
    <div style={{display:"grid",gap:8,marginTop:10}}>
      <p className="small muted">Requer Ollama e modelo GGUF instalado no computador. Nenhum download é iniciado automaticamente. Para imagem, escolha modelo com visão.</p>
      <button className="chip" disabled={busy} onClick={()=>void task(refresh)}>Detectar modelos instalados</button>
      {models.length>0&&<select className="input" aria-label="Modelo IA local" disabled={busy} value={model} onChange={e=>setModel(e.target.value)}>{models.map(m=><option key={m.name} value={m.name}>{m.name} ({(m.size/1e9).toFixed(1)} GB)</option>)}</select>}
      <label className="small"><input type="checkbox" checked={localOnly} disabled={busy} onChange={e=>setLocalOnly(e.target.checked)}/> Confirmei que o Ollama está configurado em modo somente local, sem recursos de nuvem.</label>
      <ProfileConsent digest={profileDigest} onChange={setProfileDigest} disabled={busy}/>
      <textarea className="input" aria-label="Pergunta ao modelo local" placeholder="Pergunte ao Núcleo local" value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={busy} maxLength={6000} rows={3}/>
      {!screen&&<>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><input className="input" aria-label="Buscar trechos da memória" placeholder="Buscar termos na memória" value={query} maxLength={200} disabled={busy} onChange={e=>setQuery(e.target.value)}/><button className="chip" disabled={busy||!query.trim()} onClick={()=>void task(async()=>{setSelected([]);setRefs(await api.post<ContextRef[]>("/api/local-ai/context",{query}));})}>Pesquisar contexto</button></div>
        {refs.map(ref=><label key={ref.id} style={{display:"grid",gap:3}}><span><input type="checkbox" checked={selected.includes(ref.id)} disabled={busy||(!selected.includes(ref.id)&&selected.length>=3)} onChange={e=>setSelected(old=>e.target.checked?[...old,ref.id]:old.filter(id=>id!==ref.id))}/> {ref.title} · {ref.source}</span><span className="muted small" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:110,overflow:"auto"}}>{ref.excerpt}</span></label>)}
      </>}
      <button className="chip" disabled={busy||!model||!localOnly||!prompt.trim()} onClick={()=>void ask()}>Consultar IA local</button>
      {busy&&<button className="chip" disabled={!controller.current} onClick={()=>controller.current?.abort()}>Cancelar consulta</button>}
      {error&&<p role="alert" className="small">{error}</p>}
      {reply&&<div style={{display:"grid",gap:5}}><strong>{reply.model}</strong>{reply.profileApplied&&<span className="small muted">Perfil pessoal incluído nesta consulta.</span>}<div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{reply.text}</div>{reply.references.length>0&&<p className="muted small">Contexto enviado: {reply.references.map(r=>r.title+" (#"+r.id+")").join(" · ")}</p>}{reply.truncated&&<p className="small muted">Resposta atingiu o limite de geração.</p>}<button className="chip" onClick={()=>setReply(null)}>Limpar resposta</button></div>}
      <p className="muted small" aria-live="polite">{busy?"Processando localmente…":"Modo consultivo; a resposta não executa ações nem é gravada no histórico automaticamente."}</p>
    </div>
  </details>;
}

function AutoControlPanel({active = true}:{active?:boolean}) {
  const [summary,setSummary] = useState<AutoSummary | null>(null);
  const [screen,setScreen] = useState<ScreenCapture | null>(null);
  const [point,setPoint] = useState<{x:number;y:number}|null>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(()=>{if(!active){if(panel.current)panel.current.open=false;setScreen(null);setPoint(null);}},[active]);
  const [result,setResult] = useState<AutoCount | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const lock = useRef(false);
  async function run(kind?: "processes" | "windows") {
    if (lock.current) return;
    if (kind && !confirm(`Consultar agora apenas a contagem de ${kind === "processes" ? "processos" : "janelas"} do Windows neste computador? Nenhum nome ou título será exibido.`)) return;
    lock.current = true; setBusy(true); setError(""); if (kind) setResult(null);
    try {
      if (kind) setResult(await api.post<AutoCount>("/api/autocontrol/inventory", {kind,confirmed:true}));
      setSummary(await api.get<AutoSummary>("/api/autocontrol/status"));
    } catch (e) { setError(e instanceof Error ? e.message : "Consulta indisponível"); }
    finally { lock.current=false; setBusy(false); }
  }
  async function capture(){
    if(lock.current||!confirm("Capturar agora o monitor principal? A imagem pode mostrar informações privadas. Troque de janela em 3 segundos; segure F12 para cancelar antes da captura. Não será enviada à nuvem nem gravada em disco."))return;
    lock.current=true;setBusy(true);setError("");setScreen(null);setPoint(null);
    try{const image=await api.post<ScreenCapture>("/api/autocontrol/capture",{confirmed:true});if(panel.current?.open)setScreen(image);}
    catch(e){setError(e instanceof Error?e.message:"Captura indisponível");}
    finally{lock.current=false;setBusy(false);}
  }
  return <details ref={panel} onToggle={()=>{if(!panel.current?.open){setScreen(null);setPoint(null);}}} className="net-strip" style={{display:"block"}}>
    <summary style={{cursor:"pointer"}}><Cpu size={14} /> <strong>AutoControl AI</strong> · visão local</summary>
    <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:10}}>
      <button className="chip" disabled={busy} onClick={()=>void run()}>Atualizar histórico</button>
      <button className="chip" disabled={busy || summary?.windowsInventory===false} onClick={()=>void run("processes")}>Contar processos</button>
      <button className="chip" disabled={busy || summary?.windowsInventory===false} onClick={()=>void run("windows")}>Contar janelas</button>
      <button className="chip" disabled={busy || summary?.windowsInventory===false} onClick={()=>void capture()}>Capturar tela</button>
      {screen && <button className="chip" onClick={()=>{setScreen(null);setPoint(null);}}>Limpar captura</button>}
    </div>
    <div aria-live="polite" style={{marginTop:8}}>
      {busy && <p className="muted small">Consultando o computador local…</p>}
      {error && <p role="alert" className="small">{error}</p>}
      {screen && <div style={{display:"grid",gap:6}}>
        <p className="small muted">Monitor principal {screen.screenWidth} × {screen.screenHeight} · {new Date(screen.at).toLocaleTimeString("pt-BR")} · clique na imagem para consultar coordenadas, sem mover o mouse.</p>
        <img alt="Captura local do monitor principal" src={"data:image/png;base64,"+screen.png} style={{width:"100%",height:"auto",maxWidth:960,cursor:"crosshair",borderRadius:6}} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();const x=screen.x+Math.min(screen.screenWidth-1,Math.max(0,Math.floor((e.clientX-r.left)/r.width*screen.screenWidth)));const y=screen.y+Math.min(screen.screenHeight-1,Math.max(0,Math.floor((e.clientY-r.top)/r.height*screen.screenHeight)));setPoint({x,y});}}/>
        {point&&<p className="small">Coordenadas aproximadas do monitor: <strong>{point.x}, {point.y}</strong>. Use a opção Mover no console AutoControl.</p>}
        <LocalAiPanel key={screen.at} screen={screen}/>
      </div>}

      {result && <p className="small"><strong>{result.limitReached ? "Pelo menos " : ""}{result.count}</strong> {result.kind==="processes" ? "processos" : "janelas principais visíveis à sessão"} · {new Date(result.at).toLocaleTimeString("pt-BR")}</p>}
      {summary && <p className="muted small">{summary.history==="available" ? `Histórico recente: ${summary.recent.completed} concluídas · ${summary.recent.blockedOrFailed} bloqueadas/falhas · ${summary.recent.cancelled} canceladas.` : summary.history==="empty" ? "Sem histórico de operações." : "Histórico indisponível."}</p>}
      <p className="muted small">Para autorizar pastas ou ler arquivos, abra AutoControl.cmd. O console AutoControl.cmd também pode ativar mouse, teclado e programas nesta sessão; este painel apenas consulta.</p>
    </div>
  </details>;
}

type StructuredReport = {recognized:number;skipped:number;omittedParts:number;alternativeNodes:number;totalMessages:number;titles?:Array<{title:string;source:string}>;imported?:number;duplicates?:number};
type ArchiveItem = {id:number;title:string;source:string;createdAt:string;preview:string};
function ConversationArchivePanel(){
  const [title,setTitle]=useState(""),[source,setSource]=useState("ChatGPT"),[content,setContent]=useState(""),[query,setQuery]=useState("");
  const [items,setItems]=useState<ArchiveItem[]>([]),[opened,setOpened]=useState<{title:string;text:string}|null>(null);
  const [structured,setStructured]=useState<{data:unknown;source:string;report:StructuredReport}|null>(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const lock=useRef(false);
  async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Operação indisponível");}finally{lock.current=false;setBusy(false);}}
  async function search(q=query){setItems(await api.get<ArchiveItem[]>("/api/conversationArchives?q="+encodeURIComponent(q)));setOpened(null);}
  return <details className="net-strip" style={{display:"block"}}>
    <summary style={{cursor:"pointer"}}><FileText size={14}/> <strong>Memória central · conversas importadas</strong></summary>
    <div style={{display:"grid",gap:8,marginTop:10}}>
      <input className="input" aria-label="Título da conversa" placeholder="Título da conversa" maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/>
      <select className="input" aria-label="Origem da conversa" value={source} onChange={e=>setSource(e.target.value)}>{["ChatGPT","Claude","Gemini","Copilot","Perplexity","Plan-B","Outra"].map(x=><option key={x}>{x}</option>)}</select>
      <input type="file" accept=".txt,.md,.json" aria-label="Carregar histórico de conversa" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void task(async()=>{if(file.size>1024*1024)throw Error("Arquivo maior que 1 MiB");setContent(await file.text());if(!title)setTitle(file.name.slice(0,200));});e.target.value="";}}/>
      <label className="small">Importação estruturada JSON (ChatGPT ou mensagens role/content)</label>
      <input type="file" accept=".json,application/json" aria-label="Importar exportação estruturada JSON" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void task(async()=>{setStructured(null);if(file.size>8*1024*1024)throw Error("Arquivo maior que 8 MiB; divida a exportação");const data:unknown=JSON.parse(await file.text());const report=await api.post<StructuredReport>("/api/conversationArchives/structured-preview",{data,source});setStructured({data,source,report});});e.target.value="";}}/>
      {structured&&<div style={{display:"grid",gap:4}}>
        <strong>{structured.report.recognized} conversas reconhecidas</strong>
        <span className="small muted">{structured.report.totalMessages} mensagens examinadas · {structured.report.skipped} conversas ignoradas · {structured.report.omittedParts} partes omitidas · {structured.report.alternativeNodes} nós fora do ramo ativo.</span>
        <div style={{maxHeight:120,overflow:"auto"}}>{structured.report.titles?.map((r,i)=><p className="small" key={i}>{r.title} · {r.source}</p>)}</div>
        <button className="chip" disabled={busy} onClick={()=>void task(async()=>{if(!confirm("Importar as conversas reconhecidas para o banco local? Partes não textuais e outros ramos não serão importados."))return;const r=await api.post<StructuredReport>("/api/conversationArchives/structured-import",{data:structured.data,source:structured.source,confirmed:true});setStructured(null);setMessage(`${r.imported} importadas, ${r.duplicates} duplicadas, ${r.skipped} ignoradas.`);await search("");setQuery("");})}>Confirmar importação estruturada</button>
        <button className="chip" disabled={busy} onClick={()=>setStructured(null)}>Cancelar importação</button>
      </div>}
      <textarea className="input" aria-label="Texto original da conversa" placeholder="Cole o histórico ou selecione um arquivo de texto" rows={4} value={content} onChange={e=>setContent(e.target.value)}/>
      <button className="chip" disabled={busy||!title.trim()||!content.trim()} onClick={()=>void task(async()=>{const r=await api.post<{duplicate:boolean}>("/api/conversationArchives",{title,source,text:content});setMessage(r.duplicate?"Esta conversa já está arquivada.":"Conversa arquivada no computador.");setTitle("");setContent("");await search("");setQuery("");})}>Importar conversa</button>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><input className="input" aria-label="Pesquisar arquivo de conversas" placeholder="Pesquisar título, origem ou texto" value={query} onChange={e=>setQuery(e.target.value)} maxLength={200}/><button className="chip" disabled={busy} onClick={()=>void task(()=>search())}>Pesquisar / listar</button></div>
      {items.map(item=><div key={item.id} style={{display:"grid",gap:4}}><button className="chip" disabled={busy} onClick={()=>void task(async()=>{setOpened(await api.get<{title:string;text:string}>("/api/conversationArchives/"+item.id));})}>{item.title} · {item.source}</button><span className="muted small">{item.preview}</span><button className="chip" disabled={busy} onClick={()=>{if(confirm("Excluir esta conversa arquivada?"))void task(async()=>{await api.del("/api/conversationArchives/"+item.id);await search();});}}>Excluir arquivo</button></div>)}
      {opened&&<><strong>{opened.title}</strong><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:260,overflow:"auto"}}>{opened.text}</pre></>}
      <p aria-live="polite" className="muted small">{busy?"Processando localmente…":message||"Arquivos permanecem no computador; somente trechos escolhidos podem ser enviados ao modelo local."}</p>
    </div>
  </details>;
}

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

export function Orb({ state, size = 44, offline }: { state: OrbState; size?: number; offline?: boolean }) {
  return (
    <div className={`orb orb-${state} ${offline ? "orb-offline" : ""}`} style={{ width: size, height: size }} aria-hidden>
      <span className="orb-ring r1" />
      <span className="orb-ring r2" />
      <span className="orb-ring r3" />
      <span className="orb-core" />
    </div>
  );
}

const SUGGESTIONS = [
  "Crie o mapa da Bank Energy e adicione o gerente Ricardo Matos, telefone 508 555 0143",
  "Monte um app de controle de hábitos com check diário e sequência de dias",
  "Gastei 38,74 no mercado hoje",
  "Analise meu uso do Plan-B e sugira 3 melhorias para o sistema",
  "Mude a cor do sistema para um verde-água e me chame de Alon",
  "Quais são minhas tarefas desta semana?",
];

type Pending = { name: string; mime: string; data: string; size: number; preview?: string };
const MAX_TOTAL = 4_000_000;

async function fileToPending(f: File): Promise<Pending> {
  if (/^image\/(png|jpeg|webp|gif|heic|heif)$/.test(f.type) || f.type.startsWith("image/")) {
    // reduz fotos grandes (ex.: página do caderno) para caber e ler bem
    const url = URL.createObjectURL(f);
    const img = await new Promise<HTMLImageElement>((ok, err) => { const i = new Image(); i.onload = () => ok(i); i.onerror = err; i.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    const dataUrl = c.toDataURL("image/jpeg", 0.86);
    const data = dataUrl.split(",")[1];
    return { name: f.name.replace(/\.\w+$/, "") + ".jpg", mime: "image/jpeg", data, size: Math.round(data.length * 0.75), preview: dataUrl };
  }
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const mime = f.type || (/\.(md|txt|csv)$/i.test(f.name) ? "text/plain" : "application/octet-stream");
  return { name: f.name, mime, data: btoa(bin), size: f.size };
}

async function getJob(id: string): Promise<JobView> {
  const r = await fetch(`/api/chat/${id}`, { credentials: "same-origin", cache: "no-store" });
  if (!r.ok) throw new Error(`Erro ${r.status}`);
  return r.json();
}
async function runInline(id: string): Promise<JobView> {
  const r = await fetch(`/api/chat/${id}/inline`, { method: "POST", credentials: "same-origin" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`);
  return j;
}

/** Acompanha a execução do Núcleo ao vivo até o fim. */
export async function followJob(id: string, onUpdate: (j: JobView) => void): Promise<JobView> {
  fetch("/api/nucleo-run", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => {});
  const started = Date.now();
  let inline: Promise<void> | null = null;
  let finished = false;
  let newest = 0;
  const publish = (j: JobView) => { if (!finished && j.updatedAt >= newest) { newest = j.updatedAt; onUpdate(j); } };
  for (;;) {
    await new Promise((r) => setTimeout(r, 700));
    let j: JobView;
    try { j = await getJob(id); } catch (e) { if (Date.now() - started > 15 * 60_000) { finished = true; throw e; } continue; }
    publish(j);
    if (j.status === "done" || j.status === "error") { finished = true; return j; }
    // se a execução em segundo plano não começou, o Núcleo trabalha por aqui mesmo, em partes
    const stuck = (j.status === "queued" && Date.now() - started > 7000) || (j.status === "paused" && Date.now() - j.updatedAt > 3000);
    if (stuck && !inline) {
      inline = runInline(id).then(publish).catch(() => {}).finally(() => { inline = null; });
    }
    if (Date.now() - started > 16 * 60_000) { finished = true; throw new Error("O Núcleo demorou demais para responder."); }
  }
}

function Bubble({ m, onRate, onUndo, onSpeak, onOpenSource }: { m: Message; onOpenSource:(source:MemorySource)=>void; onSpeak:(text:string)=>void; onRate: (m: Message, r: 1 | -1, comment?: string) => void; onUndo: (token: string) => Promise<void> }) {
  const [undoing, setUndoing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [fix, setFix] = useState("");
  const [copied, setCopied] = useState(false);
  const rated = m.meta?.rating;
  const memory=isAndroid&&m.role==="assistant"&&Array.isArray(m.meta?.memorySources);
  const sources=memory?validMemorySources(m.meta?.memorySources):[];
  return (
    <div className={`bubble bubble-${m.role} ${m.meta?.offline ? "bubble-offline" : ""}`}>
      {m.meta?.files?.length ? <div className="bubble-files">{m.meta.files.map((f, i) => <span key={i} className="chip"><FileText size={12} /> {f.name}</span>)}</div> : null}
      {m.role === "assistant" && !memory ? <Markdown text={m.content} /> : <div className="bubble-text" style={memory?{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}:undefined}>{m.content}</div>}
      {sources.length>0&&<div className="nucleo-memory-sources" aria-label="Fontes locais">{sources.map((source,i)=><button type="button" className="chip" key={source.cardId+"-"+i} data-testid="memory-source" onClick={()=>onOpenSource(source)}>Abrir fonte {i+1}: {source.title||"Sem título"}</button>)}</div>}
      {m.actions?.length > 0 && !m.actions.every((a) => m.content.includes(a.summary)) && (
        <ul className="bubble-actions">
          {m.actions.map((a, i) => <li key={i}>{a.summary}</li>)}
        </ul>
      )}
      {m.role === "assistant" && (
        <div className="bubble-foot">
          {m.meta?.modelConnector ? <span className="muted"><Cpu size={11}/> Motor no aparelho · {m.meta.model}</span> : m.meta?.cloud ? <span className="muted"><Globe size={11}/> Claude online · {m.meta.model}{m.meta.cloudUsage?.outputTokens!=null?" · "+m.meta.cloudUsage.outputTokens+" tokens de saída":""}</span> : m.meta?.offline ? <span className="muted"><WifiOff size={11} /> {m.meta.model ? "IA local · "+m.meta.model : "modo local"}</span> : m.meta?.model ? <span className="muted"><Cpu size={11} /> {m.meta.model}</span> : null}
          <div className="spacer" />
          {isDesktop && m.meta?.undoToken && (m.meta.undoDone ? <span className="muted small">Desfeito</span> : <button className="chip" disabled={undoing} onClick={async () => {
            if (!confirm("Desfazer a criação deste registro local? A operação não altera sua conta bancária nem registros de terceiros.")) return;
            setUndoing(true);
            try { await onUndo(m.meta!.undoToken!); } finally { setUndoing(false); }
          }}>Desfazer criação</button>)}
          <button type="button" className="icon-btn xs" title="Ouvir resposta" aria-label="Ouvir resposta" onClick={()=>onSpeak(m.content)}><Volume2 size={13}/></button>
          <button className="icon-btn xs" title="Copiar" onClick={() => { navigator.clipboard?.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>
          {m.id > 0 && !isDesktop && (
            <>
              <button className={`icon-btn xs ${rated === 1 ? "on" : ""}`} title="Boa resposta" onClick={() => onRate(m, 1)}><ThumbsUp size={13} /></button>
              <button className={`icon-btn xs ${rated === -1 ? "on-bad" : ""}`} title="Resposta ruim — ensinar o Núcleo" onClick={() => setAsking((a) => !a)}><ThumbsDown size={13} /></button>
            </>
          )}
        </div>
      )}
      {asking && (
        <form className="teach" onSubmit={(e) => { e.preventDefault(); onRate(m, -1, fix.trim()); setAsking(false); setFix(""); }}>
          <input className="input" autoFocus value={fix} onChange={(e) => setFix(e.target.value)} placeholder="O que eu deveria ter feito? (vira uma lição)" />
          <button className="btn btn-accent btn-sm">Ensinar</button>
        </form>
      )}
    </div>
  );
}

export default function Nucleo({ compact, central, prefill, onPrefillUsed, draftPrefill, onDraftUsed }: { compact?: boolean; central?:boolean; prefill?: string; onPrefillUsed?: () => void; draftPrefill?: string; onDraftUsed?: () => void }) {
  const { nav, go, bump, reloadSpaces, spaces, settings, reloadSettings, openNucleo, closeNucleo } = useApp();
  const toast = useToast();
  const net = useNet();
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [text, setText] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<OrbState>("idle");
  const [live, setLive] = useState<JobView | null>(null);
  const [confirmed, setConfirmed] = useState<ToolEvent[]>([]);
  const [followScreens, setFollowScreens] = useState(true);
  const followRef = useRef(followScreens);
  followRef.current = followScreens;
  const sendLock = useRef(false);
  const modelAbort=useRef<AbortController|null>(null);
  useEffect(()=>()=>modelAbort.current?.abort(),[]);
  const [permission, setPermission] = useState<PermissionMode>("organizar");
  const permissionRef = useRef(permission);
  permissionRef.current = permission;
  const [files, setFiles] = useState<Pending[]>([]);
  const [model, setModel] = useState<string>(() => localStorage.getItem("pb.modelo") ?? "");
  const [voiceOn, setVoiceOn] = useState(() => localStorage.getItem("pb.voz") !== "0");
  const [handsFree, setHandsFree] = useState(false);
  const [voiceDirect,setVoiceDirect]=useState(false);
  const [voiceError,setVoiceError]=useState("");
  const voiceOnRef=useRef(voiceOn);voiceOnRef.current=voiceOn;
  const [drag, setDrag] = useState(false);
  const stopRef = useRef<() => void>(() => {});
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<Nav>(nav);
  navRef.current = nav;
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;
  const activeModel = (model || settings.model) as keyof typeof MODEL_LABEL;
  const [assistantStatus,setAssistantStatus]=useState<AssistantStatus|null>(null);
  const [assistantModel,setAssistantModel]=useState(()=>localStorage.getItem("pb.assistantModel")??"");
  const [checkingAssistant,setCheckingAssistant]=useState(false);
  const [performanceView,setPerformanceView]=useState<LoadedPerformance|null>(null),[checkingPerformance,setCheckingPerformance]=useState(false),[performanceError,setPerformanceError]=useState("");
  const [benchmarkModels,setBenchmarkModels]=useState<string[]>([]),[benchmarkResult,setBenchmarkResult]=useState<BenchmarkResult|null>(null),[benchmarkError,setBenchmarkError]=useState(""),[benchmarkBusy,setBenchmarkBusy]=useState(false);
  const benchmarkAbort=useRef<AbortController|null>(null);
  useEffect(()=>()=>benchmarkAbort.current?.abort(),[]);
  const validBenchmarkModels=benchmarkModels.filter(m=>assistantStatus?.models.some(x=>x.name===m));
  async function runBenchmark(){
    if(benchmarkAbort.current||!validBenchmarkModels.length||validBenchmarkModels.length>3)return;
    const controller=new AbortController();benchmarkAbort.current=controller;setBenchmarkBusy(true);setBenchmarkError("");setBenchmarkResult(null);
    try{
      const response=await fetch("/api/nucleo-assistant/benchmark",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify({confirmed:true,models:validBenchmarkModels}),signal:controller.signal});
      const data=await response.json();if(!response.ok)throw Error(data.error??"Teste não concluído");
      setBenchmarkResult(data as BenchmarkResult);
    }catch(e){setBenchmarkError(controller.signal.aborted?"Teste cancelado. Nenhuma nova tarefa será iniciada.":e instanceof Error?e.message:"Teste indisponível");}
    finally{if(benchmarkAbort.current===controller){benchmarkAbort.current=null;setBenchmarkBusy(false);}}
  }
  const performanceLock=useRef(false);
  async function refreshPerformance(){
    if(performanceLock.current)return;performanceLock.current=true;setCheckingPerformance(true);setPerformanceError("");
    try{setPerformanceView(await api.get<LoadedPerformance>("/api/nucleo-assistant/performance"));}
    catch(e){setPerformanceError(e instanceof Error?e.message:"Diagnóstico indisponível");setPerformanceView(null);}
    finally{performanceLock.current=false;setCheckingPerformance(false);}
  }
  const [engineBusy,setEngineBusy]=useState(false),[engineError,setEngineError]=useState("");
  const assistantCheckLock=useRef(false),engineActionLock=useRef(false);
  async function engineAction(action:"engine-start"|"engine-auto"|"engine-recovery",enabled?:boolean){
    if(engineActionLock.current)return;
    engineActionLock.current=true;setEngineBusy(true);setEngineError("");
    try{
      const info=await api.post<LocalEngineStatus>("/api/nucleo-assistant/"+action,{confirmed:true,...(enabled===undefined?{}:{enabled})});
      setAssistantStatus(old=>old?{...old,engine:info}:old);
      await refreshAssistant();
    }catch(e){setEngineError(e instanceof Error?e.message:"Não foi possível alterar o motor local");}
    finally{engineActionLock.current=false;setEngineBusy(false);}
  }
  const [cloudStatus,setCloudStatus]=useState<CloudStatus|null>(null),[cloudModel,setCloudModel]=useState("");
  const [engine,setEngine]=useState<"local"|"cloud">("local"),[includeRecent,setIncludeRecent]=useState(false);
  const [cloudBusy,setCloudBusy]=useState(false),[cloudError,setCloudError]=useState("");
  const cloudKeyRef=useRef<HTMLInputElement>(null),cloudOpLock=useRef(false);
  const assistantAbort=useRef<AbortController|null>(null);
  const [assistantGenerating,setAssistantGenerating]=useState(false);
  function updateCloud(status:CloudStatus){
    setCloudStatus(status);
    setCloudModel(old=>status.models.includes(old)?old:status.models[0]??"");
    if(status.mode!=="online"||!status.configured){setEngine("local");setIncludeRecent(false);}
  }
  async function refreshCloud(){
    try{updateCloud(await api.get<CloudStatus>("/api/nucleo-assistant/cloud-status"));}
    catch{setCloudStatus(null);setEngine("local");setIncludeRecent(false);}
  }
  useEffect(()=>{
    if(!desktopHost)return;
    void refreshCloud();
    const changed=()=>void refreshCloud();window.addEventListener("pb:desktop-mode",changed);
    const timer=window.setInterval(()=>{if(!cloudOpLock.current)void refreshCloud();},5000);
    return()=>{window.clearInterval(timer);window.removeEventListener("pb:desktop-mode",changed);assistantAbort.current?.abort();if(cloudKeyRef.current)cloudKeyRef.current.value="";};
  },[]);
  async function connectCloud(){
    const key=cloudKeyRef.current?.value.trim()??"";
    if(!key||cloudOpLock.current||cloudStatus?.mode!=="online")return;
    if(!confirm("Verificar esta chave na API oficial da Anthropic (Claude)? A chave ficará na memória do servidor local, não no banco. Consultas de IA podem gerar cobrança separada."))return;
    if(cloudKeyRef.current)cloudKeyRef.current.value="";
    cloudOpLock.current=true;setCloudBusy(true);setCloudError("");
    try{const status=await api.post<CloudStatus>("/api/nucleo-assistant/cloud-connect",{key,confirmed:true});updateCloud(status);setEngine("cloud");}
    catch(e){setCloudError(e instanceof Error?e.message:"Não foi possível verificar a chave");}
    finally{cloudOpLock.current=false;setCloudBusy(false);}
  }
  async function disconnectCloud(){
    if(cloudOpLock.current)return;
    cloudOpLock.current=true;setCloudBusy(true);setCloudError("");
    try{updateCloud(await api.post<CloudStatus>("/api/nucleo-assistant/cloud-disconnect",{confirmed:true}));}
    catch(e){setCloudError(e instanceof Error?e.message:"Não foi possível desconectar");}
    finally{cloudOpLock.current=false;setCloudBusy(false);}
  }
  async function askDesktop(path:string,body:unknown){
    const controller=new AbortController();assistantAbort.current=controller;setAssistantGenerating(true);
    try{
      const response=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify(body),signal:controller.signal});
      const data=await response.json();
      if(!response.ok)throw Error(data.error??"Consulta não concluída");
      return data as AssistantAnswer;
    }catch(e){if(controller.signal.aborted)throw Error("Geração cancelada. Se uma solicitação online já foi recebida pelo provedor, ela ainda pode ser cobrada.");throw e;}
    finally{if(assistantAbort.current===controller){assistantAbort.current=null;setAssistantGenerating(false);}}
  }

  async function refreshAssistant(){
    if(assistantCheckLock.current)return;assistantCheckLock.current=true;setCheckingAssistant(true);
    try{const status=await api.get<AssistantStatus>("/api/nucleo-assistant/status");setAssistantStatus(status);setAssistantModel(old=>!status.models.length||status.models.some(m=>m.name===old)?old:status.models[0].name);}
    catch{setAssistantStatus(null);}
    finally{assistantCheckLock.current=false;setCheckingAssistant(false);}
  }
  useEffect(()=>{if(!desktopHost)return;void refreshAssistant();const changed=()=>void refreshAssistant();window.addEventListener("pb:desktop-mode",changed);window.addEventListener("pb:model-prepared",changed);return()=>{window.removeEventListener("pb:desktop-mode",changed);window.removeEventListener("pb:model-prepared",changed);};},[]);
  useEffect(()=>{if(!desktopHost||state==="thinking")return;const timer=window.setInterval(()=>void refreshAssistant(),assistantStatus?.engine?.starting||assistantStatus?.engine?.recovery?.state==="waiting"||assistantStatus?.engine?.recovery?.state==="recovering"||assistantStatus?.engine?.recovery?.state==="busy"?2500:assistantStatus?.state==="ready"?30000:10000);return()=>window.clearInterval(timer);},[assistantStatus?.state,assistantStatus?.engine?.starting,assistantStatus?.engine?.recovery?.state,state]);
  useEffect(()=>{if(desktopHost)localStorage.setItem("pb.assistantModel",assistantModel);},[assistantModel]);


  const loadMsgs = () => api.get<Message[]>("/api/messages").then((server) => {
    const local = (isDesktop ? [] : offlineChat.all()).map((m, i) => ({ id: -1 - i, role: m.role, content: m.content, actions: m.actions ?? [], meta: { offline: true }, createdAt: m.createdAt }) as Message);
    setMsgs([...server, ...local]);
  }).catch(() => setMsgs([]));
  useEffect(() => { loadMsgs(); }, [net.online]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, state, live?.partial, live?.steps.length, settingsOpen]);
  useEffect(() => {
    localStorage.setItem("pb.voz", voiceOn ? "1" : "0");
    if (!voiceOn) { stopSpeaking(); setState(s=>s==="speaking"?"idle":s); }
  }, [voiceOn]);
  useEffect(() => { localStorage.setItem("pb.modelo", model); }, [model]);
  useEffect(() => {
    if (prefill) { send(prefill); onPrefillUsed?.(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  useEffect(() => {
    if (!draftPrefill) return;
    // Do not send, replace an existing draft or attach files from a previous request.
    if (text.trim() || files.length || state === "thinking" || state === "listening" || handsFree) {
      toast("Finalize o rascunho, anexos ou conversa em andamento antes de preparar outro trecho.", "erro");
    } else {
      permissionRef.current = "consulta"; setPermission("consulta"); setText(draftPrefill);
      toast("Trecho preparado em modo consulta. Revise antes de enviar.");
    }
    onDraftUsed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftPrefill]);

  async function addFiles(list: FileList | File[]) {
    const next = [...files];
    for (const f of Array.from(list)) {
      try {
        const p = await fileToPending(f);
        if (next.reduce((n, x) => n + x.size, 0) + p.size > MAX_TOTAL) { toast("Limite de ~4 MB por mensagem. Para arquivos grandes, anexe direto no cartão.", "erro"); break; }
        next.push(p);
      } catch { toast(`Não consegui ler ${f.name}`, "erro"); }
    }
    setFiles(next);
  }

  function finish(reply: Message, navigate?: Nav | null, changed?: boolean) {
    setMsgs((m) => [...(m ?? []), reply]);
    if (changed) { bump(); reloadSpaces(); }
    if (navigate && followRef.current) { if (navRef.current.module === "nucleo" && navigate.module !== "nucleo") openNucleo(); go(navigate); }
    if (voiceOnRef.current && !desktopHost) playResponse(reply.content,true);
    else setState("idle");
  }

  function playResponse(content:string,automatic=false){
    if(!automatic&&(sendLock.current||state==="thinking"||state==="listening"))return toast("Aguarde a conversa atual.","erro");
    stopSpeaking();setState("speaking");
    speak(content,completed=>{
      setState(s=>s==="speaking"?"idle":s);
      if(completed&&!isAndroid&&handsFreeRef.current&&voiceOnRef.current)startListening();
    },error=>toast(error,"erro"));
  }

  async function openMemorySource(source:MemorySource){
    try{
      const card=await api.get<Card>("/api/cards/"+source.cardId);
      if(card.id!==source.cardId||card.spaceId!==source.spaceId)throw Error("A fonte mudou de mapa ou não está disponível. Faça uma nova busca.");
      stopSpeaking();closeNucleo();go({module:"mapas",spaceId:card.spaceId,cardId:card.id});
    }catch(e){toast((e as Error).message,"erro");}
  }

  async function sendLocal(t: string, selected: PermissionMode) {
    let usedModel: string | undefined, usedCloud=false, cloudUsage:AssistantAnswer["usage"];
    let modelConnector=false;
    let r:LocalReply;
    if(isAndroid&&isModelCommand(t)){
      const controller=new AbortController();modelAbort.current=controller;
      try{const req=parseModelCommand(t);const raw=req.query?await api.get<unknown>(memoryQueryPath({kind:"all",query:req.query})):undefined;const context=modelPrompt(req,req.query?formatAndroidMemory(raw):undefined);const reply=await askAndroidModel(req.model,context.prompt,controller.signal);usedModel=req.model;modelConnector=true;
        r={text:"Resposta do motor experimental (verifique as informações):\n"+reply,actions:[],changed:false,memorySources:context.sources};
      }catch(e){r={text:e instanceof Error?e.message:"Consulta indisponível.",actions:[],changed:false,memorySources:[]};}
      finally{modelAbort.current=null;}
    }else r = isAndroid&&/^(oi|olá|ola|bom dia|boa tarde|boa noite)[!.?]*$/i.test(t.trim())
      ? {text:"Olá! Estou aqui. Posso consultar seus registros, abrir módulos e ajudar a organizar o Plan-B.",actions:[],changed:false}
      : await localNucleo(t, spaces, selected);
    if(isAndroid&&r.needsAssistant){r={text:"Não há modelo generativo embarcado. Você pode usar o conector experimental IA local ou o ChatGPT no navegador. Posso consultar tarefas e saldo, abrir módulos e organizar registros por comandos explícitos. Para perguntas gerais, abra o ChatGPT no navegador do Plan-B.",actions:[],changed:false};}
    if(desktopHost && r.needsAssistant){
      const online=engine==="cloud";
      try{
        const reply=online
          ?await askDesktop("/api/nucleo-assistant/cloud-chat",{prompt:t,model:cloudModel,includeRecent,confirmed:true})
          :await askDesktop("/api/nucleo-assistant/chat",{prompt:t,...(assistantModel?{model:assistantModel}:{})});
        usedModel=reply.model;usedCloud=online;cloudUsage=reply.usage;
        if(!online&&reply.performance){const sample=reply.performance;setAssistantStatus(old=>old?{...old,latestPerformance:sample}:old);setPerformanceView(old=>old?{...old,recent:[sample,...old.recent].slice(0,12)}:old);}
        r={text:reply.text+(reply.truncated?"\n\n(Resposta parcial: peça para continuar.)":""),actions:[],changed:false};
      }catch(e){
        const detail=e instanceof Error?e.message:"Não foi possível concluir a consulta";
        r={text:"Não criei nenhuma nota. "+detail+(online?" A consulta não foi repetida automaticamente em outro motor. Se desejar, selecione IA local e envie novamente.":" Confira a preparação local no Núcleo; nenhum reenvio automático foi feito."),actions:[],changed:false};
      }finally{if(!online)void refreshAssistant();}
    }
    const now = new Date().toISOString();
    const meta={offline:!usedCloud&&!modelConnector,...(modelConnector?{modelConnector:true}:{}),undoToken:r.undoToken,...(r.memorySources!==undefined?{memorySources:r.memorySources}:{}),...(usedModel?{model:usedModel}:{}),...(usedCloud?{cloud:true,cloudUsage}:{})};
    if (isDesktop) await api.post("/api/messages", {items: [{role:"user",content:t,meta:{offline:!usedCloud&&!modelConnector,...(usedCloud?{cloud:true}:{})}},{role:"assistant",content:r.text,actions:r.actions,meta}]});
    else { offlineChat.add({ role: "user", content: t, createdAt: now }); offlineChat.add({ role: "assistant", content: r.text, actions: r.actions, createdAt: now }); }
    finish({ id: -Date.now(), role: "assistant", content: r.text, actions: r.actions, meta, createdAt: now }, r.navigate, r.changed);
  }

  async function send(raw: string, voiceConsultation=false) {
    const t = raw.trim();
    if(benchmarkAbort.current){toast("Aguarde ou cancele a comparação da IA local.","erro");return;}
    if ((!t && !files.length) || sendLock.current || state === "thinking" || (state==="listening"&&!voiceConsultation)) return;
    if(isDesktop&&/\bsk-ant-[A-Za-z0-9_-]{15,}/.test(t)){
      toast("Parece uma chave de API Claude. Use o campo Chave de API Claude, não o chat. Nenhuma mensagem foi enviada.","erro");return;
    }

    if(desktopHost&&engine==="cloud"){
      if(cloudStatus?.mode!=="online"||!cloudStatus.configured||!cloudModel){toast("Claude não está disponível. Selecione IA local ou conecte novamente.","erro");return;}
      if(!confirm("Enviar esta pergunta ao Claude pela internet? Comandos locais explícitos continuam no computador. "+(includeRecent?"Esta consulta poderá incluir até 6 mensagens de trocas online anteriores. ":"Somente o texto atual será enviado. ")+"Não serão enviados anexos, arquivos, perfil ou banco de dados. Pode haver cobrança na sua conta Claude."))return;
    }
    const selected = voiceConsultation||(isAndroid&&isModelCommand(t)) ? "consulta" : permissionRef.current;
    if (selected === "administrar" && !confirm("Autorizar esta mensagem a alterar configurações, lições e mini-apps? Exclusões automáticas continuam bloqueadas.")) return;
    sendLock.current = true;
    if (isDesktop) closeSettings(false);
    if (selected === "administrar") { permissionRef.current = "organizar"; setPermission("organizar"); }
    setConfirmed([]);
    const sending = files;
    setText("");
    setFiles([]);
    stopSpeaking();
    const temp: Message = { id: -Date.now(), role: "user", content: t || "(arquivos)", actions: [], meta: sending.length ? { files: sending.map((f) => ({ name: f.name, mime: f.mime })) } : undefined, createdAt: new Date().toISOString() };
    setMsgs((m) => [...(m ?? []), temp]);
    setState("thinking");
    try {
      if (isAndroid||!net.online) {
        if (sending.length) toast(isDesktop?"O chat Desktop de texto não envia anexos ao motor escolhido; enviei só o texto.":"Sem internet os arquivos não podem ser analisados; enviei só o texto.", "erro");
        await sendLocal(t, selected);
        return;
      }
      let created: { id: string };
      try {
        created = await api.post<{ id: string }>("/api/chat", {
          text: t, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, module: navRef.current.module, spaceId: navRef.current.spaceId,
          permission: selected, model: model || undefined, files: sending.map(({ name, mime, data }) => ({ name, mime, data })),
        });
      } catch (e) {
        if (e instanceof OfflineError) { ping(); throw new Error("Não foi possível confirmar o envio online. Para evitar registros duplicados, não repeti o comando localmente. Verifique o histórico e os módulos antes de reenviar."); }
        throw e;
      }
      setLive({ id: created.id, kind: "chat", status: "queued", steps: [], partial: "", thinking: "", updatedAt: Date.now() });
      let cursor = 0;
      let lastNavigation = false;
      const job = await followJob(created.id, (snapshot) => {
        if (snapshot.id !== created.id) return;
        setLive(snapshot);
        const next = consumeToolEvents(snapshot.events, cursor);
        cursor = next.cursor;
        if (!next.events.length) return;
        setConfirmed(prev => [...prev, ...next.events]);
        if (next.events.some(e => e.refresh)) { bump(); reloadSpaces(); }
        if (next.events.some(e => e.settingsChanged)) reloadSettings();
        const target = next.events.filter(e => e.navigate).at(-1)?.navigate;
        if (target && followRef.current) {
          lastNavigation = true;
          if (navRef.current.module === "nucleo" && target.module !== "nucleo") openNucleo();
          go(target);
        }
      });
      setLive(null);
      if (job.status === "error") throw new Error(job.error ?? "O Núcleo não conseguiu terminar.");
      const r = job.result as { message: Message; navigate: Nav | null; changed: boolean; settingsChanged: boolean };
      if (r.settingsChanged) reloadSettings();
      finish(r.message, lastNavigation ? undefined : validatedNav(r.navigate), r.changed);
    } catch (e) {
      setLive(null);
      setState("idle");
      const msg = (e as Error).message;
      setMsgs((m) => [...(m ?? []), { id: -Date.now() - 1, role: "assistant", content: msg, actions: [], createdAt: new Date().toISOString() }]);
      toast(msg, "erro");
    } finally { sendLock.current = false; }
  }

  async function undoLocal(token: string) {
    if (!isDesktop) return;
    try {
      await api.post("/api/nucleo-local/undo",{token});
      setMsgs(prev=>prev?.map(m=>m.meta?.undoToken===token?{...m,meta:{...m.meta,undoDone:true}}:m)??[]);
      bump(); reloadSpaces(); toast("Criação desfeita no banco local.");
    } catch(e) { toast((e as Error).message,"erro"); }
  }

  async function rate(m: Message, rating: 1 | -1, comment?: string) {
    if (isDesktop) return;
    setMsgs((x) => x?.map((y) => (y.id === m.id ? { ...y, meta: { ...y.meta, rating } } : y)) ?? x);
    try {
      const r = await api.post<{ lesson: unknown }>("/api/feedback", { messageId: m.id, rating, comment });
      toast(r.lesson ? "Lição aprendida. O Núcleo vai seguir isso daqui pra frente." : rating > 0 ? "Obrigado! Isso ajuda o Núcleo a melhorar." : "Avaliação registrada.");
    } catch (e) { toast((e as Error).message, "erro"); }
  }

  function startListening() {
    if (desktopHost) return toast("Comandos de voz ainda não estão disponíveis no Desktop local.", "erro");
    if(sendLock.current||state==="thinking")return;
    if(isAndroid&&(text.trim()||files.length))return toast("Envie ou limpe o rascunho atual antes de falar.","erro");
    if (!voiceSupported()) return toast(isAndroid?"Serviço de voz do Android indisponível. Digite a mensagem.":"Use Chrome ou Edge para comandos de voz.", "erro");
    setVoiceError("");
    stopSpeaking();
    setState("listening");
    stopRef.current = listen({
      onPartial: (p) => setText(p),
      onFinal: (f) => {if(isAndroid){if(voiceDirect){permissionRef.current="consulta";setPermission("consulta");void send(f,true);}else {setText(f);toast("Fala transcrita. Revise e envie.");}}else void send(f);},
      onEnd: () => setState((s) => (s === "listening" ? "idle" : s)),
      onError: (e) => {if(isAndroid)setVoiceError(e);toast(e, "erro");},
    });
  }
  function toggleMic() {
    if (state === "listening") stopRef.current();
    else startListening();
  }
  async function clear() {
    if (sendLock.current) return toast("Aguarde a execução antes de limpar o histórico.", "erro");
    if (!confirm("Apagar o histórico da conversa com o Núcleo? A memória e as lições continuam.")) return;
    await api.del("/api/messages");
    offlineChat.clear();
    setConfirmed([]);
    setMsgs([]);
  }

  const lastStep = live?.steps[live.steps.length - 1]?.label;
  const status = { idle: "Pronto", listening: "Ouvindo…", thinking: lastStep ? `${lastStep}…` : "Pensando…", speaking: "Falando" }[state];
  const name = settings.assistantName || "Núcleo";
  function closeSettings(focus = true) {
    setSettingsOpen(false);
    if (cloudKeyRef.current) cloudKeyRef.current.value = "";
    if (focus) settingsButton.current?.focus();
  }
  const localStatus = assistantStatus?.state === "ready" ? "IA local disponível" : assistantStatus?.state === "no-model" ? "IA local · sem modelo" : assistantStatus?.state === "unavailable" ? "IA local indisponível" : "IA local · verificar";
  const chatControls = <>
    <button type="button" className={`chip ${followScreens ? "chip-on" : ""}`} onClick={() => setFollowScreens(v => !v)} title="Permitir que o Núcleo navegue para o módulo relacionado">Acompanhar telas: {followScreens ? "sim" : "não"}</button>
    {isAndroid?<button type="button" className={`chip ${voiceDirect?"chip-on":""}`} aria-pressed={voiceDirect} disabled={state==="listening"||state==="thinking"} onClick={()=>setVoiceDirect(v=>!v)} title="Enviar fala diretamente apenas em modo consulta">Fala direta: {voiceDirect?"sim":"não"}</button>:<button type="button" className={`chip ${handsFree ? "chip-on" : ""}`} onClick={() => setHandsFree(h => !h)} title="Depois de responder, o Núcleo volta a ouvir sozinho"><Repeat size={13}/> {isDesktop || !compact ? "Conversa contínua" : ""}</button>}
    <button type="button" className={`chip ${voiceOn ? "chip-on" : ""}`} aria-pressed={voiceOn} onClick={() => setVoiceOn(v => !v)} title="Ler as respostas em voz alta">{voiceOn ? <Volume2 size={13}/> : <VolumeX size={13}/>} Voz: {voiceOn?"sim":"não"}</button>
    {state==="speaking"&&<button type="button" className="chip" onClick={()=>{stopSpeaking();setState("idle");}}>Parar áudio</button>}
    {(!compact || isDesktop) && <button type="button" className="chip" onClick={clear} title="Limpar conversa"><Trash2 size={13}/> {isDesktop ? "Limpar conversa" : ""}</button>}
  </>;

  return (
    <div className={`nucleo ${desktopHost ? "nucleo-desktop" : ""} ${compact ? "nucleo-compact" : ""} ${drag ? "nucleo-drag" : ""}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}>
      {(!compact||central) && !desktopHost && (
        <div className="nucleo-hero">
          <button type="button" className="nucleo-voice-orb" aria-label={state==="listening"?"Cancelar voz":"Falar com o Núcleo"} disabled={state==="thinking"} onClick={toggleMic}><Orb state={state} size={92} offline={!net.online} /></button>
          <div>
            <div className="kicker">{name} · inteligência central</div>
            <h1>{isAndroid?"Como posso ajudar?":"Fale, e o Plan-B faz."}</h1>
            <p className="muted">{isAndroid?"Fale ou escreva. Experimente “buscar memória” seguido de um assunto. Para perguntas gerais, use o ChatGPT no navegador ou um motor local compatível instalado separadamente.":isDesktop ? "Converse com a IA local ou com Claude online e organize seus registros no computador." : "Executa de verdade: mapas, contatos, tarefas, finanças, horas, cifras, painéis, apps que ele mesmo programa e até as configurações do sistema. Lê fotos e PDFs, pesquisa na internet, aprende com suas correções e se aprimora sozinho."}</p>
          </div>
        </div>
      )}
      {desktopHost && <div className="nucleo-desktop-toolbar">
        {!compact && <div className="nucleo-desktop-title"><Orb state={state} size={28} offline={!net.online}/><strong>{name}</strong><DesktopModeBadge compact/></div>}
        <span className="nucleo-engine-label small" role="status" title={engine==="cloud"?"Claude online":localStatus}>{engine==="cloud"?<Globe size={13}/>:<Cpu size={13}/>} {engine==="cloud"?"Claude online":localStatus}</span>
        <button type="button" ref={settingsButton} className="chip nucleo-settings-button" aria-controls="nucleo-desktop-settings" aria-expanded={settingsOpen} onClick={()=>settingsOpen?closeSettings():setSettingsOpen(true)}>{settingsOpen?<ArrowLeft size={14}/>:<Settings2 size={14}/>} {settingsOpen?"Voltar à conversa":"Configurações do Núcleo"}</button>
      </div>}
      {desktopHost ? <section id="nucleo-desktop-settings" aria-label="Configurações do Núcleo" className="nucleo-desktop-settings" hidden={!settingsOpen} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();closeSettings();}}}>
        <div className="nucleo-settings-section-heading"><strong>Configurações do Núcleo</strong><span className="small muted">IA, memória, AutoControl e preferências da conversa</span></div>
        <div className="net-strip" style={{display:"grid",gap:8}}>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
          <DesktopModeBadge/><span className="small muted">Banco local · envio à nuvem somente quando escolhido</span>
          <a className="chip" href="https://plan-b-new.netlify.app" target="_blank" rel="noopener noreferrer">Abrir Plan-B online ↗</a>
        </div>
        <div className="seg" aria-label="Inteligência do chat">
          <button type="button" className={engine==="local"?"on":""} disabled={state==="thinking"} onClick={()=>setEngine("local")}><Cpu size={13}/> IA local</button>
          <button type="button" className={engine==="cloud"?"on":""} disabled={state==="thinking"||cloudStatus?.mode!=="online"||!cloudStatus.configured} onClick={()=>setEngine("cloud")}><Globe size={13}/> Claude online</button>
        </div>
        </div>
        <details className="net-strip" style={{display:"block"}}>
          <summary><strong>Motor de IA local</strong> · {localStatus}</summary>
          <div style={{display:"grid",gap:8,marginTop:8}}>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
          <Cpu size={15}/><strong>{assistantStatus?.state==="ready"?"IA conversacional local disponível":assistantStatus?.state==="no-model"?"IA local: modelo ainda não instalado":assistantStatus?.state==="unavailable"?"IA local: Ollama não acessível":"IA local: verificar instalação"}</strong>
          <button className="chip" disabled={checkingAssistant||state==="thinking"} onClick={()=>void refreshAssistant()}>{checkingAssistant?"Detectando…":"Detectar IA"}</button>
          {!!assistantStatus?.models.length&&<select className="input" aria-label="Modelo do chat local" value={assistantModel} disabled={state==="thinking"} onChange={e=>setAssistantModel(e.target.value)}>{assistantStatus.models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select>}
        </div>
        {assistantStatus?.engine&&<div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
          {assistantStatus.state!=="ready"&&<button className="chip" type="button" disabled={engineBusy||assistantStatus.engine.starting||state==="thinking"||!assistantStatus.engine.installed} onClick={()=>void engineAction("engine-start")}>{assistantStatus.engine.starting?"Iniciando IA…":"Iniciar IA local"}</button>}
          <label className="small"><input type="checkbox" checked={assistantStatus.engine.autoStart} disabled={engineBusy||state==="thinking"} onChange={e=>void engineAction("engine-auto",e.target.checked)}/> Preparar Ollama ao abrir e quando necessário no chat</label>
          {assistantStatus.engine.recovery&&<label className="small"><input type="checkbox" checked={assistantStatus.engine.recovery.enabled} disabled={engineBusy||state==="thinking"} onChange={e=>void engineAction("engine-recovery",e.target.checked)}/> Recuperar Ollama após queda</label>}
          <span className="small muted">{assistantStatus.engine.managed?"Motor gerenciado pelo Plan-B · endereço local":assistantStatus.state==="unavailable"&&assistantStatus.engine.result==="external"?"Motor externo não respondeu":LOCAL_ENGINE_LABEL[assistantStatus.engine.result]??(assistantStatus.state==="ready"?"Motor local disponível; configuração externa não verificada":"")}</span>
        </div>}
        {assistantStatus?.engine?.recovery&&(assistantStatus.engine.recovery.enabled||RECOVERY_LABELS[assistantStatus.engine.recovery.state])&&<span className="small muted" role="status">{RECOVERY_LABELS[assistantStatus.engine.recovery.state]??"Recuperação de processo gerenciado habilitada"} · {assistantStatus.engine.recovery.attempts}/{assistantStatus.engine.recovery.limit} tentativas nesta sessão. Não reenvia perguntas.</span>}
        {assistantStatus?.engine?.onDemand&&<span className="small muted" role="status">{DEMAND_LABELS[assistantStatus.engine.onDemand.state]??"Preparação sob demanda: antes de uma pergunta, se necessário"} · {assistantStatus.engine.onDemand.attempts}/{assistantStatus.engine.onDemand.limit} tentativas nesta sessão, com intervalo de 30 segundos. Não repete inferências.</span>}
        {engineError&&<span className="small" role="alert">{engineError}</span>}
        {assistantStatus?.state!=="ready"&&<span className="small muted">{assistantStatus?.engine?.starting?"Preparação local em andamento. Aguarde a verificação do motor.":assistantStatus?.state==="no-model"?"Ollama respondeu, mas falta um modelo conversacional GGUF local. Prepare um modelo uma vez com internet.":assistantStatus?.engine?.result==="not-installed"?"Instale Ollama e um modelo uma única vez via Preparar-IA-Offline.cmd. Depois, o Plan-B prepara o motor automaticamente se a opção estiver marcada.": "Se a preparação não concluiu, tente Iniciar IA local ou consulte Diagnóstico. Nenhum download ou acesso à nuvem é feito pelo Plan-B nesta preparação."}</span>}
          </div>
        </details>
        {assistantStatus?.resources&&<details className="net-strip" style={{display:"block"}}>
          <summary className="small" style={{cursor:"pointer"}}>Recursos do computador · RAM livre {(assistantStatus.resources.memoryFreeMiB/1024).toFixed(1)} GiB · CPU {assistantStatus.resources.cpuPercent==null?"aguardando amostra":assistantStatus.resources.cpuPercent+"%"}</summary>
          <div style={{display:"grid",gap:6,marginTop:8}}>
            <label className="small">RAM do sistema: {assistantStatus.resources.memoryUsedPercent??"—"}% usada de {(assistantStatus.resources.memoryTotalMiB/1024).toFixed(1)} GiB</label>
            {assistantStatus.resources.memoryUsedPercent!=null&&<progress value={assistantStatus.resources.memoryUsedPercent} max={100} style={{width:"100%"}}/>}
            <label className="small">CPU do sistema: {assistantStatus.resources.cpuPercent??"—"}%</label>
            {assistantStatus.resources.cpuPercent!=null&&<progress value={assistantStatus.resources.cpuPercent} max={100} style={{width:"100%"}}/>}
            <span className="small muted">Servidor Plan-B: {assistantStatus.resources.serverRssMiB} MiB de RAM (não inclui Ollama). Disco livre da pasta de dados: {assistantStatus.resources.diskFreeMiB==null?"indisponível":(assistantStatus.resources.diskFreeMiB/1024).toFixed(1)+" GiB"}. Amostra: {new Date(assistantStatus.resources.at).toLocaleTimeString("pt-BR")}.</span>
            {!!assistantStatus.resources.pressure.length&&<span className="small" role="status">Pressão detectada: {assistantStatus.resources.pressure.map(p=>(({memory:"RAM",disk:"disco",cpu:"CPU"} as Record<string,string>)[p]??p)).join(", ")}. A recuperação automática fica suspensa se houver pressão no momento da tentativa.</span>}
          </div>
        </details>}
        <details className="net-strip" style={{display:"block"}}>
          <summary className="small" style={{cursor:"pointer"}}>Desempenho da IA local {assistantStatus?.latestPerformance?.metrics?.tokensPerSecond!=null?"· "+assistantStatus.latestPerformance.metrics.tokensPerSecond.toFixed(1)+" tokens/s":""}</summary>
          <div style={{display:"grid",gap:8,marginTop:8}}>
            {assistantStatus?.latestPerformance?<div className="panel" style={{padding:10,display:"grid",gap:4}}>
              <strong>Última resposta local · {assistantStatus.latestPerformance.model}</strong>
              <span className="small">Tempo no servidor Plan-B: {seconds(assistantStatus.latestPerformance.elapsedMs)} · Motor Ollama: {seconds(assistantStatus.latestPerformance.metrics?.totalMs)}</span>
              <span className="small">Carregamento: {seconds(assistantStatus.latestPerformance.metrics?.loadMs)} · Geração: {seconds(assistantStatus.latestPerformance.metrics?.generationMs)}</span>
              <span className="small">Tokens de entrada: {assistantStatus.latestPerformance.metrics?.promptTokens??"—"} · Saída: {assistantStatus.latestPerformance.metrics?.outputTokens??"—"} · Velocidade: {assistantStatus.latestPerformance.metrics?.tokensPerSecond==null?"indisponível":assistantStatus.latestPerformance.metrics.tokensPerSecond.toFixed(1)+" tokens/s"}</span>
              <span className="small muted">{new Date(assistantStatus.latestPerformance.at).toLocaleTimeString("pt-BR")} · Métricas do motor quando fornecidas; não incluem comandos simples nem Claude.</span>
            </div>:<span className="small muted">Converse com a IA local para medir a resposta, sem pergunta adicional.</span>}
            <button className="chip" type="button" disabled={checkingPerformance||state==="thinking"} onClick={()=>void refreshPerformance()}>{checkingPerformance?"Consultando…":"Atualizar modelos em memória"}</button>
            {performanceError&&<span role="alert" className="small">{performanceError}</span>}
            {performanceView&&<>
              <strong className="small">Modelos GGUF em memória · {new Date(performanceView.at).toLocaleTimeString("pt-BR")}</strong>
              {performanceView.loaded.state==="unavailable"?<span className="small muted">Ollama não retornou a lista de modelos carregados.</span>:!performanceView.loaded.models.length?<span className="small muted">Nenhum modelo GGUF local confirmado em memória nesta amostra.</span>:performanceView.loaded.models.map(m=><div key={m.name} className="panel" style={{padding:8}}><strong>{m.name}</strong><div className="small">Tamanho carregado: {gib(m.sizeBytes)} · VRAM informada: {gib(m.vramBytes)} · Contexto: {m.contextTokens??"—"} tokens</div></div>)}
              <span className="small muted">Tamanho e VRAM informados por Ollama; não são medição de RAM do sistema. A lista pode mudar após a amostra.</span>
              {!!performanceView.recent.length&&<details><summary className="small">Respostas recentes desta sessão ({performanceView.recent.length}/12)</summary>{performanceView.recent.map((r,i)=><div key={r.at+"-"+i} className="small" style={{padding:"4px 0"}}>{r.model} · {seconds(r.elapsedMs)} · {r.metrics?.tokensPerSecond==null?"velocidade indisponível":r.metrics.tokensPerSecond.toFixed(1)+" tokens/s"}</div>)}</details>}
            </>}
            <span className="small muted">Só números de desempenho e nome do modelo, mantidos em memória até fechar o servidor. Nenhum conteúdo de conversa neste diagnóstico.</span>
          </div>
        </details>
        <details className="net-strip" style={{display:"block"}}>
          <summary className="small" style={{cursor:"pointer"}}>Comparar modelos locais</summary>
          <div style={{display:"grid",gap:8,marginTop:8}}>
            <span className="small muted">Escolha até três modelos já instalados. Um exercício fictício igual por modelo mede cinco acertos objetivos, tempo e tokens/s; não é avaliação geral de inteligência. O teste pode carregar modelos e consumir RAM por até cerca de três minutos. Não usa suas conversas nem a nuvem.</span>
            {assistantStatus?.models.map(m=><label key={m.name} className="small"><input type="checkbox" checked={validBenchmarkModels.includes(m.name)} disabled={benchmarkBusy||state==="thinking"||!validBenchmarkModels.includes(m.name)&&validBenchmarkModels.length>=3} onChange={e=>setBenchmarkModels(old=>e.target.checked?[...old.filter(x=>assistantStatus?.models.some(a=>a.name===x)),m.name]:old.filter(x=>x!==m.name))}/> {m.name}</label>)}
            {!assistantStatus?.models.length&&<span className="small muted">Nenhum modelo conversacional local verificado.</span>}
            <button className="chip" type="button" disabled={benchmarkBusy||state==="thinking"||!validBenchmarkModels.length} onClick={()=>void runBenchmark()}>{benchmarkBusy?"Comparando modelos em sequência…":"Executar comparação local"}</button>
            {benchmarkBusy&&<button className="chip" type="button" onClick={()=>benchmarkAbort.current?.abort()}>Cancelar comparação</button>}
            {benchmarkError&&<span role="status" className="small">{benchmarkError}</span>}
            {benchmarkResult&&<div style={{display:"grid",gap:6}}>
              <strong className="small">Resultado · exercício {benchmarkResult.id} · {new Date(benchmarkResult.at).toLocaleTimeString("pt-BR")}</strong>
              {benchmarkResult.rows.map(row=><div key={row.model} className="panel" style={{padding:8,display:"grid",gap:4}}>
                <strong>{row.model}</strong>
                {row.status==="completed"?<>
                  <span className="small">Acertos: {row.score}/{row.total} · Formato JSON: {row.formatValid?"válido":"incompleto ou inválido"}{row.truncated?" · truncado":""}</span>
                  <progress max={row.total??5} value={row.score??0} style={{width:"100%"}}/>
                  <span className="small">Tempo no servidor: {seconds(row.elapsedMs)} · Velocidade: {row.metrics?.tokensPerSecond==null?"indisponível":row.metrics.tokensPerSecond.toFixed(1)+" tokens/s"}</span>
                  <span className="small muted">Carregamento: {seconds(row.metrics?.loadMs)} · Geração: {seconds(row.metrics?.generationMs)}</span>
                </>:<span className="small muted">{row.status==="skipped"?"Não executado: pressão de recursos":"Não concluído: motor indisponível ou tempo excedido"}</span>}
              </div>)}
              <span className="small muted">Uma amostra por modelo; cache, modelos já carregados e hardware podem afetar os tempos. Não muda automaticamente o modelo escolhido nem salva as respostas do exercício.</span>
            </div>}
          </div>
        </details>
        <details className="net-strip" style={{display:"block"}}>
          <summary style={{cursor:"pointer"}}><strong>Claude na nuvem</strong> · {cloudStatus?.configured?(cloudStatus.mode==="online"?"credencial verificada":"pausado, modo offline"):"não conectado"}</summary>
          <div style={{display:"grid",gap:8,marginTop:8}}>
            <span className="small muted">Use uma chave de API própria da Anthropic. Assinaturas Netlify/Claude não garantem créditos de API. A credencial fica somente na memória do servidor até desconectar, bloquear o acesso local ou fechar o programa.</span>
            {!cloudStatus?.configured&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              <input ref={cloudKeyRef} className="input" type="password" autoComplete="off" aria-label="Chave de API Claude" placeholder="Chave de API Claude" disabled={cloudBusy||cloudStatus?.mode!=="online"||state==="thinking"}/>
              <button className="chip" type="button" disabled={cloudBusy||cloudStatus?.mode!=="online"||state==="thinking"} onClick={()=>void connectCloud()}>{cloudBusy?"Verificando…":"Conectar e verificar"}</button>
              <a className="chip" href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener noreferrer">Gerenciar chave ↗</a>
            </div>}
            {cloudStatus?.configured&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              <select className="input" aria-label="Modelo Claude online" value={cloudModel} disabled={cloudStatus.mode!=="online"||state==="thinking"} onChange={e=>setCloudModel(e.target.value)}>{cloudStatus.models.map(m=><option key={m} value={m}>{CLAUDE_LABEL[m]??m}</option>)}</select>
              <button className="chip" type="button" disabled={cloudBusy||state==="thinking"} onClick={()=>void disconnectCloud()}>Desconectar chave</button>
            </div>}
            {cloudError&&<span className="small" role="alert">{cloudError}</span>}
          </div>
        {engine==="cloud"&&<label className="small"><input type="checkbox" checked={includeRecent} disabled={state==="thinking"} onChange={e=>setIncludeRecent(e.target.checked)}/> Incluir até 6 mensagens de trocas Claude anteriores (opcional)</label>}
        <span className="small muted">{engine==="cloud"?"Claude recebe a pergunta cuja transmissão você confirmar. Não acessa nem altera automaticamente seus arquivos, perfil ou registros locais.":"Modo IA local: nenhuma pergunta é encaminhada à nuvem. Conectores online são independentes."} Netlify permanece separado.</span>
        </details>
        <div className="net-strip nucleo-conversation-controls"><strong>Preferências da conversa</strong><div className="nucleo-settings-actions">{chatControls}</div></div>
        <AutoControlPanel active={settingsOpen} />
        <ConversationArchivePanel />
        <AISetupPanel />
        <LocalAiPanel />
        <details className="net-strip" style={{display:"block"}}><summary style={{cursor:"pointer"}}><Cpu size={14}/> <strong>Núcleo · Memória pessoal</strong></summary><PersonalRecall/></details>
      </section> : <div className={`net-strip ${net.online ? "is-on" : "is-off"}`}>
        {isAndroid?<><span className="live-dot"/> <strong>Android · Núcleo local</strong> · voz pelo serviço do telefone</>:net.online ? <><span className="live-dot" /> <strong>Online</strong> · IA completa ({MODEL_LABEL[activeModel]}){settings.webSearch && <span className="muted"> · <Globe size={11} /> internet</span>}</>
          : <><WifiOff size={13} /> <strong>Offline</strong> · {isDesktop ? "Desktop local: comandos simples, banco no computador" : "modo local: comandos simples, sincroniza quando a internet voltar"}{net.reason === "login" ? " (entre de novo na sua conta Netlify)" : ""}</>}
        <div className="spacer" />
        {net.online && (
          <div className="seg seg-xs" title="Modelo de IA">
            {(["maximo", "equilibrado", "rapido"] as const).map((k) => (
              <button key={k} className={activeModel === k ? "on" : ""} onClick={() => setModel(k === settings.model ? "" : k)}>{{ maximo: "Máximo", equilibrado: "Equilibrado", rapido: "Rápido" }[k]}</button>
            ))}
          </div>
        )}
      </div>}
      <div className="nucleo-list" ref={listRef} hidden={desktopHost && settingsOpen}>
        {msgs === null && <div className="muted pad">Carregando conversa…</div>}
        {msgs?.length === 0 && (
          <div className="suggestions">
            <div className="kicker">Experimente dizer</div>
            {(isAndroid?["Olá","Buscar memória","O que conversamos sobre Plan-B?","Minhas tarefas"]:SUGGESTIONS).slice(0, compact ? 4 : 6).map((s) => (
              <button key={s} className="suggestion" disabled={state==="listening"||state==="thinking"} onClick={() => send(s)}><Wand2 size={14} /> {s}</button>
            ))}
          </div>
        )}
        {msgs?.map((m) => <Bubble key={m.id} m={m} onRate={rate} onUndo={undoLocal} onSpeak={playResponse} onOpenSource={openMemorySource} />)}
        {confirmed.length > 0 && <div className="bubble bubble-assistant" aria-live="polite">
          <strong className="small">Ações da execução</strong>
          <ul className="live-events">{confirmed.map(e => <li key={e.seq} className={e.status !== "confirmed" ? "event-failed" : ""}>{e.status === "blocked" ? "Bloqueado" : e.status === "failed" ? "Falhou" : "Confirmado"} · {e.summary}</li>)}</ul>
        </div>}
        {state === "thinking" && (
          <div className="bubble bubble-assistant live">
            {live && live.steps.length > 0 && (
              <ul className="live-steps">
                {live.steps.slice(-6).map((s, i, a) => <li key={s.at + s.label} className={i === a.length - 1 && !live.partial ? "now" : ""}>{s.label}</li>)}
              </ul>
            )}
            {live?.partial ? <Markdown text={live.partial} /> : (
              <div className="thinking-row">
                <span className="dots"><span /><span /><span /></span>
                {live?.thinking ? <span className="thought">{live.thinking.slice(-160)}</span> : <span className="muted small">{live?.status === "queued" ? "Preparando…" : "Pensando…"}</span>}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="nucleo-input">
        <div className="nucleo-status">
          <Orb state={state} size={18} offline={!net.online} />
          <span className="grow ellipsis">{status}</span>
          <label className="small" title="Define o que o Núcleo pode executar nesta mensagem; o histórico continua sendo registrado.">
            Permissão: <select className="input" aria-label="Permissão desta mensagem" value={permission} disabled={state === "thinking"} onChange={e=>{const mode=parsePermission(e.target.value);if(mode){permissionRef.current=mode;setPermission(mode);}}}>
              <option value="consulta">Consultar</option>
              <option value="organizar">Organizar</option>
              {net.online && <option value="administrar">Administrar (só esta mensagem)</option>}
            </select>
          </label>
          {desktopHost ? <>
            {assistantGenerating&&<button className="chip" type="button" onClick={()=>assistantAbort.current?.abort()}>Cancelar geração</button>}
            {benchmarkBusy&&<button className="chip" type="button" onClick={()=>benchmarkAbort.current?.abort()}>Cancelar comparação</button>}
          </> : chatControls}
        </div>
        {files.length > 0 && (
          <div className="pending-files">
            {files.map((f, i) => (
              <span key={i} className="pending-file">
                {f.preview ? <img src={f.preview} alt="" /> : <FileText size={14} />}
                <span className="ellipsis">{f.name}</span>
                <button className="icon-btn xs" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label="Remover"><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        {isAndroid&&voiceError&&<p role="alert" className="small danger voice-disclosure">{voiceError}</p>}
        {isAndroid&&<p className="small muted voice-disclosure">Microfone: reconhecimento do Android, que pode usar internet. Permita o microfone ao tocar. Voz: síntese local em português, se instalada. A fala direta só consulta; para organizar, revise e envie.</p>}
        {isAndroid&&<details className="small" data-testid="android-model-panel"><summary>IA generativa experimental</summary><p className="muted">Requer serviço compatível com Ollama no próprio Android (127.0.0.1:11434) e modelo instalado. Não vem com modelo; não usa o PC. Confirme a consulta e revise todo o contexto antes de enviar. Só confie em um motor que não encaminhe dados à nuvem.</p><div style={{display:"flex",gap:6,flexWrap:"wrap"}}><button type="button" className="chip" disabled={state==="thinking"||state==="listening"||!!text.trim()} onClick={()=>{setText("IA local: modelo:tag | ");permissionRef.current="consulta";setPermission("consulta");}}>Perguntar ao modelo</button><button type="button" className="chip" disabled={state==="thinking"||state==="listening"||!!text.trim()} onClick={()=>{setText("IA local com memória: modelo:tag | assunto | ");permissionRef.current="consulta";setPermission("consulta");}}>Consultar com memória</button></div></details>}
        {isAndroid&&state==="thinking"&&modelAbort.current&&<button type="button" className="chip" onClick={()=>modelAbort.current?.abort()}>Cancelar consulta IA</button>}
        {isAndroid&&<button type="button" className="chip" data-testid="memory-query-help" disabled={state==="thinking"||state==="listening"||!!text.trim()} onClick={()=>{setText("Buscar memória: ");permissionRef.current="consulta";setPermission("consulta");}}>Buscar na memória</button>}
        <form className="nucleo-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <button type="button" disabled={state==="thinking"} className={`mic ${state === "listening" ? "mic-on" : ""}`} onClick={toggleMic} aria-label={state === "listening" ? "Parar de ouvir" : "Falar"}>
            {state === "listening" ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
          {!isAndroid&&<button type="button" className="attach" onClick={() => fileRef.current?.click()} aria-label="Anexar foto, PDF ou arquivo" title="Anexar foto, PDF ou texto"><Paperclip size={17} /></button>}
          <input ref={fileRef} type="file" hidden multiple accept="image/*,application/pdf,text/*,.md,.csv,.json,.txt" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
          <textarea
            aria-label="Escrever mensagem ao Núcleo"
            value={text}
            rows={1}
            placeholder={isAndroid?"Fale ou escreva ao Núcleo…":isDesktop ? (engine==="cloud"?"Pergunte ao Claude online ou dê um comando…":"Pergunte à IA local ou dê um comando…") : net.online ? (compact || window.innerWidth < 700 ? "Fale, escreva ou anexe…" : "Diga, escreva, cole uma imagem ou anexe um arquivo…") : "Sem internet: gastei, lembre de, anote…"}
            disabled={state==="listening"} onChange={(e) => setText(e.target.value)}
            onPaste={(e) => { const imgs = Array.from(e.clipboardData.files); if (imgs.length) { e.preventDefault(); addFiles(imgs); } }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }}
          />
          <button className="send" disabled={(!text.trim() && !files.length) || state === "listening" || state === "thinking" || (isDesktop && benchmarkBusy)} aria-label="Enviar"><Send size={17} /></button>
        </form>
      </div>
    </div>
  );
}



