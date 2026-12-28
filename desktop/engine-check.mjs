// Functional probes of owner-installed portable engines. No downloads, shell,
// user-supplied commands, real documents, microphone access or automatic execution.
import {lstatSync,realpathSync,openSync,readSync,closeSync} from "node:fs";
import {mkdtemp,rmdir} from "node:fs/promises";
import {join,resolve,relative} from "node:path";
import {tmpdir} from "node:os";
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {inspectManagedWhisper,verifyManagedWhisper,WHISPER_FOLDER} from "./whisper-preparation.mjs";
import {inspectManagedFFmpeg,verifyManagedFFmpeg,FFMPEG_FOLDER} from "./ffmpeg-preparation.mjs";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const abort=signal=>{if(signal?.aborted)fail(409,"Teste interrompido");};
const voice=["Voz"],pdf=["Documentos","Poppler","bin"],ocr=["Documentos","Tesseract"];
const specs=[
 {id:"ffmpeg",label:"FFmpeg · conversão de áudio",folder:voice,exe:"ffmpeg.exe"},
 {id:"whisper",label:"Whisper · inicialização da CLI",folder:voice,exe:"whisper-cli.exe"},
 {id:"pdf-text",label:"Poppler · extração de texto",folder:pdf,exe:"pdftotext.exe"},
 {id:"pdf-render",label:"Poppler · renderização PDF",folder:pdf,exe:"pdftoppm.exe"},
 {id:"ocr-eng",label:"Tesseract · OCR em inglês",folder:ocr,exe:"tesseract.exe",language:"eng"},
 {id:"ocr-por",label:"Tesseract · OCR em português",folder:ocr,exe:"tesseract.exe",language:"por"}
].map(s=>Object.freeze({...s,folder:Object.freeze([...s.folder])}));
export const ENGINE_PROBES=Object.freeze(specs);
const samePath=(a,b)=>relative(a,b)==="";
function pathState(path,kind){
 try{const s=lstatSync(path);return (kind==="dir"?s.isDirectory():s.isFile()&&s.size>0)&&!s.isSymbolicLink()&&samePath(path,realpathSync(path))?"available":"blocked";}
 catch(e){return e.code==="ENOENT"?"missing":"blocked";}
}
// A PE header is a format check only; never claim a trusted publisher.
function portablePE(path){
 let fd;
 try{
  fd=openSync(path,"r");const dos=Buffer.alloc(64);if(readSync(fd,dos,0,64,0)!==64||dos.toString("ascii",0,2)!=="MZ")return false;
  const off=dos.readUInt32LE(60);if(off<64||off>1024*1024)return false;
  const pe=Buffer.alloc(24);if(readSync(fd,pe,0,24,off)!==24||!pe.subarray(0,4).equals(Buffer.from([80,69,0,0])))return false;
  const machine=pe.readUInt16LE(4),characteristics=pe.readUInt16LE(22);
  return [0x14c,0x8664,0xaa64].includes(machine)&&(characteristics&2)!==0&&(characteristics&0x2000)===0;
 }catch{return false;}finally{if(fd!==undefined)closeSync(fd);}
}
function locate(root,spec){
 if(root.startsWith("\\\\")||root.startsWith("//"))return {state:"blocked"};
 let folder=root,state=pathState(folder,"dir");
 for(const part of spec.folder){if(state!=="available")break;folder=join(folder,part);state=pathState(folder,"dir");}
 if(state!=="available")return {state};
 let file=join(folder,spec.exe);state=pathState(file,"file");
 if(spec.id==="whisper"&&state==="missing"){
  const managed=inspectManagedWhisper(root);
  if(managed.state==="present"&&portablePE(managed.exe))return {state:"available",file:managed.exe,managed:"whisper"};
  if(managed.state!=="missing")return {state:"blocked",reason:"integrity"};
 }
 if(spec.id==="ffmpeg"&&state==="missing"){
  const managed=inspectManagedFFmpeg(root);
  if(managed.state==="present"&&portablePE(managed.exe))return {state:"available",file:managed.exe,managed:"ffmpeg"};
  if(managed.state!=="missing")return {state:"blocked",reason:"integrity"};
 }
 if(state!=="available")return {state};
 if(!portablePE(file))return {state:"blocked"};
 if(spec.language){
  const dir=join(folder,"tessdata");state=pathState(dir,"dir");
  if(state==="available")state=pathState(join(dir,spec.language+".traineddata"),"file");
  if(state!=="available")return {state,reason:"language"};
  return {state,file,dir};
 }
 return {state,file};
}
const token="PLAN B TESTE";
// Original small synthetic PDF: no user documents, embedded attachments or links.
export function probePdf(){
 const stream="BT /F1 42 Tf 50 200 Td (PLAN B TESTE) Tj ET";
 const objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 460 320] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
 let body="%PDF-1.4\n",offsets=[0];for(let i=0;i<objs.length;i++){offsets.push(body.length);body+=`${i+1} 0 obj\n${objs[i]}\nendobj\n`;}
 const pos=body.length;body+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+pos+"\n%%EOF\n";
 return Buffer.from(body,"ascii");
}
// Rendered from the original synthetic PDF above, cropped and thresholded.
// Embedded fixed PNG avoids needing Poppler to test image OCR separately.
export function probeImage(){return Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAiIAAABhCAAAAADOjJUdAAAEVUlEQVR42u2d23rbIBCETb+8/yurF60t2QYGVrvMSpn/pk0iwSwMJ4Hssj2E6PGHLUBkRxYRAFlEAGQRAZBFBEAWEQBZRABkEQGQRQRAFhEAWUQAZBEBkEUEQBYRAFlEAGQRAZBFBEAWEQBZRABkEQH4YQsQNcrxB/IJ9FLLv/Tu6NwwG8srn81+xfMalHcvphHdZeCat9TGbqhkXQYuW6fG0osUN1vvsgu3oRR2Q33Tkk2haS4y7mE3grMshJDm4uQptE1X05SoHzkiKsa/RWJd0TjoLY3/h2VIzuC0BpLC66xowucr/Qy2kAp6z7JU/1Cbsq1Q8+Rn7pawGeaqCWsvpMk7B5dx44E1lm9bTWK8mheTA822Z3HWx9P3B/Wze0gZhprHo1KNL4kUhdNzEe/WPpFeVAElWfE+w6vJYUqcn64GqWU2YWojbYmpwlBoWNH4FOhr7EzQjaSgHxyxG7nGNl50M08y1CST8p88FpneGPpdTO21uGKxiEd9HdZoM8ndeqhJSp5epI+6ERoki5TB39kuujGEpsJ9AP8v4KGnyc+LyOcGwmnGR4v7KgONhhoaFouc7+zLxG/9c2+mSXVhqud3R6i9yPbx79jV6crQmWyHcQwW6e0lhBKWYYZO5E1PKpPMW8TvMFFrQ3uBgrfkkjjkmH9J5JLpFU3MWZbBA9req5pjtmyHfJZCSaHpMW2R+rmoZZw/bNVMIHoUG8n1Kzx/mxi2OboWCers2h37aPfg/3AkRXutNgF6b2Je0fiqHk0tbFWTZOhvlAN1amK1yO0OFmXxyNZ0CUuS0SJnHHJqARH3cCTNGqLlEpZAk0U2/z5kOMXAYXl9FTT3Y+o2CRbYUGPYxjtZSeB1otHUjTPWbsmHbBFa09we32V1XqAhgTmLOBahOSn/Ld/9RZVs28hfNmEInHzVyg97pxnwJlrMy21O2t7KiuCR5dt4qDLGK8uzWnNvEQbM/Sa4znmRnYj6TDbCfMkjvjJ4RYtkr8+bxbzaIq6fEhHQonKONFSu8+ERR+53kBU/T6RNqUkWqRYFtQVnXtRwWTzQjNTD0Hn4iWsvQeLukDNdPV8g7kV6G7O5k2lFY6l275plfwwuN/sqay3i+BrE7YaatFB6EZem6uuRLE7LouPAUoug+H9zzwCbzdWOFGXAc9pAezeoqWRF1GMwLOIVpV9pZei2QBfKk7jy0RmOkvLUlPziR0VP58Nhs50XmQ+uRUxkhiei6z8uC2jc89yj+TRJqVwdrWaH8ADe8+hahhEiIprnd+xkiG/hXCT7g3XuwZ1j9E++zrxTFK6frrqGmeEw7bpwOBIvvOj1JYND+ipYvdw6i8x9O5v5+x1MbPxB5qUkNlID9zmUcyO+2wezlmSRrKR54CuLCICmqwIgiwiALCIAsogAyCICIIsIgCwiALKIAMgiAiCLCIAsIgCyiADIIgIgiwiALCIAsogAyCICIIsIgCwiAH8B9Y/i1aHgim4AAAAASUVORK5CYII=","base64");}
export function probeAudio(){
 const pcm=Buffer.alloc(2048);for(let i=0;i<1024;i++)pcm.writeInt16LE(Math.round(Math.sin(i/9)*5000),i*2);
 const wav=Buffer.alloc(44);wav.write("RIFF",0);wav.writeUInt32LE(36+pcm.length,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(pcm.length,40);
 return {wav:Buffer.concat([wav,pcm]),pcm};
}
function probeEnv(){
 const env={PATH:process.platform==="win32"?join(process.env.SystemRoot||"C:\\Windows","System32"):"/usr/bin:/bin",OMP_THREAD_LIMIT:"2"};
 for(const key of ["SystemRoot","WINDIR","TEMP","TMP","TMPDIR","LANG"])if(process.env[key])env[key]=process.env[key];
 return env;
}
// Wait for process close before releasing the shared operation lock. Only
// temporary synthetic input is given to the installed binary; it is not sandboxed.
export async function runEngineProbe(file,args,input,signal){
 abort(signal);
 const cwd=await mkdtemp(join(tmpdir(),"planb-engine-test-"));
 try{
  abort(signal);
  return await new Promise((resolve,reject)=>{
   const proc=spawn(file,args,{cwd,windowsHide:true,shell:false,stdio:["pipe","pipe","pipe"],env:probeEnv()});
   let error=null,outSize=0,errSize=0;const out=[],err=[];
   const stop=message=>{if(!error){error=Error(message);try{proc.kill();}catch{}}};
   const cancel=()=>stop("cancelled");const timer=setTimeout(()=>stop("timeout"),20000);
   const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener("abort",cancel);};
   signal?.addEventListener("abort",cancel,{once:true});if(signal?.aborted)cancel();
   proc.stdout.on("data",b=>{outSize+=b.length;if(outSize>4*1024*1024)stop("stdout limit");else if(!error)out.push(b);});
   proc.stderr.on("data",b=>{errSize+=b.length;if(errSize>128*1024)stop("stderr limit");else if(!error)err.push(b);});
   proc.stdin.on("error",()=>{});
   proc.once("error",e=>{error??=e;});
   proc.once("close",code=>{cleanup();if(error)reject(error);else resolve({code,stdout:Buffer.concat(out),stderr:Buffer.concat(err)});});
   proc.stdin.end(input);
  });
 }finally{await rmdir(cwd).catch(()=>{});}
}
const normalized=b=>b.toString("utf8").toUpperCase().replace(/\s+/g," ").trim();
export async function executeProbe(spec,loc,signal,run=runEngineProbe){
 abort(signal);let args,input=Buffer.alloc(0),matches;
 switch(spec.id){
  case "ffmpeg":{const {wav,pcm}=probeAudio();input=wav;args=["-nostdin","-hide_banner","-loglevel","error","-threads","1","-protocol_whitelist","file,pipe","-f","wav","-i","pipe:0","-map","0:a:0","-ac","1","-ar","16000","-f","s16le","pipe:1"];matches=r=>r.stdout.equals(pcm);break;}
  case "whisper":args=["--help"];matches=r=>{const text=normalized(Buffer.concat([r.stdout,r.stderr]));return text.includes("WHISPER")&&text.includes("USAGE")&&text.includes("--MODEL");};break;
  case "pdf-text":input=probePdf();args=["-f","1","-l","1","-enc","UTF-8","-layout","-","-"];matches=r=>normalized(r.stdout).includes(token);break;
  case "pdf-render":input=probePdf();args=["-f","1","-l","1","-singlefile","-scale-to","800","-png","-"];matches=r=>{const b=r.stdout;return b.length>64&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.toString("ascii",12,16)==="IHDR"&&b.readUInt32BE(16)>0&&b.readUInt32BE(16)<=800&&b.readUInt32BE(20)>0&&b.readUInt32BE(20)<=800;};break;
  case "ocr-eng":case "ocr-por":input=probeImage();args=["stdin","stdout","-l",spec.language,"--psm","7","--tessdata-dir",loc.dir];matches=r=>normalized(r.stdout)===token;break;
  default:fail(400,"Teste fora do catálogo");
 }
 const r=await run(loc.file,args,input,signal);abort(signal);
 // Some implementations of help exit 1 intentionally; no inference claimed.
 return (r.code===0||(spec.id==="whisper"&&r.code===1))&&matches(r)?(spec.id==="whisper"?"cli-ok":"passed"):"failed";
}
export function createEngineCheckClient({dataDir,platform=process.platform,run=runEngineProbe}={}){
 const root=resolve(dataDir),supported=platform==="win32";
 function inspect(){return specs.map(s=>{const {state,reason,managed}=locate(root,s);return {id:s.id,label:s.label,destination:["Dados",...s.folder,...(managed==="whisper"?[WHISPER_FOLDER]:managed==="ffmpeg"?[FFMPEG_FOLDER]:[]),s.exe].join("/"),availability:state,reason:reason??null};});}
 async function probe(id,signal){
  if(!supported)fail(405,"Testes portáteis disponíveis no Windows");
  const spec=specs.find(s=>s.id===id);if(!spec)fail(400,"Teste fora do catálogo");abort(signal);
  const loc=locate(root,spec);if(loc.state!=="available")return {state:"skipped",reason:loc.reason??loc.state};
  try{if(loc.managed==="whisper"&&(!await verifyManagedWhisper(root,signal)||inspectManagedWhisper(root).exe!==loc.file))return {state:"skipped",reason:"integrity"};if(loc.managed==="ffmpeg"&&(!await verifyManagedFFmpeg(root,signal)||inspectManagedFFmpeg(root).exe!==loc.file))return {state:"skipped",reason:"integrity"};const state=await executeProbe(spec,loc,signal,run);return {state,reason:state==="failed"?"unexpected-result":null};}
  catch{abort(signal);return {state:"failed",reason:"process-error"};}
 }
 return {supported,inspect,probe};
}
export function createEngineCheck({client,onFinished=()=>{}}){
 let task=null,job=null,controller=null,closed=false;
 const status=()=>({supported:client.supported,active:!!task,probes:client.inspect(),job:job?structuredClone(job):null});
 function start(){
  if(closed||!client.supported)fail(405,"Diagnóstico funcional indisponível");
  if(task)fail(409,"Teste em andamento");
  controller=new AbortController();const signal=controller.signal;
  job={id:randomUUID(),state:"running",startedAt:new Date().toISOString(),finishedAt:null,steps:client.inspect().map(p=>({id:p.id,state:"pending",reason:null}))};
  task=Promise.resolve().then(async()=>{
   for(const step of job.steps){abort(signal);step.state="running";Object.assign(step,await client.probe(step.id,signal));abort(signal);}
   job.state="completed";
  }).catch(()=>{job.state=signal.aborted?"cancelled":"failed";for(const step of job.steps)if(["pending","running"].includes(step.state)){step.state=signal.aborted?"cancelled":"skipped";step.reason=signal.aborted?"cancelled":"process-error";}})
   .finally(()=>{job.finishedAt=new Date().toISOString();task=null;controller=null;onFinished();});
  return status();
 }
 function cancel(id){if(!task||job.id!==id)fail(409,"Nenhum teste correspondente");controller.abort();job.state="cancelling";return status();}
 function cancelActive(){if(task&&!controller.signal.aborted)cancel(job.id);}
 async function close(){closed=true;cancelActive();await task;}
 return {status,start,cancel,cancelActive,close};
}
