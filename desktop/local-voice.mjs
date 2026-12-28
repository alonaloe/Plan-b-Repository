// Voice conversion and inference stay on the host. No shell, URLs, download or remote endpoint.
import {existsSync,lstatSync,realpathSync,statfsSync} from "node:fs";
import {mkdtemp,writeFile,readFile,rm,lstat} from "node:fs/promises";
import {join,resolve,relative} from "node:path";
import {tmpdir,availableParallelism,totalmem,freemem,platform,arch} from "node:os";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {inspectDependencyFolders,documentEngineSetup} from "./document-text.mjs";
import {inspectManagedWhisper,verifyManagedWhisper,WHISPER_FOLDER} from "./whisper-preparation.mjs";
import {inspectManagedFFmpeg,verifyManagedFFmpeg,FFMPEG_FOLDER} from "./ffmpeg-preparation.mjs";
const exec=promisify(execFile);
export const voiceFormats={"audio/webm":"matroska","audio/ogg":"ogg","audio/mp4":"mov","audio/wav":"wav"};
export const languages=["auto","pt","en"];
export const modelFile="ggml-base.bin";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const MiB=1024*1024;
function readyFile(root,path,min=1){
 try{const st=lstatSync(path);return st.isFile()&&!st.isSymbolicLink()&&st.size>=min&&relative(root,realpathSync(path))===relative(root,path);}catch{return false;}
}
export function voicePaths(dataDir){
 const folder=resolve(dataDir,"Voz");
 const legacy=join(folder,"whisper-cli.exe"),legacyFFmpeg=join(folder,"ffmpeg.exe"),model=join(folder,modelFile);
 let absent=false;try{lstatSync(legacy);}catch(e){absent=e.code==="ENOENT";}
 const managed=absent?inspectManagedWhisper(dataDir):null;
 const managedDataDir=managed?.state==="present"?resolve(dataDir):null;
 const exe=managedDataDir?managed.exe:legacy;
 let ffmpegAbsent=false;try{lstatSync(legacyFFmpeg);}catch(e){ffmpegAbsent=e.code==="ENOENT";}
 const managedFFmpeg=ffmpegAbsent?inspectManagedFFmpeg(dataDir):null;
 const ffmpegDataDir=managedFFmpeg?.state==="present"?resolve(dataDir):null;
 const ffmpeg=ffmpegDataDir?managedFFmpeg.exe:legacyFFmpeg;
 let safe=false;try{safe=existsSync(folder)&&lstatSync(folder).isDirectory()&&!lstatSync(folder).isSymbolicLink()&&relative(folder,realpathSync(folder))==="";}catch{}
 const files=[["whisper-cli.exe",exe,1],["ffmpeg.exe",ffmpeg,1],[modelFile,model,MiB]].map(([name,path,min])=>({name,found:safe&&readyFile(folder,path,min)}));
 return {folder,exe,ffmpeg,model,files,managedDataDir,ffmpegDataDir,ffmpegSource:ffmpegDataDir?"managed":ffmpegAbsent?"missing":"manual",source:managedDataDir?"managed":absent?"missing":"manual",ready:safe&&files.every(f=>f.found)};
}
export function wavSeconds(bytes){
 if(bytes.length<44||bytes.length>6*MiB||bytes.toString("ascii",0,4)!=="RIFF"||bytes.toString("ascii",8,12)!=="WAVE")fail(400,"Conversão WAV inválida");
 let fmt=null,data=null;
 for(let offset=12;offset+8<=bytes.length;){
  const id=bytes.toString("ascii",offset,offset+4),size=bytes.readUInt32LE(offset+4),start=offset+8;if(start+size>bytes.length)fail(400,"WAV truncado");
  if(id==="fmt "&&size>=16)fmt={format:bytes.readUInt16LE(start),channels:bytes.readUInt16LE(start+2),rate:bytes.readUInt32LE(start+4),bits:bytes.readUInt16LE(start+14)};
  if(id==="data")data=size;
  offset=start+size+(size%2);
 }
 if(!fmt||fmt.format!==1||fmt.channels!==1||fmt.rate!==16000||fmt.bits!==16||!data||data%2)fail(400,"WAV precisa ser PCM mono 16 kHz");
 return data/32000;
}
const runDefault=(exe,args,opts)=>exec(exe,args,opts);
function safeEnv(){
 const env={PATH:process.platform==="win32"?join(process.env.SystemRoot||"C:\\Windows","System32"):"/usr/bin:/bin"};
 for(const key of ["SystemRoot","WINDIR","TEMP","TMP","TMPDIR","LANG"])if(process.env[key])env[key]=process.env[key];
 return env;
}
export async function transcribeAudio({bytes,mime,language,paths,signal,run=runDefault}){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>5*MiB||!Object.hasOwn(voiceFormats,mime)||!languages.includes(language))fail(400,"Áudio ou idioma inválido");
 if(!paths.ready)fail(409,"Instale Whisper e FFmpeg locais na pasta Voz");
 signal?.throwIfAborted();
 const work=await mkdtemp(join(tmpdir(),"planb-voice-"));
 const source=join(work,"source.audio"),wav=join(work,"normalized.wav"),output=join(work,"transcript");
 const cfg={cwd:work,windowsHide:true,env:safeEnv(),maxBuffer:256*1024,signal};
 try{
  await writeFile(source,bytes,{mode:0o600});
  const demux=voiceFormats[mime];
  if(paths.ffmpegDataDir&&(!await verifyManagedFFmpeg(paths.ffmpegDataDir,signal)||inspectManagedFFmpeg(paths.ffmpegDataDir).exe!==paths.ffmpeg))fail(409,"FFmpeg preparado diverge do catálogo; confira a integridade");
  try{await run(paths.ffmpeg,["-nostdin","-hide_banner","-loglevel","error","-threads","2","-filter_threads","1","-protocol_whitelist","file,pipe","-f",demux,...(demux==="mov"?["-enable_drefs","0","-use_absolute_path","0"]:[]),"-i",source,"-map","0:a:0","-vn","-sn","-dn","-ac","1","-ar","16000","-c:a","pcm_s16le","-t","181","-y",wav],{...cfg,timeout:60000});}catch{signal?.throwIfAborted();fail(503,"FFmpeg não conseguiu converter o áudio local");}
  signal?.throwIfAborted();
  const st=await lstat(wav).catch(()=>null);if(!st||!st.isFile()||st.isSymbolicLink()||st.size>6*MiB)fail(400,"WAV ausente ou muito grande");
  const seconds=wavSeconds(await readFile(wav));if(seconds>180)fail(400,"Áudio maior que 3 minutos; divida a gravação");
  if(paths.managedDataDir&&(!await verifyManagedWhisper(paths.managedDataDir,signal)||inspectManagedWhisper(paths.managedDataDir).exe!==paths.exe))fail(409,"Whisper preparado diverge do catálogo; confira a integridade");
  try{await run(paths.exe,["-m",paths.model,"-f",wav,"-l",language,"-ng","-t",String(Math.max(1,Math.min(4,availableParallelism()-1))),"-otxt","-of",output,"-nt","-np"],{...cfg,timeout:600000});}catch{signal?.throwIfAborted();fail(503,"Whisper local não conseguiu transcrever; confira a instalação e o modelo");}
  signal?.throwIfAborted();
  const result=output+".txt",r=await lstat(result).catch(()=>null);
  if(!r||!r.isFile()||r.isSymbolicLink()||r.size>100000)fail(503,"Whisper não retornou um texto válido");
  const text=(await readFile(result,"utf8")).replace(/\u0000/g,"").trim();
  if(!text||text.length>40000)fail(503,"Sem texto reconhecido ou resultado muito extenso");
  return {text,seconds,engine:"whisper.cpp",model:modelFile,language};
 }finally{await rm(work,{recursive:true,force:true}).catch(()=>{});}
}
export function createLocalVoice({dataDir}){
 return {status:()=>{const p=voicePaths(dataDir);return {ready:p.ready,model:modelFile,engine:"whisper.cpp",source:p.source,ffmpegSource:p.ffmpegSource,files:[p.managedDataDir?"Dados/Voz/"+WHISPER_FOLDER+"/whisper-cli.exe":"Dados/Voz/whisper-cli.exe",p.ffmpegDataDir?"Dados/Voz/"+FFMPEG_FOLDER+"/ffmpeg.exe":"Dados/Voz/ffmpeg.exe","Dados/Voz/"+modelFile]};},transcribe:input=>transcribeAudio({...input,paths:voicePaths(dataDir)})};
}

// Readiness is advisory: file presence and local service discovery, not executable verification.
export async function inspectAiSetup({dataDir,ollama,documentStatus,signal,system={totalmem,freemem,platform,arch,availableParallelism},disk=statfsSync}){
 const voice=voicePaths(dataDir);
 const folders=inspectDependencyFolders(dataDir);
 const documents=documentStatus??documentEngineSetup(dataDir);
 let diskFreeMiB=null;try{const d=disk(existsSync(dataDir)?dataDir:resolve(dataDir,".."));const bytes=d.bavail*d.bsize;if(Number.isFinite(bytes)&&bytes>=0)diskFreeMiB=Math.floor(bytes/MiB);}catch{}
 let models=[],ollamaStatus="unavailable";
 try{
  models=await ollama.models(signal);
  ollamaStatus=models.length?"models-found":"no-local-models";
 }catch{}
 const ramTotalMiB=Math.floor(system.totalmem()/MiB),ramFreeMiB=Math.floor(system.freemem()/MiB);
 return {platform:system.platform(),arch:system.arch(),cores:system.availableParallelism(),ramTotalMiB,ramFreeMiB,diskFreeMiB,ollama:{status:ollamaStatus,models},voice:{ready:voice.ready,files:voice.files,source:voice.source,ffmpegSource:voice.ffmpegSource},folders,documents:{pdfText:documents.pdf.available===true,imageOcr:documents.ocr.available===true,pdfOcr:documents.ocr.pdfAvailable===true},advisories:[...(ramFreeMiB<2048?["RAM livre inferior a 2 GiB; teste modelos pequenos e feche outros programas."]:[]),...(diskFreeMiB!==null&&diskFreeMiB<2048?["Menos de 2 GiB livres na unidade do Plan-B; confira espaço antes de baixar modelos."]:[]),...(system.platform()!=="win32"?["A execução de voz deste pacote destina-se ao Windows."]:[])]};
}

// Advisory preparation plan. Only filesystem presence and a local catalog response
// are observed; neither signature validation nor inference is implied.
export function summarizeReadiness(report,{engine,components}){
 const group=(items,field="state")=>!items.length?"unknown":items.some(x=>x[field]==="blocked")?"blocked":items.some(x=>x[field]==="missing")?"missing":items.every(x=>["ready","present"].includes(x[field]))?"detected":"unknown";
 const assets=components.assets??[];
 const data=ids=>{
  const selected=ids.map(id=>assets.find(a=>a.id===id)??{state:"unknown"});
  if(selected.some(x=>x.state==="blocked"))return "blocked";
  if(selected.some(x=>x.state==="present"&&x.sizeMatches===false))return "different";
  return group(selected);
 };
 const voiceBinaries=report.voice.files.filter(f=>f.name==="whisper-cli.exe"||f.name==="ffmpeg.exe");
 const catalog=report.ollama.status;
 const service=catalog!=="unavailable"?"detected":engine.starting?"starting":engine.installed?"unavailable":engine.result==="port-in-use"?"unavailable":"missing";
 return [
  {id:"folders",state:group(report.folders??[]),next:"prepare-folders"},
  {id:"ollama",state:service,next:service==="missing"?"install-ollama":"start-ollama"},
  {id:"models",state:catalog==="models-found"?"detected":catalog==="no-local-models"?"missing":"unknown",next:"prepare-model"},
  {id:"voice-engines",state:voiceBinaries.length===2&&voiceBinaries.every(f=>f.found)?"detected":"missing",next:"install-voice"},
  {id:"voice-data",state:data(["whisper-base"]),next:"prepare-data"},
  {id:"pdf-text",state:report.documents.pdfText?"detected":"missing",next:"install-documents"},
  {id:"image-ocr",state:report.documents.imageOcr?"detected":"missing",next:"install-documents"},
  {id:"pdf-ocr",state:report.documents.pdfOcr?"detected":"missing",next:"install-documents"},
  {id:"ocr-data",state:data(["ocr-por","ocr-eng"]),next:"prepare-data"}
 ];
}
// Fixture-free inference test uses a fixed, non-private prompt; terminal only.
export async function testLocalModel(ollama,model,signal){
 const token="PLANB_TESTE_OK";
 const result=await ollama.chat({model,prompt:"Teste de diagnóstico. Responda somente com a sequência PLANB_TESTE_OK, sem outras palavras.",references:[]},signal);
 return {responded:true,matched:result.text.trim()===token,model:result.model,truncated:result.truncated===true};
}
