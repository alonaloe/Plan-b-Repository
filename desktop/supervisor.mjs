// Visible, opt-in supervisor. No system service, no hidden restart or stale-lock removal.
import {fork,execFileSync} from "node:child_process";
import {existsSync} from "node:fs";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
const lockExists=dataDir=>existsSync(join(dataDir,".planb.lock"));
export async function supervise({getVersion,dataDir,signal,log=console.log,spawnChild=fork,wait=delay,locked=lockExists,maxRestarts=3,heartbeatMs=30000}){
 let restarts=0;
 while(!signal.aborted){
  if(locked(dataDir)){log("Banco bloqueado: não iniciar outro servidor. Revise o bloqueio manualmente.");return {reason:"locked",restarts};}
  const v=getVersion();
  const child=spawnChild(join(v.dir,"desktop","server.mjs"),["--managed"],{stdio:["inherit","inherit","inherit","ipc"],env:{...process.env,PLANB_DATA_DIR:dataDir}});
  let lastBeat=Date.now(),ready=false,warned=false;
  const sendStop=()=>{if(child.connected)try{child.send({type:"shutdown"});}catch{}};
  const onMessage=m=>{
   if(m?.type==="ready"||m?.type==="heartbeat"){
    lastBeat=Date.now();if(!ready){ready=true;log("Servidor local em execução:",m.url??"127.0.0.1");}
    if(warned){warned=false;log("Servidor voltou a responder.");}
   }
  };
  child.on("message",onMessage);
  signal.addEventListener("abort",sendStop,{once:true});if(signal.aborted)sendStop();
  const monitor=setInterval(()=>{if(Date.now()-lastBeat>heartbeatMs&&!warned){warned=true;log("Servidor não respondeu no intervalo esperado. Não será encerrado à força.");}},Math.max(1000,heartbeatMs/3));
  const outcome=await new Promise(resolve=>{
   child.once("exit",(code,exitSignal)=>resolve({code,exitSignal}));
   child.once("error",()=>resolve({code:null,exitSignal:"spawn-error"}));
  });
  clearInterval(monitor);signal.removeEventListener("abort",sendStop);child.off("message",onMessage);
  if(signal.aborted)return {reason:"stopped",restarts};
  if(locked(dataDir)){log("Servidor encerrou com bloqueio persistente. Reinício automático suspenso; preserve o banco.");return {reason:"locked",restarts};}
  if(!ready&&outcome.exitSignal==="spawn-error"){log("Não foi possível iniciar o servidor.");return {reason:"spawn-error",restarts};}
  if(restarts>=maxRestarts){log("Limite de tentativas atingido; verifique Diagnóstico.");return {reason:"retry-limit",restarts};}
  restarts++;
  log("Servidor interrompido. Nova tentativa",restarts,"de",maxRestarts);
  try{await wait(Math.min(10000,2000*restarts),undefined,{signal});}catch{if(signal.aborted)return {reason:"stopped",restarts};throw Error("Espera interrompida");}
 }
 return {reason:"stopped",restarts};
}
// Shortcut is scoped to this installation, visible in the current user's Startup folder.
// PowerShell script is fixed; absolute paths enter through environment variables, not code.
const ps=String.raw`
$ErrorActionPreference='Stop'
$folder=[Environment]::GetFolderPath('Startup')
if ([string]::IsNullOrWhiteSpace($folder) -or !(Test-Path -LiteralPath $folder -PathType Container)) { throw 'Startup folder unavailable' }
$path=Join-Path $folder $env:PLANB_SHORTCUT_NAME
$w=New-Object -ComObject WScript.Shell
$exists=Test-Path -LiteralPath $path
if($exists){
  $l=$w.CreateShortcut($path)
  if($l.TargetPath -ne $env:PLANB_STARTUP_EXE -or $l.Arguments -ne $env:PLANB_STARTUP_ARGS -or $l.WorkingDirectory -ne $env:PLANB_STARTUP_ROOT){ throw 'Existing shortcut is different; review manually' }
}
switch($env:PLANB_STARTUP_ACTION){
 'enable' {
  if(!$exists){
   $l=$w.CreateShortcut($path);$l.TargetPath=$env:PLANB_STARTUP_EXE;$l.Arguments=$env:PLANB_STARTUP_ARGS;$l.WorkingDirectory=$env:PLANB_STARTUP_ROOT;$l.Description='Plan-B Desktop - visible local server';$l.WindowStyle=1;$l.Save()
  }
  Write-Output 'configured'
 }
 'disable' { if($exists){Remove-Item -LiteralPath $path};Write-Output 'absent' }
 'status' {if($exists){Write-Output 'configured'}else{Write-Output 'absent'}}
 default {throw 'Invalid action'}
}
`;
export function startupShortcut({root,action,platform=process.platform,run=execFileSync,env=process.env}){
 if(platform!=="win32")throw Error("Inicialização com Windows disponível somente no Windows");
 if(!["enable","disable","status"].includes(action))throw Error("Ação inválida");
 root=resolve(root);
 const exe=join(root,"runtime","node.exe"),launcher=join(root,"desktop","launcher.mjs");
 if(action==="enable"&&(!existsSync(exe)||!existsSync(launcher)))throw Error("Extraia o pacote completo com runtime portátil");
 if(root.includes('"'))throw Error("Caminho inválido");
 const systemRoot=env.SystemRoot;if(!systemRoot)throw Error("Pasta do Windows indisponível");
 const name="Plan-B-Desktop-"+createHash("sha256").update(root.toLowerCase()).digest("hex").slice(0,12)+".lnk";
 const r=run(join(systemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe"),["-NoProfile","-NonInteractive","-Command",ps],{encoding:"utf8",timeout:15000,windowsHide:true,env:{...env,PLANB_SHORTCUT_NAME:name,PLANB_STARTUP_EXE:exe,PLANB_STARTUP_ARGS:'"'+launcher+'" supervise',PLANB_STARTUP_ROOT:root,PLANB_STARTUP_ACTION:action}}).trim();
 if(!["configured","absent"].includes(r))throw Error("Resposta de inicialização inválida");
 return {state:r,shortcut:name};
}
