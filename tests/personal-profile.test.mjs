import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop,createOllamaClient} from "../desktop/server.mjs";
const profile={format:"plan-b-profile-v1",language:"en-US",style:"concise",preferences:["Prioritize offline processing","Show sources"]};
test("Perfil pessoal: confirmação, concorrência, persistência, exclusão, seleção por consulta e ausência no gateway móvel",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-profile-")),distDir=join(root,"dist"),dataDir=join(root,"data");let run;
 const calls=[],ollama={models:async()=>[{name:"test:local",size:100}],chat:async args=>{calls.push(args);return {model:args.model,text:"ok",truncated:false,references:[]};}};
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama});run=await start();
  const req=async(path,b,status=200,method=b===undefined?"GET":"POST",url=run.url,token)=>{
   const r=await fetch(url+path,{method,headers:{origin:url,"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},body:b===undefined?undefined:JSON.stringify(b)});
   assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  assert.equal((await req("/api/personal-profile")).profile,null);
  await req("/api/personal-profile",{profile,expectedDigest:null},400);
  await req("/api/personal-profile",{profile:{...profile,token:"secret"},expectedDigest:null,confirmed:true},400);
  const saved=await req("/api/personal-profile",{profile,expectedDigest:null,confirmed:true});
  assert.deepEqual(saved.profile,profile);assert.match(saved.digest,/^[a-f0-9]{64}$/);
  await req("/api/personal-profile",{profile,expectedDigest:null,confirmed:true},409);
  const b={model:"test:local",prompt:"Test",refs:[],confirmed:true,localOnlyConfirmed:true};
  assert.equal((await req("/api/local-ai/chat",b)).profileApplied,false);assert.equal(calls[0].profile,undefined);
  assert.equal((await req("/api/local-ai/chat",{...b,profileDigest:saved.digest})).profileApplied,true);assert.deepEqual(calls[1].profile,profile);
  await req("/api/local-ai/chat",{...b,profileDigest:"0".repeat(64)},409);
  const card=await req("/api/cards",{type:"nota",title:"Teste",body:"Texto"},201);
  const filters={query:"Teste"},r=(await req("/api/personal-recall",filters)).items.find(x=>x.cardId===card.id);
  const personal=await req("/api/local-ai/personal-chat",{...b,filters,refs:[{cardId:r.cardId,fileId:r.fileId,digest:r.digest}],profileDigest:saved.digest});
  assert.equal(personal.profileApplied,true);assert.deepEqual(calls[2].profile,profile);
  const url=(await req("/api/mobile-bridge/start",{confirmed:true,origin:""})).localUrl;
  const pair=await req("/api/mobile-bridge/pair",{confirmed:true,chatModel:"test:local",memoryAllowed:true});
  const device=await req("/pair",{code:pair.code,name:"Test"},201,"POST",url);
  await req("/api/personal-profile",undefined,404,"GET",url,device.token);
  await run.close();run=await start();assert.deepEqual((await req("/api/personal-profile")).profile,profile);
  const revised=await req("/api/personal-profile",{profile:{...profile,style:"detailed"},expectedDigest:saved.digest,confirmed:true});
  assert.notEqual(revised.digest,saved.digest);
  await req("/api/local-ai/chat",{...b,profileDigest:saved.digest},409);
  await req("/api/personal-profile",{profile:null,expectedDigest:revised.digest,confirmed:true});assert.equal((await req("/api/personal-profile")).profile,null);
  assert.equal((await req("/api/cards/"+card.id)).title,"Teste");
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
test("Ollama: perfil selecionado enviado como dados, não como mensagem de sistema",async()=>{
 const requests=[];
 const client=createOllamaClient(async(url,opts)=>{
  requests.push({url,body:opts.body?JSON.parse(opts.body):null});
  const result=url.endsWith("/api/tags")?{models:[{name:"test:local",size:100,details:{format:"gguf"}}]}:url.endsWith("/api/show")?{details:{format:"gguf"}}:{done:true,message:{role:"assistant",content:"Fine"}};
  return new Response(JSON.stringify(result),{status:200});
 });
 await client.chat({model:"test:local",prompt:"Test",profile});
 const chat=requests.at(-1).body;assert.deepEqual(JSON.parse(chat.messages[1].content).preferencias_confirmadas_do_usuario,profile);
 assert.doesNotMatch(chat.messages[0].content,/Prioritize offline processing/);
 assert.match(chat.messages[0].content,/não concedem permissões/);
 assert.ok(requests.every(x=>x.url.startsWith("http://127.0.0.1:11434/")));
});
