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
 processes:"[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $r=@(Get-Process | Sort-Object Id | Select-Object -First 200 Id,ProcessName,@{Name='HasWindow';Expression={ $_.MainWindowHandle -ne 0 }}); ConvertTo-Json -InputObject $r -Compress -Depth 3",
 windows:"[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $r=@(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Sort-Object Id | Select-Object -First 100 Id,ProcessName,MainWindowTitle); ConvertTo-Json -InputObject $r -Compress -Depth 3"
};
export async function windowsInventory(kind,signal){
 if(process.platform!=="win32")throw Error("Inventário de processos/janelas disponível somente no Windows");
 if(!Object.hasOwn(scripts,kind))throw Error("Inventário inválido");
 signal?.throwIfAborted();
 const program=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const {stdout}=await exec(program,["-NoLogo","-NoProfile","-NonInteractive","-Command",scripts[kind]],{windowsHide:true,timeout:8000,maxBuffer:256*1024,signal,encoding:"utf8"});
 const raw=JSON.parse(stdout.trim());
 if(!Array.isArray(raw))throw Error("Resposta inesperada do Windows");
 return raw.slice(0,kind==="windows"?100:200).filter(r=>Number.isInteger(r.Id)&&r.Id>=0&&typeof r.ProcessName==="string").map(r=>({
  pid:r.Id,name:safeText(r.ProcessName).slice(0,200),...(kind==="windows"?{title:safeText(r.MainWindowTitle??"").slice(0,300)}:{hasWindow:r.HasWindow===true})
 }));
}

export function createAutoControl({auditDir}){
 let root=null,controller=null,revision=0,stopped=false;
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
   await audit(operation,"completed",Array.isArray(result)?result.length:result.entries?.length);
   signal.throwIfAborted();return result;
  }catch(e){await audit(operation,signal.aborted?"cancelled":"blocked_or_failed").catch(()=>{});throw e;}
  finally{controller=null;}
 }
 return {
  status:()=>({authorized:!!root,active:!!controller,stopped,mode:"read-only"}),
  async authorize(folder,confirmed){
   ensureIdle();if(confirmed!==true)throw Error("Confirmação local obrigatória");
   await run("authorize",async()=>{const chosen=await checkedRoot(folder);return {chosen};}).then(r=>{if(stopped)throw Error("Sessão encerrada");root=r.chosen;revision++;});
   return root;
  },
  async revoke(){revision++;root=null;controller?.abort();await audit("revoke","completed");},
  async stop(){stopped=true;revision++;root=null;controller?.abort();await audit("stop","completed");},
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
  async inventory(kind,confirmed){if(confirmed!==true)throw Error("Confirmação local obrigatória");return run(kind==="windows"?"windows":"processes",signal=>windowsInventory(kind,signal));}
 };
}
