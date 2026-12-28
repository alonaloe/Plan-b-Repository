// Audited BtbN/FFmpeg-Builds LGPL shared package. No arbitrary ZIP extraction,
// unapproved URL, PATH changes or execution. All offsets/digests are fixed.
// Prefer a month-end build preserved by the upstream two-year retention policy.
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

export const FFMPEG_FOLDER="FFmpeg-8.1.3-1018";
export const FFMPEG_ARCHIVE=Object.freeze({version:"n8.1.3-1018-g945159fc5b",release:"autobuild-2026-11-30-12-45",url:"https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n8.1.3-1018-g945159fc5b-win64-lgpl-shared-8.1.zip",size:81589449,sha256:"ee25bbe9f737686b2184ff119cada3f3db3371e73d9a5839c63feaee84537d4e",hosts:Object.freeze(["github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"])});
export const FFMPEG_FILES=Object.freeze([
 {"name":"LICENSE.txt","offset":233,"compressed":2616,"size":7651,"sha256":"da7eabb7bafdf7d3ae5e9f223aa5bdc1eece45ac569dc21b3b037520b4464768"},
 {"name":"avcodec-62.dll","offset":12112896,"compressed":39087462,"size":93880832,"sha256":"20c9273f71fd94bb9b55b6f57493101c1bf211a02a4b987e77e4707d9eef0da0"},
 {"name":"avdevice-62.dll","offset":8972105,"compressed":1862270,"size":4950016,"sha256":"8cf5d055fd305a9a201246463c7659a3619813b0faa2619d5e536a4cef1e3051"},
 {"name":"avfilter-11.dll","offset":51200488,"compressed":13344193,"size":32129536,"sha256":"a9af0928a3b91d8d53f1ec230e3772bc2ba76a742da70af6d5ea2df974c99339"},
 {"name":"avformat-62.dll","offset":64814028,"compressed":9118052,"size":19947520,"sha256":"b8cd8fb5ed6cd12825b1c4bd2b5f62f04120a8214ee6a969b861f0f40cd56c04"},
 {"name":"avutil-60.dll","offset":10954102,"compressed":1158665,"size":3026432,"sha256":"0b1870622b21d574c1a3a47e4d3f8cd60a01f699c2eefb8ed6a1798e641e107d"},
 {"name":"ffmpeg.exe","offset":64544806,"compressed":269092,"size":554496,"sha256":"fba2d2584579a961c879d58491d572fc805ceb60c67c959c4c0d8405d1a65cb9"},
 {"name":"swresample-6.dll","offset":8631710,"compressed":340265,"size":749568,"sha256":"a2678653b0111da64b1514a995265ce0f7b055c7b71aade6d293d1c8fd38fa16"},
 {"name":"swscale-9.dll","offset":73932208,"compressed":4867600,"size":12972032,"sha256":"97587940fa9003e2b245b8b5fea040c57c0dd1561cfa05b0cd0e93b29a4aad28"}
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
