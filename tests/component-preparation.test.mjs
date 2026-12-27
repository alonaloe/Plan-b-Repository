import {test} from "node:test";
import {writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {COMPONENT_DATA,createComponentClient,createComponentPreparation} from "../desktop/component-preparation.mjs";
import {startDesktop} from "../desktop/server.mjs";
const bytes=Buffer.from("fixture data not executable");
const sha256=createHash("sha256").update(bytes).digest("hex");
const assets=COMPONENT_DATA.map(x=>({...x,size:bytes.length,sha256}));
const signal=()=>new AbortController().signal;
const space=async()=>({state:"measured",freeMiB:4096});
async function temp(fn){const root=await mkdtemp(join(tmpdir(),"pb-component-"));try{await fn(root);}finally{await rm(root,{recursive:true,force:true,maxRetries:3});}}
const streamer=b=>new Response(new ReadableStream({start(c){c.enqueue(b.subarray(0,4));c.enqueue(b.subarray(4));c.close();}}));
const client=(root,opts={})=>createComponentClient({dataDir:root,platform:"win32",catalog:assets,storage:space,fetchImpl:async()=>streamer(bytes),...opts});
const file=(root,id)=>{const a=assets.find(x=>x.id===id);return join(root,...a.folder,a.name);};
const wait=async fn=>{for(let i=0;i<150;i++){const v=await fn();if(v)return v;await delay(20);}assert.fail("Timeout");};
test("Alpha 140: catálogo fixo não executável, revisão e tamanhos exatos",()=>{
 assert.deepEqual(COMPONENT_DATA.map(a=>[a.id,a.size]),[["whisper-base",147951465],["ocr-por",1982756],["ocr-eng",4113088]]);
 for(const a of COMPONENT_DATA){assert.match(a.sha256,/^[a-f0-9]{64}$/);assert.ok(a.url.startsWith("https://"));assert.ok(a.name.endsWith(".bin")||a.name.endsWith(".traineddata"));assert.ok(Object.isFrozen(a));}
});
test("Alpha 140: aquisição e verificação offline reais no filesystem, três destinos fixos sem sobrescrita",()=>temp(async root=>{
 const calls=[],progress=[],c=client(root,{fetchImpl:async(u,o)=>{assert.equal(o.redirect,"manual");calls.push(u);return streamer(bytes);}});
 assert.deepEqual(c.status().map(a=>a.state),["missing","missing","missing"]);assert.deepEqual(await readdir(root),[]);
 for(const a of assets){
  assert.equal(await c.acquire(a.id,signal(),n=>progress.push(n)),"installed");assert.deepEqual(await readFile(file(root,a.id)),bytes);assert.equal(await c.verify(a.id,signal()),"verified");
  await assert.rejects(c.acquire(a.id,signal()),{status:409});assert.deepEqual(await readFile(file(root,a.id)),bytes);
 }
 assert.deepEqual(await readdir(join(root,"Voz")),["ggml-base.bin"]);assert.deepEqual((await readdir(join(root,"Documentos","Tesseract","tessdata"))).sort(),["eng.traineddata","por.traineddata"]);assert.equal(calls.length,3);assert.ok(progress.includes(bytes.length));
 await writeFile(file(root,"ocr-por"),Buffer.alloc(bytes.length,42));assert.equal(await c.verify("ocr-por",signal()),"different");assert.deepEqual(await readFile(file(root,"ocr-por")),Buffer.alloc(bytes.length,42));
 await assert.rejects(c.acquire("https://evil.example",signal()),{status:400});
}));
test("Alpha 140: redirecionamento permitido, host/protocolo e identidade de arquivo rejeitados",()=>temp(async root=>{
 const a=assets[0],calls=[];
 let c=client(root,{fetchImpl:async(u)=>{calls.push(u);return u===a.url?new Response(null,{status:302,headers:{location:"https://cas-bridge.xethub.hf.co/fixture"}}):streamer(bytes);}});
 assert.equal(await c.acquire(a.id,signal()),"installed");assert.equal(calls.length,2);await rm(file(root,a.id));
 const responses=[
 ()=>new Response(null,{status:302,headers:{location:"https://evil.example/fixture"}}),
 ()=>new Response(null,{status:302,headers:{location:"http://huggingface.co/fixture"}}),
 ()=>streamer(Buffer.alloc(bytes.length,0)),()=>streamer(bytes.subarray(0,5)),()=>streamer(Buffer.concat([bytes,bytes])),
 ()=>new Response(bytes,{headers:{"content-length":"2"}}),()=>new Response(bytes,{headers:{"content-encoding":"gzip"}}),()=>new Response(bytes,{status:206})
 ];
 for(const response of responses){let n=0;c=client(root,{fetchImpl:async()=>{n++;return response();}});await assert.rejects(c.acquire(a.id,signal()));assert.equal(n,1);assert.deepEqual(await readdir(join(root,"Voz")),[]);}
}));
test("Alpha 140: destino bloqueado, redirecionado e espaço insuficiente nunca baixam",()=>temp(async root=>{
 let calls=0;const fetchImpl=async()=>{calls++;return streamer(bytes);};
 for(const state of [{state:"unknown"},{state:"measured",freeMiB:1}])await assert.rejects(client(root,{storage:async()=>state,fetchImpl}).acquire("whisper-base",signal()),{status:507});
 assert.deepEqual(await readdir(root),[]);await writeFile(join(root,"Voz"),"preserve");
 const c=client(root,{fetchImpl});assert.equal(c.status()[0].state,"blocked");await assert.rejects(c.acquire("whisper-base",signal()),{status:409});assert.equal(await readFile(join(root,"Voz"),"utf8"),"preserve");await rm(join(root,"Voz"));
 const outside=join(root,"other");await mkdir(outside);await symlink(outside,join(root,"Voz"),"junction");assert.equal(c.status()[0].state,"blocked");await assert.rejects(c.acquire("whisper-base",signal()),{status:409});assert.equal(calls,0);assert.deepEqual(await readdir(outside),[]);
}));
test("Alpha 140: concorrência de arquivo preserva original e cancelamento limpa parcial",()=>temp(async root=>{
 const c=client(root,{fetchImpl:async()=>{await writeFile(file(root,"whisper-base"),"owner-file");return streamer(bytes);}});
 await assert.rejects(c.acquire("whisper-base",signal()),{status:409});assert.equal(await readFile(file(root,"whisper-base"),"utf8"),"owner-file");assert.deepEqual(await readdir(join(root,"Voz")),["ggml-base.bin"]);await rm(file(root,"whisper-base"));
 const ac=new AbortController(),cancelled=client(root,{fetchImpl:async()=>streamer(bytes)});
 await assert.rejects(cancelled.acquire("whisper-base",ac.signal,()=>ac.abort()));assert.deepEqual(await readdir(join(root,"Voz")),[]);
}));
test("Alpha 140: dados já publicados não são removidos ao bloquear/fechar; tarefa única",async()=>{
 let complete,phase,entered=false;const c={supported:true,status:()=>COMPONENT_DATA.map(a=>({...a,state:"missing"})),acquire:async(id,s,p,ph)=>{phase=ph;entered=true;return new Promise(resolve=>{complete=resolve;});}};
 const m=createComponentPreparation({client:c}),j=m.start("download","ocr-por").job;assert.throws(()=>m.start("download","ocr-eng"),{status:409});await wait(()=>entered);
 phase("publishing");assert.throws(()=>m.cancel(j.id),{status:409});m.cancelActive();complete("installed");await wait(()=>!m.status().active);assert.equal(m.status().job.state,"installed");await m.close();
});
test("Alpha 140: HTTP SQLite real valida escopo, confirmação, offline, exclusão e cancelamento",()=>temp(async root=>{
 const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await mkdir(dataDir);await writeFile(join(distDir,"index.html"),"<html></html>");let run,release,entered=false;
 const c=client(dataDir,{fetchImpl:async(u,o)=>{entered=true;return new Promise((resolve,reject)=>{release=()=>resolve(streamer(bytes));o.signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true});});}});
 const path="/api/ai-setup/component-data";let cookie="";
 async function req(p,b,code=200,origin=run.url){const r=await fetch(run.url+p,{method:b===undefined?"GET":"POST",headers:{origin,cookie,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r;}
 const status=async()=> (await req(path)).json();
 const state=async expected=>wait(async()=>{const s=await status();return s.components.job?.state===expected&&!s.components.active?s.components.job:false;});
 const mode=m=>req("/api/desktop-mode",{mode:m,confirmed:true});
 const b={action:"download",asset:"ocr-por",confirmed:true};
 try{
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,componentClient:c,ollama:{models:async()=>[],chatModels:async()=>[]},modelPreparationPressure:()=>[]});
  let s=await status();assert.equal(s.components.job,null);assert.equal(entered,false);assert.equal(JSON.stringify(s.components).includes(root),false);
  await req(path,b,409);await req(path,{...b,confirmed:false},400);await req(path,{...b,url:"https://evil.example"},400);await req(path,{...b,asset:"other"},400);await req(path,b,403,"https://evil.example");
  await mode("online");await req(path,b,202);await wait(()=>entered);await req(path,b,409);await req("/api/nucleo-assistant/engine-start",{confirmed:true},409);assert.equal((await status()).busy,true);
  await mode("offline");await state("cancelled");await mode("online");entered=false;await req(path,b,202);await wait(()=>entered);release();await state("installed");await mode("offline");
  await req(path,{action:"verify",asset:"ocr-por",confirmed:true},202);await state("verified");await mode("online");await req(path,b,409);
  const creds={username:"fixture",password:"fixture-password-123"};const setup=await req("/api/owner-access/setup",{...creds,confirmed:true});cookie=setup.headers.get("set-cookie").split(";")[0];
  await mode("online");entered=false;await req(path,{...b,asset:"ocr-eng"},202);await wait(()=>entered);await req("/api/owner-access/lock",{confirmed:true});await req(path,undefined,401);
  const unlock=await req("/api/owner-access/unlock",creds);cookie=unlock.headers.get("set-cookie").split(";")[0];await state("cancelled");assert.deepEqual(await readFile(file(dataDir,"ocr-por")),bytes);
  assert.deepEqual(await (await req("/api/cards")).json(),[]);
 }finally{await run?.close();}
}));

test("Alpha 140: arquivo fechado é relido; link não sobrescreve uma chegada no instante da publicação",()=>temp(async root=>{
 const altered=client(root,{download:async(_a,h)=>{await h.writeFile(Buffer.alloc(bytes.length,1));await h.sync();}});
 await assert.rejects(altered.acquire("whisper-base",signal()),{status:503});assert.deepEqual(await readdir(join(root,"Voz")),[]);
 let stage;const c=client(root);
 await assert.rejects(c.acquire("whisper-base",signal(),()=>{},p=>{stage=p;if(p==="publishing")writeFileSync(file(root,"whisper-base"),"owner-wins",{flag:"wx"});}));
 assert.equal(stage,"publishing");assert.equal(await readFile(file(root,"whisper-base"),"utf8"),"owner-wins");assert.deepEqual(await readdir(join(root,"Voz")),["ggml-base.bin"]);
}));
