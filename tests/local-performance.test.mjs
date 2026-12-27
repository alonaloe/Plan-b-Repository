import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createOllamaClient,ollamaChatMetrics,startDesktop} from "../desktop/server.mjs";
const model="chat:local",gguf={format:"gguf"};
const measured={total_duration:3000000000,load_duration:500000000,prompt_eval_count:50,prompt_eval_duration:250000000,eval_count:100,eval_duration:2000000000};
const telemetry={totalMs:3000,loadMs:500,promptTokens:50,promptMs:250,outputTokens:100,generationMs:2000,tokensPerSecond:50};
const answer={done:true,message:{role:"assistant",content:"Resposta fictícia confidencial"},...measured};
test("Métricas Ollama: nanossegundos, tokens/s e dados ausentes ou inválidos sem estimativa inventada",()=>{
 assert.deepEqual(ollamaChatMetrics(measured),telemetry);
 assert.deepEqual(ollamaChatMetrics({}),{totalMs:null,loadMs:null,promptTokens:null,promptMs:null,outputTokens:null,generationMs:null,tokensPerSecond:null});
 const bad=ollamaChatMetrics({total_duration:-1,load_duration:"123",prompt_eval_count:1.5,prompt_eval_duration:Infinity,eval_count:0,eval_duration:0});
 assert.equal(bad.totalMs,null);assert.equal(bad.loadMs,null);assert.equal(bad.promptTokens,null);assert.equal(bad.promptMs,null);assert.equal(bad.outputTokens,0);assert.equal(bad.generationMs,0);assert.equal(bad.tokensPerSecond,null);
});
test("Lista carregada: GET local fixo, filtra remoto, ambíguo e inválido, distingue VRAM zero de desconhecida",async()=>{
 const seen=[];let invalid=false;
 const client=createOllamaClient(async(url,o)=>{seen.push({url,o});return Response.json(invalid?{models:"bad"}:{models:[
  {name:model,size:2147483648,size_vram:1073741824,context_length:4096,details:gguf,digest:"private-digest"},
  {name:"cpu:local",size:100,size_vram:0,details:gguf},
  {name:"unknown:local",size:100,size_vram:200,details:gguf},
  {name:model,size:1,details:gguf},
  {name:"remote:cloud",size:100,details:gguf},
  {name:"remote:local",size:100,details:gguf,remote_host:"external"},
  {name:"ambiguous",size:100},{name:"invalid",size:-1,details:gguf}
 ]});});
 assert.deepEqual(await client.loadedModels(),[
  {name:model,sizeBytes:2147483648,vramBytes:1073741824,contextTokens:4096},
  {name:"cpu:local",sizeBytes:100,vramBytes:0,contextTokens:null},
  {name:"unknown:local",sizeBytes:100,vramBytes:null,contextTokens:null}
 ]);
 assert.equal(seen[0].url,"http://127.0.0.1:11434/api/ps");assert.equal(seen[0].o.method,"GET");assert.equal(seen[0].o.body,undefined);assert.equal(seen[0].o.redirect,"error");
 invalid=true;await assert.rejects(()=>client.loadedModels(),e=>e.status===503);
});
test("Métricas de chat opt-in interno: sem pedido adicional e sem campo em outras consultas",async()=>{
 const seen=[];const client=createOllamaClient(async(url,o)=>{seen.push({url,body:o.body});return Response.json(url.endsWith("/api/tags")?{models:[{name:model,size:100,details:gguf}]}:url.endsWith("/api/show")?{details:gguf,capabilities:["completion"]}:answer);});
 const r=await client.chat({model,prompt:"Teste",collectMetrics:true});assert.deepEqual(r.metrics,telemetry);assert.equal(seen.length,3);assert.equal(JSON.parse(seen[2].body).collectMetrics,undefined);
 const other=await client.chat({model,prompt:"Teste"});assert.equal(other.metrics,undefined);assert.equal(seen.length,6);
});
test("Desktop: desempenho real HTTP/SQLite em memória, máximo 12, leitura não gera texto, reinício limpa",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-perf-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run,psAvailable=true,chats=0,ps=0;
 const client=createOllamaClient(async(url,o)=>{
  assert.ok(url.startsWith("http://127.0.0.1:11434/"));
  if(url.endsWith("/api/ps")){ps++;if(!psAvailable)return Response.json({error:"privado"},{status:500});return Response.json({models:[{name:model,size:1000,size_vram:0,details:gguf}]});}
  if(url.endsWith("/api/tags"))return Response.json({models:[{name:model,size:100,details:gguf}]});
  if(url.endsWith("/api/show"))return Response.json({details:gguf,capabilities:["completion"]});
  assert.ok(url.endsWith("/api/chat"));chats++;return Response.json(answer);
 });
 const open=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:client});
 async function req(path,b,code=200){const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
 const base="/api/nucleo-assistant/";
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");run=await open();
  const status=await req(base+"status");assert.equal(status.latestPerformance,null);assert.equal(ps,0);assert.equal(status.mode,"offline");
  const initial=await req(base+"performance");assert.equal(initial.loaded.state,"available");assert.equal(initial.recent.length,0);assert.equal(chats,0);assert.equal(ps,1);
  await req(base+"performance",{confirmed:true},405);
  for(let i=0;i<14;i++){const r=await req(base+"chat",{prompt:"Pergunta privada "+i});assert.equal(r.performance.model,model);assert.ok(r.performance.elapsedMs>=0);assert.deepEqual(r.performance.metrics,telemetry);}
  const diag=await req(base+"performance");assert.equal(chats,14);assert.equal(diag.recent.length,12);assert.equal(diag.recent[0].metrics.tokensPerSecond,50);
  assert.doesNotMatch(JSON.stringify(diag),/Pergunta privada|Resposta fictícia confidencial/);assert.equal((await req(base+"status")).latestPerformance.model,model);
  psAvailable=false;const unavailable=await req(base+"performance");assert.equal(unavailable.loaded.state,"unavailable");assert.equal(unavailable.recent.length,12);assert.equal(chats,14);
  await run.close();run=null;run=await open();assert.equal((await req(base+"performance")).recent.length,0);assert.equal((await req(base+"status")).latestPerformance,null);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
