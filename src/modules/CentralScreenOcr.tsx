import {useEffect,useRef,useState} from "react";
import {ScanText} from "lucide-react";
import {useApp} from "../store";

type Capture={width:number;height:number;screenWidth:number;screenHeight:number;x:number;y:number;png:string;at:string};
type Status={captureAvailable:boolean;ocrAvailable:boolean;languages:string[]};
type Preview={ticket:string;text:string;language:string};
async function request<T>(action:string,signal:AbortSignal,body?:unknown):Promise<T>{
 const r=await fetch("/api/autocontrol/"+action,{method:body===undefined?"GET":"POST",credentials:"same-origin",headers:body===undefined?undefined:{"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal});
 const data=await r.json();if(!r.ok)throw Error(data.error||"AutoControl indisponível");return data as T;
}
export default function CentralScreenOcr(){
 const {bump}=useApp(),[status,setStatus]=useState<Status|null>(null),[image,setImage]=useState<Capture|null>(null),[preview,setPreview]=useState<Preview|null>(null),[text,setText]=useState(""),[title,setTitle]=useState(""),[language,setLanguage]=useState("por+eng"),[busy,setBusy]=useState(""),[note,setNote]=useState("");
 const op=useRef<AbortController|null>(null),live=useRef(false);
 useEffect(()=>{live.current=true;const c=new AbortController();request<Status>("screen-ocr-status",c.signal).then(s=>{if(!c.signal.aborted)setStatus(s);}).catch(()=>{if(!c.signal.aborted)setNote("Status do OCR indisponível.");});return()=>{live.current=false;c.abort();op.current?.abort();};},[]);
 async function discard(p:Preview|null){if(p)try{await request("screen-ocr-discard",AbortSignal.timeout(5000),{ticket:p.ticket});}catch{/* expires automatically */}}
 async function run(action:string,fn:(c:AbortController)=>Promise<void>){
  if(op.current)return;const c=new AbortController();op.current=c;setBusy(action);setNote("");
  try{await fn(c);}catch(e){if(live.current&&!c.signal.aborted)setNote(e instanceof Error?e.message:"Operação não concluída.");}
  finally{if(op.current===c){op.current=null;if(live.current){setBusy("");if(c.signal.aborted)setNote("Operação cancelada.");}}}
 }
 function clear(){void discard(preview);setImage(null);setPreview(null);setText("");setTitle("");}
 async function capture(){
  if(!window.confirm("Capturar uma vez o monitor principal? Feche dados pessoais e senhas. Você tem 3 segundos para trocar de janela; F12 cancela."))return;
  clear();await run("Capturando…",async c=>{const r=await request<Capture>("capture",c.signal,{confirmed:true});if(!c.signal.aborted&&live.current){setImage(r);setNote("Confira a imagem antes de reconhecer o texto.");}});
 }
 async function extract(){
  if(!image||!window.confirm("Executar OCR somente neste computador, sobre esta imagem? Nenhuma informação será salva automaticamente."))return;
  void discard(preview);setPreview(null);setText("");setTitle("");
  await run("Reconhecendo…",async c=>{const r=await request<Preview>("screen-ocr",c.signal,{image,language,confirmed:true,localOnlyConfirmed:true});if(!live.current||c.signal.aborted){void discard(r);return;}setPreview(r);setText(r.text);setTitle("Leitura da tela");setNote(r.text?"Revise o texto antes de arquivar.":"Nenhum texto reconhecido.");});
 }
 async function save(){
  if(!preview||!title.trim()||!text.trim()||!window.confirm("Arquivar somente o título e o texto revisado na memória local? A imagem não será armazenada."))return;
  await run("Arquivando…",async c=>{const r=await request<{id:number;duplicate:boolean}>("screen-ocr-save",c.signal,{ticket:preview.ticket,title,text,confirmed:true});if(live.current&&!c.signal.aborted){setPreview(null);setImage(null);setText("");setTitle("");setNote(r.duplicate?"Texto já arquivado.":"Texto arquivado na memória local (#"+r.id+").");bump();}});
 }
 return <section className="panel">
  <header className="panel-head"><h3><ScanText size={16}/> AutoControl · leitura visual da tela</h3></header>
  <div style={{padding:12,display:"grid",gap:10}}>
   <p className="small muted">Captura pontual do monitor principal, OCR local e revisão. Sem captura contínua, envio à nuvem ou execução de comandos reconhecidos.</p>
   {status&&!status.captureAvailable&&<p className="muted small">A captura de tela está disponível no Windows.</p>}
   {status&&!status.ocrAvailable&&<p className="muted small">Prepare o Tesseract no Launcher, opção 14, e reinicie o servidor.</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" disabled={!!busy||!status?.captureAvailable} onClick={()=>void capture()}>Capturar tela</button>
    <button className="btn" disabled={!!busy||!image} onClick={clear}>Descartar</button>
    {busy&&<button className="btn" onClick={()=>op.current?.abort()}>Cancelar espera</button>}
   </div>
   {image&&<><img src={"data:image/png;base64,"+image.png} alt="Captura local para revisão" style={{maxWidth:"100%",maxHeight:420,objectFit:"contain",borderRadius:6}}/>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
     <label>Idioma <select className="input" value={language} disabled={!!busy} onChange={e=>setLanguage(e.target.value)}><option value="por+eng">Português + inglês</option><option value="por">Português</option><option value="eng">Inglês</option></select></label>
     <button className="btn btn-accent" disabled={!!busy||!status?.ocrAvailable} onClick={()=>void extract()}>Reconhecer texto</button>
    </div>
   </>}
   {preview&&<><label>Título <input className="input" value={title} maxLength={200} disabled={!!busy} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Texto revisado<textarea className="input" style={{width:"100%",minHeight:160}} value={text} disabled={!!busy} onChange={e=>setText(e.target.value)}/></label>
    <button className="btn btn-accent" disabled={!!busy||!text.trim()||!title.trim()||new TextEncoder().encode(text).length>128*1024} onClick={()=>void save()}>Arquivar somente o texto</button></>}
   {(busy||note)&&<p className="small" role="status">{busy||note}</p>}
  </div>
 </section>;
}
