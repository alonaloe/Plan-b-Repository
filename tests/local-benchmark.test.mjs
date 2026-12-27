import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createOllamaClient,scoreLocalBenchmark,startDesktop} from "../desktop/server.mjs";

const correct={caixas:43,pecas:52,codigo:"SOL-48",itens:3,ordem:["B","C","A"]};
const modelA="chat:a",modelB="chat:b",modelC="chat:c",gguf={format:"gguf"};
test("Exercício fixo: cinco verificações exatas, formatos inválidos e nenhuma nota inventada",()=>{
 const a=scoreLocalBenchmark(JSON.stringify(correct));assert.equal(a.score,5);assert.equal(a.total,5);assert.equal(a.formatValid,true);
 const b=scoreLocalBenchmark(JSON.stringify({...correct,caixas:"43",ordem:["A","B","C"],extra:true}));assert.equal(b.score,3);assert.equal(b.formatValid,false);
 for(const bad of ["não é JSON","null","[]","x".repeat(8193)]){const x=scoreLocalBenchmark(bad);assert.equal(x.score,0);assert.equal(x.formatValid,false);}
});
test("Teste Ollama: origem loopback, prompt fixo e parâmetros limitados, sem histórico e sem modelo remoto",async()=>{
 const calls=[];const client=createOllamaClient(async(url,o)=>{
  calls.push({url,opts:o,body:o.body?JSON.parse(o.body):null});
  if(url.endsWith("/api/tags"))return Response.json({models:[{name:modelA,size:1,details:gguf},{name:"remote:local",size:2,details:gguf},{name:"embed:local",size:3,details:gguf}]});
  if(url.endsWith("/api/show"))return Response.json({details:gguf,capabilities:[JSON.parse(o.body).model==="embed:local"?"embedding":"completion"],...(JSON.parse(o.body).model==="remote:local"?{remote_host:"external"}:{})});
  assert.ok(url.endsWith("/api/chat"));return Response.json({done:true,message:{role:"assistant",content:JSON.stringify(correct)},eval_count:10,eval_duration:1000000000});
 });
 const r=await client.benchmark(modelA);assert.equal(r.score,5);assert.equal(r.metrics.tokensPerSecond,10);assert.equal(calls.length,3);
 const {url,opts,body}=calls[2];assert.equal(url,"http://127.0.0.1:11434/api/chat");assert.equal(opts.redirect,"error");assert.equal(body.format,"json");assert.equal(body.stream,false);assert.deepEqual(body.options,{temperature:0,num_predict:192});assert.equal(body.keep_alive,"30s");assert.equal(body.messages.length,2);assert.match(body.messages[1].content,/Exercício fictício/);
 await assert.rejects(()=>client.benchmark("remote:local"));await assert.rejects(()=>client.benchmark("embed:local"));await assert.rejects(()=>client.benchmark("some:cloud"));assert.equal(calls.filter(x=>x.url.endsWith("/api/chat")).length,1);
});
test("Desktop: seleção limitada e confirmada, teste sequencial, pressão suspende e não grava dados",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-bench-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run,pressure=[],calls=[],busy=0;
 const ollama={chatModels:async()=>[modelA,modelB,modelC].map(name=>({name,size:100})),benchmark:async(model)=>{
  assert.equal(busy,0);busy++;calls.push(model);
  await new Promise(r=>setTimeout(r,10));busy--;
  if(model===modelA)pressure=["memory"];
  return {...scoreLocalBenchmark(JSON.stringify(correct)),metrics:{tokensPerSecond:12.5},truncated:false};
 }};
 async function req(path,b,code=200){const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
 const base="/api/nucleo-assistant/";
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama,benchmarkPressure:()=>pressure});
  await req("/api/messages",{items:[{role:"user",content:"Informação pessoal fictícia"}]},201);const before=await req("/api/messages");
  assert.equal((await req("/api/desktop-mode")).mode,"offline");
  await req(base+"benchmark",{confirmed:false,models:[modelA]},400);
  await req(base+"benchmark",{confirmed:true,models:[modelA,modelA]},400);
  await req(base+"benchmark",{confirmed:true,models:[modelA,modelB,modelC,"chat:d"]},400);
  await req(base+"benchmark",{confirmed:true,models:["chat:missing"]},400);
  pressure=["cpu"];await req(base+"benchmark",{confirmed:true,models:[modelA]},409);assert.equal(calls.length,0);
  pressure=[];const a=await req(base+"benchmark",{confirmed:true,models:[modelA,modelB,modelC]});assert.deepEqual(a.rows.map(r=>r.status),["completed","skipped","skipped"]);assert.deepEqual(calls,[modelA]);assert.equal(a.rows[0].score,5);
  pressure=[];const b=await req(base+"benchmark",{confirmed:true,models:[modelB,modelC]});assert.deepEqual(b.rows.map(r=>r.status),["completed","completed"]);assert.deepEqual(calls,[modelA,modelB,modelC]);assert.doesNotMatch(JSON.stringify(b),/Informação pessoal|SOL-48/);
  assert.deepEqual(await req("/api/messages"),before);assert.equal((await req(base+"status")).latestPerformance,null);assert.equal((await req(base+"performance")).recent.length,0);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
test("Desktop: cancelar comparação interrompe sequência e libera operação local",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-bench-cancel-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run,calls=[],entered,aborted=false,hold=true;
 const started=new Promise(r=>{entered=r;});
 const ollama={chatModels:async()=>[modelA,modelB].map(name=>({name,size:10})),benchmark:async(model,signal)=>{
  calls.push(model);if(!hold)return {...scoreLocalBenchmark(JSON.stringify(correct)),metrics:null,truncated:false};
  entered();await new Promise((resolve,reject)=>{signal.addEventListener("abort",()=>{aborted=true;reject(Error("cancel"));},{once:true});});
 }};
 const ctl=new AbortController();
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama,benchmarkPressure:()=>[]});
  const send=(models,signal)=>fetch(run.url+"/api/nucleo-assistant/benchmark",{method:"POST",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify({confirmed:true,models}),signal});
  const pending=send([modelA,modelB],ctl.signal).catch(()=>null);await started;
  const busy=await send([modelB]);assert.equal(busy.status,409);await busy.text();
  ctl.abort();await pending;for(let i=0;i<100&&!aborted;i++)await new Promise(r=>setTimeout(r,10));assert.equal(aborted,true);assert.deepEqual(calls,[modelA]);
  hold=false;let next;for(let i=0;i<50;i++){next=await send([modelB]);if(next.status===200)break;await next.text();await new Promise(r=>setTimeout(r,10));}
  assert.equal(next.status,200);assert.equal((await next.json()).rows[0].score,5);assert.deepEqual(calls,[modelA,modelB]);
 }finally{ctl.abort();await run?.close();await rm(root,{recursive:true,force:true});}
});
