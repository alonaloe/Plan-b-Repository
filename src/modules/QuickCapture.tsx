import {useEffect,useRef,useState} from "react";
import {Mic,Square,Save,Paperclip,NotebookPen} from "lucide-react";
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
export default function QuickCapture(){
 const {bump}=useApp(),[category,setCategory]=useState("Ideia"),[text,setText]=useState(""),[audio,setAudio]=useState<Blob|null>(null),[url,setUrl]=useState(""),[recording,setRecording]=useState(false),[busy,setBusy]=useState(false),[requesting,setRequesting]=useState(false),[seconds,setSeconds]=useState(0),[message,setMessage]=useState(""),[history,setHistory]=useState<Captured[]>([]);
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
  try{const payload={captureId:captureId.current,category,text,audio:audio?{mime:audio.type,base64:await toBase64(audio)}:null};const r=await api.post<Captured>("/api/quick-capture",payload);if(!active.current)return;setText("");setAudio(null);captureId.current=crypto.randomUUID();setHistory(h=>[{card:r.card,attachments:r.attachments},...h.filter(x=>x.card.id!==r.card.id)].slice(0,200));bump();setMessage(r.duplicate?"Captura já estava salva.":"Salvo no seu Plan-B.");}
  catch(e){if(active.current)setMessage(e instanceof Error?e.message:"Não foi possível salvar; mantenha esta tela e tente novamente.");}finally{lock.current=false;if(active.current)setBusy(false);}
 }
 return <div style={{display:"grid",gap:16,maxWidth:900}}>
 <div><h1><NotebookPen size={24}/> Captura rápida</h1><p className="muted">Fale ou escreva agora. Organize depois.</p></div>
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
 <PersonalRecall/>
 <VoicePanel audios={history.flatMap(({card,attachments})=>attachments.filter(a=>types.includes(a.mime)).map(a=>({id:a.id,title:card.title,name:a.name})))}/>
 <MobileBridge onImport={()=>{void refresh();bump();}}/>
 <section className="panel" style={panel}><h2>Últimas capturas ({history.length})</h2>{!history.length&&<p className="small muted">Nenhuma captura registrada.</p>}
 {history.map(({card,attachments})=><article key={card.id} className="panel" style={panel}><strong>{card.title}</strong><span className="small muted">{new Date(card.createdAt).toLocaleString("pt-BR")}</span>{card.body&&<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{card.body}</p>}{attachments.map(a=><div key={a.id}>{types.includes(a.mime)&&<audio controls preload="none" src={"/api/quick-capture/audio/"+a.id} style={{maxWidth:"100%"}}/>}<a href={"/api/files/"+a.id} download={a.name}>Baixar · {a.name}</a></div>)}<CaptureOrganizer card={card} files={attachments.filter(a=>types.includes(a.mime))} onCreated={()=>bump()}/></article>)}</section>
 </div>;
}
