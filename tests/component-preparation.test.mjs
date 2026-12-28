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

test("Alpha 142: lote exato em ordem fixa, preflight total, progresso real e verificação offline sem rede",()=>temp(async root=>{
 const calls=[],checks=[],events=[];
 const c=client(root,{storage:async target=>{checks.push(target);events.push("space");return {state:"measured",freeMiB:4096};},fetchImpl:async url=>{calls.push(url);events.push("fetch");return streamer(bytes);}});
 const m=createComponentPreparation({client:c});
 assert.equal(m.status().batch,null);assert.deepEqual(await readdir(root),[]);
 for(const ids of [[],["ocr-por","ocr-por"],["outside"],["ocr-por",{}],"ocr-por"])assert.throws(()=>m.startBatch("download",ids),{status:400});
 assert.throws(()=>m.startBatch("other",["ocr-por"]),{status:400});
 const b=m.startBatch("download",["ocr-eng","whisper-base","ocr-por"]).batch;
 assert.deepEqual(b.items.map(i=>i.asset),["whisper-base","ocr-por","ocr-eng"]);assert.equal(b.total,bytes.length*3);
 assert.throws(()=>m.start("download","ocr-eng"),{status:409});assert.throws(()=>m.startBatch("download",["ocr-eng"]),{status:409});
 await wait(()=>!m.status().active);const done=m.status().batch;
 assert.equal(done.state,"completed");assert.equal(done.received,done.total);assert.deepEqual(done.items.map(i=>i.state),["installed","installed","installed"]);
 assert.deepEqual(calls,assets.map(a=>a.url));assert.deepEqual(events.slice(0,4),["space","space","space","fetch"]);assert.equal(checks.length,5);
 for(const a of assets)assert.deepEqual(await readFile(file(root,a.id)),bytes);
 assert.throws(()=>m.startBatch("download",["ocr-eng"]),{status:409});assert.throws(()=>m.startBatch("download",["ocr-por","ocr-eng"]),{status:409});
 await writeFile(file(root,"ocr-por"),"owner alternative");m.startBatch("verify",["ocr-eng","ocr-por","whisper-base"]);
 await wait(()=>!m.status().active);assert.equal(m.status().batch.state,"completed");assert.deepEqual(m.status().batch.items.map(i=>i.state),["verified","different","verified"]);assert.equal(m.status().batch.received,bytes.length*2);assert.equal(calls.length,3);assert.equal(checks.length,5);assert.equal((await readFile(file(root,"ocr-por"))).toString(),"owner alternative");await m.close();
}));

test("Alpha 142: armazenamento total insuficiente ou desconhecido impede qualquer gravação ou transferência",()=>temp(async root=>{
 const catalog=assets.map(a=>({...a,size:100*1048576}));let calls=0;
 for(const result of [{state:"measured",freeMiB:356},{state:"unknown",freeMiB:null}]){
  const c=client(root,{catalog,storage:async()=>result,fetchImpl:async()=>{calls++;return streamer(bytes);}}),m=createComponentPreparation({client:c});
  m.startBatch("download",catalog.map(a=>a.id));await wait(()=>!m.status().active);
  const b=m.status().batch;assert.equal(b.state,"failed");assert.match(b.error,/Espaço/);assert.equal(b.received,0);assert.ok(b.items.every(i=>i.state==="not-run"));assert.equal(calls,0);assert.deepEqual(await readdir(root),[]);await m.close();
 }
}));

test("Alpha 142: falha de integridade no segundo arquivo mantém primeiro, não inicia terceiro e retoma só ausentes",()=>temp(async root=>{
 const calls=[];let failPor=true;
 const c=client(root,{fetchImpl:async url=>{calls.push(url);return streamer(url===assets[1].url&&failPor?Buffer.alloc(bytes.length,42):bytes);}}),m=createComponentPreparation({client:c});
 m.startBatch("download",assets.map(a=>a.id));await wait(()=>!m.status().active);
 const failed=m.status().batch;assert.equal(failed.state,"failed");assert.deepEqual(failed.items.map(i=>i.state),["installed","failed","not-run"]);assert.deepEqual(calls,[assets[0].url,assets[1].url]);assert.deepEqual(await readFile(file(root,"whisper-base")),bytes);
 assert.deepEqual(await readdir(join(root,"Documentos","Tesseract","tessdata")),[]);assert.throws(()=>m.startBatch("download",assets.map(a=>a.id)),{status:409});
 failPor=false;const remaining=c.status().filter(a=>a.state==="missing").map(a=>a.id);assert.deepEqual(remaining,["ocr-por","ocr-eng"]);m.startBatch("download",remaining);await wait(()=>!m.status().active);
 assert.equal(m.status().batch.state,"completed");assert.deepEqual(calls,[assets[0].url,assets[1].url,assets[1].url,assets[2].url]);assert.deepEqual(await readFile(file(root,"whisper-base")),bytes);await m.close();
}));

test("Alpha 142: revalida todos os destinos e pressão de recursos entre itens, sem sobrescrever",()=>temp(async root=>{
 let calls=0,steps=0;const c=client(root,{fetchImpl:async()=>{calls++;return streamer(bytes);}});
 const m=createComponentPreparation({client:c,beforeBatchItem:()=>{steps++;if(steps===2)throw Object.assign(Error("pressure"),{status:429});}});
 m.startBatch("download",assets.map(a=>a.id));await wait(()=>!m.status().active);
 assert.deepEqual(m.status().batch.items.map(i=>i.state),["installed","not-run","not-run"]);assert.match(m.status().batch.error,/pressão/);assert.equal(calls,1);await m.close();
 // Target becomes occupied during the preceding download; no later transfer starts.
 const c2=client(root,{fetchImpl:async()=>{calls++;return streamer(bytes);}});
 const m2=createComponentPreparation({client:c2,beforeBatchItem:()=>{writeFileSync(file(root,"ocr-por"),"owner",{flag:"wx"});}});
 await mkdir(join(root,"Documentos","Tesseract","tessdata"),{recursive:true});
 m2.startBatch("download",["ocr-por","ocr-eng"]);await wait(()=>!m2.status().active);
 assert.equal(m2.status().batch.state,"failed");assert.deepEqual(m2.status().batch.items.map(i=>i.state),["failed","not-run"]);assert.equal(calls,1);assert.equal((await readFile(file(root,"ocr-por"))).toString(),"owner");await m2.close();
}));

test("Alpha 142: cancelamento de transferência limpa parcial e preserva os arquivos anteriores",()=>temp(async root=>{
 const calls=[];let entered=false;
 const c=client(root,{fetchImpl:async(url,o)=>{calls.push(url);if(url!==assets[1].url)return streamer(bytes);entered=true;return new Response(new ReadableStream({start(ctrl){o.signal.addEventListener("abort",()=>ctrl.error(Error("cancelled")),{once:true});ctrl.enqueue(bytes.subarray(0,4));}}));}}),m=createComponentPreparation({client:c});
 const b=m.startBatch("download",assets.map(a=>a.id)).batch;await wait(()=>entered&&m.status().batch.items[1].received===4);
 assert.equal(m.status().batch.received,bytes.length+4);m.cancel(b.id);await wait(()=>!m.status().active);
 assert.equal(m.status().batch.state,"cancelled");assert.deepEqual(m.status().batch.items.map(i=>i.state),["installed","cancelled","not-run"]);assert.deepEqual(calls,[assets[0].url,assets[1].url]);assert.deepEqual(await readFile(file(root,"whisper-base")),bytes);assert.deepEqual(await readdir(join(root,"Documentos","Tesseract","tessdata")),[]);await m.close();
}));

test("Alpha 142: bloquear ou fechar durante publicação permite somente o link iniciado, não o item seguinte",async()=>{
 for(const stop of ["manual","lock","close"]){
  let release,entered=false,calls=0,finish=0,observed;
  const c={supported:true,status:()=>assets.map(a=>({...a,state:"missing"})),preflightBatch:async()=>{},acquire:async(id,s,p,phase)=>{calls++;observed=s;phase("publishing");entered=true;return new Promise(resolve=>{release=()=>resolve("installed");});}};
  const m=createComponentPreparation({client:c,onFinished:()=>finish++});const b=m.startBatch("download",["ocr-por","ocr-eng"]).batch;await wait(()=>entered);
  let closing;
  if(stop==="manual")m.cancel(b.id);else if(stop==="lock")m.cancelActive();else closing=m.close();
  assert.equal(m.status().active,true);assert.equal(m.status().batch.state,"cancelling");assert.equal(observed.aborted,true);assert.equal(finish,0);
  release();await wait(()=>!m.status().active);await closing;assert.equal(calls,1);assert.equal(finish,1);assert.equal(m.status().batch.state,"cancelled");assert.deepEqual(m.status().batch.items.map(i=>i.state),["installed","not-run"]);await m.close();
 }
});

test("Alpha 142: cancelamento durante preflight impede gravação e nenhuma chamada é iniciada após mudança de destino",()=>temp(async root=>{
 let release,entered=false,calls=0;const c=client(root,{storage:async()=>{entered=true;return new Promise(r=>{release=()=>r({state:"measured",freeMiB:4096});});},fetchImpl:async()=>{calls++;return streamer(bytes);}});
 const m=createComponentPreparation({client:c});const b=m.startBatch("download",["ocr-por","ocr-eng"]).batch;await wait(()=>entered);
 m.cancel(b.id);assert.equal(m.status().active,true);release();await wait(()=>!m.status().active);assert.equal(m.status().batch.state,"cancelled");assert.equal(calls,0);assert.deepEqual(await readdir(root),[]);await m.close();
 const other=client(root,{storage:async()=>{await mkdir(join(root,"Voz"),{recursive:true});await writeFile(file(root,"whisper-base"),"owner");return {state:"measured",freeMiB:4096};},fetchImpl:async()=>{calls++;return streamer(bytes);}}),m2=createComponentPreparation({client:other});m2.startBatch("download",["whisper-base","ocr-por"]);await wait(()=>!m2.status().active);
 assert.equal(m2.status().batch.state,"failed");assert.equal(calls,0);assert.equal((await readFile(file(root,"whisper-base"))).toString(),"owner");await m2.close();
}));

test("Alpha 142: HTTP SQLite real, autorização exata, modo offline, exclusão, recuperação e verificação",()=>temp(async root=>{
 const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await mkdir(dataDir);await writeFile(join(distDir,"index.html"),"<html></html>");let run,cookie="",entered=0,hold=true;const calls=[];
 const c=client(dataDir,{fetchImpl:async(url,o)=>{calls.push(url);if(hold&&url===assets[1].url){entered++;return new Response(new ReadableStream({start(ctrl){o.signal.addEventListener("abort",()=>ctrl.error(Error("cancelled")),{once:true});ctrl.enqueue(bytes.subarray(0,4));}}));}return streamer(bytes);}});
 const path="/api/ai-setup/component-data",b={action:"download-batch",assets:assets.map(a=>a.id),confirmed:true};
 async function req(p,body,code=200,origin=run.url){const r=await fetch(run.url+p,{method:body===undefined?"GET":"POST",headers:{origin,cookie,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,code,await r.clone().text());return r;}
 const status=async()=> (await req(path)).json();const done=async expected=>wait(async()=>{const a=await status();return !a.components.active&&a.components.batch?.state===expected?a.components.batch:false;});
 const mode=m=>req("/api/desktop-mode",{mode:m,confirmed:true});
 try{
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,componentClient:c,ollama:{models:async()=>[],chatModels:async()=>[]},modelPreparationPressure:()=>[]});
  let s=await status();assert.equal(s.components.batch,null);assert.equal(calls.length,0);
  await req(path,b,409);for(const invalid of [{...b,confirmed:false},{...b,assets:["ocr-por","ocr-por"]},{...b,assets:[]},{...b,assets:["https://evil.example"]},{...b,url:"https://evil.example"}, {...b,asset:"ocr-por"},{...b,assets:"ocr-por"}])await req(path,invalid,400);await req(path,b,403,"https://evil.example");
  await mode("online");await req(path,b,202);await wait(()=>entered===1);s=await status();assert.equal(s.busy,true);assert.equal(JSON.stringify(s.components).includes(root),false);
  await req(path,b,409);await req(path,{action:"download",asset:"ocr-eng",confirmed:true},409);await req("/api/nucleo-assistant/engine-start",{confirmed:true},409);
  await mode("offline");const stopped=await done("cancelled");assert.deepEqual(stopped.items.map(i=>i.state),["installed","cancelled","not-run"]);
  await mode("online");await req(path,b,409);const pending={...b,assets:["ocr-por","ocr-eng"]};
  const creds={username:"fixture",password:"fixture-password-123"};const setup=await req("/api/owner-access/setup",{...creds,confirmed:true});cookie=setup.headers.get("set-cookie").split(";")[0];
  await req(path,pending,202);await wait(()=>entered===2);await req("/api/owner-access/lock",{confirmed:true});await req(path,undefined,401);const unlock=await req("/api/owner-access/unlock",creds);cookie=unlock.headers.get("set-cookie").split(";")[0];await done("cancelled");
  hold=false;await mode("online");await req(path,pending,202);await done("completed");await mode("offline");
  await req(path,{action:"verify-batch",assets:b.assets,confirmed:true},202);const verified=await done("completed");assert.deepEqual(verified.items.map(i=>i.state),["verified","verified","verified"]);assert.equal(calls.length,5);assert.deepEqual(await (await req("/api/cards")).json(),[]);
 }finally{await run?.close();}
}));
