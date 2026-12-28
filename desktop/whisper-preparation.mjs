// Only this reviewed archive is accepted. No generic ZIP extraction, remote
// manifest, arbitrary file, executable launch, or update of an existing folder.
import {createHash,randomUUID} from "node:crypto";
import {lstatSync,realpathSync,readdirSync,mkdirSync} from "node:fs";
import {open,mkdtemp,link,unlink,rmdir} from "node:fs/promises";
import {resolve,join,relative} from "node:path";
import {inflateRawSync} from "node:zlib";
import {downloadComponent} from "./component-preparation.mjs";
import {createStorageProbe} from "./model-preparation.mjs";

export const WHISPER_FOLDER="Whisper-b5907";
export const WHISPER_ARCHIVE=Object.freeze({version:"b5907",commit:"5eaee0cc9024eb9e9a99469199920c8b7f5cb9ec",url:"https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",size:9168428,sha256:"ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",hosts:Object.freeze(["github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"])});
// Compressed byte spans and output digests were reviewed against the exact
// upstream archive. No archive-provided filename, path or size reaches disk.
export const WHISPER_FILES=Object.freeze([

 {"name":"ggml-base.dll","offset":21387,"compressed":312389,"size":730112,"sha256":"8d39c07aa87336605b9f635a620dca54717a05ee469a0a8360a98548c13f79f0"},
 {"name":"ggml-cpu-alderlake.dll","offset":333836,"compressed":356023,"size":1020928,"sha256":"ad8f82b0844638d32ae3430164253c2959c6ced3df91dfe537bf4a4659a78192"},
 {"name":"ggml-cpu-cannonlake.dll","offset":689920,"compressed":371284,"size":1064448,"sha256":"ee77279108cabd969f343d59e1b276cd4865e253fd9a95ff2964a3ffc8deb1e1"},
 {"name":"ggml-cpu-cascadelake.dll","offset":1061266,"compressed":372678,"size":1069056,"sha256":"5fc36128c3fd4bdd9695a15a6fb107f0ddae8dfdfff5ebeb2c164cb86fab6c44"},
 {"name":"ggml-cpu-haswell.dll","offset":1434002,"compressed":356274,"size":1021952,"sha256":"4f73242546d21ac9d969d7f0b65b59425b6735f200a282217e4bcdb1241b7412"},
 {"name":"ggml-cpu-icelake.dll","offset":1790334,"compressed":372663,"size":1069056,"sha256":"0c81fb0c1eb667d16704db6769746452204765948e0acccf5a4ac0c24d48de87"},
 {"name":"ggml-cpu-sandybridge.dll","offset":2163059,"compressed":365877,"size":1051136,"sha256":"7359322839c10611644a5f4905ae2bf94727f0d75199f7952c0156bbc07428a4"},
 {"name":"ggml-cpu-skylakex.dll","offset":2528995,"compressed":371263,"size":1064448,"sha256":"1677c24c9dfc47e78af1a23151c39d7275198bc6195c6d3c6b303ab845527d48"},
 {"name":"ggml-cpu-sse42.dll","offset":2900314,"compressed":310281,"size":854016,"sha256":"12750ca1f363f89aac65897eec07e263f529fd4935d0ee12922663c7904b95e2"},
 {"name":"ggml-cpu-x64.dll","offset":3210649,"compressed":313272,"size":859136,"sha256":"c693e520294a5c4c664676d32a5adbd4dd4afc737abd7f722299833d46807ad1"},
 {"name":"ggml.dll","offset":3523967,"compressed":27398,"size":62464,"sha256":"854b3c776bf7b5dfe12dc64206a81fece241582d49adff87346b934e1f006361"},
 {"name":"whisper-cli.exe","offset":7486903,"compressed":227969,"size":500736,"sha256":"5d6dfed3346283b7deda6059540903c9fcffb438bdb9691dbbef8703215e74ab"},
 {"name":"whisper.dll","offset":8850180,"compressed":315260,"size":1315840,"sha256":"9b97c86cc0980bf630c673916b2ab7a3f8f591bc8ed59361210d21d111b61e79"}
].map(Object.freeze));
const NOTICE="MIT License\n\nCopyright (c) 2023-2026 The ggml authors\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n";
const NOTICE_FILE=Object.freeze({name:"LICENSE.txt",size:Buffer.byteLength(NOTICE),sha256:"94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d"});
const installedFiles=Object.freeze([...WHISPER_FILES,NOTICE_FILE]);
const expandedBytes=installedFiles.reduce((n,f)=>n+f.size,0);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const abort=signal=>{if(signal?.aborted)fail(409,"Preparação cancelada");};
const samePath=(a,b)=>relative(a,b)==="";
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const stat=p=>lstatSync(p,{bigint:true});
const same=(a,b)=>!!a&&!!b&&a.dev===b.dev&&a.ino===b.ino&&!a.isSymbolicLink()&&!b.isSymbolicLink();
const unchanged=(a,b)=>same(a,b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
function dirState(p){
 try{const st=stat(p);return st.isDirectory()&&!st.isSymbolicLink()&&samePath(p,realpathSync(p))?"ready":"blocked";}
 catch(e){return e.code==="ENOENT"?"missing":"blocked";}
}
function voiceFolder(dataDir,prepare=false){
 const root=resolve(dataDir),folder=join(root,"Voz");
 if(root.startsWith("\\")||root.startsWith("//")||dirState(root)!=="ready")return {folder,state:"blocked"};
 let state=dirState(folder);
 if(state==="missing"&&prepare){try{mkdirSync(folder);}catch(e){if(e.code!=="EEXIST")return {folder,state:"blocked"};}state=dirState(folder);}
 return {folder,state};
}
function safeFile(file,size){
 try{const s=stat(file);return s.isFile()&&!s.isSymbolicLink()&&samePath(file,realpathSync(file))&&s.size===BigInt(size);}
 catch{return false;}
}
export function inspectManagedWhisper(dataDir){
 const voice=voiceFolder(dataDir),folder=join(voice.folder,WHISPER_FOLDER);
 if(voice.state!=="ready")return {folder,state:voice.state};
 const state=dirState(folder);if(state!=="ready")return {folder,state};
 try{
  const names=readdirSync(folder).sort(),expected=installedFiles.map(f=>f.name).sort();
  if(names.length!==expected.length||names.some((n,i)=>n!==expected[i]))return {folder,state:"different"};
  if(!installedFiles.every(f=>safeFile(join(folder,f.name),f.size)))return {folder,state:"different"};
  return {folder,state:"present",exe:join(folder,"whisper-cli.exe")};
 }catch{return {folder,state:"blocked"};}
}
function checkPortable(bytes,name){
 if(bytes.length<128||bytes.subarray(0,2).toString()!=="MZ")return false;
 const offset=bytes.readUInt32LE(60);
 if(offset<64||offset+24>bytes.length||!bytes.subarray(offset,offset+4).equals(Buffer.from([80,69,0,0]))||bytes.readUInt16LE(offset+4)!==0x8664)return false;
 const flags=bytes.readUInt16LE(offset+22);
 return (flags&2)!==0&&Boolean(flags&0x2000)===name.endsWith(".dll");
}
export function extractPinnedWhisper(archive){
 if(!Buffer.isBuffer(archive)||archive.length!==WHISPER_ARCHIVE.size||sha(archive)!==WHISPER_ARCHIVE.sha256)fail(503,"Arquivo oficial divergente");
 const files=[];
 for(const f of WHISPER_FILES){
  const bytes=inflateRawSync(archive.subarray(f.offset,f.offset+f.compressed),{maxOutputLength:f.size});
  if(bytes.length!==f.size||sha(bytes)!==f.sha256||!checkPortable(bytes,f.name))fail(503,"Binário oficial divergente");
  files.push({name:f.name,bytes});
 }
 const notice=Buffer.from(NOTICE);if(sha(notice)!==NOTICE_FILE.sha256)fail(503,"Aviso de licença divergente");
 return [...files,{name:NOTICE_FILE.name,bytes:notice}];
}
async function readExact(file,size,signal){
 abort(signal);if(!safeFile(file,size))fail(409,"Arquivo bloqueado ou divergente");
 const before=stat(file),h=await open(file,"r");
 try{
  const start=await h.stat();if(!start.isFile()||start.size!==size||!unchanged(before,stat(file)))fail(409,"Arquivo alterado");
  const bytes=Buffer.alloc(size);
  let pos=0;while(pos<size){abort(signal);const r=await h.read(bytes,pos,Math.min(256*1024,size-pos),pos);if(!r.bytesRead)fail(409,"Arquivo truncado");pos+=r.bytesRead;}
  const end=await h.stat();abort(signal);if(end.size!==start.size||end.mtimeMs!==start.mtimeMs||end.ctimeMs!==start.ctimeMs||!unchanged(before,stat(file))||!safeFile(file,size))fail(409,"Arquivo alterado");
  return bytes;
 }finally{await h.close();}
}
export async function verifyManagedWhisper(dataDir,signal,onProgress=()=>{}){
 const before=inspectManagedWhisper(dataDir);if(before.state!=="present")return false;
 const id=stat(before.folder);let read=0;const observations=[];
 for(const f of installedFiles){
  abort(signal);
  try{const path=join(before.folder,f.name),first=stat(path);if(sha(await readExact(path,f.size,signal))!==f.sha256||!unchanged(first,stat(path)))return false;observations.push([path,first]);}catch{abort(signal);return false;}
  read+=f.size;onProgress(read);
 }
 abort(signal);try{return inspectManagedWhisper(dataDir).state==="present"&&same(id,stat(before.folder))&&observations.every(([path,first])=>unchanged(first,stat(path)));}catch{return false;}
}
function publicStatus(dataDir){
 const {state}=inspectManagedWhisper(dataDir);
 return {state,version:WHISPER_ARCHIVE.version,downloadBytes:WHISPER_ARCHIVE.size,installedBytes:expandedBytes,destination:"Dados/Voz/"+WHISPER_FOLDER,sha256:WHISPER_ARCHIVE.sha256,license:"MIT",source:WHISPER_ARCHIVE.url};
}
// Cleanup only identified files and an empty directory. Do not recursively
// remove a destination or follow a replaced handle/path.
async function clean(folder,identity,owned){
 if(!identity)return;
 try{
  if(dirState(folder)!=="ready"||!same(identity,stat(folder)))return;
  for(const [name,fileId] of owned){
   if(dirState(folder)!=="ready"||!same(identity,stat(folder)))return;
   const path=join(folder,name);
   try{if(same(fileId,stat(path))&&samePath(path,realpathSync(path)))await unlink(path);}catch{}
  }
  if(dirState(folder)==="ready"&&same(identity,stat(folder)))await rmdir(folder).catch(()=>{});
 }catch{}
}
export function createWhisperClient({dataDir,platform=process.platform,arch=process.arch,fetchImpl=fetch,storage=createStorageProbe(),download=downloadComponent}={}){
 const supported=platform==="win32"&&arch==="x64";
 const status=()=>publicStatus(dataDir);
 async function acquire(signal,onProgress=()=>{},onPhase=()=>{}){
  if(!supported)fail(405,"Whisper portátil disponível no Windows x64");
  abort(signal);if(status().state!=="missing")fail(409,"Destino existente ou bloqueado");
  const {folder:voice}=voiceFolder(dataDir),free=await storage(voice);abort(signal);
  if(free?.reason==="redirected")fail(507,"Pasta de dados redirecionada");
  if(free?.state!=="measured"||!Number.isSafeInteger(free.freeMiB)||free.freeMiB<Math.ceil((WHISPER_ARCHIVE.size+expandedBytes)/1048576)+256)fail(507,"Espaço insuficiente ou desconhecido");
  if(voiceFolder(dataDir,true).state!=="ready"||status().state!=="missing")fail(409,"Destino alterado");
  const voiceId=stat(voice),dest=join(voice,WHISPER_FOLDER),work=await mkdtemp(join(voice,".planb-whisper-"));
  let workId,destId,success=false;const staged=new Map(),published=new Map();
  const checkParent=()=>{if(voiceFolder(dataDir).state!=="ready"||!same(voiceId,stat(voice))||dirState(work)!=="ready"||!same(workId,stat(work)))fail(409,"Destino alterado");};
  async function write(name,bytes){
   checkParent();const path=join(work,name),h=await open(path,"wx",0o600);
   try{staged.set(name,stat(path));if(bytes){await h.writeFile(bytes);await h.sync();}}finally{await h.close();}
  }
  try{
   if(dirState(work)!=="ready")fail(409,"Pasta temporária bloqueada");workId=stat(work);checkParent();
   const payload="archive.part",file=join(work,payload),h=await open(file,"wx+",0o600);
   try{staged.set(payload,stat(file));onPhase("downloading");await download(WHISPER_ARCHIVE,h,{signal,onProgress,fetchImpl});}finally{await h.close();}
   abort(signal);checkParent();onPhase("verifying");
   const archive=await readExact(file,WHISPER_ARCHIVE.size,signal),files=extractPinnedWhisper(archive);
   for(const f of files){abort(signal);await write(f.name,f.bytes);}
   for(const f of installedFiles){checkParent();if(sha(await readExact(join(work,f.name),f.size,signal))!==f.sha256)fail(503,"Arquivo preparado divergente");}
   abort(signal);checkParent();if(status().state!=="missing")fail(409,"Destino existente");
   // Logical publication: exclusive directory creation, then no-overwrite
   // hardlinks. A partial folder never resolves as an installed engine.
   // Cancellation is accepted only before this bounded critical section.
   onPhase("publishing");mkdirSync(dest);destId=stat(dest);
   for(const f of installedFiles){
    checkParent();if(dirState(dest)!=="ready"||!same(destId,stat(dest))||!same(staged.get(f.name),stat(join(work,f.name))))fail(409,"Destino alterado");
    await link(join(work,f.name),join(dest,f.name));published.set(f.name,staged.get(f.name));
   }
   if(!await verifyManagedWhisper(dataDir,undefined))fail(503,"Publicação não verificada");
   success=true;return "installed";
  }finally{
   if(!success)await clean(dest,destId,published);
   await clean(work,workId,staged);
  }
 }
 async function verify(signal,onProgress){if(!supported)fail(405,"Verificação disponível no Windows x64");return await verifyManagedWhisper(dataDir,signal,onProgress)?"verified":"different";}
 return {supported,status,acquire,verify};
}
const safeErrors=new Set(["Fonte oficial indisponível","Tamanho ou codificação divergente","Transferência excedeu tamanho fixado","Integridade do componente divergente","Destino de transferência não autorizado","Redirecionamento não autorizado","Redirecionamento inválido","Arquivo oficial divergente","Binário oficial divergente","Aviso de licença divergente","Arquivo preparado divergente","Publicação não verificada","Arquivo bloqueado ou divergente","Arquivo alterado","Arquivo truncado"]);
const errText=(e,label)=>e?.message==="Pasta de dados redirecionada"&&e?.status===507?"Pasta de dados redirecionada; use uma instalação em pasta local física.":e?.status===507?"Espaço insuficiente ou desconhecido.":safeErrors.has(e?.message)?e.message+".":e?.status===409?"Destino existente, bloqueado ou alterado.":"Não foi possível validar ou preparar "+label+".";
export function createWhisperPreparation({client,onFinished=()=>{},label="o Whisper"}={}){
 let job=null,task=null,controller=null,closed=false;
 const status=()=>({supported:client.supported,active:!!task,package:client.status(),job:job?{...job}:null});
 function start(action){
  if(closed||!client.supported)fail(405,"Preparação indisponível para "+label);
  if(task)fail(409,"Preparação em andamento");
  const p=client.status();if(action==="download"?p.state!=="missing":action!=="verify"||p.state!=="present")fail(409,"Estado não permite a operação");
  controller=new AbortController();const signal=controller.signal;
  job={id:randomUUID(),action,state:action==="download"?"preparing":"verifying",phase:action==="download"?"preparing":"verifying",received:0,total:action==="download"?p.downloadBytes:p.installedBytes,error:null,errorCode:null};
  task=Promise.resolve().then(async()=>{
   const progress=n=>{if(!signal.aborted&&Number.isSafeInteger(n)&&n>=job.received&&n<=job.total)job.received=n;};
   const phase=p=>{if(!signal.aborted)job.state=job.phase=p;};
   abort(signal);const result=action==="download"?await client.acquire(signal,progress,phase):await client.verify(signal,progress);
   if(result!=="installed")abort(signal);
   job.state=result;if(result==="installed"||result==="verified")job.received=job.total;
  }).catch(e=>{job.state=signal.aborted?"cancelled":"failed";job.error=signal.aborted?null:errText(e,label);job.errorCode=signal.aborted?null:Number.isSafeInteger(e?.status)?String(e.status):["EPERM","EXDEV","EEXIST","ENOENT","EACCES","EINVAL","ENOSPC","ENOTSUP"].includes(e?.code)?e.code:"unknown";}).finally(()=>{task=null;controller=null;onFinished();});
  return status();
 }
 function cancel(id){if(!task||job.id!==id||job.state==="publishing")fail(409,"Operação não pode ser interrompida agora");controller.abort();job.state="cancelling";return status();}
 function cancelActive(){if(task&&job.state!=="publishing"&&!controller.signal.aborted)cancel(job.id);}
 async function close(){closed=true;cancelActive();await task;}
 return {status,start,cancel,cancelActive,close};
}
