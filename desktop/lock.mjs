import { mkdirSync, openSync, writeFileSync, closeSync, unlinkSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

// An exclusive local maintenance lock. Never guess that a lock is stale or
// delete someone else's lock automatically; a forced exit requires review.
export function acquireDataLock(dataDir, purpose) {
  mkdirSync(dataDir,{recursive:true});
  const path=join(resolve(dataDir),".planb.lock"), token=randomUUID();
  let fd;
  try { fd=openSync(path,"wx",0o600); }
  catch(e) {
    if(e.code==="EEXIST") throw Error("O banco está em uso ou há um bloqueio deixado por um encerramento forçado. Feche Plan-B/Launcher antes de continuar. Consulte LEIA-ME.");
    throw e;
  }
  try { writeFileSync(fd,JSON.stringify({pid:process.pid,purpose,token,at:new Date().toISOString()})); }
  catch(e){closeSync(fd);unlinkSync(path);throw e;}
  closeSync(fd);
  let released=false;
  return ()=>{
    if(released)return;
    released=true;
    try {if(JSON.parse(readFileSync(path,"utf8")).token===token)unlinkSync(path);}
    catch(e){if(e.code!=="ENOENT")throw e;}
  };
}
