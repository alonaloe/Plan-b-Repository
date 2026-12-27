// Local sidecar: not part of the main SQLite export/snapshot. Never stores bearer tokens.
// The owner must treat a full Dados folder copy as private; copying this sidecar may copy grants.
import {lstatSync,readFileSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync,rmSync} from "node:fs";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
export const LINK_LIFETIME_MS=7*24*60*60*1000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const digest=/^[0-9a-f]{64}$/;
const fields="createdAt,expiresAt,hash,id,name,origin,port";
function validOrigin(raw){
 try{const u=new URL(raw);return typeof raw==="string"&&raw===u.origin&&u.protocol==="https:"&&u.hostname.endsWith(".ts.net")&&!u.port&&!u.username&&!u.password;}
 catch{return false;}
}
export function validateSavedLinks(value,instance){
 if(!value||Object.keys(value).sort().join(",")!=="format,instance,rows"||value.format!==1||value.instance!==instance||!uuid.test(instance)||!Array.isArray(value.rows)||value.rows.length>8)throw Error("Registro de vínculos inválido");
 const ids=new Set(),hashes=new Set();
 for(const r of value.rows){
  if(!r||Object.keys(r).sort().join(",")!==fields||!uuid.test(r.id)||!digest.test(r.hash)||ids.has(r.id)||hashes.has(r.hash)||typeof r.name!=="string"||!r.name.trim()||r.name.length>60||!validOrigin(r.origin)||!Number.isSafeInteger(r.port)||r.port<1024||r.port>65535||r.port===4187||!Number.isSafeInteger(r.createdAt)||r.createdAt<0||r.createdAt>8640000000000000-LINK_LIFETIME_MS||r.expiresAt!==r.createdAt+LINK_LIFETIME_MS)throw Error("Registro de vínculos inválido");
  ids.add(r.id);hashes.add(r.hash);
 }
 return value.rows.map(r=>({...r}));
}
export function createMobileLinkRegistry({dataDir,instance}){
 const dir=resolve(dataDir),file=join(dir,"mobile-links-v1.json");
 const checkDir=()=>{const st=lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink())throw Error("Pasta de vínculos inválida");};
 function existing(){
  try{const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>32768)throw Error("Arquivo de vínculos inválido");return true;}
  catch(e){if(e.code==="ENOENT")return false;throw e;}
 }
 function read(){checkDir();return existing()?validateSavedLinks(JSON.parse(readFileSync(file,"utf8")),instance):[];}
 function write(rows){
  // Validate before writing and never overwrite a known redirected/foreign/corrupt registry.
  const value={format:1,instance,rows};validateSavedLinks(value,instance);checkDir();if(existing())read();
  if(!rows.length&&!existing())return;
  const tmp=file+"."+randomUUID()+".tmp";let fd=null,created=false;
  try{
   fd=openSync(tmp,"wx",0o600);created=true;writeFileSync(fd,JSON.stringify(value),"utf8");fsyncSync(fd);closeSync(fd);fd=null;
   renameSync(tmp,file);created=false;
  }finally{if(fd!==null)closeSync(fd);if(created)rmSync(tmp,{force:true});}
 }
 return {read,write};
}
