// AUTO-001: explicit local session, read-only filesystem and fixed Windows inventory.
// No network listener, model access, shell command input, mouse/keyboard or credentials.
import { resolve, relative, parse, isAbsolute, join, sep, extname } from "node:path";
import { lstat, realpath, opendir, open, mkdir, appendFile } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec=promisify(execFile);
const MAX_ENTRIES=100, MAX_SCAN=400, MAX_TEXT=16*1024;
const textExtensions=new Set([".txt",".md",".csv",".log",".json"]);
const sensitive=/^(?:\.|appdata$|windows$|programdata$|program files(?: \(x86\))?$|system volume information$|\$recycle\.bin$|dados$|backups$|navegador$)|(?:password|passwd|senha|credential|credencial|secret|token|private[-_ ]?key|wallet|keystore|cookie|session)/i;
const safeText=s=>String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,"?");
const inside=(root,target)=>{const r=relative(root,target);return r===""||(!isAbsolute(r)&&r!==".."&&!r.startsWith(".."+sep));};
function rejectName(name){
 if(!name||name==="."||name===".."||sensitive.test(name)||/[<>:"|?*\u0000-\u001f]/.test(name)||/[. ]$/.test(name))throw Error("Nome ou caminho não permitido nesta versão");
}
function relativeParts(raw){
 if(typeof raw!=="string"||raw.length>1024||isAbsolute(raw)||/^[a-z]:|^[\\/]/i.test(raw))throw Error("Informe um caminho relativo à pasta autorizada");
 if(raw==="")return [];
 const parts=raw.split(/[\\/]/);
 parts.forEach(rejectName);
 return parts;
}
async function checkedRoot(raw){
 if(typeof raw!=="string"||!isAbsolute(raw)||raw.startsWith("\\\\")||raw.startsWith("//"))throw Error("Escolha uma pasta local absoluta; rede/UNC não é permitida");
 const full=resolve(raw),base=parse(full).root;
 if(full===base)throw Error("Não autorize uma unidade inteira");
 const parts=relative(base,full).split(sep);
 let current=base;
 for(const part of parts){
  rejectName(part);current=join(current,part);
  const s=await lstat(current);
  if(s.isSymbolicLink()||!s.isDirectory())throw Error("Links, junções e arquivos não são pastas autorizáveis");
 }
 const canonical=await realpath(full);
 if(relative(full,canonical)!=="")throw Error("A pasta redireciona para outro local; selecione a pasta real");
 return canonical;
}
async function scoped(root,raw,expect){
 const parts=relativeParts(raw);let current=root;
 if(await checkedRoot(root)!==root)throw Error("Pasta autorizada indisponível");
 for(let i=0;i<parts.length;i++){
  current=join(current,parts[i]);const s=await lstat(current);
  if(s.isSymbolicLink())throw Error("Links ou junções não são permitidos");
  if(i<parts.length-1&&!s.isDirectory())throw Error("Caminho inválido");
 }
 const actual=await realpath(current);
 if(!inside(root,actual)||relative(current,actual)!=="")throw Error("Caminho fora da pasta autorizada ou redirecionado");
 const s=await lstat(actual);
 if(s.isSymbolicLink()||(expect==="dir"?!s.isDirectory():!s.isFile()))throw Error("Tipo de arquivo não permitido");
 return {path:actual,stat:s};
}
const scripts={
 targets:"[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $r=@(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Sort-Object Id | Select-Object -First 100 | ForEach-Object { try { @{Id=$_.Id;ProcessName=$_.ProcessName;MainWindowTitle=$_.MainWindowTitle;Handle=$_.MainWindowHandle.ToInt64().ToString();Started=$_.StartTime.ToUniversalTime().Ticks.ToString()} } catch {} }); ConvertTo-Json -InputObject $r -Compress -Depth 3",

 processes:"[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $r=@(Get-Process | Sort-Object Id | Select-Object -First 200 Id,ProcessName,@{Name='HasWindow';Expression={ $_.MainWindowHandle -ne 0 }}); ConvertTo-Json -InputObject $r -Compress -Depth 3",
 windows:"[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $r=@(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Sort-Object Id | Select-Object -First 100 Id,ProcessName,MainWindowTitle); ConvertTo-Json -InputObject $r -Compress -Depth 3"
};
export async function windowsInventory(kind,signal){
 if(process.platform!=="win32")throw Error("Inventário de processos/janelas disponível somente no Windows");
 if(!Object.hasOwn(scripts,kind))throw Error("Inventário inválido");
 signal?.throwIfAborted();
 const program=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const {stdout}=await exec(program,["-NoLogo","-NoProfile","-NonInteractive","-Command",scripts[kind]],{windowsHide:true,timeout:25000,maxBuffer:256*1024,signal,encoding:"utf8"});
 const raw=JSON.parse(stdout.trim());
 if(!Array.isArray(raw))throw Error("Resposta inesperada do Windows");
 if(kind==="targets")return raw.slice(0,100).filter(r=>validWindowTarget({pid:r.Id,handle:r.Handle,started:r.Started})&&typeof r.ProcessName==="string").map(r=>({pid:r.Id,name:safeText(r.ProcessName).slice(0,200),title:safeText(r.MainWindowTitle??"").slice(0,300),handle:r.Handle,started:r.Started}));
 return raw.slice(0,kind==="windows"?100:200).filter(r=>Number.isInteger(r.Id)&&r.Id>=0&&typeof r.ProcessName==="string").map(r=>({
  pid:r.Id,name:safeText(r.ProcessName).slice(0,200),...(kind==="windows"?{title:safeText(r.MainWindowTitle??"").slice(0,300)}:{hasWindow:r.HasWindow===true})
 }));
}

export function createAutoControl({auditDir,windowCapture=captureWindow,inventoryProvider=windowsInventory,elementReader=readWindowElements,elementInvoker=invokeWindowElement,visualReader=readWindowVisual}){
 let root=null,controller=null,revision=0,stopped=false,controlEnabled=false;
 const id=randomUUID();
 const audit=async(operation,status,count)=>{
  await mkdir(auditDir,{recursive:true,mode:0o700});
  await appendFile(join(auditDir,"atividades.jsonl"),JSON.stringify({at:new Date().toISOString(),session:id,operation,status,...(Number.isInteger(count)?{count}:{})})+"\n",{mode:0o600});
 };
 const ensureIdle=()=>{if(stopped)throw Error("Sessão encerrada");if(controller)throw Error("Já existe uma operação em andamento");};
 async function run(operation,fn){
  ensureIdle();controller=new AbortController();const token=revision,signal=controller.signal;
  try{
   await audit(operation,"started");
   signal.throwIfAborted();
   const result=await fn(signal);
   signal.throwIfAborted();if(revision!==token)throw Error("Autorização revogada");
   await audit(operation,"completed",Array.isArray(result)?result.length:result.completed??result.entries?.length);
   signal.throwIfAborted();return result;
  }catch(e){await audit(operation,signal.aborted?"cancelled":"blocked_or_failed").catch(()=>{});throw e;}
  finally{controller=null;}
 }
 return {
  status:()=>({authorized:!!root,active:!!controller,stopped,mode:controlEnabled?"local-control":"read-only"}),
  async enableControl(confirmed){ensureIdle();if(confirmed!==true||process.platform!=="win32")throw Error("Ativação local no Windows obrigatória");await audit("control_enable","completed");if(stopped)throw Error("Sessão encerrada");controlEnabled=true;},
  async desktopAction(raw){if(!controlEnabled)throw Error("Ative o controle local primeiro");const a=validateDesktopAction(raw);return run("control_"+a.kind,signal=>executeDesktopAction(raw,signal));},
  async keyboardSequence(raw,confirmed){
   if(!controlEnabled||confirmed!==true)throw Error("Ative e confirme a sequência local");
   const sequence=validateKeyboardSequence(raw);
   return run("control_sequence",signal=>executeKeyboardSequence(sequence,{signal,execute:executeDesktopAction}));
  },
  async invokeElement(target,selector,confirmed){
   if(!controlEnabled||confirmed!==true||!validWindowTarget(target))throw Error("Ative o controle e confirme o botão localmente");
   const selected=validateElementSelector(selector);
   return run("control_invoke_button",signal=>elementInvoker(target,selected,signal));
  },
  async disableControl(){controlEnabled=false;controller?.abort();await audit("control_disable","completed");},
  async authorize(folder,confirmed){
   ensureIdle();if(confirmed!==true)throw Error("Confirmação local obrigatória");
   await run("authorize",async()=>{const chosen=await checkedRoot(folder);return {chosen};}).then(r=>{if(stopped)throw Error("Sessão encerrada");root=r.chosen;revision++;});
   return root;
  },
  async revoke(){revision++;root=null;controller?.abort();await audit("revoke","completed");},
  async stop(){controlEnabled=false;stopped=true;revision++;root=null;controller?.abort();await audit("stop","completed");},
  async list(raw=""){
   return run("list",async signal=>{
    if(!root)throw Error("Nenhuma pasta autorizada");
    const target=await scoped(root,raw,"dir");const entries=[];let scanned=0,truncated=false;
    const dir=await opendir(target.path);
    for await(const entry of dir){
     signal.throwIfAborted();
     if(++scanned>MAX_SCAN||entries.length>=MAX_ENTRIES){truncated=true;break;}
     try{rejectName(entry.name);}catch{continue;}
     if(entry.isSymbolicLink()||(!entry.isDirectory()&&!entry.isFile()))continue;
     try{
      const child=raw?raw+"/"+entry.name:entry.name;
      const item=await scoped(root,child,entry.isDirectory()?"dir":"file");
      entries.push({name:safeText(entry.name),type:item.stat.isDirectory()?"folder":"file",...(item.stat.isFile()?{bytes:item.stat.size}:{}),modifiedAt:item.stat.mtime.toISOString()});
     }catch{signal.throwIfAborted();}
    }
    return {entries,truncated};
   });
  },
  async preview(raw){
   return run("preview",async signal=>{
    if(!root)throw Error("Nenhuma pasta autorizada");
    const target=await scoped(root,raw,"file");
    if(!textExtensions.has(extname(target.path).toLowerCase())||target.stat.size>MAX_TEXT)throw Error("Somente arquivos textuais de até 16 KiB");
    const file=await open(target.path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    try{
     const s=await file.stat();
     const again=await scoped(root,raw,"file");
     if(!s.isFile()||s.ino!==again.stat.ino||s.dev!==again.stat.dev||s.size>MAX_TEXT)throw Error("Arquivo alterado durante a leitura");
     const buf=Buffer.alloc(MAX_TEXT+1),{bytesRead}=await file.read(buf,0,buf.length,0);
     signal.throwIfAborted();
     if(bytesRead>MAX_TEXT||buf.subarray(0,bytesRead).includes(0))throw Error("Arquivo binário ou maior que o limite");
     return {text:safeText(new TextDecoder("utf-8",{fatal:true}).decode(buf.subarray(0,bytesRead))),bytes:bytesRead};
    }finally{await file.close();}
   });
  },
  async capture(confirmed){if(confirmed!==true)throw Error("Confirmação local obrigatória");return run("screen_capture",signal=>captureScreen(signal));},
  async captureWindow(target,confirmed,externalSignal){if(confirmed!==true||!validWindowTarget(target))throw Error("Janela e confirmação obrigatórias");return run("window_capture",signal=>windowCapture(target,externalSignal?AbortSignal.any([signal,externalSignal]):signal));},
  async inspectVisual(target,confirmed,externalSignal){if(confirmed!==true||!validWindowTarget(target))throw Error("Janela e confirmação obrigatórias");return run("window_visual",signal=>visualReader(target,externalSignal?AbortSignal.any([signal,externalSignal]):signal));},
  async inspectWindow(target,confirmed,externalSignal){if(confirmed!==true||!validWindowTarget(target))throw Error("Janela e confirmação obrigatórias");return run("window_elements",signal=>elementReader(target,externalSignal?AbortSignal.any([signal,externalSignal]):signal));},
  async inventory(kind,confirmed){if(confirmed!==true)throw Error("Confirmação local obrigatória");return run(kind==="targets"?"targets":kind==="windows"?"windows":"processes",signal=>inventoryProvider(kind,signal));}
 };
}

// A bounded, sanitized view of the CLI/server audit, not proof of a live CLI session.
// Never expose raw lines, paths, session IDs, process names, titles, or file contents.
const operations=new Set(["authorize","list","preview","processes","windows","revoke","stop","control_enable","control_disable","control_position","control_move","control_click","control_type","control_key","control_open","control_focus","control_sequence","targets","screen_capture","window_capture","window_elements","control_invoke_button","window_visual"]);
const outcomes=new Set(["started","completed","blocked_or_failed","cancelled"]);
export async function autoControlSummary(auditDir){
 const base={mode:"read-only",windowsInventory:process.platform==="win32",remoteControl:false,folderAccess:"console-only",recent:{completed:0,blockedOrFailed:0,cancelled:0},last:null};
 const path=join(auditDir,"atividades.jsonl");
 let file;
 try{
  const before=await lstat(path);
  if(!before.isFile()||before.isSymbolicLink())throw Error("Log inválido");
  file=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  const s=await file.stat();
  if(!s.isFile()||s.ino!==before.ino||s.dev!==before.dev)throw Error("Log alterado");
  const max=64*1024,start=Math.max(0,s.size-max),buffer=Buffer.alloc(Math.min(s.size,max));
  const {bytesRead}=await file.read(buffer,0,buffer.length,start);
  let lines=buffer.subarray(0,bytesRead).toString("utf8").split("\n");
  if(start>0)lines.shift();
  // A writer may still be appending. Ignore an incomplete final line.
  lines.pop();
  for(const line of lines.slice(-120)){
   let r;try{r=JSON.parse(line);}catch{continue;}
   if(!r||!operations.has(r.operation)||!outcomes.has(r.status)||typeof r.at!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.at)||!Number.isFinite(Date.parse(r.at)))continue;
   if(r.status==="completed")base.recent.completed++;
   if(r.status==="blocked_or_failed")base.recent.blockedOrFailed++;
   if(r.status==="cancelled")base.recent.cancelled++;
   base.last={operation:r.operation,status:r.status,at:r.at};
  }
  return {...base,history:"available"};
 }catch(e){return {...base,history:e?.code==="ENOENT"?"empty":"unavailable"};}
 finally{await file?.close();}
}

// Explicitly enabled local console session only; no HTTP route accepts these actions.
export function validWindowTarget(t){
 return !!t&&typeof t==="object"&&!Array.isArray(t)&&Object.keys(t).sort().join(",")==="handle,pid,started"&&Number.isSafeInteger(t.pid)&&t.pid>0&&t.pid<=2147483647&&typeof t.handle==="string"&&/^[1-9][0-9]{0,18}$/.test(t.handle)&&BigInt(t.handle)<=9223372036854775807n&&typeof t.started==="string"&&/^[1-9][0-9]{0,18}$/.test(t.started)&&BigInt(t.started)<=3155378975999999999n;
}
export function validateDesktopAction(raw){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Ação inválida");
 const exact=keys=>Object.keys(raw).every(k=>keys.includes(k));
 const target=raw.target===undefined?{}:validWindowTarget(raw.target)?{target:{pid:raw.target.pid,handle:raw.target.handle,started:raw.target.started}}:null;
 if(raw.kind==="focus"&&exact(["kind","target"])&&target?.target)return {kind:"focus",...target};
 const coord=n=>Number.isInteger(n)&&n>=-32768&&n<=32767;
 if(raw.kind==="position"&&exact(["kind"]))return {kind:"position"};
 if(raw.kind==="move"&&exact(["kind","x","y"])&&coord(raw.x)&&coord(raw.y))return {kind:"move",x:raw.x,y:raw.y};
 if(raw.kind==="click"&&exact(["kind","button"])&&["left","right","double"].includes(raw.button))return {kind:"click",button:raw.button};
 if(raw.kind==="type"&&exact(["kind","text","target"])&&target&&typeof raw.text==="string"&&raw.text.length>0&&raw.text.length<=4000&&!/[\u0000-\u001f\u007f]/.test(raw.text))return {kind:"type",text:raw.text,...target};
 if(raw.kind==="key"&&exact(["kind","keys","target"])&&target&&Array.isArray(raw.keys)&&raw.keys.length>=1&&raw.keys.length<=4){
  const map={CTRL:17,ALT:18,SHIFT:16,WIN:91,ENTER:13,TAB:9,ESC:27,SPACE:32,BACKSPACE:8,DELETE:46,UP:38,DOWN:40,LEFT:37,RIGHT:39,HOME:36,END:35,PAGEUP:33,PAGEDOWN:34};
  const keys=raw.keys.map(k=>typeof k==="string"?(Object.hasOwn(map,k)?map[k]:/^[A-Z0-9]$/.test(k)?k.charCodeAt(0):/^F(?:[1-9]|1[0-2])$/.test(k)?111+Number(k.slice(1)):null):null);
  if(keys.every(k=>Number.isInteger(k))&&new Set(keys).size===keys.length&&!keys.includes(123))return {kind:"key",keys,...target};
 }
 if(raw.kind==="open"&&exact(["kind","path"])&&typeof raw.path==="string"&&/^[a-z]:[\\/]/i.test(raw.path)&&/\.exe$/i.test(raw.path)&&!/[\u0000-\u001f]/.test(raw.path))return {kind:"open",path:raw.path};
 throw Error("Ação ou parâmetros inválidos");
}
// A sequence has a single selected window, explicit local confirmation, no shell or mouse.
export function validateKeyboardSequence(raw){
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).sort().join(",")!=="steps,target"||!validWindowTarget(raw.target)||!Array.isArray(raw.steps)||raw.steps.length<1||raw.steps.length>10)throw Error("Sequência inválida");
 let total=0;
 const steps=raw.steps.map(step=>{
  if(!step||typeof step!=="object"||Array.isArray(step)||!["type","key"].includes(step.kind)||Object.hasOwn(step,"target"))throw Error("Somente texto e teclas na sequência");
  const a=validateDesktopAction({...step,target:raw.target});
  if(a.kind==="type"){total+=a.text.length;if(total>8000)throw Error("Texto total excede o limite da sequência");return {kind:"type",text:a.text};}
  return {kind:"key",keys:[...step.keys]};
 });
 return {target:{...raw.target},steps};
}
export async function executeKeyboardSequence(raw,{signal,execute=executeDesktopAction}={}){
 const sequence=validateKeyboardSequence(raw);let completed=0;
 // Validate *all* steps before any input. The platform executor revalidates the
 // window and waits with F12 cancellation on every step.
 for(const step of sequence.steps){
  signal?.throwIfAborted();
  try{
   const r=await execute({...step,target:sequence.target},signal);
   if(r?.ok!==true)throw Error("Entrada não confirmada");
   completed++;
  }catch{
   if(signal?.aborted)throw signal.reason??Error("Sequência cancelada");
   throw Error("Sequência interrompida no passo "+(completed+1)+"; "+completed+" passo(s) enviados. Não há desfazer automático.");
  }
 }
 return {completed,total:sequence.steps.length};
}
export const desktopScript=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$a=$env:PLANB_DESKTOP_ACTION | ConvertFrom-Json
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public static class PBInput {
 [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X,Y; }
 [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx,dy; public uint data,flags,time; public UIntPtr extra; }
 [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort vk,scan; public uint flags,time; public UIntPtr extra; }
 [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT mouse; [FieldOffset(0)] public KEYBDINPUT key; }
 [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION u; }
 [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint n,INPUT[] inputs,int size);
 static INPUT Key(ushort vk,ushort scan,uint flags){return new INPUT{type=1,u=new UNION{key=new KEYBDINPUT{vk=vk,scan=scan,flags=flags}}};}
 static INPUT Mouse(uint flags){return new INPUT{type=0,u=new UNION{mouse=new MOUSEINPUT{flags=flags}}};}
 static void Send(INPUT[] a){if(SendInput((uint)a.Length,a,Marshal.SizeOf(typeof(INPUT)))!=a.Length)throw new Exception("Windows rejected input");}
 public static void Type(string text){var a=new List<INPUT>();foreach(char c in text){a.Add(Key(0,c,4));a.Add(Key(0,c,6));}Send(a.ToArray());}
 public static void Keys(int[] keys){var a=new List<INPUT>();foreach(int k in keys)a.Add(Key((ushort)k,0,0));for(int i=keys.Length-1;i>=0;i--)a.Add(Key((ushort)keys[i],0,2));Send(a.ToArray());}
 public static void Click(bool right){Send(new INPUT[]{Mouse(right?8u:2u),Mouse(right?16u:4u)});}
}
'@
if($a.kind -eq 'position'){
 $p=New-Object PBInput+POINT
 if(-not [PBInput]::GetCursorPos([ref]$p)){throw 'Cursor unavailable'}
 @{x=$p.X;y=$p.Y}|ConvertTo-Json -Compress
 exit
}
function Check-Target {
 $target=Get-Process -Id ([int]$a.target.pid) -ErrorAction Stop
 $h=[IntPtr]::new([long]$a.target.handle)
 if($target.StartTime.ToUniversalTime().Ticks.ToString() -ne [string]$a.target.started -or $target.MainWindowHandle -ne $h -or -not [PBInput]::IsWindow($h)){throw 'Selected window changed'}
 [uint32]$owner=0
 [void][PBInput]::GetWindowThreadProcessId($h,[ref]$owner)
 if($owner -ne [uint32]$a.target.pid){throw 'Selected window owner changed'}
 return $h
}
# Switch to intended window during countdown; F12 aborts until action starts.
for($i=0;$i -lt 30;$i++){if(([PBInput]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'};Start-Sleep -Milliseconds 100}
if(([PBInput]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'}
if($a.kind -eq 'focus'){
 $h=Check-Target
 [void][PBInput]::SetForegroundWindow($h)
 Start-Sleep -Milliseconds 150
 if([PBInput]::GetForegroundWindow() -ne $h){throw 'Windows did not foreground the selected window'}
 @{ok=$true}|ConvertTo-Json -Compress
 exit
}
if([PBInput]::GetForegroundWindow() -eq [IntPtr]::Zero){throw 'No interactive foreground'}
if($null -ne $a.target){
 $h=Check-Target
 if([PBInput]::GetForegroundWindow() -ne $h){throw 'Selected window not foreground; no input sent'}
}
switch($a.kind){
 'move' {if(-not [PBInput]::SetCursorPos([int]$a.x,[int]$a.y)){throw 'Mouse move rejected'}}
 'click' {[PBInput]::Click($a.button -eq 'right');if($a.button -eq 'double'){Start-Sleep -Milliseconds 90;[PBInput]::Click($false)}}
 'type' {[PBInput]::Type([string]$a.text)}
 'key' {[PBInput]::Keys([int[]]$a.keys)}
 default {throw 'Invalid input action'}
}
@{ok=$true}|ConvertTo-Json -Compress
`;
export async function executeDesktopAction(raw,signal){
 const action=validateDesktopAction(raw);
 if(process.platform!=="win32")throw Error("Controle disponível somente no Windows");
 signal?.throwIfAborted();
 if(action.kind==="open"){
  const path=await realpath(action.path);const s=await lstat(path);
  if(!s.isFile()||extname(path).toLowerCase()!==".exe"||path.startsWith("\\\\"))throw Error("Executável local inválido");
  const {spawn}=await import("node:child_process");
  await new Promise((resolve,reject)=>{const child=spawn(path,[],{shell:false,detached:true,stdio:"ignore"});child.once("error",reject);child.once("spawn",()=>{child.unref();resolve();});});
  return {ok:true};
 }
 const program=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const {stdout}=await exec(program,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(desktopScript,"utf16le").toString("base64")],{windowsHide:true,timeout:15000,maxBuffer:64*1024,signal,env:{...process.env,PLANB_DESKTOP_ACTION:JSON.stringify(action)},encoding:"utf8"});
 return JSON.parse(stdout.trim());
}

// Single primary-monitor screenshot. Captures only on explicit request; no disk or cloud.
const screenshotScript=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class PBCapture {
 [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[void][PBCapture]::SetProcessDPIAware()
for($i=0;$i -lt 30;$i++){if(([PBCapture]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'};Start-Sleep -Milliseconds 100}
if(([PBCapture]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'}
$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds
if($b.Width -lt 1 -or $b.Height -lt 1 -or $b.Width -gt 8192 -or $b.Height -gt 8192){throw 'Screen unavailable'}
$bitmap=$null;$g=$null;$scaled=$null;$sg=$null;$stream=$null
try {
 $bitmap=New-Object System.Drawing.Bitmap($b.Width,$b.Height)
 $g=[System.Drawing.Graphics]::FromImage($bitmap)
 $g.CopyFromScreen($b.X,$b.Y,0,0,$bitmap.Size)
 $factor=[Math]::Min(1.0,1920.0/[Math]::Max($b.Width,$b.Height))
 $w=[Math]::Max(1,[int][Math]::Round($b.Width*$factor)); $h=[Math]::Max(1,[int][Math]::Round($b.Height*$factor))
 $scaled=New-Object System.Drawing.Bitmap($w,$h)
 $sg=[System.Drawing.Graphics]::FromImage($scaled)
 $sg.DrawImage($bitmap,0,0,$w,$h)
 $stream=New-Object System.IO.MemoryStream
 $scaled.Save($stream,[System.Drawing.Imaging.ImageFormat]::Png)
 @{width=$w;height=$h;screenWidth=$b.Width;screenHeight=$b.Height;x=$b.X;y=$b.Y;png=[Convert]::ToBase64String($stream.ToArray())}|ConvertTo-Json -Compress
} finally {
 if($stream){$stream.Dispose()};if($sg){$sg.Dispose()};if($scaled){$scaled.Dispose()};if($g){$g.Dispose()};if($bitmap){$bitmap.Dispose()}
}
`;
export function validateScreenCapture(raw){
 if(!raw||typeof raw.png!=="string"||raw.png.length>24*1024*1024||!/^[-A-Za-z0-9+/=]+$/.test(raw.png)||![raw.width,raw.height,raw.screenWidth,raw.screenHeight,raw.x,raw.y].every(Number.isInteger))throw Error("Captura inválida");
 const png=Buffer.from(raw.png,"base64");
 if(png.length<24||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||png.readUInt32BE(16)!==raw.width||png.readUInt32BE(20)!==raw.height||raw.width<1||raw.height<1||Math.max(raw.width,raw.height)>1920||raw.screenWidth<raw.width||raw.screenHeight<raw.height||Math.max(raw.screenWidth,raw.screenHeight)>8192)throw Error("Imagem PNG inválida");
 return {width:raw.width,height:raw.height,screenWidth:raw.screenWidth,screenHeight:raw.screenHeight,x:raw.x,y:raw.y,png:raw.png};
}
export async function captureScreen(signal){
 if(process.platform!=="win32")throw Error("Captura disponível somente no Windows");
 signal?.throwIfAborted();
 const program=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const {stdout}=await exec(program,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(screenshotScript,"utf16le").toString("base64")],{windowsHide:true,timeout:20000,maxBuffer:25*1024*1024,signal,encoding:"utf8"});
 signal?.throwIfAborted();
 return validateScreenCapture(JSON.parse(stdout.trim()));
}

// No full-screen fallback. The owner must foreground the selected main window.
// PrintWindow can be unsupported by some apps; failure must not expose other windows.
const windowScreenshotScript=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PBWindowCapture {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left,Top,Right,Bottom; }
 [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
}
'@
[void][PBWindowCapture]::SetProcessDPIAware()
$t=$env:PLANB_WINDOW_CAPTURE | ConvertFrom-Json
function Check-Target {
 $p=Get-Process -Id ([int]$t.pid) -ErrorAction Stop
 $h=[IntPtr]::new([long]$t.handle)
 if($p.StartTime.ToUniversalTime().Ticks.ToString() -ne [string]$t.started -or $p.MainWindowHandle -ne $h -or -not [PBWindowCapture]::IsWindow($h) -or -not [PBWindowCapture]::IsWindowVisible($h) -or [PBWindowCapture]::IsIconic($h)){throw 'Selected window unavailable'}
 [uint32]$owner=0
 [void][PBWindowCapture]::GetWindowThreadProcessId($h,[ref]$owner)
 if($owner -ne [uint32]$t.pid -or [PBWindowCapture]::GetForegroundWindow() -ne $h){throw 'Selected window not foreground'}
 return $h
}
for($i=0;$i -lt 30;$i++){if(([PBWindowCapture]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'};Start-Sleep -Milliseconds 100}
if(([PBWindowCapture]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'}
$h=Check-Target
$r=New-Object PBWindowCapture+RECT
if(-not [PBWindowCapture]::GetWindowRect($h,[ref]$r)){throw 'Window bounds unavailable'}
$width=$r.Right-$r.Left;$height=$r.Bottom-$r.Top
if($width -lt 1 -or $height -lt 1 -or $width -gt 8192 -or $height -gt 8192 -or ([long]$width*[long]$height) -gt 33554432){throw 'Window size unavailable'}
$bitmap=$null;$g=$null;$scaled=$null;$sg=$null;$stream=$null
try {
 $bitmap=New-Object System.Drawing.Bitmap($width,$height)
 $g=[System.Drawing.Graphics]::FromImage($bitmap)
 $dc=$g.GetHdc()
 try {if(-not [PBWindowCapture]::PrintWindow($h,$dc,2)){throw 'Window did not provide an image'}} finally {$g.ReleaseHdc($dc)}
 [void](Check-Target)
 $after=New-Object PBWindowCapture+RECT
 if(-not [PBWindowCapture]::GetWindowRect($h,[ref]$after) -or $after.Left -ne $r.Left -or $after.Top -ne $r.Top -or $after.Right -ne $r.Right -or $after.Bottom -ne $r.Bottom){throw 'Window bounds changed'}
 $factor=[Math]::Min(1.0,1920.0/[Math]::Max($width,$height))
 $w=[Math]::Max(1,[int][Math]::Round($width*$factor));$hh=[Math]::Max(1,[int][Math]::Round($height*$factor))
 $scaled=New-Object System.Drawing.Bitmap($w,$hh)
 $sg=[System.Drawing.Graphics]::FromImage($scaled);$sg.DrawImage($bitmap,0,0,$w,$hh)
 $stream=New-Object System.IO.MemoryStream
 $scaled.Save($stream,[System.Drawing.Imaging.ImageFormat]::Png)
 @{width=$w;height=$hh;screenWidth=$width;screenHeight=$height;x=0;y=0;png=[Convert]::ToBase64String($stream.ToArray())}|ConvertTo-Json -Compress
} finally {
 if($stream){$stream.Dispose()};if($sg){$sg.Dispose()};if($scaled){$scaled.Dispose()};if($g){$g.Dispose()};if($bitmap){$bitmap.Dispose()}
}
`;
export async function captureWindow(target,signal){
 if(!validWindowTarget(target))throw Error("Janela inválida");
 if(process.platform!=="win32")throw Error("Captura de janela disponível somente no Windows");
 signal?.throwIfAborted();
 const program=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const {stdout}=await exec(program,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(windowScreenshotScript,"utf16le").toString("base64")],{windowsHide:true,timeout:20000,maxBuffer:25*1024*1024,signal,env:{...process.env,PLANB_WINDOW_CAPTURE:JSON.stringify(target)},encoding:"utf8"});
 signal?.throwIfAborted();
 return validateScreenCapture(JSON.parse(stdout.trim()));
}

// UI Automation Control View: read-only by default; the local console may explicitly
// request a uniquely identified Button InvokePattern. Never read value/text/password data.
const namedRoles=new Set(["Button","CheckBox","ComboBox","Hyperlink","ListItem","MenuItem","RadioButton","TabItem","TreeItem","Slider","Spinner","ToolBar","Group","Menu","MenuBar","Tab","List","Tree","DataItem","HeaderItem","SplitButton","ToggleButton"]);
const unnamedRoles=new Set(["Edit","Document","Text","Pane","Custom","Table","DataGrid","Image","ProgressBar","ScrollBar","Separator","StatusBar","Header","TitleBar","Window"]);
export function validateWindowElements(raw){
 if(!raw||typeof raw!=="object"||!Array.isArray(raw.items)||raw.items.length>100||typeof raw.truncated!=="boolean"||!Number.isSafeInteger(raw.scanned)||raw.scanned<0||raw.scanned>250||raw.items.length>raw.scanned)throw Error("Inventário de elementos inválido");
 const items=[];
 for(const item of raw.items){
  if(!item||typeof item!=="object"||item.password!==false||(!namedRoles.has(item.role)&&!unnamedRoles.has(item.role))||typeof item.name!=="string"||typeof item.enabled!=="boolean"||!Number.isSafeInteger(item.depth)||item.depth<1||item.depth>10)continue;
  const b=item.bounds;
  if(!b||![b.x,b.y,b.width,b.height].every(Number.isSafeInteger)||b.x<0||b.y<0||b.width<1||b.height<1||b.x+b.width>8192||b.y+b.height>8192)continue;
  items.push({role:item.role,name:namedRoles.has(item.role)?safeText(item.name).slice(0,160):"",enabled:item.enabled,depth:item.depth,bounds:{x:b.x,y:b.y,width:b.width,height:b.height}});
 }
 return {items,scanned:raw.scanned,truncated:raw.truncated};
}
// Only a named, enabled button from an untruncated snapshot is eligible.
export function validateElementSelector(raw){
 const b=raw?.bounds;
 if(!raw||Object.keys(raw).sort().join(",")!=="bounds,depth,name,role"||raw.role!=="Button"||typeof raw.name!=="string"||!raw.name.trim()||raw.name.length>160||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(raw.name)||!Number.isInteger(raw.depth)||raw.depth<1||raw.depth>10||!b||Object.keys(b).sort().join(",")!=="height,width,x,y"||![b.x,b.y,b.width,b.height].every(Number.isSafeInteger)||b.x<0||b.y<0||b.width<1||b.height<1||b.x+b.width>8192||b.y+b.height>8192)throw Error("Seletor de botão inválido");
 return {role:"Button",name:raw.name,depth:raw.depth,bounds:{x:b.x,y:b.y,width:b.width,height:b.height}};
}
export function selectWindowButton(raw,index){
 const snapshot=validateWindowElements(raw);
 if(snapshot.truncated)throw Error("Inventário parcial; escolha uma janela mais simples");
 const item=snapshot.items[index];
 if(!item||item.role!=="Button"||!item.enabled||snapshot.items.filter(x=>x.role==="Button"&&x.name===item.name).length!==1)throw Error("Botão indisponível ou ambíguo");
 const {role,name,depth,bounds}=item;
 return validateElementSelector({role,name,depth,bounds});
}
// Both data sources must share the native window rectangle. No screen fallback.
export function validateWindowVisual(raw){
 const image=validateScreenCapture(raw?.image),elements=validateWindowElements(raw?.elements),b=raw?.rootBounds;
 if(!b||![b.width,b.height].every(Number.isSafeInteger)||b.width!==image.screenWidth||b.height!==image.screenHeight||image.x!==0||image.y!==0||elements.items.some(({bounds})=>bounds.x+bounds.width>b.width||bounds.y+bounds.height>b.height))throw Error("Geometria visual incompatível");
 return {image,elements};
}
const windowElementsScript=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PBElements {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left,Top,Right,Bottom; }
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
}
'@
[void][PBElements]::SetProcessDPIAware()
$t=$env:PLANB_WINDOW_ELEMENTS | ConvertFrom-Json
$invoke=$null
if($env:PLANB_WINDOW_INVOKE){$invoke=$env:PLANB_WINDOW_INVOKE | ConvertFrom-Json}
$combined=$env:PLANB_WINDOW_COMBINED -eq '1'
if($combined -and $null -ne $invoke){throw 'Incompatible modes'}
$matchesFound=New-Object System.Collections.ArrayList
function Check-Target {
 $p=Get-Process -Id ([int]$t.pid) -ErrorAction Stop
 $h=[IntPtr]::new([long]$t.handle)
 if($p.StartTime.ToUniversalTime().Ticks.ToString() -ne [string]$t.started -or $p.MainWindowHandle -ne $h -or -not [PBElements]::IsWindow($h) -or -not [PBElements]::IsWindowVisible($h) -or [PBElements]::IsIconic($h)){throw 'Selected window unavailable'}
 [uint32]$owner=0
 [void][PBElements]::GetWindowThreadProcessId($h,[ref]$owner)
 if($owner -ne [uint32]$t.pid -or [PBElements]::GetForegroundWindow() -ne $h){throw 'Selected window not foreground'}
 return $h
}
for($i=0;$i -lt 30;$i++){if(([PBElements]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'};Start-Sleep -Milliseconds 100}
if(([PBElements]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'}
$h=Check-Target
$root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
if($null -eq $root -or $root.Current.ProcessId -ne [int]$t.pid -or $root.Current.IsPassword){throw 'UI Automation root unavailable'}
$rb=$root.Current.BoundingRectangle
if($rb.IsEmpty -or $rb.Width -le 0 -or $rb.Height -le 0 -or $rb.Width -gt 8192 -or $rb.Height -gt 8192){throw 'Invalid window bounds'}
function Check-Geometry {
 [void](Check-Target)
 if(([PBElements]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'}
 $r=New-Object PBElements+RECT
 if(-not [PBElements]::GetWindowRect($h,[ref]$r) -or $root.Current.BoundingRectangle -ne $rb -or $r.Left -ne $rb.Left -or $r.Top -ne $rb.Top -or $r.Right -ne $rb.Right -or $r.Bottom -ne $rb.Bottom){throw 'UI Automation and window bounds do not match'}
}
if($combined){Check-Geometry}
$walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker
$named=@('Button','CheckBox','ComboBox','Hyperlink','ListItem','MenuItem','RadioButton','TabItem','TreeItem','Slider','Spinner','ToolBar','Group','Menu','MenuBar','Tab','List','Tree','DataItem','HeaderItem','SplitButton','ToggleButton')
$unnamed=@('Edit','Document','Text','Pane','Custom','Table','DataGrid','Image','ProgressBar','ScrollBar','Separator','StatusBar','Header','TitleBar','Window')
$q=New-Object System.Collections.Queue
$items=New-Object System.Collections.ArrayList
$scanned=0;$queued=0;$truncated=$false
function Add-Children($parent,$depth) {
 try {
   $child=$walker.GetFirstChild($parent)
   while($null -ne $child){
     if($script:queued -ge 250){$script:truncated=$true;break}
     $q.Enqueue(@{node=$child;depth=$depth});$script:queued++
     $child=$walker.GetNextSibling($child)
   }
 } catch {$script:truncated=$true}
}
Add-Children $root 1
while($q.Count -gt 0 -and $items.Count -lt 100){
 if(([PBElements]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'F12: cancelled'}
 if([PBElements]::GetForegroundWindow() -ne $h){throw 'Selected window lost focus'}
 $entry=$q.Dequeue();$node=$entry.node;$depth=[int]$entry.depth;$scanned++
 try{
   # Do not expand password nodes; if this property fails, skip the node and subtree.
   if($node.Current.IsPassword){continue}
   $role=$node.Current.ControlType.ProgrammaticName -replace '^ControlType\.',''
   $offscreen=$node.Current.IsOffscreen
   if($null -ne $invoke -and $role -eq 'Button' -and -not $offscreen -and [string]$node.Current.Name -ceq [string]$invoke.name){
     [void]$matchesFound.Add(@{node=$node;depth=$depth})
   }
   if(-not $offscreen -and (($named -contains $role) -or ($unnamed -contains $role))){
     $rect=$node.Current.BoundingRectangle
     if(-not $rect.IsEmpty){
       $left=[Math]::Max($rb.Left,$rect.Left);$top=[Math]::Max($rb.Top,$rect.Top)
       $right=[Math]::Min($rb.Right,$rect.Right);$bottom=[Math]::Min($rb.Bottom,$rect.Bottom)
       if($right -gt $left -and $bottom -gt $top){
         $x=[int][Math]::Floor($left-$rb.Left);$y=[int][Math]::Floor($top-$rb.Top)
         $w=[int][Math]::Ceiling($right-$rb.Left)-$x;$hh=[int][Math]::Ceiling($bottom-$rb.Top)-$y
         $name=''
         if($named -contains $role){$name=[string]$node.Current.Name;if($name.Length -gt 160){$name=$name.Substring(0,160)}}
         [void]$items.Add(@{role=$role;name=$name;enabled=[bool]$node.Current.IsEnabled;password=$false;depth=$depth;bounds=@{x=$x;y=$y;width=$w;height=$hh}})
       }
     }
   }
   if($depth -lt 10){Add-Children $node ($depth+1)}elseif($null -ne $walker.GetFirstChild($node)){$truncated=$true}
 }catch{$truncated=$true}
}
if($q.Count -gt 0){$truncated=$true}
[void](Check-Target)
$after=$root.Current.BoundingRectangle
if($after -ne $rb){throw 'Window bounds changed'}
if($null -ne $invoke){
 if($truncated -or $matchesFound.Count -ne 1){throw 'Button ambiguous or incomplete inventory'}
 $candidate=$matchesFound[0];$node=$candidate.node
 if($candidate.depth -ne [int]$invoke.depth -or $node.Current.ProcessId -ne [int]$t.pid -or $node.Current.IsPassword -or $node.Current.IsOffscreen -or -not $node.Current.IsEnabled -or $node.Current.ControlType.ProgrammaticName -ne 'ControlType.Button' -or [string]$node.Current.Name -cne [string]$invoke.name){throw 'Button changed'}
 $rect=$node.Current.BoundingRectangle
 if($rect.IsEmpty -or $rect.Left -lt $rb.Left -or $rect.Top -lt $rb.Top -or $rect.Right -gt $rb.Right -or $rect.Bottom -gt $rb.Bottom){throw 'Button outside window'}
 $x=[int][Math]::Floor($rect.Left-$rb.Left);$y=[int][Math]::Floor($rect.Top-$rb.Top)
 $w=[int][Math]::Ceiling($rect.Right-$rb.Left)-$x;$hh=[int][Math]::Ceiling($rect.Bottom-$rb.Top)-$y
 if($x -ne [int]$invoke.bounds.x -or $y -ne [int]$invoke.bounds.y -or $w -ne [int]$invoke.bounds.width -or $hh -ne [int]$invoke.bounds.height){throw 'Button bounds changed'}
 $pattern=$null
 if(-not $node.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){throw 'InvokePattern unavailable'}
 [void](Check-Target)
 if($root.Current.BoundingRectangle -ne $rb -or $node.Current.BoundingRectangle -ne $rect -or $node.Current.IsOffscreen -or -not $node.Current.IsEnabled -or $node.Current.IsPassword -or [string]$node.Current.Name -cne [string]$invoke.name -or ([PBElements]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'Button changed or cancelled'}
 $pattern.Invoke()
 @{ok=$true;kind='invoke-button'}|ConvertTo-Json -Compress
 }elseif($combined){
 Add-Type -AssemblyName System.Drawing
 Check-Geometry
 $width=[int]$rb.Width;$height=[int]$rb.Height
 if(([long]$width*[long]$height) -gt 33554432){throw 'Window size unavailable'}
 $bitmap=$null;$g=$null;$scaled=$null;$sg=$null;$stream=$null
 try{
  $bitmap=New-Object System.Drawing.Bitmap($width,$height)
  $g=[System.Drawing.Graphics]::FromImage($bitmap);$dc=$g.GetHdc()
  try{if(-not [PBElements]::PrintWindow($h,$dc,2)){throw 'Window did not provide image'}}finally{$g.ReleaseHdc($dc)}
  Check-Geometry
  $factor=[Math]::Min(1.0,1920.0/[Math]::Max($width,$height))
  $w=[Math]::Max(1,[int][Math]::Round($width*$factor));$hh=[Math]::Max(1,[int][Math]::Round($height*$factor))
  $scaled=New-Object System.Drawing.Bitmap($w,$hh)
  $sg=[System.Drawing.Graphics]::FromImage($scaled);$sg.DrawImage($bitmap,0,0,$w,$hh)
  $stream=New-Object System.IO.MemoryStream;$scaled.Save($stream,[System.Drawing.Imaging.ImageFormat]::Png)
  Check-Geometry
  @{image=@{width=$w;height=$hh;screenWidth=$width;screenHeight=$height;x=0;y=0;png=[Convert]::ToBase64String($stream.ToArray())};rootBounds=@{width=$width;height=$height};elements=@{items=@($items.ToArray());scanned=$scanned;truncated=$truncated}}|ConvertTo-Json -Compress -Depth 7
 }finally{if($stream){$stream.Dispose()};if($sg){$sg.Dispose()};if($scaled){$scaled.Dispose()};if($g){$g.Dispose()};if($bitmap){$bitmap.Dispose()}}
}else{
 @{items=@($items.ToArray());scanned=$scanned;truncated=$truncated}|ConvertTo-Json -Compress -Depth 5
}
`;
async function runWindowElements(target,signal,selector,combined=false){
 if(!validWindowTarget(target))throw Error("Janela inválida");
 if(process.platform!=="win32")throw Error("Elementos disponíveis somente no Windows");
 signal?.throwIfAborted();
 const program=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const {stdout}=await exec(program,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(windowElementsScript,"utf16le").toString("base64")],{windowsHide:true,timeout:combined?35000:25000,maxBuffer:combined?25*1024*1024:256*1024,signal,env:{...process.env,PLANB_WINDOW_ELEMENTS:JSON.stringify(target),PLANB_WINDOW_INVOKE:selector?JSON.stringify(selector):"",PLANB_WINDOW_COMBINED:combined?"1":""},encoding:"utf8"});
 signal?.throwIfAborted();
 return JSON.parse(stdout.trim());
}

export async function readWindowElements(target,signal){return runWindowElements(target,signal,null);}
export async function invokeWindowElement(target,selector,signal){
 const r=await runWindowElements(target,signal,validateElementSelector(selector));
 if(r?.ok!==true||r.kind!=="invoke-button")throw Error("Resposta de invocação inválida");
 return {ok:true,kind:"invoke-button",completed:1};
}

export async function readWindowVisual(target,signal){return runWindowElements(target,signal,null,true);}
