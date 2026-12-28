import {useEffect,useRef,useState} from "react";
import {Cpu} from "lucide-react";
import {api} from "../api";
type Folder={id:string;path:string;state:"ready"|"missing"|"blocked"};
type ReadinessStep={id:string;state:string;next:string};
type StartupReadiness={state:string;checkedAt:string|null;steps:ReadinessStep[];autoStart:boolean;engineResult:string|null};
type Readiness={checkedAt:string;steps:ReadinessStep[];startup:StartupReadiness};
type Report={readiness?:Readiness;platform:string;arch:string;cores:number;ramTotalMiB:number;ramFreeMiB:number;diskFreeMiB:number|null;ollama:{status:string;models:{name:string;size:number}[]};voice:{ready:boolean;source?:string;ffmpegSource?:string;files:{name:string;found:boolean}[]};folders?:Folder[];documents?:{pdfText:boolean;imageOcr:boolean;pdfOcr:boolean};advisories:string[]};
const folderLabels={ready:"Disponível",missing:"Ausente",blocked:"Bloqueada ou redirecionada"};
export default function AISetupPanel(){
 const [open,setOpen]=useState(false);
 const [r,setR]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 async function check(prepare=false){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{
   if(prepare)await api.post("/api/ai-setup/prepare-folders",{confirmed:true});
   setR(await api.get<Report>("/api/ai-setup"));
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível verificar.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <details className="net-strip" style={{display:"block"}} onToggle={e=>{setOpen(e.currentTarget.open);if(e.currentTarget.open&&!r&&!lock.current)void check();}}>
  <summary style={{cursor:"pointer"}}><Cpu size={14}/> <strong>Preparação local · IA, voz e documentos</strong></summary>
  <div style={{display:"grid",gap:10,marginTop:10}}>
   <p className="small muted">Verificação e preparação assistida dos componentes locais. Downloads exigem confirmação.</p>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" disabled={busy} onClick={()=>void check()}>{busy?"Verificando…":"Atualizar diagnóstico"}</button>
    <button className="btn" disabled={busy} onClick={()=>void check(true)}>Preparar pastas locais</button>
   </div>
   {error&&<p role="alert">{error}</p>}
   {r?.readiness&&<ReadinessPanel readiness={r.readiness}/>}
   {open&&<ModelPreparationPanel onReady={()=>void check()}/>}
   {r&&<>
    <div className="panel" style={{display:"grid",padding:10,gap:5}}>
     <strong>Recursos do computador</strong><span>{r.platform} · {r.arch} · {r.cores} núcleos lógicos</span><span>RAM livre: {(r.ramFreeMiB/1024).toFixed(1)} de {(r.ramTotalMiB/1024).toFixed(1)} GiB</span><span>Disco livre na unidade Plan-B: {r.diskFreeMiB===null?"indisponível":(r.diskFreeMiB/1024).toFixed(1)+" GiB"}</span>
     {r.advisories.map(a=><span className="small muted" key={a}>{a}</span>)}
    </div>
    {r.folders&&<div className="panel" style={{display:"grid",padding:10,gap:5}}>
     <strong>Pastas da instalação</strong>
     {r.folders.map(f=><div key={f.id} style={{display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><code className="small">{f.path}</code><span className="small" role="status">{folderLabels[f.state]}</span></div>)}
     {r.folders.some(f=>f.state==="blocked")&&<span className="small" role="alert">Revise a pasta bloqueada no Windows. O Plan-B não segue redirecionamentos nem substitui arquivos existentes.</span>}
    </div>}
    <div className="panel" style={{padding:10,display:"grid",gap:5}}>
     <strong>Ollama</strong><span>{r.ollama.status==="models-found"?"Modelos GGUF detectados":r.ollama.status==="no-local-models"?"Serviço responde, mas não encontrou modelo local compatível":"Serviço indisponível ou resposta inválida"}</span>
     {r.ollama.models.map(m=><span className="small" key={m.name}>{m.name} · {(m.size/1024/1024).toFixed(0)} MiB em disco</span>)}
     <a href="https://ollama.com/download/windows" target="_blank" rel="noreferrer">Instalação oficial do Ollama</a><a href="https://docs.ollama.com/faq" target="_blank" rel="noreferrer">Configurar somente local e reiniciar</a>
    </div>
    <div className="panel" style={{padding:10,display:"grid",gap:5}}>
     <strong>Voz local · {r.voice.ready?"arquivos encontrados":"preparação pendente"}</strong>
     {r.voice.files.map(f=><span key={f.name}>{f.name} — {f.found?"Encontrado":"Ausente ou inválido"}</span>)}
     {r.voice.ffmpegSource==="managed"&&<span className="small">FFmpeg preparado pelo Plan-B · série 8.1 (Windows x64)</span>}
     {r.voice.source==="managed"&&<span className="small">Whisper preparado pelo Plan-B · b5907 (CPU x64)</span>}
     <p className="small muted">Prepare Whisper e FFmpeg portáteis pelo painel acima ou instale os executáveis oficiais e DLLs em Dados/Voz. O modelo multilíngue pode ser preparado pelo catálogo acima.</p>
     <a href="https://github.com/ggml-org/whisper.cpp/releases" target="_blank" rel="noreferrer">Whisper.cpp</a><a href="https://ffmpeg.org/download.html" target="_blank" rel="noreferrer">FFmpeg</a><a href="https://huggingface.co/ggerganov/whisper.cpp/tree/main" target="_blank" rel="noreferrer">Modelo ggml-base.bin multilíngue</a>
    </div>
    {r.documents&&<div className="panel" style={{padding:10,display:"grid",gap:6}}>
     <strong>Motores de documentos</strong>
     {([["PDF — texto",r.documents.pdfText],["OCR — imagem",r.documents.imageOcr],["OCR — PDF",r.documents.pdfOcr]] as const).map(([label,available])=><div key={label} style={{display:"flex",justifyContent:"space-between",gap:8}}><span>{label}</span><span className="small">{available?"Motor encontrado":"Pendente"}</span></div>)}
     <span className="small muted">Coloque o Poppler completo em Dados/Documentos/Poppler/bin e o Tesseract em Dados/Documentos/Tesseract. Prepare os idiomas OCR pelo catálogo acima. Atualize o diagnóstico após terminar a cópia; não é necessário reiniciar para detectar motores portáteis.</span>
    </div>}
    <p className="small muted">A presença dos arquivos não comprova autenticidade, idiomas instalados, funcionamento dos motores ou isolamento de nuvem. Execute apenas componentes confiáveis. Feche o servidor Desktop antes dos testes de inferência no Launcher.</p>
   </>}
  </div>
 </details>;
}

const readinessNames:Record<string,string>={folders:"Pastas locais",ollama:"Serviço Ollama",models:"Catálogo GGUF", "voice-engines":"Motores de voz","voice-data":"Modelo de voz","pdf-text":"Leitura de PDF","image-ocr":"OCR de imagem","pdf-ocr":"OCR de PDF","ocr-data":"Idiomas OCR portáteis"};
const readinessLabels:Record<string,string>={detected:"Detectado",missing:"Pendente de preparação",blocked:"Destino bloqueado",different:"Tamanho divergente",starting:"Inicializando",unavailable:"Serviço sem resposta",unknown:"Não confirmado"};
const readinessActions:Record<string,string>={"prepare-folders":"Preparar pastas locais (acima).","install-ollama":"Usar instalação assistida oficial do Ollama.","start-ollama":"Usar Preparar motor local e atualizar o diagnóstico.","prepare-model":"Preparar um modelo local confirmado.","install-voice":"Preparar Whisper e FFmpeg pelo catálogo acima.","prepare-data":"Usar Dados de voz e idiomas OCR.","install-documents":"Instalar os motores de documentos confiáveis."};
function ReadinessPanel({readiness}:{readiness:Readiness}){
 const startup=readiness.startup,detected=readiness.steps.filter(s=>s.state==="detected").length;
 return <section className="panel" aria-label="Prontidão do ambiente local" style={{padding:10,display:"grid",gap:7}}>
  <strong>Prontidão do ambiente local</strong>
  <span className="small" role="status">{detected} de {readiness.steps.length} etapas detectadas · {new Date(readiness.checkedAt).toLocaleString()}</span>
  <progress aria-label="Etapas detectadas" value={detected} max={readiness.steps.length} style={{width:"100%"}}/>
  {startup.state==="completed"?<span className="small">Verificação automática na abertura: {startup.steps.filter(s=>s.state==="detected").length} de {startup.steps.length} etapas detectadas às {new Date(startup.checkedAt!).toLocaleTimeString()}. Início automático do Ollama: {startup.autoStart?"habilitado":"desabilitado"}.</span>:<span className="small">{startup.state==="checking"?"Verificação de abertura em andamento.":startup.state==="skipped"?"A abertura não solicitou verificação automática neste ambiente.":startup.state==="cancelled"?"Verificação de abertura interrompida.":"Verificação de abertura não concluída; atualize o diagnóstico."}</span>}
  {readiness.steps.map(s=><div key={s.id} style={{display:"grid",gap:2}}><div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><span>{readinessNames[s.id]??s.id}</span><span className="small" style={{color:s.state==="blocked"?"var(--danger, #c55)":undefined}}>{readinessLabels[s.state]??"Não confirmado"}</span></div>{s.state!=="detected"&&<span className="small muted">{s.state==="blocked"?"Revise o destino bloqueado no Windows; não será substituído.":s.state==="different"?"Confira a integridade do arquivo existente; ele não será substituído automaticamente.":readinessActions[s.next]}</span>}</div>)}
  <span className="small muted">Detecção não é teste funcional, verificação de hash ou confirmação de modelo conversacional. Nenhum download ou execução dos motores de voz/OCR é iniciado pelo diagnóstico.</span>
 </section>;
}

type Starter={name:string;label:string;estimatedBytes:number;recommendedFreeGiB:number};
type Storage={state:"unknown"|"measured";freeMiB:number|null;reason:string|null};
type Job={id:string;model:string;state:string;phase:string;layer:string|null;completedBytes:number|null;totalBytes:number|null;error:string|null;storage:Storage|null};
type InstallerJob={id:string;state:string;version:string|null;size:number|null;received:number;error:string|null};
type InstallerStatus={supported:boolean;active:boolean;job:InstallerJob|null};
type ComponentAsset={id:string;label:string;name:string;version:string;size:number;sha256:string;destination:string;state:"present"|"missing"|"blocked"};
type ComponentBatch={id:string;action:"download"|"verify";state:string;current:string|null;received:number;total:number;error:string|null;items:{asset:string;state:string;received:number;total:number;error:string|null}[]};
type ComponentStatus={batch?:ComponentBatch|null;supported:boolean;active:boolean;assets:ComponentAsset[];job:{id:string;asset:string;action:string;state:string;received:number;total:number;error:string|null}|null};
type EngineCheckStatus={supported:boolean;active:boolean;probes:{id:string;label:string;destination:string;availability:"available"|"missing"|"blocked";reason:string|null}[];job:{id:string;state:string;startedAt:string;finishedAt:string|null;steps:{id:string;state:string;reason:string|null}[]}|null};
type WhisperStatus={supported:boolean;active:boolean;package:{state:string;version:string;downloadBytes:number;installedBytes:number;destination:string;sha256:string;license:string;source:string};job:{id:string;action:"download"|"verify";state:string;received:number;total:number;error:string|null}|null};
type Preparation={ffmpeg?:WhisperStatus;whisper?:WhisperStatus;engineCheck?:EngineCheckStatus;components:ComponentStatus;installer:InstallerStatus;models:Starter[];active:boolean;job:Job|null;mode:"online"|"offline";busy:boolean;engine:{installed:boolean;starting:boolean;managed:boolean;result:string}};
function ModelPreparationPanel({onReady}:{onReady:()=>void}){
 const [data,setData]=useState<Preparation|null>(null),[chosen,setChosen]=useState(""),[pending,setPending]=useState(false),[error,setError]=useState("");
 const [storage,setStorage]=useState<Storage|null>(null),[allowUnknownStorage,setAllowUnknownStorage]=useState(false);
 const action=useRef(false),revision=useRef(0),acknowledged=useRef(""),componentAck=useRef(""),whisperAck=useRef(""),ffmpegAck=useRef(""),lastEngineStarting=useRef(false),ready=useRef(onReady);
 ready.current=onReady;
 const path="/api/ai-setup/model-download";
 useEffect(()=>{
  let live=true,reading=false;
  async function refresh(){
   if(reading||action.current||!live)return;
   reading=true;const at=revision.current;
   try{
    const result=await api.get<Preparation>(path);
    if(live&&at===revision.current&&!action.current){setData(result);setChosen(prev=>prev||result.models[0]?.name||"");}
   }catch(e){if(live&&at===revision.current)setError(e instanceof Error?e.message:"Não foi possível consultar a preparação.");}
   finally{reading=false;}
  }
  void refresh();const timer=window.setInterval(refresh,1500);window.addEventListener("pb:desktop-mode",refresh);
  return()=>{live=false;window.clearInterval(timer);window.removeEventListener("pb:desktop-mode",refresh);};
 },[]);
 useEffect(()=>{
  const j=data?.job;
  if(j&&["ready","already-installed"].includes(j.state)&&acknowledged.current!==j.id){
   acknowledged.current=j.id;ready.current();window.dispatchEvent(new Event("pb:model-prepared"));
  }
  const c=data?.components?.job;
  if(c?.state==="installed"&&componentAck.current!==c.id){componentAck.current=c.id;ready.current();window.dispatchEvent(new Event("pb:model-prepared"));}
  const w=data?.whisper?.job;
  if(w?.state==="installed"&&whisperAck.current!==w.id){whisperAck.current=w.id;ready.current();window.dispatchEvent(new Event("pb:model-prepared"));}
  const f=data?.ffmpeg?.job;
  if(f?.state==="installed"&&ffmpegAck.current!==f.id){ffmpegAck.current=f.id;ready.current();window.dispatchEvent(new Event("pb:model-prepared"));}
  const batch=data?.components?.batch;
  if(batch&&!data?.components.active&&batch.items.some(i=>i.state==="installed")&&componentAck.current!==batch.id){componentAck.current=batch.id;ready.current();window.dispatchEvent(new Event("pb:model-prepared"));}
 },[data]);
 const selected=data?.models.find(m=>m.name===chosen),job=data?.job;
 const engine=data?.engine,installer=data?.installer,ij=installer?.job;
 useEffect(()=>{
  if(!engine)return;
  if(lastEngineStarting.current&&!engine.starting)ready.current();
  lastEngineStarting.current=engine.starting;
 },[engine?.starting]);
 const installBlocked=!!installer?.active||["opening","opened","launch-uncertain"].includes(ij?.state??"");
 const engineLabels:Record<string,string>={idle:"Motor não verificado nesta sessão","installation-pending":"Conclua a instalação assistida antes de iniciar o motor",external:"Ollama externo responde",running:"Ollama iniciado pelo Plan-B",checking:"Verificando motor…",starting:"Iniciando motor…","not-installed":"Instalação do Ollama não encontrada","port-in-use":"Porta do motor ocupada",unresponsive:"Motor sem resposta",exited:"Motor encerrado",failed:"Não foi possível preparar o motor"};
 useEffect(()=>{setStorage(null);setAllowUnknownStorage(false);},[engine?.result,engine?.managed,chosen]);
 const storageMessage=(s:Storage)=>s.state==="measured"&&s.freeMiB!==null?`${(s.freeMiB/1024).toFixed(2)} GiB livres — medição no destino esperado do motor gerenciado.`:s.reason==="external"?"O Ollama externo não informa a unidade de modelos ao Plan-B.":s.reason==="redirected"?"Destino redirecionado; não foi possível confirmar a unidade.":"Não foi possível confirmar a unidade de modelos.";
 async function verifyStorage(){
  await perform(async()=>{setStorage(await api.get<Storage>("/api/ai-setup/model-storage"));return api.get<Preparation>(path);});
 }
 async function prepareEngine(){
  if(!window.confirm("Preparar somente o serviço Ollama já instalado? Isso não solicita modelos nem executa instaladores."))return;
  await perform(async()=>{setStorage(null);await api.post("/api/nucleo-assistant/engine-start",{confirmed:true});return api.get<Preparation>(path);});
 }
 async function perform(fn:()=>Promise<Preparation>){
  if(action.current)return;
  action.current=true;revision.current++;setPending(true);setError("");
  try{setData(await fn());}catch(e){setError(e instanceof Error?e.message:"Não foi possível executar a preparação.");}
  finally{revision.current++;action.current=false;setPending(false);}
 }
 async function mode(next:"online"|"offline"){
  if(!window.confirm(next==="online"?"Ativar os serviços online do Plan-B para permitir a preparação? O modo online também permite outros conectores autorizados. Nenhum modelo será baixado sem confirmação.":"Voltar ao modo offline? Uma transferência ou verificação em andamento será interrompida. Se o instalador gráfico já foi aberto, conclua ou cancele na própria janela."))return;
  await perform(async()=>{await api.post("/api/desktop-mode",{mode:next,confirmed:true});window.dispatchEvent(new Event("pb:desktop-mode"));return api.get<Preparation>(path);});
 }
 async function start(){
  if(!selected||data?.mode!=="online"||data.busy||data.active||installBlocked)return;
  if(!window.confirm("Solicitar ao Ollama o modelo "+selected.name+" (aprox. "+(selected.estimatedBytes/1e9).toFixed(2)+" GB)? Recomenda-se "+selected.recommendedFreeGiB+" GiB livres na unidade onde o Ollama armazena os modelos. Se a tag já existir, não será atualizada. O Ollama poderá acessar a internet."+(allowUnknownStorage?" Você autorizou continuar se a unidade não puder ser medida.":" A transferência será bloqueada se a unidade não puder ser medida.")))return;
  await perform(()=>api.post<Preparation>(path,{action:"start",model:selected.name,confirmed:true,allowUnknownStorage}));
  setAllowUnknownStorage(false);
 }
 async function cancel(){
  if(!job||!data?.active||!window.confirm("Interromper a solicitação de preparação? O Ollama poderá manter arquivos parciais ou compartilhados."))return;
  await perform(()=>api.post<Preparation>("/api/ai-setup/model-cancel",{id:job.id,confirmed:true}));
 }
 const labels:Record<string,string>={preparing:"Preparando o serviço local…",running:"Preparação em andamento",cancelling:"Interrompendo solicitação…",cancelled:"Solicitação interrompida. O Ollama pode manter arquivos parciais ou compartilhados.",failed:"Preparação não concluída",ready:"Modelo encontrado no catálogo e declarado conversacional local.", "already-installed":"Modelo já encontrado no catálogo; nenhuma atualização solicitada."};
 return <div className="panel" style={{padding:10,display:"grid",gap:8}}>
  <strong>Preparar primeiro modelo local</strong>
  <span className="small muted">Use o Ollama oficial já instalado. O download é feito pelo serviço local somente após confirmação. Não instala o Ollama, não apaga modelos e não executa inferência de teste.</span>
  {error&&<span role="alert">{error}</span>}
  {data?<><div className="small" role="status">{engineLabels[engine?.result??""]??"Verifique o motor local"}</div>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" disabled={pending||data.busy||data.active||engine?.starting||installBlocked} onClick={()=>void prepareEngine()}>Preparar motor local</button>
    <button className="btn" disabled={pending||data.active||engine?.starting||installBlocked||data.components?.active} onClick={()=>void verifyStorage()}>Verificar espaço dos modelos</button>
   </div>
   {engine&&!engine.installed&&engine.result!=="external"&&<a href="https://ollama.com/download/windows" target="_blank" rel="noreferrer">Obter instalador oficial do Ollama</a>}
   {storage&&<span className="small" role="status">{storageMessage(storage)} O espaço será verificado novamente antes de uma transferência.</span>}
   <div className="small">Modo Desktop: {data.mode==="online"?"Online":"Offline"}</div>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" disabled={pending||data.mode==="online"} onClick={()=>void mode("online")}>Permitir rede para preparar</button>
    <button className="btn" disabled={pending||data.mode==="offline"} onClick={()=>void mode("offline")}>Voltar ao modo offline</button>
   </div>
   {installer?.supported&&(!engine?.installed||ij)&&<OllamaInstallationPanel status={installer} busy={pending||data.busy||data.active||!!engine?.starting||!!engine?.managed||!!engine?.installed||engine?.result==="external"} pending={pending} online={data.mode==="online"} perform={perform}/>}
   {data.whisper?.supported&&<WhisperPreparationPanel status={data.whisper} busy={pending||data.busy||data.active||installBlocked||!!engine?.starting} pending={pending} online={data.mode==="online"} perform={perform}/>}
   {data.ffmpeg?.supported&&<FFmpegPreparationPanel status={data.ffmpeg} busy={pending||data.busy||data.active||installBlocked||!!engine?.starting} pending={pending} online={data.mode==="online"} perform={perform}/>}
   {data.engineCheck?.supported&&<EngineCheckPanel status={data.engineCheck} busy={pending||data.busy||data.active||installBlocked||!!engine?.starting} pending={pending} perform={perform}/>}
   {data.components?.supported&&<ComponentDataPanel status={data.components} busy={pending||data.busy||data.active||installBlocked||!!engine?.starting} pending={pending} online={data.mode==="online"} perform={perform}/>}
   <label className="small">Modelo inicial <select aria-label="Modelo inicial" value={chosen} disabled={pending||data.active} onChange={e=>setChosen(e.target.value)}>{data.models.map(m=><option key={m.name} value={m.name}>{m.label} — aprox. {(m.estimatedBytes/1e9).toFixed(2)} GB</option>)}</select></label>
   {selected&&<span className="small muted">Recomendação: {selected.recommendedFreeGiB} GiB livres na unidade de modelos do Ollama (pode ser diferente da unidade do Plan-B). A solicitação de download será impedida se a medição estiver abaixo da recomendação.</span>}
   {storage?.state==="measured"&&storage.freeMiB!==null&&selected&&storage.freeMiB<selected.recommendedFreeGiB*1024&&<span role="alert">Espaço medido abaixo do recomendado. Uma tag já instalada ainda pode ser verificada sem download.</span>}
   <label className="small"><input type="checkbox" checked={allowUnknownStorage} disabled={pending||data.active} onChange={e=>setAllowUnknownStorage(e.target.checked)}/> Confirmo o espaço na unidade do Ollama caso o Plan-B não consiga medi-lo; autorizo somente esta tentativa.</label>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" disabled={pending||data.mode!=="online"||data.busy||data.active||installBlocked||!selected} onClick={()=>void start()}>Baixar modelo local</button>
    {data.active&&<button className="btn" disabled={pending||job?.state==="cancelling"} onClick={()=>void cancel()}>Cancelar preparação</button>}
   </div>
   {job&&<div style={{display:"grid",gap:4}}><span role="status">{job.model} · {labels[job.state]??"Estado desconhecido"}</span>
    {job.phase==="downloading"&&data.active&&job.totalBytes!==null&&job.totalBytes>0&&<><progress aria-label="Progresso de transferência" value={job.completedBytes??undefined} max={job.totalBytes} style={{width:"100%"}}/><span className="small">Transferência atual informada pelo Ollama: {job.completedBytes===null?"aguardando início":(job.completedBytes/1e6).toFixed(1)+" MB"} de {(job.totalBytes/1e6).toFixed(1)} MB. Não representa necessariamente o download total.</span></>}
    {job.storage&&<span className="small">Pré-verificação da tentativa: {storageMessage(job.storage)}</span>}
    {data.active&&job.phase==="storage"&&<span className="small">Verificando armazenamento antes da transferência…</span>}
    {data.active&&job.phase==="verifying"&&<span className="small">Verificando o catálogo local…</span>}
    {job.error&&<span role="alert">{job.error}</span>}
   </div>}
  </>:<span className="small">Consultando estado da preparação…</span>}
 </div>;
}

const installerLabels:Record<string,string>={checking:"Consultando versão oficial…",available:"Versão oficial localizada",downloading:"Baixando instalador…",verifying:"Verificando integridade e assinatura Windows…",verified:"Instalador verificado; aguardando autorização para abrir",rechecking:"Verificando novamente…",opening:"Abrindo instalador gráfico…",opened:"Instalador gráfico aberto. Conclua ou cancele na janela do Windows.", "launch-uncertain":"A abertura não foi confirmada; confira o Windows.",cancelling:"Cancelando…",cancelled:"Preparação cancelada",failed:"Instalação assistida não concluída",finished:"Etapa gráfica encerrada pelo usuário; prepare o motor local para testar."};
function OllamaInstallationPanel({status,busy,pending,online,perform}:{status:InstallerStatus;busy:boolean;pending:boolean;online:boolean;perform:(fn:()=>Promise<Preparation>)=>Promise<void>}){
 const j=status.job,state=j?.state??"",terminal=["","finished","failed","cancelled"].includes(state);
 async function act(action:"check"|"download"|"launch"|"cancel"|"finish"){
  const prompts={check:"Consultar a versão estável do instalador oficial no GitHub? Não baixa nem executa o instalador.",download:"Baixar Ollama "+j?.version+" ("+((j?.size??0)/1e9).toFixed(2)+" GB)? O Plan-B verificará espaço, SHA-256 e assinatura do Windows. Nenhuma execução nesta etapa.",launch:"Abrir o instalador gráfico oficial verificado? Isso inicia o instalador no Windows. Conclua ou cancele na janela dele. Não haverá instalação silenciosa.",cancel:"Cancelar e descartar a preparação que ainda não foi aberta?",finish:"A janela do instalador está fechada e você terminou ou cancelou a instalação?"};
  if(!window.confirm(prompts[action]))return;
  await perform(()=>api.post<Preparation>("/api/ai-setup/ollama-installer",{action,confirmed:true,...(action==="check"?{}:{id:j?.id})}));
 }
 return <div className="panel" style={{display:"grid",gap:6,padding:10}}>
  <strong>Instalar o Ollama pelo Plan-B · Windows</strong>
  <span className="small muted">Se o motor não estiver instalado, consulte, baixe e valide o instalador oficial antes de abrir sua janela. É necessário permitir a rede e confirmar cada etapa.</span>
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
   {(terminal||state==="available")&&<button className="btn" disabled={busy||!online||status.active} onClick={()=>void act("check")}>Consultar instalador oficial</button>}
   {state==="available"&&<button className="btn" disabled={busy||!online||status.active} onClick={()=>void act("download")}>Baixar instalador oficial</button>}
   {state==="verified"&&<button className="btn" disabled={busy||!online||status.active} onClick={()=>void act("launch")}>Abrir instalador verificado</button>}
   {["checking","available","downloading","verifying","verified","rechecking","cancelling"].includes(state)&&<button className="btn" disabled={pending||state==="cancelling"} onClick={()=>void act("cancel")}>Cancelar instalação assistida</button>}
   {["opened","launch-uncertain"].includes(state)&&<button className="btn" disabled={pending||status.active} onClick={()=>void act("finish")}>Concluí ou cancelei o instalador</button>}
  </div>
  {j&&<><span role="status">{installerLabels[state]??"Estado desconhecido"}{j.version?" · "+j.version:""}{j.size!==null?" · "+(j.size/1e9).toFixed(2)+" GB":""}</span>
   {["downloading","verifying"].includes(state)&&j.size!==null&&<progress aria-label="Progresso do instalador" value={j.received} max={j.size} style={{width:"100%"}}/>}
   {j.error&&<span role="alert">{j.error}</span>}
  </>}
 </div>;
}

function WhisperPreparationPanel({status,busy,pending,online,perform}:{status:WhisperStatus;busy:boolean;pending:boolean;online:boolean;perform:(fn:()=>Promise<Preparation>)=>Promise<void>}){
 const p=status.package,j=status.job, mb=(n:number)=>(n/1e6).toFixed(2)+" MB";
 const states:Record<string,string>={missing:"Motor portátil ausente",present:"Arquivos encontrados (integridade não verificada nesta consulta)",different:"Pasta existente divergente ou incompleta; preservada",blocked:"Destino bloqueado"};
 const labels:Record<string,string>={preparing:"Verificando espaço e destino…",downloading:"Baixando pacote fixado…",verifying:"Verificando SHA-256 e arquivos…",publishing:"Publicando motor portátil…",installed:"Motor instalado e verificado nesta tentativa",verified:"Todos os arquivos correspondem ao catálogo",different:"Integridade divergente; arquivos preservados",cancelling:"Interrompendo…",cancelled:"Preparação interrompida",failed:"Preparação não concluída"};
 async function act(action:"download"|"verify"|"cancel"){
  const message=action==="download"?`Baixar Whisper.cpp ${p.version}, CPU Windows x64 (${mb(p.downloadBytes)}), da versão oficial fixada? SHA-256 do ZIP e dos 13 binários serão conferidos; serão instalados em ${p.destination}, sem substituir nada. Os binários não têm assinatura Authenticode confirmada. Esta etapa não executa os arquivos. O Visual C++ Runtime, o FFmpeg e o modelo de voz ainda podem ser necessários.`:action==="verify"?"Conferir SHA-256 dos arquivos do Whisper preparado, sem executar ou alterar os binários?":"Interromper preparação antes da publicação?";
  if(!window.confirm(message))return;
  await perform(()=>api.post<Preparation>("/api/ai-setup/whisper-portable",{action,confirmed:true,...(action==="cancel"?{id:j?.id}:{})}));
 }
 return <section className="panel" aria-label="Whisper portátil" style={{display:"grid",gap:7,padding:10}}>
  <strong>Preparar Whisper portátil · Windows x64</strong>
  <span className="small">Versão {p.version} · CPU · {mb(p.downloadBytes)} de download · {mb(p.installedBytes)} instalados · MIT</span>
  <span className="small" role="status">{states[p.state]??"Estado desconhecido"}</span>
  <code className="small">{p.destination}</code>
  <a href="https://github.com/ggml-org/whisper.cpp/releases/tag/b5907" target="_blank" rel="noreferrer">Versão oficial fixada</a>
  <span className="small muted">Sem atualização automática ou substituição. A instalação manual em Dados/Voz tem precedência. O pacote não inclui FFmpeg, modelo nem Visual C++ Runtime. Depois de preparar, use o teste funcional abaixo; a CLI não comprova transcrição.</span>
  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
   {p.state==="missing"&&<button className="btn" disabled={busy||status.active||!online} onClick={()=>void act("download")}>Preparar motor Whisper</button>}
   {p.state==="present"&&<button className="btn" disabled={busy||status.active} onClick={()=>void act("verify")}>Verificar integridade do Whisper</button>}
   {status.active&&<button className="btn" disabled={pending||j?.state==="cancelling"||j?.state==="publishing"} onClick={()=>void act("cancel")}>Cancelar preparação do Whisper</button>}
  </div>
  {j&&<><span role="status">{labels[j.state]??"Estado desconhecido"}</span><progress aria-label="Progresso do Whisper" value={j.received} max={j.total} style={{width:"100%"}}/><span className="small">{mb(j.received)} de {mb(j.total)} · {j.action==="download"?"transferidos":"lidos"}</span>{j.error&&<span role="alert">{j.error}</span>}</>}
 </section>;
}
function FFmpegPreparationPanel({status,busy,pending,online,perform}:{status:WhisperStatus;busy:boolean;pending:boolean;online:boolean;perform:(fn:()=>Promise<Preparation>)=>Promise<void>}){
 const p=status.package,j=status.job, mb=(n:number)=>(n/1e6).toFixed(2)+" MB";
 const states:Record<string,string>={missing:"Motor portátil ausente",present:"Arquivos encontrados (integridade não verificada nesta consulta)",different:"Pasta existente divergente ou incompleta; preservada",blocked:"Destino bloqueado"};
 const labels:Record<string,string>={preparing:"Verificando espaço e destino…",downloading:"Baixando pacote fixado…",verifying:"Verificando SHA-256 e arquivos…",publishing:"Publicando motor portátil…",installed:"Motor instalado e verificado nesta tentativa",verified:"Todos os arquivos correspondem ao catálogo",different:"Integridade divergente; arquivos preservados",cancelling:"Interrompendo…",cancelled:"Preparação interrompida",failed:"Preparação não concluída"};
 async function act(action:"download"|"verify"|"cancel"){
  const message=action==="download"?`Baixar FFmpeg ${p.version}, CPU Windows x64 (${mb(p.downloadBytes)}), do build fixado do distribuidor BtbN indicado pelo projeto FFmpeg? SHA-256 do ZIP, dos 8 binários e da licença serão conferidos; serão instalados em ${p.destination}, sem substituir nada. Os binários não têm assinatura Authenticode confirmada. Esta etapa não executa os arquivos. O Whisper e o modelo de voz continuam necessários para transcrever.`:action==="verify"?"Conferir SHA-256 dos arquivos do FFmpeg preparado, sem executar ou alterar os binários?":"Interromper preparação antes da publicação?";
  if(!window.confirm(message))return;
  await perform(()=>api.post<Preparation>("/api/ai-setup/ffmpeg-portable",{action,confirmed:true,...(action==="cancel"?{id:j?.id}:{})}));
 }
 return <section className="panel" aria-label="FFmpeg portátil" style={{display:"grid",gap:7,padding:10}}>
  <strong>Preparar FFmpeg portátil · Windows x64</strong>
  <span className="small">Versão {p.version} · CPU · {mb(p.downloadBytes)} de download · {mb(p.installedBytes)} instalados · LGPL-3.0</span>
  <span className="small" role="status">{states[p.state]??"Estado desconhecido"}</span>
  <code className="small">{p.destination}</code>
  <a href="https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-11-30-12-45" target="_blank" rel="noreferrer">Build mensal LGPL fixado</a>
  <span className="small muted">Sem atualização automática ou substituição. A instalação manual em Dados/Voz tem precedência. Inclui somente FFmpeg, sete DLLs e licença LGPL-3.0. Depois de preparar, use o teste funcional de conversão abaixo. A transcrição ainda requer Whisper e o modelo.</span>
  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
   {p.state==="missing"&&<button className="btn" disabled={busy||status.active||!online} onClick={()=>void act("download")}>Preparar motor FFmpeg</button>}
   {p.state==="present"&&<button className="btn" disabled={busy||status.active} onClick={()=>void act("verify")}>Verificar integridade do FFmpeg</button>}
   {status.active&&<button className="btn" disabled={pending||j?.state==="cancelling"||j?.state==="publishing"} onClick={()=>void act("cancel")}>Cancelar preparação do FFmpeg</button>}
  </div>
  {j&&<><span role="status">{labels[j.state]??"Estado desconhecido"}</span><progress aria-label="Progresso do FFmpeg" value={j.received} max={j.total} style={{width:"100%"}}/><span className="small">{mb(j.received)} de {mb(j.total)} · {j.action==="download"?"transferidos":"lidos"}</span>{j.error&&<span role="alert">{j.error}</span>}</>}
 </section>;
}
const componentLabels:Record<string,string>={preparing:"Verificando espaço e pasta de destino…",downloading:"Baixando arquivo…",verifying:"Verificando SHA-256…",publishing:"Publicando arquivo verificado…",installed:"Arquivo instalado e verificado nesta tentativa",verified:"Arquivo correspondia à versão fixada na verificação",different:"Arquivo difere da versão fixada; preservado",cancelling:"Cancelando…",cancelled:"Preparação cancelada",failed:"Preparação não concluída"};
function ComponentDataPanel({status,busy,pending,online,perform}:{status:ComponentStatus;busy:boolean;pending:boolean;online:boolean;perform:(fn:()=>Promise<Preparation>)=>Promise<void>}){
 const j=status.job,b=status.batch;
 const missing=status.assets.filter(a=>a.state==="missing"),present=status.assets.filter(a=>a.state==="present");
 const mb=(n:number)=>(n/1e6).toFixed(1)+" MB";
 async function act(asset:ComponentAsset,action:"download"|"verify"){
  if(!window.confirm(action==="download"?`Baixar ${asset.name} (${(asset.size/1e6).toFixed(1)} MB) da fonte oficial e instalar em ${asset.destination}? Tamanho e SHA-256 fixados serão validados. Nenhum executável será baixado ou arquivo substituído.`:`Verificar localmente ${asset.name} contra a versão fixada no Plan-B? Nenhum arquivo será alterado.`))return;
  await perform(()=>api.post<Preparation>("/api/ai-setup/component-data",{action,asset:asset.id,confirmed:true}));
 }
 async function actBatch(action:"download"|"verify"){
  const selected=action==="download"?missing:present;
  if(!selected.length||busy||status.active||(action==="download"&&!online))return;
  const size=selected.reduce((n,a)=>n+a.size,0),names=selected.map(a=>a.name).join(", ");
  if(!window.confirm(action==="download"?`Preparar ${selected.length} arquivos ausentes em sequência? ${names}. Transferência total: ${mb(size)}. O espaço total e o SHA-256 de cada arquivo serão conferidos. Nenhum executável será baixado ou arquivo existente substituído. Arquivos já concluídos permanecerão se você cancelar.`:`Verificar ${selected.length} arquivos presentes em sequência? ${names}. Tamanho esperado total: ${mb(size)}. A operação é local, não baixa, não altera nem substitui arquivos.`))return;
  await perform(()=>api.post<Preparation>("/api/ai-setup/component-data",{action:action==="download"?"download-batch":"verify-batch",assets:selected.map(a=>a.id),confirmed:true}));
 }
 async function cancel(){const current=b??j;if(!current||!window.confirm(b?"Interromper o lote? Arquivos já instalados serão preservados. Se uma publicação estiver em andamento, ela poderá terminar antes da interrupção.":"Interromper a preparação do arquivo?"))return;await perform(()=>api.post<Preparation>("/api/ai-setup/component-data",{action:"cancel",id:current.id,confirmed:true}));}
 const itemLabels:Record<string,string>={pending:"Aguardando","not-run":"Não iniciado",...componentLabels};
 const batchLabels:Record<string,string>={...componentLabels,completed:"Lote concluído",cancelled:"Lote interrompido",failed:"Lote não concluído",preparing:"Verificando espaço e destino…"};
 const states={missing:"Ausente",present:"Presente (integridade não verificada nesta leitura)",blocked:"Destino bloqueado"};
 return <div className="panel" style={{display:"grid",gap:8,padding:10}}>
  <strong>Dados de voz e idiomas OCR · Windows</strong>
  <span className="small muted">Prepare os arquivos de dados com versões fixadas. O reconhecimento ainda requer os motores Whisper/FFmpeg e Tesseract portáteis instalados. Não altera instaladores, executáveis ou idiomas de instalações externas.</span>
  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
   <button className="btn" disabled={busy||status.active||!online||!missing.length} onClick={()=>void actBatch("download")}>Preparar todos os dados ausentes</button>
   <button className="btn" disabled={busy||status.active||!present.length} onClick={()=>void actBatch("verify")}>Verificar todos os dados presentes</button>
  </div>
  <span className="small muted">{missing.length?missing.length+" arquivo(s) ausente(s) · "+mb(missing.reduce((n,a)=>n+a.size,0)):"Nenhum dado ausente disponível para baixar."}{status.assets.some(a=>a.state==="blocked")?" Destinos bloqueados não entram no lote.":""}</span>
  {b&&<div className="panel" style={{display:"grid",gap:5,padding:8}} aria-label="Lote de dados">
   <strong className="small">{b.action==="download"?"Preparação em lote":"Verificação em lote"}</strong>
   <span role="status">{batchLabels[b.state]??"Estado desconhecido"} · {b.items.filter(i=>["installed","verified","different"].includes(i.state)).length} de {b.items.length} arquivo(s) processado(s)</span>
   <progress aria-label="Progresso total do lote" value={b.received} max={b.total} style={{width:"100%"}}/>
   <span className="small muted">{mb(b.received)} de {mb(b.total)} · {b.action==="download"?"bytes transferidos":"bytes lidos"}. O progresso de bytes não confirma a integridade; divergência de tamanho pode encerrar a verificação sem ler o arquivo.</span>
   {b.error&&<span role="alert">{b.error}</span>}
   {!status.active&&b.action==="download"&&["cancelled","failed"].includes(b.state)&&<span className="small">Arquivos concluídos permanecem. Para continuar, confirme um novo lote dos ausentes.</span>}
  </div>}
  {status.assets.map(a=><div key={a.id} style={{display:"grid",gap:4,borderTop:"1px solid var(--border)",paddingTop:6}}>
   <strong className="small">{a.label}</strong><span className="small">{states[a.state]} · {(a.size/1e6).toFixed(1)} MB</span>
   <div className="small muted">{a.destination}</div>
   <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
    {a.state==="missing"&&<button className="btn" disabled={busy||status.active||!online} onClick={()=>void act(a,"download")}>Baixar {a.name}</button>}
    {a.state==="present"&&<button className="btn" disabled={busy||status.active} onClick={()=>void act(a,"verify")}>Verificar {a.name}</button>}
   </div>
   {b?.items.filter(i=>i.asset===a.id).map(i=><div key={i.asset} style={{display:"grid",gap:3}}><span className="small" role="status">{itemLabels[i.state]??"Estado desconhecido"}</span>
    {status.active&&b.current===a.id&&["downloading","verifying"].includes(i.state)&&<progress aria-label={"Lote: "+a.name} value={i.received} max={i.total} style={{width:"100%"}}/>}
    {i.error&&<span role="alert">{i.error}</span>}
   </div>)}
   {j?.asset===a.id&&<><span role="status">{componentLabels[j.state]??"Estado desconhecido"}</span>
    {status.active&&["downloading","verifying"].includes(j.state)&&<progress aria-label={`Progresso de ${a.name}`} value={j.received} max={j.total} style={{width:"100%"}}/>}
    {j.error&&<span role="alert">{j.error}</span>}
   </>}
  </div>)}
  {status.active&&<button className="btn" disabled={pending||b?.state==="cancelling"||j?.state==="cancelling"||(!b&&j?.state==="publishing")} onClick={()=>void cancel()}>Cancelar dados de componente</button>}
 </div>;
}


const engineStepLabels:Record<string,string>={pending:"Aguardando",running:"Testando…",passed:"Teste funcional aprovado", "cli-ok":"CLI respondeu · inferência não testada",failed:"Teste falhou",skipped:"Não executado",cancelled:"Interrompido"};
const engineReasonLabels:Record<string,string>={language:"Idioma ausente ou bloqueado",missing:"Executável ou pasta ausente",blocked:"Arquivo ou pasta bloqueada", integrity:"Motor preparado divergente do catálogo", "unexpected-result":"Resposta diferente do teste esperado", "process-error":"Falha ao iniciar, tempo excedido ou saída inválida",cancelled:"Teste interrompido"};
function EngineCheckPanel({status,busy,pending,perform}:{status:EngineCheckStatus;busy:boolean;pending:boolean;perform:(fn:()=>Promise<Preparation>)=>Promise<void>}){
 const j=status.job;
 async function start(){
  if(!window.confirm("Executar os motores portáteis já colocados nas pastas do Plan-B? Use somente binários de confiança. O teste usa áudio, texto e imagem fictícios, sem microfone ou arquivos pessoais. Não baixa nem instala nada. Os executáveis de terceiros não são isolados pelo Plan-B."))return;
  await perform(()=>api.post<Preparation>("/api/ai-setup/engine-check",{action:"start",confirmed:true}));
 }
 async function cancel(){if(j&&window.confirm("Interromper a verificação dos motores?"))await perform(()=>api.post<Preparation>("/api/ai-setup/engine-check",{action:"cancel",id:j.id,confirmed:true}));}
 return <div className="panel" style={{padding:10,display:"grid",gap:8}}>
  <strong>Testar motores portáteis · Windows</strong>
  <span className="small muted">Diferencie a presença de arquivos dos testes reais. Funciona offline, apenas nos destinos fixos; o teste do Whisper confirma somente a CLI. Nenhum instalador é executado.</span>
  {status.probes.map(p=>{const last=j?.steps.find(s=>s.id===p.id);return <div key={p.id} style={{display:"grid",gap:3,borderTop:"1px solid var(--border)",paddingTop:5}}>
   <strong className="small">{p.label}</strong><span className="small muted">{p.destination}</span>
   <span className="small">{p.availability==="available"?"Arquivo candidato encontrado":p.reason==="language"?"Dados de idioma ausentes ou bloqueados":p.availability==="blocked"?"Caminho ou formato bloqueado":"Arquivo ou pasta ausente"}</span>
   {last&&<span className="small" role="status">{engineStepLabels[last.state]??"Estado desconhecido"}{last.reason&&engineReasonLabels[last.reason]?" · "+engineReasonLabels[last.reason]:""}</span>}
  </div>;})}
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
   <button className="btn" disabled={busy||status.active||!status.probes.some(p=>p.availability==="available")} onClick={()=>void start()}>Testar motores instalados</button>
   {status.active&&<button className="btn" disabled={pending||j?.state==="cancelling"} onClick={()=>void cancel()}>Interromper testes dos motores</button>}
  </div>
  {j&&<span className="small muted" role="status">{status.active?"Verificação em andamento":j.state==="completed"?"Última verificação concluída":j.state==="cancelled"?"Última verificação interrompida":"Verificação não concluída"} · Resultado histórico desta sessão, não certifica segurança ou funcionamento futuro.</span>}
 </div>;
}
