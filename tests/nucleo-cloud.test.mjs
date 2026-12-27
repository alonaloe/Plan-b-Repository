import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop,createClaudeClient} from "../desktop/server.mjs";

const key="sk-ant-fictitious-test-credential-only";
const model="claude-haiku-5-5";
const valid=(extra={})=>({model,prompt:"Explique a ideia",includeRecent:false,confirmed:true,...extra});
const modelResult={data:[{type:"model",id:"claude-opus-5-5"},{type:"model",id:model},{type:"model",id:"claude-sonnet-5-5"},{type:"model",id:"unapproved-remote"}]};
const answer=(m=model)=>({type:"message",role:"assistant",model:m,content:[{type:"thinking",thinking:"private"},{type:"text",text:"Resposta simulada Claude"}],stop_reason:"end_turn",usage:{input_tokens:23,output_tokens:14}});

test("Claude: destino e escopo fixos, resposta textual, erros sanitizados e sem retries",async()=>{
 const calls=[];let response=Response.json(modelResult);
 const c=createClaudeClient(async(url,opts)=>{calls.push({url,opts});return response;});
 assert.deepEqual(await c.models(key),[model,"claude-sonnet-5-5","claude-opus-5-5"]);
 assert.equal(calls[0].url,"https://api.anthropic.com/v1/models?limit=100");assert.equal(calls[0].opts.redirect,"error");assert.equal(calls[0].opts.headers["x-api-key"],key);
 response=Response.json(answer());const result=await c.chat(key,{model,prompt:"Pergunta"});
 assert.equal(calls[1].url,"https://api.anthropic.com/v1/messages");
 const body=JSON.parse(calls[1].opts.body);assert.equal(body.max_tokens,2048);assert.deepEqual(body.messages,[{role:"user",content:"Pergunta"}]);assert.equal(body.tools,undefined);assert.doesNotMatch(JSON.stringify(body),new RegExp(key));
 assert.equal(result.text,"Resposta simulada Claude");assert.deepEqual(result.usage,{inputTokens:23,outputTokens:14});assert.doesNotMatch(JSON.stringify(result),/private|fictitious/);
 response=Response.json({error:{message:key}},{status:401});await assert.rejects(()=>c.chat(key,{model,prompt:"Pergunta"}),e=>e.status===401&&!e.message.includes(key));
 assert.equal(calls.length,3);
 response=Response.json({...answer(),content:[{type:"tool_use",name:"shell"}]});
 await assert.rejects(()=>c.chat(key,{model,prompt:"Pergunta"}),e=>e.status===503);
 await assert.rejects(()=>c.chat(key,{model:"https://example.com",prompt:"Pergunta"}),e=>e.status===400);
 assert.equal(calls.length,4);
 const errorClient=createClaudeClient(async()=>{throw Object.assign(Error(key),{status:500});});
 await assert.rejects(()=>errorClient.models(key),e=>e.status===503&&!e.message.includes(key));
});

test("Desktop Claude: consentimento, offline bloqueia e cancela; memória restrita, chave efêmera e bloqueio local",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-cloud-")),distDir=join(root,"dist"),dataDir=join(root,"data");let run,cookie="",pending=false,entered,unblock;
 const calls=[];
 const client=createClaudeClient(async(url,opts)=>{
  const body=opts.body?JSON.parse(opts.body):null;calls.push({url,body});
  if(url.endsWith("/v1/models?limit=100"))return Response.json(modelResult);
  if(pending){
   entered?.();
   await new Promise((resolve,reject)=>{const abort=()=>reject(Error("aborted"));opts.signal.addEventListener("abort",abort,{once:true});unblock=()=>{opts.signal.removeEventListener("abort",abort);resolve();};});
  }
  return Response.json(answer(body.model));
 });
 const ollama={chatModels:async()=>[{name:"local:chat",size:100}],chat:async()=>({model:"local:chat",text:"local de teste",truncated:false})};
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,claude:client,ollama});
  const endpoint="/api/nucleo-assistant/";
  async function req(path,b,status=200){const res=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json",...(cookie?{cookie}:{})},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(res.status,status,await res.clone().text());if(res.headers.has("set-cookie"))cookie=res.headers.get("set-cookie").split(";")[0];const data=await res.json();assert.doesNotMatch(JSON.stringify(data),new RegExp(key));return data;}
  assert.equal((await req(endpoint+"cloud-status")).configured,false);
  await req(endpoint+"cloud-connect",{key,confirmed:true},409);await req(endpoint+"cloud-chat",valid(),409);assert.equal(calls.length,0);
  await req("/api/desktop-mode",{mode:"online",confirmed:true});
  await req(endpoint+"cloud-connect",{key,confirmed:false},400);
  await req(endpoint+"cloud-chat",valid(),409);
  assert.equal(calls.length,0);
  const connected=await req(endpoint+"cloud-connect",{key,confirmed:true});assert.equal(connected.configured,true);assert.deepEqual(connected.models,[model,"claude-sonnet-5-5","claude-opus-5-5"]);
  await req(endpoint+"cloud-chat",valid({confirmed:false}),400);await req(endpoint+"cloud-chat",valid({prompt:key}),400);assert.equal(calls.length,1);
  await req("/api/messages",{items:[{role:"user",content:"Informação local privada"},{role:"assistant",content:"Resposta local"},{role:"user",content:"Online anterior",meta:{cloud:true}},{role:"assistant",content:"Resposta online anterior",meta:{cloud:true}}]},201);
  const before=await req("/api/cards");
  const r=await req(endpoint+"cloud-chat",valid());assert.equal(r.text,"Resposta simulada Claude");assert.equal(r.historyMessages,0);assert.deepEqual(calls.at(-1).body.messages,[{role:"user",content:"Explique a ideia"}]);
  const withHistory=await req(endpoint+"cloud-chat",valid({includeRecent:true}));assert.equal(withHistory.historyMessages,2);assert.equal(calls.at(-1).body.messages.length,3);assert.doesNotMatch(JSON.stringify(calls.at(-1).body),/Informação local privada|Resposta local/);
  assert.deepEqual(await req("/api/cards"),before);
  const count=calls.length;await req(endpoint+"chat",{prompt:"Ainda local?"});assert.equal(calls.length,count);
  pending=true;
  const start=new Promise(resolve=>entered=resolve);
  const active=req(endpoint+"cloud-chat",valid(),409);await start;
  await req("/api/desktop-mode",{mode:"offline",confirmed:true});
  await active;pending=false;
  assert.equal((await req(endpoint+"cloud-status")).configured,true);
  await req(endpoint+"cloud-chat",valid(),409);assert.equal(calls.length,count+1);
  await req("/api/desktop-mode",{mode:"online",confirmed:true});
  assert.equal((await req(endpoint+"cloud-chat",valid())).text,"Resposta simulada Claude");
  await req(endpoint+"cloud-disconnect",{confirmed:true});
  await req(endpoint+"cloud-chat",valid(),409);
  await req(endpoint+"cloud-connect",{key,confirmed:true});
  const saved=await req("/api/export");assert.doesNotMatch(JSON.stringify(saved),new RegExp(key));
  await req("/api/owner-access/setup",{username:"tester",password:"fictitious-pass-1234",confirmed:true});
  assert.equal((await req(endpoint+"cloud-status")).configured,false);
  await req(endpoint+"cloud-connect",{key,confirmed:true});
  await req("/api/owner-access/lock",{confirmed:true});
  await req(endpoint+"cloud-status",undefined,401);
  await req("/api/owner-access/unlock",{username:"tester",password:"fictitious-pass-1234"});
  const status=await req(endpoint+"cloud-status");assert.equal(status.configured,false);assert.equal(status.mode,"offline");
  await run.close();run=null;
  const db=await readFile(join(dataDir,"plan-b.sqlite"));assert.equal(db.includes(Buffer.from(key)),false);
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,claude:client,ollama});cookie="";
  await req("/api/owner-access/unlock",{username:"tester",password:"fictitious-pass-1234"});assert.equal((await req(endpoint+"cloud-status")).configured,false);
 }finally{unblock?.();await run?.close();await rm(root,{recursive:true,force:true});}
});
