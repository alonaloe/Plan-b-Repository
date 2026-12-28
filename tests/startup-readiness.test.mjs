import {test} from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {mkdtemp,mkdir,writeFile,truncate,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
import {createComponentClient,COMPONENT_DATA} from "../desktop/component-preparation.mjs";

const state=(steps,id)=>steps.find(s=>s.id===id)?.state;
async function fixture(){
 const root=await mkdtemp(join(tmpdir(),"pb-startup-readiness-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
 let active=false,launches=0,probes=0,transfers=0;
 const ollama={models:async signal=>{probes++;signal?.throwIfAborted();if(!active)throw Error("indisponível");return [{name:"fixture:local",size:123}];},chat:async()=>assert.fail("inference not authorized")};
 const opts={distDir,dataDir,port:0,mobilePort:0,prepareFoldersOnStartup:true,autoStartDefault:true,ollama,
  localEngineOptions:{findExecutable:()=>join(root,"fake","ollama.exe"),portBusy:async()=>false,wait:async()=>{},spawnProcess:()=>{
   launches++;active=true;const child=new EventEmitter();child.kill=()=>{active=false;child.emit("exit",0);return true;};return child;
  }},
  componentClient:createComponentClient({dataDir,platform:"win32",fetchImpl:async()=>{transfers++;assert.fail("download not authorized");}})};
 return {root,dataDir,opts,count:()=>({launches,probes,transfers}),active:v=>{active=v;}};
}
const get=async(run,headers={})=>{const r=await fetch(run.url+"/api/ai-setup",{headers});assert.equal(r.status,200);return r.json();};
const post=(run,path,body,headers={})=>fetch(run.url+path,{method:"POST",headers:{origin:run.url,"content-type":"application/json",...headers},body:JSON.stringify(body)});

test("Alpha 143: initial local readiness after existing automatic start, live changes vs historical snapshot, no download and no inference",async()=>{
 const f=await fixture();let run;
 try{
  run=await startDesktop(f.opts);assert.equal(f.count().launches,1);assert.equal(f.count().probes,3);
  const before=(await get(run)).readiness;
  assert.equal(before.startup.state,"completed");assert.equal(before.startup.autoStart,true);assert.equal(before.startup.engineResult,"running");
  assert.equal(state(before.startup.steps,"folders"),"detected");
  assert.equal(state(before.startup.steps,"ollama"),"detected");assert.equal(state(before.startup.steps,"models"),"detected");
  assert.equal(state(before.startup.steps,"voice-data"),"missing");assert.equal(state(before.startup.steps,"ocr-data"),"missing");
  const voiceFile=join(f.dataDir,"Voz","ggml-base.bin");await writeFile(voiceFile,"owner data");
  const wrong=(await get(run)).readiness;assert.equal(state(wrong.steps,"voice-data"),"different");assert.deepEqual(wrong.startup,before.startup);assert.equal(await readFile(voiceFile,"utf8"),"owner data");
  // Sparse fixture has catalog size but not catalog contents. Detection must not
  // assert integrity and the diagnostic must not mutate it.
  await truncate(voiceFile,COMPONENT_DATA[0].size);
  const exact=(await get(run)).readiness;assert.equal(state(exact.steps,"voice-data"),"detected");assert.equal(state(exact.startup.steps,"voice-data"),"missing");
  f.active(false);assert.equal(state((await get(run)).readiness.steps,"ollama"),"unavailable");
  assert.equal(f.count().transfers,0);assert.equal(f.count().launches,1);
  assert.deepEqual(await (await fetch(run.url+"/api/cards")).json(),[]);
  assert.equal((await post(run,"/api/nucleo-assistant/engine-auto",{confirmed:true,enabled:false})).status,200);
  await run.close();run=await startDesktop(f.opts);
  const again=(await get(run)).readiness;assert.equal(again.startup.autoStart,false);assert.equal(again.startup.engineResult,"idle");assert.equal(state(again.startup.steps,"voice-data"),"detected");assert.equal(f.count().launches,1);
 }finally{await run?.close();await rm(f.root,{recursive:true,force:true});}
});
test("Alpha 143: blocked folders, unavailable local catalog, owner lock and origin checks",async()=>{
 const f=await fixture();let run;
 try{
  await mkdir(f.dataDir);await writeFile(join(f.dataDir,"Voz"),"not a directory");
  run=await startDesktop({...f.opts,autoStartDefault:false});
  const r=await get(run);assert.equal(r.readiness.startup.state,"completed");assert.equal(state(r.readiness.steps,"folders"),"blocked");assert.equal(state(r.readiness.steps,"voice-data"),"blocked");assert.equal(state(r.readiness.steps,"models"),"unknown");assert.equal(await readFile(join(f.dataDir,"Voz"),"utf8"),"not a directory");
  assert.equal(f.count().launches,0);
  assert.equal((await fetch(run.url+"/api/ai-setup",{headers:{origin:"https://foreign.invalid"}})).status,403);
  const creds={username:"fixture",password:"fixture-password-143"};
  const setup=await post(run,"/api/owner-access/setup",{...creds,confirmed:true});assert.equal(setup.status,200);
  const cookie=setup.headers.get("set-cookie").split(";")[0];
  assert.equal((await fetch(run.url+"/api/ai-setup")).status,401);
  assert.equal((await get(run,{cookie})).readiness.startup.state,"completed");
  assert.equal((await post(run,"/api/owner-access/lock",{confirmed:true},{cookie})).status,200);
  assert.equal((await fetch(run.url+"/api/ai-setup",{headers:{cookie}})).status,401);
 }finally{await run?.close();await rm(f.root,{recursive:true,force:true});}
});
test("Alpha 143: optional startup check skipped or aborted, no additional probe or engine launch",async()=>{
 const f=await fixture();let run;
 try{
  run=await startDesktop({...f.opts,prepareFoldersOnStartup:false,autoStartDefault:false});assert.equal(f.count().probes,0);
  assert.equal((await get(run)).readiness.startup.state,"skipped");await run.close();
  const signal=AbortSignal.abort();
  run=await startDesktop({...f.opts,startupSignal:signal});assert.equal(f.count().probes,1);
  assert.equal((await get(run)).readiness.startup.state,"cancelled");assert.equal(f.count().launches,0);
 }finally{await run?.close();await rm(f.root,{recursive:true,force:true});}
});
