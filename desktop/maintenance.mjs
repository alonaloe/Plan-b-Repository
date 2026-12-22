import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, cpSync, readdirSync, lstatSync, openSync, readSync, closeSync } from "node:fs";
import { resolve, join, dirname, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { acquireDataLock } from "./lock.mjs";
import {isMainThread,parentPort,workerData} from "node:worker_threads";

// Bound memory use even for large voice/attachment-rich databases.
const sha=path=>{
  const fd=openSync(path,"r"),hash=createHash("sha256"),buffer=Buffer.allocUnsafe(1024*1024);
  try{for(;;){const n=readSync(fd,buffer,0,buffer.length,null);if(!n)break;hash.update(buffer.subarray(0,n));}return hash.digest("hex");}finally{closeSync(fd);}
};
const readJson=p=>JSON.parse(readFileSync(p,"utf8"));
const stamp=()=>new Date().toISOString().replace(/[:.]/g,"-")+"-"+randomUUID().slice(0,8);
const dataFile=root=>join(root,"Dados","plan-b.sqlite");
const regular=p=>{const st=lstatSync(p);return st.isFile()&&!st.isSymbolicLink();};
const validId=id=>typeof id==="string"&&/^[0-9a-f]{20,64}$/.test(id);
const allowedPath=p=>typeof p==="string"&&(/^(dist\/[A-Za-z0-9_.\/-]+|desktop\/(server|lock|diagnostic|autocontrol|autocontrol-cli|google-calendar|mamon-bridge|autopilot|host-health|quick-capture|mobile-gateway|local-voice|voice-jobs|capture-organizer|personal-recall|memory-links|maintenance)\.mjs)$/.test(p))&&!p.split("/").some(x=>x===".."||x==="."||!x);

function inspectDb(file){
  if(!regular(file))throw Error("Banco não é um arquivo regular");
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const checks=db.prepare("PRAGMA integrity_check").all();
    if(checks.length!==1||checks[0].integrity_check!=="ok")throw Error("Banco não passou no teste de integridade");
    for(const table of ["records","meta","files"]){
      if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))throw Error("Banco não é do Plan-B");
    }
    const row=db.prepare("SELECT value FROM meta WHERE key='instance'").get();
    if(!row)throw Error("Banco sem identificação Plan-B");
    const instance=JSON.parse(row.value);
    if(typeof instance!=="string"||!instance)throw Error("Identificação do banco inválida");
    const count=sql=>db.prepare(sql).get().n;
    const table=name=>!!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
    const inventory={
      records:count("SELECT count(*) n FROM records"),
      attachments:count("SELECT count(*) n FROM files"),
      audio:count("SELECT count(*) n FROM files WHERE mime LIKE 'audio/%'"),
      attachmentBytes:count("SELECT coalesce(sum(length(content)),0) n FROM files"),
      conversations:count("SELECT count(*) n FROM records WHERE kind='conversationArchives'"),
      voiceJobs:table("voice_jobs")?count("SELECT count(*) n FROM voice_jobs"):0,
      reviewedVoice:table("voice_jobs")?count("SELECT count(*) n FROM voice_jobs WHERE reviewed_at IS NOT NULL"):0,
      memoryLinks:table("memory_links")?count("SELECT count(*) n FROM memory_links"):0,
      profile:!!db.prepare("SELECT 1 FROM meta WHERE key='personalProfileV1' AND value<>'null'").get()
    };
    return {instance,records:inventory.records,attachments:inventory.attachments,inventory};
  }finally{db.close();}
}
function backupUnlocked(root,reason="manual"){
  const file=dataFile(root);
  if(!existsSync(file))throw Error("Nenhum banco criado. Abra o Plan-B primeiro.");
  const folder=join(root,"Backups",stamp());
  mkdirSync(folder,{recursive:true});
  const target=join(folder,"plan-b.sqlite");
  try{
    const db=new DatabaseSync(file,{readOnly:true});
    try{db.prepare("VACUUM INTO ?").run(target);}finally{db.close();}
    const info=inspectDb(target);
    writeFileSync(join(folder,"backup.json"),JSON.stringify({format:1,createdAt:new Date().toISOString(),reason,...info,sha256:sha(target)},null,2));
    return {folder,...info};
  }catch(e){rmSync(folder,{recursive:true,force:true});throw e;}
}
function locked(root,purpose,fn){
  const release=acquireDataLock(join(root,"Dados"),purpose);
  try{return fn();}finally{release();}
}
export const createBackup=(root)=>locked(root,"backup",()=>backupUnlocked(root));

// A backup is a standalone database, not a live WAL database. Verification is read-only.
function checkBackup(folder){
  folder=resolve(folder);
  if(!lstatSync(folder).isDirectory()||lstatSync(folder).isSymbolicLink())throw Error("Pasta de backup inválida");
  const source=join(folder,"plan-b.sqlite"),manifestPath=join(folder,"backup.json");
  if(!regular(source)||!regular(manifestPath)||lstatSync(manifestPath).size>65536)throw Error("Arquivos de backup inválidos");
  for(const suffix of ["-wal","-shm","-journal"])if(existsSync(source+suffix))throw Error("Backup contém arquivos de banco ativo; não é um snapshot independente");
  const manifest=readJson(manifestPath);
  if(manifest?.format!==1||typeof manifest.sha256!=="string"||!(/^[a-f0-9]{64}$/).test(manifest.sha256)||manifest.sha256!==sha(source))throw Error("Backup inválido ou alterado");
  const info=inspectDb(source);
  if(info.instance!==manifest.instance||info.records!==manifest.records||info.attachments!==manifest.attachments)throw Error("Inventário do backup divergente");
  if(manifest.inventory!==undefined){
    if(!manifest.inventory||Object.keys(info.inventory).some(k=>manifest.inventory[k]!==info.inventory[k]))throw Error("Inventário detalhado do backup divergente");
  }
  if(sha(source)!==manifest.sha256)throw Error("Backup mudou durante a verificação");
  return {source,manifest,info};
}
export function verifyBackup(folder){
  const {source,manifest,info}=checkBackup(folder);
  return {valid:true,format:manifest.format,createdAt:manifest.createdAt,bytes:lstatSync(source).size,inventory:info.inventory};
}
// Catalog only the installation's generated backup folders; never expose absolute paths.
const catalogId=id=>typeof id==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9]{8}$/.test(id);
function catalogRoot(dataDir){
  const dir=resolve(dataDir);
  if(dir.split(sep).at(-1).toLowerCase()!=="dados")return null;
  const root=join(dirname(dir),"Backups");
  if(!existsSync(root))return root;
  const st=lstatSync(root);
  if(!st.isDirectory()||st.isSymbolicLink())throw Error("Pasta de backups inválida");
  return root;
}
export function listBackupCatalog(dataDir){
  const root=catalogRoot(dataDir);
  if(!root)return {available:false,total:0,items:[]};
  if(!existsSync(root))return {available:true,total:0,items:[]};
  const ids=readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&catalogId(e.name)).map(e=>e.name).sort().reverse();
  return {available:true,total:ids.length,items:ids.slice(0,20).map(id=>{
    try{
      const folder=join(root,id),m=join(folder,"backup.json"),db=join(folder,"plan-b.sqlite");
      if(!regular(m)||!regular(db)||lstatSync(m).size>65536)throw Error();
      const b=readJson(m),createdAt=new Date(b.createdAt);
      if(b.format!==1||!Number.isFinite(createdAt.getTime())||typeof b.sha256!=="string"||!(/^[a-f0-9]{64}$/).test(b.sha256))throw Error();
      return {id,createdAt:createdAt.toISOString(),bytes:lstatSync(db).size,status:"unverified"};
    }catch{return {id,createdAt:null,bytes:null,status:"unavailable"};}
  })};
}
export function verifyCatalogBackup(dataDir,id,instance){
  if(!catalogId(id))throw Error("Identificador de backup inválido");
  const root=catalogRoot(dataDir);if(!root)throw Error("Catálogo indisponível");
  const folder=join(root,id);
  const {source,manifest,info}=checkBackup(folder);
  return {id,valid:true,createdAt:typeof manifest.createdAt==="string"&&Number.isFinite(Date.parse(manifest.createdAt))?new Date(manifest.createdAt).toISOString():null,bytes:lstatSync(source).size,inventory:info.inventory,sameInstance:info.instance===instance};
}
if(!isMainThread&&workerData?.task==="planb-backup-verify"){
  try{parentPort.postMessage({ok:true,result:verifyCatalogBackup(workerData.dataDir,workerData.id,workerData.instance)});}
  catch{parentPort.postMessage({ok:false});}
}
export function restoreBackup(root,folder){
  return locked(root,"restauração",()=>{
    const {source,manifest,info}=checkBackup(folder);
    const file=dataFile(root);
    let safety;
    if(existsSync(file)){
      if(inspectDb(file).instance!==info.instance)throw Error("Backup pertence a outra instalação. Restaure em uma pasta nova, sem banco criado.");
      safety=backupUnlocked(root,"antes-de-restaurar");
      // No active Plan-B server can hold the lock. Checkpoint an existing WAL
      // before replacing the primary database; never delete uncheckpointed WAL.
      const db=new DatabaseSync(file);
      try{
        const result=db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
        if(result?.busy)throw Error("Banco ocupado; restauração cancelada");
        const mode=db.prepare("PRAGMA journal_mode=DELETE").get();
        if(mode?.journal_mode!=="delete")throw Error("Não foi possível encerrar o WAL");
      }finally{db.close();}
      if(existsSync(file+"-wal")||existsSync(file+"-shm"))throw Error("Arquivos WAL/SHM ainda presentes; restauração cancelada");
    }else if(existsSync(file+"-wal")||existsSync(file+"-shm"))throw Error("Arquivos de banco incompletos; não restaure por cima");
    const staged=file+".restore-"+randomUUID();
    try{
      cpSync(source,staged,{force:false,errorOnExist:true});
      if(sha(staged)!==manifest.sha256)throw Error("Cópia de restauração divergente");
      inspectDb(staged);
      renameSync(staged,file);
    }finally{if(existsSync(staged))rmSync(staged,{force:true});}
    return {restored:info,safety:safety?.folder};
  });
}

function walk(dir,prefix=""){
  if(lstatSync(dir).isSymbolicLink())throw Error("Diretório simbólico não permitido");
  const out=[];
  for(const name of readdirSync(dir)){
    const p=join(dir,name),rel=prefix+name,st=lstatSync(p);
    if(st.isSymbolicLink())throw Error("Links não permitidos no pacote");
    if(st.isDirectory())out.push(...walk(p,rel+"/"));
    else if(st.isFile())out.push(rel);
    else throw Error("Tipo de arquivo inesperado");
  }
  return out;
}
export function makeManifest(root){
  const agentFiles=["desktop/autocontrol.mjs","desktop/autocontrol-cli.mjs"].filter(p=>existsSync(join(root,p)));
  if(agentFiles.length===1)throw Error("Pacote AutoControl incompleto");
  const files=[...walk(join(root,"dist"),"dist/"),"desktop/server.mjs","desktop/lock.mjs","desktop/diagnostic.mjs",...agentFiles,...["desktop/google-calendar.mjs","desktop/mamon-bridge.mjs","desktop/autopilot.mjs","desktop/host-health.mjs","desktop/quick-capture.mjs","desktop/mobile-gateway.mjs","desktop/local-voice.mjs","desktop/voice-jobs.mjs","desktop/capture-organizer.mjs","desktop/personal-recall.mjs","desktop/memory-links.mjs","desktop/maintenance.mjs"].filter(p=>existsSync(join(root,p)))].sort();
  if(files.some(p=>!allowedPath(p)))throw Error("Nome de arquivo inválido no pacote");
  const entries=Object.fromEntries(files.map(p=>[p,sha(join(root,p))]));
  const id=createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  const manifest={format:1,schema:1,id,version:"2.1-desktop-alpha.73",files:entries};
  writeFileSync(join(root,"package-manifest.json"),JSON.stringify(manifest,null,2));return manifest;
}
export function verifyPackage(root){
  if(lstatSync(join(root,"desktop")).isSymbolicLink())throw Error("Pasta desktop simbólica");
  const m=readJson(join(root,"package-manifest.json"));
  if(m.format!==1||m.schema!==1||!validId(m.id)||typeof m.version!=="string"||!m.files||Array.isArray(m.files))throw Error("Pacote incompatível");
  const list=Object.keys(m.files).sort();
  const required=["dist/index.html","desktop/server.mjs","desktop/lock.mjs","desktop/diagnostic.mjs"];
  const version=m.version.match(/^2\.1-desktop-alpha\.(\d+)$/);if(version&&Number(version[1])>=57)required.push("desktop/maintenance.mjs");
  if(list.length>5000||!required.every(p=>list.includes(p))||list.some(p=>!allowedPath(p)||!(/^[0-9a-f]{64}$/.test(m.files[p]))))throw Error("Manifesto inválido");
  const agents=["desktop/autocontrol.mjs","desktop/autocontrol-cli.mjs"].filter(p=>existsSync(join(root,p)));
  if(agents.length===1)throw Error("Pacote AutoControl incompleto");
  const actual=[...walk(join(root,"dist"),"dist/"),...required.filter(p=>p.startsWith("desktop/")),...agents,...["desktop/google-calendar.mjs","desktop/mamon-bridge.mjs","desktop/autopilot.mjs","desktop/host-health.mjs","desktop/quick-capture.mjs","desktop/mobile-gateway.mjs","desktop/local-voice.mjs","desktop/voice-jobs.mjs","desktop/capture-organizer.mjs","desktop/personal-recall.mjs","desktop/memory-links.mjs",...(list.includes("desktop/maintenance.mjs")&&!required.includes("desktop/maintenance.mjs")?["desktop/maintenance.mjs"]:[])].filter(p=>existsSync(join(root,p)))].sort();
  if(JSON.stringify(actual)!==JSON.stringify(list))throw Error("Arquivos inesperados ou ausentes no pacote");
  const entries=Object.fromEntries(list.map(p=>{
    const path=join(root,p);
    if(!regular(path)||sha(path)!==m.files[p])throw Error("Arquivo alterado: "+p);
    return [p,m.files[p]];
  }));
  if(createHash("sha256").update(JSON.stringify(entries)).digest("hex")!==m.id)throw Error("Identificador do pacote divergente");
  return m;
}
function pointer(root){
  const p=join(root,"active-version.json");
  if(!existsSync(p))return {active:"base",previous:null};
  const v=readJson(p);
  if(![v.active,v.previous].every(x=>x===null||x==="base"||validId(x))||!v.active)throw Error("Registro de versões inválido");
  return v;
}
function versionDir(root,id){return id==="base"?root:join(root,"Versoes",id);}
function setPointer(root,v){
  const tmp=join(root,".active-"+randomUUID());
  try{writeFileSync(tmp,JSON.stringify(v));renameSync(tmp,join(root,"active-version.json"));}
  finally{if(existsSync(tmp))rmSync(tmp,{force:true});}
}
export function activeVersion(root){
  const p=pointer(root),dir=versionDir(root,p.active);
  return {dir,manifest:verifyPackage(dir),...p};
}
export function installUpdate(root,source){
  root=resolve(root);source=resolve(source);
  return locked(root,"atualização",()=>{
    const current=activeVersion(root),m=verifyPackage(source);
    if(m.id===current.manifest.id)return {unchanged:true,id:m.id};
    const folder=join(root,"Versoes",m.id);
    mkdirSync(dirname(folder),{recursive:true});
    if(!existsSync(folder)){
      const staging=join(dirname(folder),".stage-"+randomUUID());
      try{
        mkdirSync(staging);
        for(const rel of Object.keys(m.files)){const dest=join(staging,rel);mkdirSync(dirname(dest),{recursive:true});cpSync(join(source,rel),dest,{force:false,errorOnExist:true});}
        cpSync(join(source,"package-manifest.json"),join(staging,"package-manifest.json"));
        verifyPackage(staging);
        renameSync(staging,folder);
      }finally{if(existsSync(staging))rmSync(staging,{recursive:true,force:true});}
    }
    verifyPackage(folder);
    const backup=existsSync(dataFile(root))?backupUnlocked(root,"antes-de-atualizar"):undefined;
    setPointer(root,{active:m.id,previous:current.active});
    return {id:m.id,backup:backup?.folder};
  });
}
export function rollbackVersion(root){
  return locked(root,"versão anterior",()=>{
    const v=pointer(root);
    if(!v.previous)throw Error("Não há versão anterior");
    const m=verifyPackage(versionDir(root,v.previous));
    const backup=existsSync(dataFile(root))?backupUnlocked(root,"antes-de-voltar-versao"):undefined;
    setPointer(root,{active:v.previous,previous:v.active});
    return {id:m.id,backup:backup?.folder};
  });
}
