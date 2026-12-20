// Voice conversion and inference stay on the host. No shell, URLs, download or remote endpoint.
import {existsSync,lstatSync,realpathSync} from "node:fs";
import {mkdtemp,writeFile,readFile,rm,lstat} from "node:fs/promises";
import {join,resolve,relative} from "node:path";
import {tmpdir,availableParallelism} from "node:os";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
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
 const exe=join(folder,"whisper-cli.exe"),ffmpeg=join(folder,"ffmpeg.exe"),model=join(folder,modelFile);
 let safe=false;try{safe=existsSync(folder)&&lstatSync(folder).isDirectory()&&!lstatSync(folder).isSymbolicLink()&&relative(folder,realpathSync(folder))==="";}catch{}
 return {folder,exe,ffmpeg,model,ready:safe&&readyFile(folder,exe)&&readyFile(folder,ffmpeg)&&readyFile(folder,model,MiB)};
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
  try{await run(paths.ffmpeg,["-nostdin","-hide_banner","-loglevel","error","-threads","2","-filter_threads","1","-protocol_whitelist","file,pipe","-f",demux,...(demux==="mov"?["-enable_drefs","0","-use_absolute_path","0"]:[]),"-i",source,"-map","0:a:0","-vn","-sn","-dn","-ac","1","-ar","16000","-c:a","pcm_s16le","-t","181","-y",wav],{...cfg,timeout:60000});}catch{signal?.throwIfAborted();fail(503,"FFmpeg não conseguiu converter o áudio local");}
  signal?.throwIfAborted();
  const st=await lstat(wav).catch(()=>null);if(!st||!st.isFile()||st.isSymbolicLink()||st.size>6*MiB)fail(400,"WAV ausente ou muito grande");
  const seconds=wavSeconds(await readFile(wav));if(seconds>180)fail(400,"Áudio maior que 3 minutos; divida a gravação");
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
 return {status:()=>({ready:voicePaths(dataDir).ready,model:modelFile,engine:"whisper.cpp",files:["Dados/Voz/whisper-cli.exe","Dados/Voz/ffmpeg.exe","Dados/Voz/"+modelFile]}),transcribe:input=>transcribeAudio({...input,paths:voicePaths(dataDir)})};
}
