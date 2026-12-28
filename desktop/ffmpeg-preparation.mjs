// Audited BtbN/FFmpeg-Builds LGPL shared package. No arbitrary ZIP extraction,
// unapproved URL, PATH changes or execution. All offsets/digests are fixed.
import {createHash} from "node:crypto";
import {lstatSync,realpathSync,readdirSync,mkdirSync} from "node:fs";
import {open,mkdtemp,link,unlink,rmdir} from "node:fs/promises";
import {join,resolve,relative} from "node:path";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {createInflateRaw} from "node:zlib";
import {downloadComponent} from "./component-preparation.mjs";
import {createStorageProbe} from "./model-preparation.mjs";
import {createWhisperPreparation} from "./whisper-preparation.mjs";

export const FFMPEG_FOLDER="FFmpeg-8.1.4-49";
export const FFMPEG_ARCHIVE=Object.freeze({version:"n8.1.4-49-gaa9f7a5289",release:"autobuild-2026-12-27-12-42",url:"https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-12-27-12-42/ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-shared-8.1.zip",size:83278276,sha256:"aa0866a71d5569ad691dd35e5cbd1bf593ac4426309e103c37f980ecb066818c",hosts:Object.freeze(["github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"])});
export const FFMPEG_FILES=Object.freeze([
 {"name":"LICENSE.txt","offset":229,"compressed":2616,"size":7651,"sha256":"da7eabb7bafdf7d3ae5e9f223aa5bdc1eece45ac569dc21b3b037520b4464768"},
 {"name":"avcodec-62.dll","offset":35619664,"compressed":39569380,"size":95339008,"sha256":"ae3000f7c5e740c81e4852eecdd3d8f46875e93fe66db856d31e035d6c916ff2"},
 {"name":"avdevice-62.dll","offset":75189172,"compressed":3351644,"size":8058368,"sha256":"f1a69d839e1508d93cd04c7e4ab962eaa0b37888a03b6c51eec90fa839f2b82e"},
 {"name":"avfilter-11.dll","offset":2757131,"compressed":13268870,"size":31881216,"sha256":"a510c3ccb75921b91a573d375bff9af47f9f5de5bd81f293dc52e614e60d8ebb"},
 {"name":"avformat-62.dll","offset":24916959,"compressed":9199127,"size":20125696,"sha256":"9995a7a9d9257d66b521aa9564df8b6bd7e9790f8f5b0ca0409742940503fbc2"},
 {"name":"avutil-60.dll","offset":34456550,"compressed":1162987,"size":3032064,"sha256":"199c3c509fadb8a71fe60d454f7902ad596fcb36a7b6db55229817d8e2941dc1"},
 {"name":"ffmpeg.exe","offset":24643993,"compressed":272838,"size":561152,"sha256":"d64aa550c35dab59530399b383992fdd9df6af7964748222b054e90f5d4cfca5"},
 {"name":"swresample-6.dll","offset":34116215,"compressed":340209,"size":749056,"sha256":"85670c65b83c2ad85ac5099e3ef64550b1ed477228eda93ee6b3b8c308bef0be"},
 {"name":"swscale-9.dll","offset":78540942,"compressed":4702657,"size":12526592,"sha256":"040ea88d0ae7b54c455aeea4f76890ca6c49f5279db4d5538ec43b9b34c6ffb7"}
].map(Object.freeze));
const expandedBytes=FFMPEG_FILES.reduce((n,f)=>n+f.size,0);
export const FFMPEG_REQUIRED_MIB=Math.ceil((FFMPEG_ARCHIVE.size+expandedBytes)/1048576)+256;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const abort=signal=>{if(signal?.aborted)fail(409,"Preparação cancelada");};
const samePath=(a,b)=>relative(a,b)==="";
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
export function inspectManagedFFmpeg(dataDir){
 const voice=voiceFolder(dataDir),folder=join(voice.folder,FFMPEG_FOLDER);
 if(voice.state!=="ready")return {folder,state:voice.state};
 const state=dirState(folder);if(state!=="ready")return {folder,state};
 try{
  const names=readdirSync(folder).sort(),expected=FFMPEG_FILES.map(f=>f.name).sort();
  if(names.length!==expected.length||names.some((n,i)=>n!==expected[i])||!FFMPEG_FILES.every(f=>safeFile(join(folder,f.name),f.size)))return {folder,state:"different"};
  return {folder,state:"present",exe:join(folder,"ffmpeg.exe")};
 }catch{return {folder,state:"blocked"};}
}
// Stream at bounded chunk size. Compare canonical path metadata against path
// metadata (not fstat identity, which has different Windows representations).
async function openChecked(file,size,fn,signal){
 abort(signal);if(!safeFile(file,size))fail(409,"Arquivo bloqueado ou divergente");
 const before=stat(file),h=await open(file,"r");
 try{
  const start=await h.stat();if(!start.isFile()||start.size!==size||!unchanged(before,stat(file)))fail(409,"Arquivo alterado");
  const result=await fn(h);
  const end=await h.stat();abort(signal);
  if(end.size!==start.size||end.mtimeMs!==start.mtimeMs||end.ctimeMs!==start.ctimeMs||!unchanged(before,stat(file))||!safeFile(file,size))fail(409,"Arquivo alterado");
  return result;
 }finally{await h.close();}
}
async function* span(h,start,size,signal){
 const end=start+size;
 for(let pos=start;pos<end;){
  abort(signal);const bytes=Buffer.allocUnsafe(Math.min(256*1024,end-pos)),{bytesRead}=await h.read(bytes,0,bytes.length,pos);
  if(!bytesRead)fail(409,"Arquivo truncado");pos+=bytesRead;yield bytes.subarray(0,bytesRead);
 }
}
async function digest(h,size,signal,progress=()=>{}){
 const hash=createHash("sha256");let count=0;
 for await(const b of span(h,0,size,signal)){hash.update(b);count+=b.length;progress(count);}
 return hash.digest("hex");
}
async function checkPE(h,f,signal){
 if(f.name==="LICENSE.txt")return true;
 abort(signal);const dos=Buffer.alloc(64);if((await h.read(dos,0,64,0)).bytesRead!==64||dos.toString("ascii",0,2)!=="MZ")return false;
 const offset=dos.readUInt32LE(60);if(offset<64||offset>1048576||offset+24>f.size)return false;
 const pe=Buffer.alloc(24);if((await h.read(pe,0,24,offset)).bytesRead!==24||!pe.subarray(0,4).equals(Buffer.from([80,69,0,0]))||pe.readUInt16LE(4)!==0x8664)return false;
 const flags=pe.readUInt16LE(22);return (flags&2)!==0&&Boolean(flags&0x2000)===f.name.endsWith(".dll");
}
async function verifyFile(path,f,signal,progress=()=>{}){
 return openChecked(path,f.size,async h=>await digest(h,f.size,signal,progress)===f.sha256&&await checkPE(h,f,signal),signal);
}
export async function verifyManagedFFmpeg(dataDir,signal,onProgress=()=>{}){
 const info=inspectManagedFFmpeg(dataDir);if(info.state!=="present")return false;
 const id=stat(info.folder),observations=[];let read=0;
 for(const f of FFMPEG_FILES){
  abort(signal);try{const path=join(info.folder,f.name),first=stat(path);if(!await verifyFile(path,f,signal,n=>onProgress(read+n))||!unchanged(first,stat(path)))return false;observations.push([path,first]);}catch{abort(signal);return false;}read+=f.size;
 }
 abort(signal);try{return inspectManagedFFmpeg(dataDir).state==="present"&&same(id,stat(info.folder))&&observations.every(([path,first])=>unchanged(first,stat(path)));}catch{return false;}
}
function publicStatus(dataDir){
 return {state:inspectManagedFFmpeg(dataDir).state,version:FFMPEG_ARCHIVE.version,downloadBytes:FFMPEG_ARCHIVE.size,installedBytes:expandedBytes,destination:"Dados/Voz/"+FFMPEG_FOLDER,sha256:FFMPEG_ARCHIVE.sha256,license:"LGPL-3.0",source:FFMPEG_ARCHIVE.url};
}
// Only remove owned files from the same physical directory; never recursively
// remove another installation, a redirected folder or an unexpected file.
async function clean(folder,identity,owned){
 if(!identity)return;
 try{
  if(dirState(folder)!=="ready"||!same(identity,stat(folder)))return;
  for(const [name,fileId] of owned){
   if(dirState(folder)!=="ready"||!same(identity,stat(folder)))return;
   const path=join(folder,name);try{if(same(fileId,stat(path))&&samePath(path,realpathSync(path)))await unlink(path);}catch{}
  }
  if(dirState(folder)==="ready"&&same(identity,stat(folder)))await rmdir(folder).catch(()=>{});
 }catch{}
}
export function createFFmpegClient({dataDir,platform=process.platform,arch=process.arch,fetchImpl=fetch,storage=createStorageProbe(),download=downloadComponent}={}){
 const supported=platform==="win32"&&arch==="x64",status=()=>publicStatus(dataDir);
 async function acquire(signal,onProgress=()=>{},onPhase=()=>{}){
  if(!supported)fail(405,"FFmpeg portátil disponível no Windows x64");
  abort(signal);if(status().state!=="missing")fail(409,"Destino existente ou bloqueado");
  const {folder:voice}=voiceFolder(dataDir),free=await storage(voice);abort(signal);
  if(free?.reason==="redirected")fail(507,"Pasta de dados redirecionada");
  if(free?.state!=="measured"||!Number.isSafeInteger(free.freeMiB)||free.freeMiB<FFMPEG_REQUIRED_MIB)fail(507,"Espaço insuficiente ou desconhecido");
  if(voiceFolder(dataDir,true).state!=="ready"||status().state!=="missing")fail(409,"Destino alterado");
  const voiceId=stat(voice),dest=join(voice,FFMPEG_FOLDER),work=await mkdtemp(join(voice,".planb-ffmpeg-"));
  let workId,destId,success=false;const staged=new Map(),published=new Map();
  const checkParent=()=>{if(voiceFolder(dataDir).state!=="ready"||!same(voiceId,stat(voice))||dirState(work)!=="ready"||!same(workId,stat(work)))fail(409,"Destino alterado");};
  async function create(name,writer){
   checkParent();const path=join(work,name),h=await open(path,"wx+",0o600);
   try{staged.set(name,stat(path));await writer(h);await h.sync();}finally{await h.close();}
  }
  try{
   if(dirState(work)!=="ready")fail(409,"Pasta temporária bloqueada");workId=stat(work);checkParent();
   const payload="archive.part",file=join(work,payload);
   await create(payload,async h=>{onPhase("downloading");await download(FFMPEG_ARCHIVE,h,{signal,onProgress,fetchImpl});});
   abort(signal);checkParent();onPhase("verifying");
   await openChecked(file,FFMPEG_ARCHIVE.size,async archive=>{
    if(await digest(archive,FFMPEG_ARCHIVE.size,signal)!==FFMPEG_ARCHIVE.sha256)fail(503,"Arquivo oficial divergente");
    for(const f of FFMPEG_FILES){
     abort(signal);checkParent();
     await create(f.name,async h=>{
      // The ZIP central directory is not parsed: fixed byte range and output
      // size. Streaming decompression checks every output chunk before write.
      let count=0;const hash=createHash("sha256");
      await pipeline(Readable.from(span(archive,f.offset,f.compressed,signal)),createInflateRaw(),async source=>{
       for await(const bytes of source){
        abort(signal);if(count+bytes.length>f.size)fail(503,"Binário oficial divergente");
        hash.update(bytes);let offset=0;
        while(offset<bytes.length){abort(signal);const {bytesWritten}=await h.write(bytes,offset,bytes.length-offset,count+offset);if(!bytesWritten)fail(503,"Arquivo truncado");offset+=bytesWritten;}count+=bytes.length;
       }
      },{signal});
      if(count!==f.size||hash.digest("hex")!==f.sha256||!await checkPE(h,f,signal))fail(503,"Binário oficial divergente");
     });
    }
   },signal);
   for(const f of FFMPEG_FILES){checkParent();if(!await verifyFile(join(work,f.name),f,signal))fail(503,"Arquivo preparado divergente");}
   abort(signal);checkParent();if(status().state!=="missing")fail(409,"Destino existente");
   onPhase("publishing");mkdirSync(dest);destId=stat(dest);
   for(const f of FFMPEG_FILES){
    checkParent();if(dirState(dest)!=="ready"||!same(destId,stat(dest))||!same(staged.get(f.name),stat(join(work,f.name))))fail(409,"Destino alterado");
    await link(join(work,f.name),join(dest,f.name));published.set(f.name,staged.get(f.name));
   }
   if(!await verifyManagedFFmpeg(dataDir,undefined))fail(503,"Publicação não verificada");success=true;return "installed";
  }finally{if(!success)await clean(dest,destId,published);await clean(work,workId,staged);}
 }
 async function verify(signal,onProgress){if(!supported)fail(405,"Verificação disponível no Windows x64");return await verifyManagedFFmpeg(dataDir,signal,onProgress)?"verified":"different";}
 return {supported,status,acquire,verify};
}
export const createFFmpegPreparation=opts=>createWhisperPreparation({...opts,label:"o FFmpeg"});
