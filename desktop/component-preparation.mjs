// Acquisition of pinned, non-executable model/language data only.
// No arbitrary URL, archive extraction, process launch, overwrite or update.
import {createHash,randomUUID} from "node:crypto";
import {lstatSync,realpathSync,mkdirSync} from "node:fs";
import {open,link,unlink,mkdtemp,rmdir} from "node:fs/promises";
import {join,resolve,relative} from "node:path";
import {createStorageProbe} from "./model-preparation.mjs";
const MiB=1048576;
const tessRef="65727574dfcd264acbb0c3e07860e4e9e9b22185";
const whisperRef="0b364b566045a405be7225ee1e415a073e04da77";
const tessFolder=Object.freeze(["Documentos","Tesseract","tessdata"]);
const whisperFolder=Object.freeze(["Voz"]);
const allowHf=Object.freeze(["huggingface.co","cas-bridge.xethub.hf.co","cdn-lfs.huggingface.co","cdn-lfs.hf.co","cdn-lfs-us-1.hf.co"]);
export const COMPONENT_DATA=Object.freeze([
 {id:"whisper-base",label:"Voz · Whisper base multilíngue",name:"ggml-base.bin",folder:whisperFolder,version:whisperRef,size:147951465,sha256:"60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",url:"https://huggingface.co/ggerganov/whisper.cpp/resolve/"+whisperRef+"/ggml-base.bin",hosts:allowHf},
 {id:"ocr-por",label:"OCR portátil · português",name:"por.traineddata",folder:tessFolder,version:"tessdata_fast 4.1.0",size:1982756,sha256:"c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb",url:"https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/"+tessRef+"/por.traineddata",hosts:Object.freeze(["raw.githubusercontent.com"])},
 {id:"ocr-eng",label:"OCR portátil · inglês",name:"eng.traineddata",folder:tessFolder,version:"tessdata_fast 4.1.0",size:4113088,sha256:"7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",url:"https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/"+tessRef+"/eng.traineddata",hosts:Object.freeze(["raw.githubusercontent.com"])}
].map(Object.freeze));
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const abort=signal=>{if(signal?.aborted)fail(409,"Preparação cancelada");};
const samePath=(a,b)=>relative(a,b)==="";
const safeRoot=path=>!path.startsWith("\\")&&!path.startsWith("//");
function directory(path){
 try{const s=lstatSync(path);return s.isDirectory()&&!s.isSymbolicLink()&&samePath(path,realpathSync(path))?"ready":"blocked";}
 catch(e){return e.code==="ENOENT"?"missing":"blocked";}
}
function destination(root,asset,prepare=false){
 if(!safeRoot(root)||directory(root)!=="ready")return {state:"blocked"};
 let folder=root;
 for(const item of asset.folder){
  folder=join(folder,item);let state=directory(folder);
  if(state==="missing"&&prepare){try{mkdirSync(folder);}catch(e){if(e.code!=="EEXIST")return {state:"blocked"};}state=directory(folder);}
  if(state!=="ready")return {state};
 }
 const file=join(folder,asset.name);
 try{const s=lstatSync(file);return s.isFile()&&!s.isSymbolicLink()&&samePath(file,realpathSync(file))?{folder,file,state:"present",size:s.size}:{folder,file,state:"blocked"};}
 catch(e){return {folder,file,state:e.code==="ENOENT"?"missing":"blocked"};}
}
function getAsset(id,catalog=COMPONENT_DATA){const a=catalog.find(x=>x.id===id);if(!a)fail(400,"Componente fora do catálogo");return a;}
export function validComponentBatch(ids){
 return Array.isArray(ids)&&ids.length>0&&ids.length<=COMPONENT_DATA.length&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==="string"&&COMPONENT_DATA.some(a=>a.id===id));
}
const publicAsset=(asset,d)=>({id:asset.id,label:asset.label,name:asset.name,version:asset.version,size:asset.size,sha256:asset.sha256,destination:["Dados",...asset.folder,asset.name].join("/"),state:d.state,sizeMatches:d.state==="present"?d.size===asset.size:null});
// Pinned transfer primitive also reused by the separate portable archive workflow. Never with paths/URLs from HTTP.
export async function downloadComponent(asset,handle,{signal,onProgress=()=>{},fetchImpl=fetch,idleMs=45000,deadlineMs=30*60000}={}){
 abort(signal);
 const idle=new AbortController(),combined=AbortSignal.any([signal,idle.signal,AbortSignal.timeout(deadlineMs)]);
 let timer,reader,response,written=0;
 const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>idle.abort(),idleMs);timer.unref?.();};
 try{
  let url=asset.url;
  for(let redirect=0;redirect<=4;redirect++){
   const u=new URL(url);if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||!asset.hosts.includes(u.hostname))fail(503,"Destino de transferência não autorizado");
   touch();response=await fetchImpl(u.href,{redirect:"manual",signal:combined,headers:{"user-agent":"Plan-B-Desktop/2.1","accept":"application/octet-stream","accept-encoding":"identity"}});
   if(![301,302,303,307,308].includes(response.status))break;
   const location=response.headers.get("location");await response.body?.cancel().catch(()=>{});
   if(!location||redirect===4)fail(503,"Redirecionamento não autorizado");
   try{url=new URL(location,u).href;}catch{fail(503,"Redirecionamento inválido");}
  }
  if(response?.status!==200||!response.body)fail(503,"Fonte oficial indisponível");
  const length=response.headers.get("content-length"),encoding=response.headers.get("content-encoding");
  if((length!==null&&(!/^\d+$/.test(length)||Number(length)!==asset.size))||(encoding&&encoding!=="identity"))fail(503,"Tamanho ou codificação divergente");
  reader=response.body.getReader();const hash=createHash("sha256");
  for(;;){
   abort(combined);const {value,done}=await reader.read();if(done)break;touch();
   written+=value.byteLength;if(written>asset.size)fail(503,"Transferência excedeu tamanho fixado");
   hash.update(value);let offset=0;while(offset<value.byteLength){abort(combined);const r=await handle.write(value,offset,value.byteLength-offset,null);if(!r.bytesWritten)fail(503,"Gravação interrompida");offset+=r.bytesWritten;}
   onProgress(written);
  }
  abort(combined);if(written!==asset.size||hash.digest("hex")!==asset.sha256)fail(503,"Integridade do componente divergente");
  await handle.sync();abort(combined);
 }finally{clearTimeout(timer);if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();}else await response?.body?.cancel().catch(()=>{});}
}
async function hashFile(handle,size,signal,onProgress=()=>{}){
 const stat=await handle.stat();if(!stat.isFile()||stat.size!==size)return null;
 const hash=createHash("sha256"),buffer=Buffer.alloc(256*1024);let position=0;
 while(position<size){abort(signal);const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,size-position),position);if(!bytesRead)return null;hash.update(buffer.subarray(0,bytesRead));position+=bytesRead;onProgress(position);}
 abort(signal);const end=await handle.stat();if(end.size!==stat.size||end.mtimeMs!==stat.mtimeMs||end.ctimeMs!==stat.ctimeMs)return null;
 return hash.digest("hex");
}
// Compare path observations from lstat with other lstat observations, not
// with fstat: Windows file-handle and path metadata may use different
// representations. The content is independently hashed through an open handle.
const sameIdentity=(a,b)=>!!a&&!!b&&!a.isSymbolicLink()&&!b.isSymbolicLink()&&a.dev===b.dev&&a.ino===b.ino;
const sameObject=(a,b)=>sameIdentity(a,b)&&a.isFile()&&b.isFile();
const unchangedFile=(a,b)=>sameObject(a,b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
// Use the same synchronous metadata and canonical-path API as destination().
const pathStat=async p=>lstatSync(p,{bigint:true});
const sameDirectory=(a,b)=>sameIdentity(a,b)&&a.isDirectory()&&b.isDirectory();
export function createComponentClient({dataDir,platform=process.platform,fetchImpl=fetch,storage=createStorageProbe(),download=downloadComponent,catalog=COMPONENT_DATA}={}){
 const root=resolve(dataDir),supported=platform==="win32";
 const status=()=>catalog.map(a=>publicAsset(a,destination(root,a)));
 async function verify(id,signal,onProgress){
  if(!supported)fail(405,"Preparação assistida disponível no Windows");
  const asset=getAsset(id,catalog),d=destination(root,asset);if(d.state!=="present")fail(409,"Arquivo ausente ou bloqueado");
  abort(signal);const before=await pathStat(d.file);if(!samePath(d.file,realpathSync(d.file))||!before.isFile()||before.isSymbolicLink())fail(409,"Arquivo bloqueado");
  const handle=await open(d.file,"r");
  try{
   if(!unchangedFile(before,await pathStat(d.file))||!samePath(d.file,realpathSync(d.file)))fail(409,"Arquivo alterado durante verificação");
   const sha=await hashFile(handle,asset.size,signal,onProgress);
   if(!unchangedFile(before,await pathStat(d.file))||destination(root,asset).state!=="present")fail(409,"Arquivo alterado durante verificação");
   return sha===asset.sha256?"verified":"different";
  }finally{await handle.close();}
 }
 // Aggregate preflight is conservative: every distinct destination must have
 // room for the complete batch plus the same reserve used by individual pulls.
 // No directory creation, transfer, or reservation occurs during preflight.
 async function preflightBatch(ids,signal){
  if(!supported)fail(405,"Preparação assistida disponível no Windows");
  if(!validComponentBatch(ids))fail(400,"Lote fora do catálogo fixo");
  const items=ids.map(id=>getAsset(id,catalog)),requiredMiB=Math.ceil(items.reduce((sum,a)=>sum+a.size,0)/MiB)+256;
  const check=()=>{abort(signal);for(const a of items)if(destination(root,a).state!=="missing")fail(409,"Destino existente, bloqueado ou alterado");};
  check();
  for(const target of new Set(items.map(a=>join(root,...a.folder)))){
   const space=await storage(target);check();
   if(space?.state!=="measured"||!Number.isSafeInteger(space.freeMiB)||space.freeMiB<requiredMiB)fail(507,"Espaço total insuficiente ou não confirmado");
  }
 }
 async function acquire(id,signal,onProgress=()=>{},onPhase=()=>{}){
  if(!supported)fail(405,"Preparação assistida disponível no Windows");
  const asset=getAsset(id,catalog);abort(signal);
  const before=destination(root,asset);if(before.state!=="missing")fail(409,"Destino já existe ou está bloqueado; nenhum arquivo será substituído");
  const expected=join(root,...asset.folder),space=await storage(expected);abort(signal);
  if(space?.state!=="measured"||!Number.isSafeInteger(space.freeMiB)||space.freeMiB<Math.ceil(asset.size/MiB)+256)fail(507,"Espaço de armazenamento insuficiente ou não confirmado");
  const d=destination(root,asset,true);if(d.state!=="missing"||!d.folder||!d.file)fail(409,"Destino bloqueado ou já existe");
  // A unique private working directory scopes even a partially written file.
  // Only its exact payload and empty directory may be removed; no recursive cleanup.
  const work=await mkdtemp(join(d.folder,".planb-component-")),staged=join(work,"payload.part");
  let handle,identity=null,workIdentity=null;
  try{
   if(directory(work)!=="ready")fail(409,"Pasta temporária bloqueada");
   workIdentity=await pathStat(work);
   handle=await open(staged,"wx+",0o600);identity=await pathStat(staged);
   if(!identity.isFile()||identity.isSymbolicLink())fail(409,"Arquivo temporário bloqueado");
   onPhase("downloading");await download(asset,handle,{signal,onProgress,fetchImpl});abort(signal);
   // Close the writing handle before re-reading. NTFS may finalize metadata
   // on close; hash the settled contents of the exact staged path.
   await handle.close();handle=null;abort(signal);onPhase("verifying");
   const settled=await pathStat(staged);
   const safeStage=async()=>{
    if(directory(work)!=="ready")fail(409,"Pasta temporária não está disponível");
    if(!sameDirectory(workIdentity,await pathStat(work)))fail(409,"Identidade da pasta temporária mudou");
    if(!samePath(staged,realpathSync(staged)))fail(409,"Caminho do arquivo temporário mudou");
    return true;
   };
   if(destination(root,asset).state!=="missing")fail(409,"Destino mudou");
   await safeStage();
   if(!sameObject(identity,settled))fail(409,"Identidade do arquivo temporário mudou (tipo="+settled.isFile()+", volume="+(identity.dev===settled.dev)+", índice="+(identity.ino===settled.ino)+")");
   handle=await open(staged,"r");
   if(!unchangedFile(settled,await pathStat(staged)))fail(409,"Metadados do arquivo temporário mudaram ao abrir para leitura");
   if(await hashFile(handle,asset.size,signal)!==asset.sha256)fail(503,"Integridade em disco divergente");
   if(destination(root,asset).state!=="missing"||!await safeStage()||!unchangedFile(settled,await pathStat(staged)))fail(409,"Destino ou arquivo temporário mudou");
   abort(signal);onPhase("publishing");
   // Atomic no-clobber publication on same volume. No fallback to overwrite.
   await link(staged,d.file);
   return "installed";
  }finally{
   await handle?.close().catch(()=>{});
   if(workIdentity&&directory(work)==="ready"&&sameDirectory(workIdentity,await pathStat(work).catch(()=>null))){
    if(identity&&sameObject(identity,await pathStat(staged).catch(()=>null)))await unlink(staged).catch(()=>{});
    await rmdir(work).catch(()=>{});
   }
  }
 }
 return {supported,status,verify,acquire,preflightBatch};
}
const componentError=e=>e?.status===507?"Espaço insuficiente ou não confirmado.":e?.status===409?"Destino existente, bloqueado ou alterado.":e?.status===429?"Computador sob pressão de recursos; retome mais tarde.":"Não foi possível validar ou preparar o componente.";
export function createComponentPreparation({client,onFinished=()=>{},beforeBatchItem=()=>{}}){
 let job=null,batch=null,task=null,controller=null,closed=false;
 const status=()=>({supported:client.supported,active:!!task,assets:client.status(),job:job?{...job}:null,batch:batch?structuredClone(batch):null});
 function ready(){
  if(closed||!client.supported)fail(405,"Preparação assistida indisponível");
  if(task)fail(409,"Preparação em andamento");
 }
 function finish(){task=null;controller=null;onFinished();}
 function start(action,id){
  ready();getAsset(id);const asset=client.status().find(a=>a.id===id),state=asset?.state;
  if(action==="download"?state!=="missing":action!=="verify"||state!=="present")fail(409,"Estado do componente não permite esta operação");
  controller=new AbortController();const signal=controller.signal;batch=null;
  job={id:randomUUID(),asset:id,action,state:action==="verify"?"verifying":"preparing",received:0,total:asset.size,error:null};
  task=Promise.resolve().then(async()=>{
   const progress=n=>{if(!signal.aborted)job={...job,received:n};};
   const phase=p=>{if(!signal.aborted)job={...job,state:p};};
   abort(signal);
   const state=action==="download"?await client.acquire(id,signal,progress,phase):await client.verify(id,signal,progress);
   if(state==="installed")job={...job,state,received:asset.size};
   else {abort(signal);job={...job,state,received:state==="verified"?asset.size:job.received};}
  }).catch(e=>{job={...job,state:signal.aborted?"cancelled":"failed",error:signal.aborted?null:componentError(e)};}).finally(finish);
  return status();
 }
 function startBatch(action,ids){
  ready();
  if(!["download","verify"].includes(action)||!validComponentBatch(ids))fail(400,"Selecione componentes únicos do catálogo fixo");
  const expected=action==="download"?"missing":"present",available=client.status();
  // Snapshot the exact approved IDs in catalog order. No auto-additions after consent.
  const approved=available.filter(a=>ids.includes(a.id));
  if(approved.length!==ids.length||approved.some(a=>a.state!==expected))fail(409,"A lista mudou; atualize a preparação e confirme novamente");
  controller=new AbortController();const signal=controller.signal;job=null;
  batch={id:randomUUID(),action,state:"preparing",current:null,received:0,total:approved.reduce((n,a)=>n+a.size,0),error:null,items:approved.map(a=>({asset:a.id,state:"pending",received:0,total:a.size,error:null}))};
  const account=()=>{batch.received=batch.items.reduce((n,item)=>n+item.received,0);};
  task=Promise.resolve().then(async()=>{
   abort(signal);
   if(action==="download")await client.preflightBatch(approved.map(a=>a.id),signal);
   for(const item of batch.items){
    abort(signal);beforeBatchItem(action);abort(signal);
    batch.current=item.asset;
    item.state=batch.state=action==="download"?"preparing":"verifying";
    try{
     // Recheck just before each transfer/read; the client independently rechecks
     // destination and disk again, and never overwrites an existing file.
     if(client.status().find(a=>a.id===item.asset)?.state!==expected)fail(409,"Destino alterado");
     const progress=n=>{if(!signal.aborted&&Number.isSafeInteger(n)&&n>=item.received&&n<=item.total){item.received=n;account();}};
     const phase=p=>{if(!signal.aborted)item.state=batch.state=p;};
     const result=action==="download"?await client.acquire(item.asset,signal,progress,phase):await client.verify(item.asset,signal,progress);
     if(action==="download"&&result==="installed"){
      // Link publication may finish after a cancellation request. Report the
      // committed file, never delete it, and do not begin any later item.
      item.state="installed";item.received=item.total;account();
     }else{
      abort(signal);
      if(action!=="verify"||!["verified","different"].includes(result))fail(503,"Resultado de componente inválido");
      item.state=result;if(result==="verified")item.received=item.total;account();
     }
    }catch(e){item.state=signal.aborted?"cancelled":"failed";item.error=signal.aborted?null:componentError(e);throw e;}
    abort(signal);
   }
   batch.state="completed";
  }).catch(e=>{
   batch.state=signal.aborted?"cancelled":"failed";
   batch.error=signal.aborted?null:componentError(e);
   for(const item of batch.items)if(item.state==="pending")item.state="not-run";
  }).finally(()=>{batch.current=null;finish();});
  return status();
 }
 function cancel(id){
  const current=batch??job;
  if(!task||current?.id!==id)fail(409,"Nenhuma preparação correspondente");
  if(!batch&&job.state==="publishing")fail(409,"Publicação local já iniciada; aguarde conclusão");
  // For a batch, cancellation during publication means stop AFTER the atomic
  // no-clobber link. The currently committed component remains on disk.
  controller.abort();current.state="cancelling";return status();
 }
 function cancelActive(){
  if(task&&!controller.signal.aborted&&(batch||job.state!=="publishing"))cancel((batch??job).id);
 }
 async function close(){closed=true;cancelActive();await task;}
 return {status,start,startBatch,cancel,cancelActive,close};
}
