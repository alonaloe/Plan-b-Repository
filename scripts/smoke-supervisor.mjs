// CI only: temporary database, real portable runtime and compiled package.
import {mkdtemp,rm,access,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
const root=resolve("desktop-release/Plan-B"),dataDir=await mkdtemp(join(tmpdir(),"pb-supervised-ci-"));
const manifest=JSON.parse(await readFile(join(root,"package-manifest.json"),"utf8"));
assert.match(manifest.version,/^2\.1-desktop-alpha\.\d+$/);
const {supervise}=await import(pathToFileURL(join(root,"desktop","supervisor.mjs")).href);
const controller=new AbortController();
let probe=null;
const timeout=setTimeout(()=>{console.error("Tempo de teste do supervisor excedido");controller.abort();},20000);
try{
 const result=await supervise({getVersion:()=>({dir:root}),dataDir,signal:controller.signal,maxRestarts:0,log:(message,url)=>{
  if(message==="Servidor local em execução:"&&!probe){
   probe=(async()=>{const r=await fetch(url+"/api/ping");assert.equal(r.status,200);assert.equal((await r.json()).version,manifest.version);})().finally(()=>controller.abort());
  }
 }});
 assert.ok(probe,"Servidor não notificou prontidão");await probe;assert.equal(result.reason,"stopped");
 await assert.rejects(access(join(dataDir,".planb.lock")));
 console.log("Supervisor real: servidor respondeu HTTP e encerrou por IPC, liberando lock.");
}finally{clearTimeout(timeout);await rm(dataDir,{recursive:true,force:true});}
