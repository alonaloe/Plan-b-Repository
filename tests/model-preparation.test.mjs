import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {createModelPreparationClient,createModelPreparation,STARTER_MODELS} from "../desktop/model-preparation.mjs";
import {startDesktop} from "../desktop/server.mjs";
const name=STARTER_MODELS[0].name;
const entry={name,model:name,size:986000000,details:{format:"gguf"}};
const show={details:{format:"gguf"},capabilities:["completion"]};
const layer="sha256:"+"a".repeat(64);
const rows=[{status:"pulling manifest"},{status:"pulling aaaaaaaa",digest:layer,total:20},{status:"pulling aaaaaaaa",digest:layer,total:20,completed:10},{status:"pulling model",digest:"sha256:model",total:25,completed:25},{status:"verifying sha256 digest"},{status:"success"}];
const json=r=>new Response(JSON.stringify(r));
function clientFixture({before=[],after=[entry],details=show,events=rows}={}){
 let pulled=false;const calls=[];
 const client=createModelPreparationClient({fetchImpl:async(url,options)=>{
  assert.equal(new URL(url).origin,"http://127.0.0.1:11434");assert.equal(options.redirect,"error");
  const path=new URL(url).pathname;calls.push(path);
  if(path==="/api/tags"){assert.equal(options.method,"GET");return json({models:pulled?after:before});}
  if(path==="/api/show"){assert.deepEqual(JSON.parse(options.body),{model:name});return json(details);}
  assert.equal(path,"/api/pull");assert.equal(options.method,"POST");assert.deepEqual(JSON.parse(options.body),{model:name,stream:true,insecure:false});pulled=true;
  const raw=typeof events==="string"?events:events.map(x=>JSON.stringify(x)).join("\n")+"\n",bytes=Buffer.from(raw);
  return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=17)c.enqueue(bytes.subarray(i,i+17));c.close();}}));
 }});
 return {client,calls};
}
test("Alpha 137: aquisição fixa, NDJSON fragmentado, progresso por camada e confirmação pós-download",async()=>{
 const {client,calls}=clientFixture(),progress=[];
 assert.deepEqual(await client.acquire(name,{onProgress:p=>progress.push(p)}),{alreadyInstalled:false});
 assert.deepEqual(calls,["/api/tags","/api/pull","/api/tags","/api/show"]);
 assert.equal(progress[1].completedBytes,null);assert.equal(progress[2].completedBytes,10);assert.equal(progress[3].layer,"model");assert.equal(progress.at(-1).success,true);
});
test("Alpha 137: tag existente não é atualizada; tag remota, formato e capacidade incompatíveis recusados",async()=>{
 const good=clientFixture({before:[entry]});assert.deepEqual(await good.client.acquire(name),{alreadyInstalled:true});assert.deepEqual(good.calls,["/api/tags","/api/show"]);
 for(const before of [[{...entry,remote_model:"remote"}],[{...entry,details:{format:"safetensors"}}],[{...entry,size:0}],[entry,entry]]){
  const f=clientFixture({before});await assert.rejects(f.client.acquire(name),{status:409});assert.deepEqual(f.calls,["/api/tags"]);
 }
 const embedding=clientFixture({before:[entry],details:{...show,capabilities:["embedding"]}});await assert.rejects(embedding.client.acquire(name),{status:409});assert.ok(!embedding.calls.includes("/api/pull"));
 const invalid=clientFixture();for(const model of ["https://evil.test/model","other:latest",name.toUpperCase(),null])await assert.rejects(invalid.client.acquire(model),{status:400});assert.deepEqual(invalid.calls,[]);
});
test("Alpha 137: falhas de protocolo não são consideradas conclusão",async()=>{
 for(const events of [rows.slice(0,-1),[...rows,{status:"success"}],[{status:"pulling x",digest:layer,total:20,completed:21}], [{status:"pulling x",digest:layer,total:-1}],[{status:"failure",error:"private"}],"not-json\n","x".repeat(17000)]){
  const f=clientFixture({events});await assert.rejects(f.client.acquire(name));assert.equal(f.calls.includes("/api/show"),false);
 }
 const missing=clientFixture({after:[]});await assert.rejects(missing.client.acquire(name),{status:503});
 const mismatch=clientFixture({details:{...show,remote_host:"remote"}});await assert.rejects(mismatch.client.acquire(name),{status:409});
});
test("Alpha 137: cancelamento aborta solicitação ao serviço local",async()=>{
 let entered;const started=new Promise(r=>entered=r);
 const client=createModelPreparationClient({fetchImpl:async(url,o)=>{
  if(url.endsWith("/tags"))return json({models:[]});
  entered();return await new Promise((resolve,reject)=>o.signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));
 }});
 const ac=new AbortController(),task=client.acquire(name,{signal:ac.signal});await started;ac.abort();await assert.rejects(task);
});
test("Alpha 137: gerenciador reserva uma tarefa, impede ID antigo e não retoma sozinho",async()=>{
 let release;const client={acquire:async(_,{signal,onProgress})=>{onProgress({phase:"downloading",layer:"fixture",completedBytes:1,totalBytes:2});return new Promise((resolve,reject)=>{release=resolve;signal.addEventListener("abort",()=>reject(Error("cancel")), {once:true});});}};
 let finished=0;const m=createModelPreparation({client,onFinished:()=>finished++});
 const first=m.start(name);assert.throws(()=>m.start(name),{status:409});await delay(0);assert.equal(m.status().job.completedBytes,1);
 assert.throws(()=>m.cancel("stale"),{status:409});m.cancel(first.job.id);await m.close();assert.equal(m.status().job.state,"cancelled");assert.equal(finished,1);
 const second=m.start(name);await delay(0);assert.notEqual(second.job.id,first.job.id);release({alreadyInstalled:true});await delay(0);assert.equal(m.status().job.state,"already-installed");assert.equal(finished,2);
 assert.equal(createModelPreparation({client}).status().job,null);
});
test("Alpha 137: HTTP passivo, consentimento, modo online, exclusão mútua, cancelamento e bloqueio do proprietário",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-model-prep-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run,cookie="",calls=0,pressure=[],release;
 const ollama={models:async()=>[],chatModels:async()=>[]};
 const fixture={acquire:async(_, {signal,onProgress})=>{calls++;onProgress({phase:"downloading",layer:"fixture",completedBytes:10,totalBytes:20});return new Promise((resolve,reject)=>{release=resolve;signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true});});}};
 const opts={distDir,dataDir,port:0,mobilePort:0,ollama,modelPreparationClient:fixture,modelPreparationPressure:()=>pressure};
 const path="/api/ai-setup/model-download",cancel="/api/ai-setup/model-cancel",body={action:"start",confirmed:true,model:name};
 async function req(p,b,code=200,origin=run.url){const r=await fetch(run.url+p,{method:b===undefined?"GET":"POST",headers:{origin,cookie,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r;}
 const status=async()=> (await req(path)).json();
 async function until(fn){for(let i=0;i<100;i++){const s=await status();if(fn(s))return s;await delay(20);}assert.fail("Timeout de preparação");}
 const mode=async m=>req("/api/desktop-mode",{mode:m,confirmed:true});
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");run=await startDesktop(opts);
  assert.equal((await status()).job,null);assert.equal(calls,0);
  await req(path,body,409);await req(path,{...body,confirmed:false},400);await req(path,{...body,model:"https://evil.test"},400);await req(path,body,403,"https://evil.test");
  await mode("online");pressure=["fixture"];await req(path,body,409);pressure=[];
  await req(path,body,202);let s=await until(s=>s.job?.completedBytes===10);assert.equal(calls,1);assert.equal(s.busy,true);
  await req(path,body,409);await req("/api/nucleo-assistant/chat",{prompt:"fixture"},409);await req(cancel,{confirmed:true,id:"stale"},409);await req(cancel,{confirmed:false,id:s.job.id},400);
  await req(cancel,{confirmed:true,id:s.job.id});await until(s=>s.job?.state==="cancelled"&&!s.active);
  await req(path,body,202);await until(s=>s.job?.completedBytes===10);await mode("offline");await until(s=>s.job?.state==="cancelled"&&!s.active);
  await mode("online");await req(path,body,202);await until(s=>s.job?.completedBytes===10);release({alreadyInstalled:false});await until(s=>s.job?.state==="ready"&&!s.active);
  const credentials={username:"fixture",password:"fixture-password-123"};const setup=await req("/api/owner-access/setup",{...credentials,confirmed:true});cookie=setup.headers.get("set-cookie").split(";")[0];
  await mode("online");await req(path,body,202);await until(s=>s.job?.completedBytes===10);
  await req("/api/owner-access/lock",{confirmed:true});await req(path,undefined,401);const unlock=await req("/api/owner-access/unlock",credentials);cookie=unlock.headers.get("set-cookie").split(";")[0];
  await until(s=>s.job?.state==="cancelled"&&!s.active);assert.equal((await status()).mode,"offline");assert.equal(calls,4);
  assert.deepEqual(await (await req("/api/cards")).json(),[]);await mode("online");await req(path,body,202);await until(s=>s.job?.completedBytes===10);
  await run.close();run=null;run=await startDesktop(opts);const reopened=await req("/api/owner-access/unlock",credentials);cookie=reopened.headers.get("set-cookie").split(";")[0];assert.equal((await status()).job,null);assert.equal(calls,5);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
