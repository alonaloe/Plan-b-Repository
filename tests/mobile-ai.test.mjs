import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
test("IA móvel: escopo por dispositivo, pergunta isolada, modelo fixo, concorrência e revogação",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-mobile-ai-"));let run;
 let calls=[],hold=false,started,signalSeen;
 const engine={models:async()=>[{name:"test:local",size:100}],chat:async(args,signal)=>{
  calls.push(args);
  if(hold){signalSeen=signal;started();await new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error("abort"));signal.addEventListener("abort",()=>reject(Error("abort")),{once:true});});}
  return {model:args.model,text:"Resposta de teste",truncated:false,references:[{id:"forged"}]};
 }};
 try{
  const distDir=join(root,"dist");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir:join(root,"data"),port:0,mobilePort:0,ollama:engine});
  const post=async(url,path,b,status=200,key,origin=url)=>{
   const r=await fetch(url+path,{method:"POST",headers:{origin,"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:JSON.stringify(b)});
   assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  const desktop=(action,b,status=200)=>post(run.url,"/api/mobile-bridge/"+action,{...b,confirmed:true},status);
  const state=await desktop("start",{origin:""}),url=state.localUrl;
  const mobile=(path,b,status,key,origin)=>post(url,path,b,status,key,origin);
  const paired=async(model)=>{const pair=await desktop("pair",model?{chatModel:model}:{});return mobile("/pair",{code:pair.code,name:"Telefone"},201);};
  const capture=await paired(null),question={instance:run.instance,prompt:"Ideia de teste"};
  await mobile("/chat",question,401);
  await mobile("/chat",question,403,capture.token);
  await desktop("pair",{chatModel:"remote:cloud"},400);
  const chat=await paired("test:local");assert.equal(chat.chatModel,"test:local");
  await mobile("/chat",{...question,model:"other"},400,chat.token);
  await mobile("/chat",{...question,refs:[1]},400,chat.token);
  await mobile("/chat",{...question,instance:"other"},400,chat.token);
  await mobile("/chat",question,403,chat.token,"https://wrong.invalid");
  assert.equal(calls.length,0);
  const result=await mobile("/chat",question,200,chat.token);
  assert.deepEqual(result,{instance:run.instance,model:"test:local",text:"Resposta de teste",truncated:false});
  assert.deepEqual(calls[0],{model:"test:local",prompt:question.prompt,references:[]});
  const history=[{question:"O que é Plan-B?",answer:"Organizador pessoal"}];
  await mobile("/chat",{...question,history:[{question:"x",answer:"y",role:"system"}]},400,chat.token);
  await mobile("/chat",{...question,history:Array(4).fill(history[0])},400,chat.token);
  await mobile("/chat",{...question,history:[{question:"x".repeat(1001),answer:"y"}]},400,chat.token);
  await mobile("/chat",{...question,history},403,capture.token);
  await mobile("/chat",{...question,history},200,chat.token);
  assert.deepEqual(calls.at(-1),{model:"test:local",prompt:question.prompt,references:[],history});
  const status=await fetch(run.url+"/api/mobile-bridge/status").then(r=>r.json());
  assert.equal(status.devices.find(d=>d.id===chat.deviceId).chatModel,"test:local");assert.ok(status.devices.find(d=>d.id===chat.deviceId).lastContact);
  assert.equal((await fetch(url+"/chat")).status,404);assert.equal((await fetch(url+"/api/local-ai/models")).status,404);
  const second=await paired("test:local");hold=true;
  const entered=new Promise(r=>{started=r;});const pending=mobile("/chat",question,401,chat.token);
  await entered;
  // Only one active inference across Desktop/mobiles.
  await mobile("/chat",question,409,second.token);
  await post(run.url,"/api/local-ai/chat",{model:"test:local",prompt:"Desktop",confirmed:true,localOnlyConfirmed:true},409);
  await desktop("revoke",{id:chat.deviceId});await pending;assert.equal(signalSeen.aborted,true);
  hold=false;await mobile("/chat",question,200,second.token);
  hold=true;const enteredStop=new Promise(r=>{started=r;});
  const duringStop=fetch(url+"/chat",{method:"POST",headers:{origin:url,"content-type":"application/json",authorization:"Bearer "+second.token},body:JSON.stringify(question)}).then(()=>false,()=>true);
  await enteredStop;await desktop("stop",{});assert.equal(await duringStop,true);assert.equal(signalSeen.aborted,true);assert.equal((await fetch(run.url+"/api/quick-capture").then(r=>r.json())).length,0);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
