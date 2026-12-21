import {useEffect,useRef,useState} from "react";
import {Mic,Square,Save,Paperclip,NotebookPen,Inbox} from "lucide-react";
import {api,type Card} from "../api";
import {useApp} from "../store";
import MobileBridge from "./MobileBridge";
import VoicePanel from "./VoicePanel";
import CaptureOrganizer from "./CaptureOrganizer";
import PersonalRecall from "./PersonalRecall";
type Attachment={id:number;name:string;mime:string;size:number};
type Captured={card:Card;attachments:Attachment[];duplicate?:boolean};
const categories=["Ideia","Trabalho","Família","Projeto","Pessoal","Outro"];
const formats=["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4","audio/webm"];
const types=["audio/webm","audio/ogg","audio/mp4","audio/wav"];
const max=5*1024*1024;
const panel={padding:16,display:"grid",gap:12,minWidth:0} as const;
const toBase64=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(Error("Não foi possível ler o áudio"));r.onload=()=>resolve(String(r.result).split(",")[1]);r.readAsDataURL(blob);});
type HubState="pendente"|"estudar"|"guardar"|"arquivado";
type HubItem={id:number;title:string;text:string;createdAt:string;spaceId:number;spaceName:string;category:string;hasAudio:boolean;importOrigin:string|null;links:number;digest:string;state:HubState;topic:string;note:string};
type HubAnalysis={id:number;digest:string;model:string;text:string;truncated:boolean;inputTruncated:boolean;duplicates:{count:number;ids:number[]};externalVerified:false};
type HubResult={counts:Record<HubState|"todos",number>;total:number;page:number;items:HubItem[];spaces:{id:number;name:string}[]};
const hubLabels={pendente:"A avaliar",estudar:"Estudar",guardar:"Guardar",arquivado:"Arquivado",todos:"Todos"};
type BatchFormat="lines"|"blocks"|"json";
type BatchPreview={digest:string;origin:string;duplicatesInBatch:number;items:{key:string;text:string;existingId:number|null}[]};
function BatchImport({onImported}:{onImported:()=>void}){
 const [origin,setOrigin]=useState(""),[format,setFormat]=useState<BatchFormat>("blocks"),[raw,setRaw]=useState(""),[preview,setPreview]=useState<BatchPreview|null>(null),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 const lock=useRef(false);
 function reset(){setPreview(null);setSelected([]);setMessage("");setError("");}
 async function readFile(file:File){
  if(lock.current)return;reset();if(file.size>512*1024){setError("Arquivo maior que 512 KiB.");return;}
  lock.current=true;setBusy(true);
  try{
   const name=file.name.toLowerCase();if(!name.endsWith(".txt")&&!name.endsWith(".json"))throw Error("Escolha TXT ou JSON.");
   const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());setRaw(text);setFormat(name.endsWith(".json")?"json":"blocks");
   if(!origin.trim())setOrigin(Array.from(file.name).slice(0,80).join(""));
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível ler o arquivo UTF-8");}
  finally{lock.current=false;setBusy(false);}
 }
 async function prepare(){
  if(lock.current||!origin.trim()||!raw.trim())return;lock.current=true;setBusy(true);reset();
  try{const p=await api.post<BatchPreview>("/api/capture-hub/import-preview",{origin,format,raw});setPreview(p);setSelected(p.items.filter(i=>i.existingId===null).map(i=>i.key));}
  catch(e){setError(e instanceof Error?e.message:"Prévia indisponível");}
  finally{lock.current=false;setBusy(false);}
 }
 async function commit(){
  if(lock.current||!preview||!selected.length||!window.confirm("Importar os textos marcados para o Hub local? Textos idênticos já existentes serão ignorados. Nenhum arquivo original será alterado."))return;
  lock.current=true;setBusy(true);setMessage("");setError("");
  try{const r=await api.post<{imported:number;duplicates:number}>("/api/capture-hub/import",{origin,format,raw,digest:preview.digest,selected,confirmed:true});setMessage(r.imported+" novos registros · "+r.duplicates+" já existentes.");setPreview(null);setSelected([]);onImported();}
  catch(e){setError(e instanceof Error?e.message:"Importação não concluída; você pode tentar novamente.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <details className="panel" style={panel}>
  <summary><strong>Importar informações em lote</strong></summary>
  <p className="small muted">Cole textos ou carregue TXT/JSON UTF-8 de até 512 KiB. Até 100 entradas de 8.000 caracteres por lote. Nenhum aplicativo externo é acessado.</p>
  <label>Origem (informada por você)<input className="input" value={origin} maxLength={120} disabled={busy} placeholder="Ex.: notas pessoais, exportação manual" onChange={e=>{reset();setOrigin(e.target.value);}}/></label>
  <label>Arquivo opcional<input type="file" accept=".txt,.json,text/plain,application/json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void readFile(f);e.target.value="";}}/></label>
  <label>Separação<select className="input" value={format} disabled={busy} onChange={e=>{reset();setFormat(e.target.value as BatchFormat);}}><option value="blocks">Linha em branco entre registros</option><option value="lines">Um registro por linha</option><option value="json">JSON: lista de strings</option></select></label>
  <textarea className="input" rows={5} value={raw} maxLength={512*1024} disabled={busy} placeholder="Cole as informações aqui" onChange={e=>{reset();setRaw(e.target.value);}}/>
  <button className="btn" disabled={busy||!origin.trim()||!raw.trim()} onClick={()=>void prepare()}>Prévia e detecção de duplicatas</button>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{busy&&<p role="status">Processando…</p>}
  {preview&&<><p role="status">{preview.items.length} textos distintos · {preview.duplicatesInBatch} repetições no lote · {selected.length} selecionados</p>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={busy} onClick={()=>setSelected(preview.items.filter(i=>i.existingId===null).map(i=>i.key))}>Marcar novos</button><button className="btn" disabled={busy} onClick={()=>setSelected([])}>Desmarcar todos</button></div>
   <div style={{maxHeight:400,overflow:"auto",display:"grid",gap:8}}>{preview.items.map(i=><label key={i.key} className="panel" style={{padding:8,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}><input type="checkbox" checked={selected.includes(i.key)} disabled={busy||i.existingId!==null} onChange={e=>setSelected(v=>e.target.checked?[...v,i.key]:v.filter(k=>k!==i.key))}/> {i.existingId!==null?"Já existe #"+i.existingId+" — ":"Novo — "}{i.text}</label>)}</div>
   <button className="btn btn-accent" disabled={busy||!selected.length} onClick={()=>void commit()}>Confirmar importação ({selected.length})</button>
  </>}
 </details>;
}
function CaptureHub({refreshKey,onReviewed}:{refreshKey:number;onReviewed:()=>void}){
 const {go}=useApp();
 const [filter,setFilter]=useState<HubState|"todos">("pendente"),[query,setQuery]=useState(""),[applied,setApplied]=useState(""),[page,setPage]=useState(1),[reload,setReload]=useState(0),[result,setResult]=useState<HubResult|null>(null),[selected,setSelected]=useState<HubItem|null>(null),[state,setState]=useState<HubState>("pendente"),[topic,setTopic]=useState(""),[note,setNote]=useState(""),[space,setSpace]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [models,setModels]=useState<{name:string}[]>([]),[aiModel,setAiModel]=useState(""),[consent,setConsent]=useState(false),[analysis,setAnalysis]=useState<HubAnalysis|null>(null);
 const lock=useRef(false),analysisController=useRef<AbortController|null>(null),reviewRef=useRef<HTMLElement|null>(null);
 useEffect(()=>{if(selected)reviewRef.current?.scrollIntoView({behavior:"smooth",block:"start"});},[selected?.id]);
 useEffect(()=>()=>analysisController.current?.abort(),[]);
 useEffect(()=>{let current=true;analysisController.current?.abort();analysisController.current=null;setSelected(null);setAnalysis(null);setConsent(false);setResult(null);setError("");setBusy(true);
  void api.post<HubResult>("/api/capture-hub/list",{state:filter,query:applied,page}).then(r=>{if(current)setResult(r);}).catch(e=>{if(current)setError(e instanceof Error?e.message:"Hub indisponível");}).finally(()=>{if(current)setBusy(false);});
  return()=>{current=false;};
 },[filter,applied,page,reload,refreshKey]);
 function open(i:HubItem){setAnalysis(null);setConsent(false);setSelected(i);setState(i.state);setTopic(i.topic);setNote(i.note);setSpace("");setNotice("");setError("");}
 async function loadModels(){
  if(busy||lock.current)return;lock.current=true;setBusy(true);setError("");setConsent(false);setAnalysis(null);
  try{const r=await api.get<{models:{name:string}[]}>("/api/local-ai/models");setModels(r.models);setAiModel(r.models[0]?.name??"");if(!r.models.length)setError("Nenhum modelo conversacional local instalado.");}
  catch(e){setError(e instanceof Error?e.message:"Ollama indisponível");}
  finally{lock.current=false;setBusy(false);}
 }
 async function analyze(){
  if(!selected||!aiModel||!selected.text.trim()||!consent||busy||lock.current)return;
  lock.current=true;setBusy(true);setConsent(false);setError("");setAnalysis(null);
  const c=new AbortController();analysisController.current=c;
  try{
   const r=await fetch("/api/capture-hub/analyze",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},signal:c.signal,body:JSON.stringify({id:selected.id,digest:selected.digest,model:aiModel,confirmed:true,localOnlyConfirmed:true})});
   const data=await r.json();if(!r.ok)throw Error(data.error||"Análise não concluída");if(!c.signal.aborted)setAnalysis(data);
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Análise não concluída");else if(analysisController.current===c)setNotice("Análise cancelada.");}
  finally{lock.current=false;if(analysisController.current===c){analysisController.current=null;setBusy(false);}}
 }
 function addAnalysisNote(){
  if(!analysis||analysis.id!==selected?.id||analysis.digest!==selected.digest)return;
  const prefix=(note?note+"\n\n":"")+"Sugestão da IA ("+analysis.model+", não verificada): ";
  const room=2000-prefix.length;if(room<30)return;
  let excerpt=analysis.text;
  if(excerpt.length>room)excerpt=excerpt.slice(0,room-1).replace(/[\uD800-\uDBFF]$/,"")+"…";
  setNote(prefix+excerpt);
 }
 async function review(){
  if(!selected||busy||lock.current)return;
  if(space&&!window.confirm("Encaminhar esta captura ao mapa escolhido? O cartão, texto e áudio continuam sendo o mesmo registro e serão visíveis no hub."))return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   await api.post("/api/capture-hub/review",{id:selected.id,digest:selected.digest,state,topic,note,spaceId:space?Number(space):null,confirmed:true});
   setNotice("Classificação salva. A captura original foi preservada.");setSelected(null);setReload(n=>n+1);onReviewed();
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível classificar");}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="panel" style={panel}>
  <h2><Inbox size={20}/> Hub de informações</h2>
  <p className="muted">Receba tudo primeiro. Avalie, marque um assunto e encaminhe quando quiser. Nenhum link é aberto automaticamente.</p>
  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{(Object.keys(hubLabels) as (HubState|"todos")[]).map(k=><button key={k} className={filter===k?"btn btn-accent":"btn"} disabled={busy} onClick={()=>{setFilter(k);setPage(1);setNotice("");}}>{hubLabels[k]} {result?result.counts[k]:""}</button>)}</div>
  <form style={{display:"flex",gap:8,flexWrap:"wrap"}} onSubmit={e=>{e.preventDefault();setApplied(query.trim());setPage(1);setReload(n=>n+1);}}><input aria-label="Pesquisar no hub" className="input" value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} placeholder="Assunto, conteúdo ou observação" disabled={busy}/><button className="btn" disabled={busy}>Pesquisar</button></form>
  <button className="btn" disabled={busy} onClick={()=>setReload(n=>n+1)}>Atualizar hub</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{busy&&<p role="status">Processando…</p>}{busy&&analysisController.current&&<button className="btn" onClick={()=>analysisController.current?.abort()}>Cancelar análise</button>}
  {result&&<><p className="small muted">{result.total} registros · página {page} de {Math.max(1,Math.ceil(result.total/20))}</p>
   {!result.items.length&&<p>Nenhuma captura neste filtro.</p>}
   {result.items.map(i=><article key={i.id} className="panel" style={{padding:10,display:"grid",gap:5,overflowWrap:"anywhere"}}><strong>{i.title}</strong><span className="small muted">{hubLabels[i.state]} · {i.topic||i.category} · {i.spaceName}{i.importOrigin?" · Origem: "+i.importOrigin:""}</span><span style={{whiteSpace:"pre-wrap"}}>{i.text.slice(0,250)}{i.text.length>250?"…":""}</span><span className="small muted">{i.hasAudio?"Áudio anexado · ":""}{i.links?i.links+" possível(is) link(s) não verificado(s)":"Sem link identificado"}</span><button className="btn" disabled={busy} onClick={()=>open(i)}>Avaliar informação</button></article>)}
   <div style={{display:"flex",gap:8}}><button className="btn" disabled={busy||page<=1} onClick={()=>setPage(n=>n-1)}>Anterior</button><button className="btn" disabled={busy||page*20>=result.total} onClick={()=>setPage(n=>n+1)}>Próxima</button></div>
   {selected&&<section ref={reviewRef} className="panel" style={panel}>
    <strong>Avaliar: {selected.title}</strong><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:280,overflow:"auto"}}>{selected.text||"Captura de áudio; abra o cartão ou o histórico para ouvir."}</div>
    <button className="btn" disabled={busy} onClick={()=>go({module:"mapas",spaceId:selected.spaceId,cardId:selected.id})}>Abrir cartão original</button>
    <details className="panel" style={{padding:10}}><summary>Triagem assistida pelo Núcleo (IA local)</summary>
     <div style={{display:"grid",gap:8,marginTop:8}}>
      <p className="small muted">A IA analisa somente o título e os primeiros 8.000 caracteres desta captura. Não acessa links, Signal, outros registros ou anexos. A sugestão não determina a veracidade.</p>
      <button className="btn" disabled={busy} onClick={()=>void loadModels()}>Detectar modelos locais</button>
      {models.length>0&&<label>Modelo conversacional<select className="input" disabled={busy} value={aiModel} onChange={e=>{setAiModel(e.target.value);setConsent(false);setAnalysis(null);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>}
      {!selected.text.trim()&&<p className="small muted">Escreva uma nota ou transcreva o áudio e cole o texto antes de analisar.</p>}
      <label><input type="checkbox" checked={consent} disabled={busy||!selected.text.trim()} onChange={e=>setConsent(e.target.checked)}/> Autorizo analisar esta captura no Ollama local, sem nuvem.</label>
      <button className="btn btn-accent" disabled={busy||!consent||!aiModel||!selected.text.trim()} onClick={()=>void analyze()}>Analisar informação</button>
      {analysis&&<><strong>Sugestão do Núcleo · {analysis.model}</strong><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{analysis.text}</div><p className="small muted">{analysis.inputTruncated?"Texto de origem parcial. ":""}{analysis.truncated?"Resposta truncada. ":""}Nenhuma fonte externa verificada. {analysis.duplicates.count?analysis.duplicates.count+" outra(s) captura(s) com texto equivalente após normalizar espaços; IDs: "+analysis.duplicates.ids.join(", "):"Nenhuma cópia textual equivalente detectada."} Áudios não comparados.</p><button className="btn" disabled={busy||note.length+analysis.model.length+85>=2000} onClick={addAnalysisNote}>Acrescentar sugestão à minha avaliação (até 2.000 caracteres)</button></>}
     </div>
    </details>
    <label>Decisão<select className="input" disabled={busy} value={state} onChange={e=>setState(e.target.value as HubState)}>{(["pendente","estudar","guardar","arquivado"] as HubState[]).map(k=><option key={k} value={k}>{hubLabels[k]}</option>)}</select></label>
    <label>Assunto livre<input className="input" maxLength={100} disabled={busy} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="Ex.: estudo, produto, pesquisa"/></label>
    <label>Minha avaliação<textarea className="input" rows={3} maxLength={2000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)} placeholder="Por que vale a pena? Fonte confiável? O que verificar?"/></label>
    <label>Encaminhar ao mapa<select className="input" disabled={busy} value={space} onChange={e=>setSpace(e.target.value)}><option value="">Manter mapa atual</option>{result.spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <p className="small muted">Arquivar não exclui. Uma classificação não verifica a veracidade nem a segurança. Mover mantém o cartão e seus anexos.</p>
    <div style={{display:"flex",gap:8}}><button className="btn btn-accent" disabled={busy} onClick={()=>void review()}>Salvar avaliação</button><button className="btn" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button></div>
   </section>}
  </>}
 </section>;
}
export default function QuickCapture(){
 const {bump}=useApp(),[category,setCategory]=useState("Outro"),[text,setText]=useState(""),[audio,setAudio]=useState<Blob|null>(null),[url,setUrl]=useState(""),[recording,setRecording]=useState(false),[busy,setBusy]=useState(false),[requesting,setRequesting]=useState(false),[seconds,setSeconds]=useState(0),[message,setMessage]=useState(""),[history,setHistory]=useState<Captured[]>([]),[hubRefresh,setHubRefresh]=useState(0);
 const recordingRef=useRef<MediaRecorder|null>(null),streamRef=useRef<MediaStream|null>(null),timerRef=useRef<number|undefined>(undefined),active=useRef(true),captureId=useRef(crypto.randomUUID()),lock=useRef(false);
 async function refresh(){const rows=await api.get<Captured[]>("/api/quick-capture");if(active.current)setHistory(rows);}
 useEffect(()=>{active.current=true;void refresh().catch(()=>setMessage("Não foi possível carregar o histórico."));const poll=window.setInterval(()=>{if(!lock.current)void refresh().catch(()=>{});},10000);return()=>{clearInterval(poll);active.current=false;clearInterval(timerRef.current);if(recordingRef.current&&recordingRef.current.state!=="inactive")recordingRef.current.stop();streamRef.current?.getTracks().forEach(t=>t.stop());};},[]);
 useEffect(()=>{if(!audio){setUrl("");return;}const u=URL.createObjectURL(audio);setUrl(u);return()=>URL.revokeObjectURL(u);},[audio]);
 async function start(){
  if(recording||requesting||busy)return;setMessage("");setRequesting(true);
  try{
   if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined")throw Error("Gravação indisponível neste navegador. Você pode anexar um arquivo de áudio.");
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(!active.current){stream.getTracks().forEach(t=>t.stop());return;}streamRef.current=stream;
   const selected=formats.find(f=>MediaRecorder.isTypeSupported(f));const recorder=new MediaRecorder(stream,{...(selected?{mimeType:selected}:{}),audioBitsPerSecond:64000});recordingRef.current=recorder;
   let size=0;const chunks:Blob[]=[];const started=Date.now();
   recorder.ondataavailable=e=>{if(e.data.size){size+=e.data.size;if(size<=max)chunks.push(e.data);else if(recorder.state!=="inactive")recorder.stop();}};
   recorder.onstop=()=>{clearInterval(timerRef.current);stream.getTracks().forEach(t=>t.stop());streamRef.current=null;recordingRef.current=null;if(!active.current)return;setRecording(false);const mime=(recorder.mimeType||chunks[0]?.type||"").split(";")[0];if(size>max||!types.includes(mime)||!size){setMessage("Áudio vazio, muito grande ou em formato indisponível. Tente novamente.");return;}setAudio(new Blob(chunks,{type:mime}));setMessage("Gravação pronta. Salve para guardar no banco local.");};
   recorder.onerror=()=>{if(recorder.state!=="inactive")recorder.stop();if(active.current)setMessage("Erro durante a gravação.");};
   recorder.start(1000);setRecording(true);setSeconds(0);timerRef.current=window.setInterval(()=>{const elapsed=Math.floor((Date.now()-started)/1000);setSeconds(elapsed);if(elapsed>=180&&recorder.state!=="inactive")recorder.stop();},250);
  }catch(e){streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;if(active.current)setMessage(e instanceof Error?e.message:"Não foi possível acessar o microfone");}finally{if(active.current)setRequesting(false);}
 }
 async function save(){
  if(lock.current||recording||requesting||(!text.trim()&&!audio))return;lock.current=true;setBusy(true);setMessage("");
  try{const payload={captureId:captureId.current,category,text,audio:audio?{mime:audio.type,base64:await toBase64(audio)}:null};const r=await api.post<Captured>("/api/quick-capture",payload);if(!active.current)return;setText("");setAudio(null);captureId.current=crypto.randomUUID();setHistory(h=>[{card:r.card,attachments:r.attachments},...h.filter(x=>x.card.id!==r.card.id)].slice(0,200));bump();setHubRefresh(n=>n+1);setMessage(r.duplicate?"Captura já estava salva.":"Salvo no seu Plan-B.");}
  catch(e){if(active.current)setMessage(e instanceof Error?e.message:"Não foi possível salvar; mantenha esta tela e tente novamente.");}finally{lock.current=false;if(active.current)setBusy(false);}
 }
 return <div style={{display:"grid",gap:16,maxWidth:900}}>
 <div><h1><NotebookPen size={24}/> Captura rápida</h1><p className="muted">Fale, cole um link ou escreva agora. Avalie e organize depois.</p></div>
 <section className="panel" style={panel}>
 <label>Categoria<select className="input" style={{width:"100%"}} value={category} disabled={busy} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
 <textarea aria-label="Sua ideia" className="input" maxLength={8000} rows={4} value={text} disabled={busy} onChange={e=>setText(e.target.value)} placeholder="O que você quer lembrar? (opcional se gravar áudio)"/>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
 <button className="btn btn-accent" disabled={busy||requesting} onClick={()=>recording?recordingRef.current?.stop():void start()}>{recording?<Square size={17}/>:<Mic size={17}/>} {recording?`Parar · ${seconds}s`:requesting?"Aguardando microfone…":"Gravar ideia"}</button>
 <label className="btn"><Paperclip size={16}/> Anexar áudio<input type="file" accept="audio/webm,audio/ogg,audio/mp4,audio/wav" disabled={recording||requesting||busy} style={{maxWidth:180}} onChange={e=>{const f=e.target.files?.[0];if(f){const mime=f.type.split(";")[0];if(f.size>max||!types.includes(mime))setMessage("Use WebM, Ogg, M4A ou WAV de até 5 MiB.");else{setAudio(new Blob([f],{type:mime}));setMessage("Áudio pronto para salvar.");}}e.target.value="";}}/></label></div>
 {url&&<><audio controls src={url} style={{maxWidth:"100%"}}/><button className="chip" disabled={busy||recording} onClick={()=>setAudio(null)}>Remover áudio do rascunho</button></>}
 <button className="btn btn-accent" disabled={busy||recording||requesting||(!text.trim()&&!audio)} onClick={()=>void save()}><Save size={17}/> {busy?"Salvando…":"Salvar captura"}</button>
 <p className="small muted">Até 3 minutos de gravação e 5 MiB por áudio. O áudio original é armazenado localmente. A transcrição opcional usa o motor local abaixo. Salve antes de fechar esta tela. Backup integral do Launcher inclui áudio; exportação JSON não.</p>
 {message&&<p role="status">{message}</p>}
 </section>
 <BatchImport onImported={()=>{void refresh().catch(()=>{});bump();setHubRefresh(n=>n+1);}}/>
 <CaptureHub refreshKey={hubRefresh} onReviewed={()=>{void refresh().catch(()=>{});bump();}}/>
 <PersonalRecall/>
 <VoicePanel audios={history.flatMap(({card,attachments})=>attachments.filter(a=>types.includes(a.mime)).map(a=>({id:a.id,title:card.title,name:a.name})))}/>
 <MobileBridge onImport={()=>{void refresh();bump();setHubRefresh(n=>n+1);}}/>
 <section className="panel" style={panel}><h2>Últimas capturas ({history.length})</h2>{!history.length&&<p className="small muted">Nenhuma captura registrada.</p>}
 {history.map(({card,attachments})=><article key={card.id} className="panel" style={panel}><strong>{card.title}</strong><span className="small muted">{new Date(card.createdAt).toLocaleString("pt-BR")}</span>{card.body&&<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{card.body}</p>}{attachments.map(a=><div key={a.id}>{types.includes(a.mime)&&<audio controls preload="none" src={"/api/quick-capture/audio/"+a.id} style={{maxWidth:"100%"}}/>}<a href={"/api/files/"+a.id} download={a.name}>Baixar · {a.name}</a></div>)}<CaptureOrganizer card={card} files={attachments.filter(a=>types.includes(a.mime))} onCreated={()=>bump()}/></article>)}</section>
 </div>;
}
