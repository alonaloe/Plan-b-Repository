// Windows-only, consented acquisition of the official graphical Ollama installer.
// No downloaded scripts, arbitrary URLs, silent install, elevation or update.
import {createHash,randomUUID} from "node:crypto";
import {spawn} from "node:child_process";
import {mkdtemp,open,unlink,rmdir,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,win32} from "node:path";
import {createStorageProbe} from "./model-preparation.mjs";

const MiB=1048576,GiB=1024*MiB;
const metadataUrl="https://api.github.com/repos/ollama/ollama/releases/latest";
const releaseBase="https://github.com/ollama/ollama/releases/download/";
const redirectHosts=new Set(["release-assets.githubusercontent.com","objects.githubusercontent.com"]);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const aborted=signal=>{if(signal?.aborted)fail(409,"Operação cancelada");};
const isDigest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const tagPattern=/^v\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const maxInstallerBytes=3*GiB;
const expiresMs=30*60000;
const fixedAssetPath=tag=>releaseBase+tag+"/OllamaSetup.exe";
export function parseOllamaRelease(r,maxBytes=maxInstallerBytes){
 if(!r||r.draft!==false||r.prerelease!==false||typeof r.tag_name!=="string"||!tagPattern.test(r.tag_name)||!Array.isArray(r.assets)||r.assets.length>100)fail(503,"Versão oficial não confirmada");
 const assets=r.assets.filter(a=>a?.name==="OllamaSetup.exe");
 if(assets.length!==1)fail(503,"Instalador oficial não confirmado");
 const a=assets[0];
 if(a.state!=="uploaded"||!Number.isSafeInteger(a.size)||a.size<=0||a.size>maxBytes||a.browser_download_url!==fixedAssetPath(r.tag_name)||typeof a.digest!=="string"||!/^sha256:[a-f0-9]{64}$/.test(a.digest))fail(503,"Metadados do instalador incompatíveis");
 return Object.freeze({tag:r.tag_name,size:a.size,sha256:a.digest.slice(7),url:a.browser_download_url});
}
async function smallJson(response){
 if(!response.ok||!response.body){await response.body?.cancel().catch(()=>{});fail(503,"Registro oficial indisponível");}
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*MiB)fail(503,"Metadados acima do limite");chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function createInstallerRegistry({fetchImpl=fetch,maxBytes=maxInstallerBytes,idleMs=120000,deadlineMs=60*60000}={}){
 const headers={"user-agent":"Plan-B-Desktop/2.1"};
 async function manifest(signal){
  aborted(signal);const r=await fetchImpl(metadataUrl,{headers:{...headers,accept:"application/vnd.github+json"},redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  return parseOllamaRelease(await smallJson(r),maxBytes);
 }
 async function download(release,file,{signal,onProgress=()=>{}}){
  if(!release||!tagPattern.test(release.tag)||release.url!==fixedAssetPath(release.tag)||!isDigest(release.sha256)||!Number.isSafeInteger(release.size)||release.size<=0||release.size>maxBytes)fail(503,"Identidade do instalador inválida");
  aborted(signal);
  const idle=new AbortController(),combined=AbortSignal.any([signal,idle.signal,AbortSignal.timeout(deadlineMs)]);
  let timer,reader,handle,written=0;
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>idle.abort(),idleMs);timer.unref?.();};
  try{
   let url=release.url,response;
   for(let redirect=0;redirect<=3;redirect++){
    touch();response=await fetchImpl(url,{headers:{...headers,accept:"application/octet-stream","accept-encoding":"identity"},redirect:"manual",signal:combined});
    if(![301,302,303,307,308].includes(response.status))break;
    const location=response.headers.get("location");await response.body?.cancel().catch(()=>{});
    let next;try{next=new URL(location??"");}catch{fail(503,"Redirecionamento inválido");}
    if(redirect===3||next.protocol!=="https:"||next.username||next.password||next.port||next.hash||!redirectHosts.has(next.hostname))fail(503,"Destino de transferência não autorizado");
    url=next.href;
   }
   if(!response?.ok||!response.body){await response?.body?.cancel().catch(()=>{});fail(503,"Transferência oficial indisponível");}
   const length=response.headers.get("content-length"),encoding=response.headers.get("content-encoding");
   if((length!==null&&(!/^\d+$/.test(length)||Number(length)!==release.size))||(encoding&&encoding!=="identity")){await response.body.cancel().catch(()=>{});fail(503,"Tamanho ou codificação divergente");}
   reader=response.body.getReader();handle=await open(file,"wx",0o600);
   const hash=createHash("sha256");
   for(;;){
    aborted(combined);const {value,done}=await reader.read();if(done)break;touch();
    written+=value.byteLength;if(written>release.size)fail(503,"Transferência excedeu tamanho declarado");
    hash.update(value);let offset=0;
    while(offset<value.byteLength){aborted(combined);const result=await handle.write(value,offset,value.byteLength-offset,null);if(!result.bytesWritten)fail(503,"Gravação interrompida");offset+=result.bytesWritten;}
    onProgress(written);
   }
   aborted(combined);
   if(written!==release.size||hash.digest("hex")!==release.sha256)fail(503,"Integridade do instalador divergente");
   await handle.sync();
  }finally{clearTimeout(timer);if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();}await handle?.close();}
 }
 return {manifest,download};
}

// Fixed local PowerShell code, never fetched from the network. The installer
// is opened only while a read lock prevents writes/deletion, after verifying
// SHA-256 and Windows Authenticode; launch requires a second explicit IPC token.
const gateScript=String.raw`
$ErrorActionPreference = 'Stop'
function Existing-Ollama {
  if ($env:LOCALAPPDATA -and (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'))) { return $true }
  $bases = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall')
  foreach ($base in $bases) {
    if (Test-Path -LiteralPath $base) {
      if (Test-Path -LiteralPath (Join-Path $base '{44E83376-CE68-45EB-8FC1-393500EB558C}_is1')) { return $true }
      foreach ($key in (Get-ChildItem -LiteralPath $base)) {
        $info = Get-ItemProperty -LiteralPath $key.PSPath
        if ($info.DisplayName -eq 'Ollama') { return $true }
      }
    }
  }
  return $false
}
try {
  $op=$env:PLANB_OLLAMA_OP
  if ($op -eq 'absent') {
    if (Existing-Ollama) { exit 3 }
    [Console]::WriteLine('ABSENT'); exit 0
  }
  if ($op -ne 'verify' -and $op -ne 'launch') { exit 2 }
  $path=$env:PLANB_OLLAMA_FILE
  $file=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try {
    if ($file.Length -ne [long]$env:PLANB_OLLAMA_SIZE) { exit 4 }
    $hash=[Security.Cryptography.SHA256]::Create()
    try { $digest=[BitConverter]::ToString($hash.ComputeHash($file)).Replace('-','').ToLowerInvariant() } finally { $hash.Dispose() }
    if ($digest -cne $env:PLANB_OLLAMA_SHA) { exit 4 }
    $sig=Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $path
    if ($sig.Status -ne 'Valid' -or !$sig.SignerCertificate -or $sig.SignerCertificate.Subject -notmatch '(^|,\s*)O=Ollama Inc\.(,|$)') { exit 5 }
    if ($op -eq 'verify') { [Console]::WriteLine('VERIFIED'); exit 0 }
    if (Existing-Ollama) { exit 3 }
    [Console]::WriteLine('VERIFIED')
    if ([Console]::ReadLine() -cne 'OPEN') { exit 6 }
    if (Existing-Ollama) { exit 3 }
    Remove-Item Env:PLANB_OLLAMA_OP,Env:PLANB_OLLAMA_FILE,Env:PLANB_OLLAMA_SHA,Env:PLANB_OLLAMA_SIZE -ErrorAction SilentlyContinue
    Start-Process -FilePath $path -PassThru -ErrorAction Stop | Out-Null
    [Console]::WriteLine('OPENED')
  } finally { $file.Dispose() }
} catch { exit 7 }
`;
const gateEncoded=Buffer.from(gateScript,"utf16le").toString("base64");
export async function runInstallerGate({op,artifact,release,signal,onOpen=()=>false,spawnImpl=spawn,platform=process.platform,env=process.env,timeoutMs=120000}){
 if(platform!=="win32"||!["absent","verify","launch"].includes(op)||!/^([A-Za-z]:\\)[^\x00-\x1f<>:"|?*]+$/.test(env.SystemRoot??""))fail(503,"Verificador Windows indisponível");
 if(op!=="absent"&&(!artifact||typeof artifact.file!=="string"||!release||!isDigest(release.sha256)||!Number.isSafeInteger(release.size)))fail(503,"Identidade do instalador inválida");
 aborted(signal);
 const ps=win32.join(env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe");
 const allowed=new Set("SYSTEMROOT WINDIR SYSTEMDRIVE USERPROFILE LOCALAPPDATA APPDATA TEMP TMP PROGRAMFILES PROGRAMFILES(X86) PROGRAMW6432 PROGRAMDATA ALLUSERSPROFILE PUBLIC USERNAME USERDOMAIN HOMEDRIVE HOMEPATH COMSPEC PROCESSOR_ARCHITECTURE PROCESSOR_ARCHITEW6432 NUMBER_OF_PROCESSORS OS".split(" "));
 const childEnv=Object.fromEntries(Object.entries(env).filter(([k])=>allowed.has(k.toUpperCase())));
 childEnv.PATH=[win32.join(env.SystemRoot,"System32"),env.SystemRoot,win32.dirname(ps)].join(";");
 Object.assign(childEnv,{PLANB_OLLAMA_OP:op,PLANB_OLLAMA_FILE:artifact?.file??"",PLANB_OLLAMA_SHA:release?.sha256??"",PLANB_OLLAMA_SIZE:String(release?.size??0)});
 return await new Promise((resolve,reject)=>{
  let child,done=false,buffer="",verified=false,opened=false,committed=false,timer,outputSize=0;
  const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener("abort",cancel);if(error)reject(error);else resolve(result);};
  const stop=(message)=>{try{child?.stdin?.end();child?.kill();}catch{}finish(Object.assign(Error(message),{status:503,launchUncertain:committed}));};
  const cancel=()=>{if(!committed)stop("Verificação interrompida");};
  const deadline=ms=>{clearTimeout(timer);timer=setTimeout(()=>stop("Verificação excedeu o limite"),ms);};
  try{child=spawnImpl(ps,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",gateEncoded],{env:childEnv,windowsHide:true,shell:false,stdio:["pipe","pipe","ignore"]});}
  catch{finish(Error("Verificador indisponível"));return;}
  child.stdin.on("error",()=>{});child.stdout.setEncoding("utf8");
  child.stdout.on("data",chunk=>{
   if(done)return;outputSize+=Buffer.byteLength(chunk);if(outputSize>4096){stop("Resposta de verificação inválida");return;}
   buffer+=chunk;let index;
   while((index=buffer.indexOf("\n"))!==-1){
    const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);
    if(line==="ABSENT"&&op==="absent")verified=true;
    if(line==="VERIFIED"&&op!=="absent"&&!verified){
     verified=true;
     if(op==="launch"){
      let authorized=false;try{authorized=onOpen()===true;}catch{}
      if(signal?.aborted||!authorized){stop("Abertura cancelada");return;}
      committed=true;deadline(15000);child.stdin.end("OPEN\n");
     }
    }else if(line==="OPENED"&&committed)opened=true;
   }
  });
  child.once("error",()=>stop("Verificador indisponível"));
  child.once("close",code=>{
   if(code===3&&!committed){finish(Object.assign(Error("Instalação existente detectada"),{status:409}));return;}
   if(code!==0||!verified||(op==="launch"&&!opened)){finish(Object.assign(Error("Verificação de assinatura ou abertura falhou"),{status:503,launchUncertain:committed}));return;}
   finish(null,true);
  });
  signal?.addEventListener("abort",cancel,{once:true});deadline(timeoutMs);
  if(signal?.aborted)cancel();
 });
}

export function createOllamaInstallerClient({platform=process.platform,env=process.env,registry=createInstallerRegistry(),gate=runInstallerGate,storage,temp=tmpdir}={}){
 const supported=platform==="win32",tempStorage=storage??createStorageProbe(),installStorage=storage??createStorageProbe();
 async function absent(signal){if(!supported)fail(405,"Disponível apenas no Windows");return gate({op:"absent",signal,platform,env});}
 async function stage(release,signal,onProgress){
  aborted(signal);
  const directory=await mkdtemp(join(await realpath(temp()),"planb-ollama-"));
  const artifact={directory,file:join(directory,"OllamaSetup.exe")};
  try{
   const neededMiB=Math.ceil(release.size/MiB)+6*1024;
   const installRoot=typeof env.LOCALAPPDATA==="string"?win32.join(env.LOCALAPPDATA,"Programs","Ollama"):null;
   const [temporary,install]=await Promise.all([tempStorage(directory),installStorage(installRoot)]);
   aborted(signal);
   if([temporary,install].some(s=>s?.state!=="measured"||!Number.isSafeInteger(s.freeMiB)||s.freeMiB<neededMiB))fail(507,"Espaço não comprovado para instalação gráfica");
   await registry.download(release,artifact.file,{signal,onProgress});aborted(signal);
   if(await gate({op:"verify",artifact,release,signal,platform,env})!==true)fail(503,"Assinatura não confirmada");aborted(signal);
   return artifact;
  }catch(e){await discard(artifact);throw e;}
 }
 async function discard(artifact){if(!artifact)return;await unlink(artifact.file).catch(()=>{});await rmdir(artifact.directory).catch(()=>{});}
 return {supported,absent,manifest:registry.manifest,stage,discard,launch:(artifact,release,signal,onOpen)=>gate({op:"launch",artifact,release,signal,onOpen,platform,env})};
}

// One volatile ticket per local process. The installer is never launched from
// a download completion callback. After OPEN was sent, the graphical installer
// belongs to the user; do not kill it or delete its source.
export function createOllamaInstallation({client=createOllamaInstallerClient(),ensureAbsent=async()=>{},onFinished=()=>{},clock=Date.now}={}){
 let ticket=null,release=null,artifact=null,task=null,controller=null,closed=false,committed=false;
 const status=()=>({supported:client.supported===true,active:!!task,job:ticket?{...ticket}:null});
 const publicRelease=r=>({version:r.tag,size:r.size,sha256:r.sha256});
 const checkId=id=>{if(!ticket||ticket.id!==id)fail(409,"Preparação selecionada não é a atual");};
 const fresh=()=>!!release&&clock()-ticket.checkedAt<=expiresMs;
 function start(action,id){
  if(closed||!client.supported)fail(405,"Instalação assistida indisponível");
  if(task)fail(409,"Preparação do instalador já em andamento");
  if(action==="check"){
   if(artifact||["opened","launch-uncertain"].includes(ticket?.state))fail(409,"Descarte a preparação anterior ou conclua o instalador");
   release=null;committed=false;ticket={id:randomUUID(),state:"checking",version:null,size:null,sha256:null,checkedAt:null,received:0,error:null};
  }else{
   checkId(id);
   if(action==="download"&&!fresh())fail(409,"Consulte novamente a versão oficial");
   if(action==="launch"&&(!ticket.verifiedAt||clock()-ticket.verifiedAt>2*60*60000))fail(409,"Descarte o instalador expirado e consulte novamente");
   if(action==="download"&&ticket.state==="available")ticket={...ticket,state:"downloading",received:0,error:null};
   else if(action==="launch"&&ticket.state==="verified"&&artifact)ticket={...ticket,state:"rechecking",error:null};
   else fail(409,"Etapa anterior não concluída");
  }
  const mine=new AbortController();controller=mine;committed=false;
  task=Promise.resolve().then(async()=>{
   aborted(mine.signal);await ensureAbsent(mine.signal);aborted(mine.signal);if(await client.absent(mine.signal)!==true)fail(409,"Instalação existente detectada");aborted(mine.signal);
   if(action==="check"){
    release=await client.manifest(mine.signal);aborted(mine.signal);
    ticket={...ticket,...publicRelease(release),state:"available",checkedAt:clock()};
   }else if(action==="download"){
    artifact=await client.stage(release,mine.signal,n=>{if(!mine.signal.aborted)ticket={...ticket,received:n,state:n===release.size?"verifying":"downloading"};});aborted(mine.signal);
    ticket={...ticket,state:"verified",received:release.size,verifiedAt:clock()};
   }else{
    await client.launch(artifact,release,mine.signal,()=>{
     if(mine.signal.aborted||closed)return false;
     committed=true;ticket={...ticket,state:"opening"};return true;
    });
    if(!committed)fail(503,"Abertura não confirmada");
    ticket={...ticket,state:"opened"};artifact=null; // user may still need the source; leave it in OS temp
   }
  }).catch(async e=>{
   if(committed||e?.launchUncertain){committed=true;artifact=null;ticket={...ticket,state:"launch-uncertain",error:"A abertura pode ter ocorrido. Confira a janela do instalador no Windows; não repita automaticamente."};return;}
   if(artifact){await client.discard(artifact).catch(()=>{});artifact=null;}
   const canceled=mine.signal.aborted;
   ticket={...ticket,state:canceled?"cancelled":"failed",error:canceled?null:e?.status===507?"Espaço de instalação não comprovado. Libere espaço ou use a instalação manual.":e?.status===409?"Já existe motor/instalação ou a preparação não está disponível.":"Não foi possível verificar ou preparar o instalador oficial."};
  }).finally(()=>{task=null;controller=null;onFinished();});
  return status();
 }
 async function cancel(id){
  checkId(id);if(committed||["opened","launch-uncertain","opening"].includes(ticket.state))fail(409,"Conclua ou cancele na janela do instalador");
  if(task){controller?.abort();ticket={...ticket,state:"cancelling"};return status();}
  if(artifact){const old=artifact;artifact=null;ticket={...ticket,state:"cancelling"};task=Promise.resolve().then(()=>client.discard(old)).catch(()=>{}).finally(()=>{ticket={...ticket,state:"cancelled"};task=null;});await task;}
  else ticket={...ticket,state:"cancelled"};
  release=null;return status();
 }
 function finish(id){checkId(id);if(task||!["opened","launch-uncertain"].includes(ticket.state))fail(409,"Nenhum instalador aberto para concluir");committed=false;release=null;ticket={...ticket,state:"finished",error:null};return status();}
 const blocksEngine=()=>!!task||["opening","opened","launch-uncertain"].includes(ticket?.state);
 function cancelActive(){if(ticket&&!committed&&!["opened","launch-uncertain","cancelled","failed","finished"].includes(ticket.state))void cancel(ticket.id).catch(()=>{});}
 async function close(){closed=true;cancelActive();await task;}
 return {status,start,cancel,finish,blocksEngine,cancelActive,close};
}
