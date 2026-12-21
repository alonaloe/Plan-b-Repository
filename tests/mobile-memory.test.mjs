import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {startDesktop} from "../desktop/server.mjs";
test("Memória móvel: autorização separada, prévias limitadas, fontes escolhidas, digest revisto e revogação",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-mobile-memory-"));let run;
 const calls=[];
 const engine={models:async()=>[{name:"test:local",size:100}],chat:async(args)=>{calls.push(args);return {model:args.model,text:"Resposta teste",references:[{id:"falso"}],truncated:false};}};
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
  const paired=async(options)=>{const pair=await desktop("pair",options);return mobile("/pair",{code:pair.code,name:"Telefone"},201);};
  await desktop("pair",{memoryAllowed:true},400);
  const capture=await paired({}),isolated=await paired({chatModel:"test:local"}),memory=await paired({chatModel:"test:local",memoryAllowed:true});
  assert.equal(memory.memoryAllowed,true);assert.equal(isolated.memoryAllowed,undefined);
  for(const text of ["Solar orçamento aprovado","Solar segredo não selecionado","Família outro assunto"]){
   await post(run.url,"/api/quick-capture",{captureId:randomUUID(),category:"Ideia",text,audio:null},201);
  }
  const query={query:"solar",instance:run.instance};
  await mobile("/memory-search",query,401);
  await mobile("/memory-search",query,403,capture.token);
  await mobile("/memory-search",query,403,isolated.token);
  await mobile("/memory-search",query,403,memory.token,"https://wrong.invalid");
  await mobile("/memory-search",{...query,query:" "},400,memory.token);
  await mobile("/memory-search",{...query,instance:"outro"},400,memory.token);
  const result=await mobile("/memory-search",query,200,memory.token);
  assert.equal(result.instance,run.instance);assert.equal(result.items.length,2);
  const {cardId,fileId,digest}=result.items.find(r=>r.excerpt.includes("aprovado"));
  const prompt={...query,prompt:"O que registrei?",refs:[{cardId,fileId,digest}]};
  await mobile("/memory-chat",prompt,403,isolated.token);
  await mobile("/memory-chat",{...prompt,refs:[]},400,memory.token);
  await mobile("/memory-chat",{...prompt,refs:[{cardId,fileId,digest:"0".repeat(64)}]},409,memory.token);
  assert.equal(calls.length,0);
  const history=[{question:"Ontem",answer:"Contexto anterior"}];
  const answer=await mobile("/memory-chat",{...prompt,history},200,memory.token);
  assert.deepEqual(calls[0].history,history);
  assert.equal(answer.sources.length,1);assert.equal(answer.sources[0].id,"M1");assert.equal(calls[0].references.length,1);
  assert.match(calls[0].references[0].excerpt,/aprovado/);assert.doesNotMatch(JSON.stringify(calls[0]),/segredo|Família/);
  await mobile("/chat",{instance:run.instance,prompt:"Sem memória"},200,memory.token);
  assert.deepEqual(calls[1].references,[]);
  const edited=await fetch(run.url+"/api/cards/"+cardId,{method:"PATCH",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify({body:"Solar orçamento modificado"})});assert.equal(edited.status,200,await edited.text());
  await mobile("/memory-chat",prompt,409,memory.token);
  await desktop("revoke",{id:memory.deviceId});
  await mobile("/memory-search",query,401,memory.token);
  assert.equal((await fetch(url+"/api/cards")).status,404);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
