import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop,createOllamaClient} from "../desktop/server.mjs";

test("Núcleo conversa offline via modelo GGUF local; exclui embeddings e cloud; mantém registros",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-nucleo-assistant-")),distDir=join(root,"dist");let run,available=true,empty=false;
 const calls=[];
 const client=createOllamaClient(async(url,opts)=>{
  assert.ok(url.startsWith("http://127.0.0.1:11434/"));
  if(!available)throw Error("service offline");
  const b=opts.body?JSON.parse(opts.body):null;calls.push({url,b});
  const gguf={format:"gguf"};
  return Response.json(url.endsWith("/api/tags")?{models:empty?[]:["embedding:local","remote:local","chat:local"].map(name=>({name,size:100,details:gguf}))}:url.endsWith("/api/show")?{details:gguf,capabilities:[b.model==="embedding:local"?"embedding":"completion"],...(b.model==="remote:local"?{remote_host:"cloud"}:{})}:{done:true,message:{role:"assistant",content:"Resposta do motor de teste"}});
 });
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir:join(root,"data"),port:0,mobilePort:0,ollama:client});
  async function req(path,b,status=200){const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,status,await r.clone().text());return r.json();}
  assert.equal((await req("/api/desktop-mode")).mode,"offline");
  const state=await req("/api/nucleo-assistant/status");assert.deepEqual(state.models,[{name:"chat:local",size:100}]);
  await req("/api/messages",{items:[{role:"user",content:"histórico anterior"}]},201);
  const before=await req("/api/cards");
  const answer=await req("/api/nucleo-assistant/chat",{prompt:"Funcionando legal?"});
  assert.equal(answer.model,"chat:local");assert.equal(answer.text,"Resposta do motor de teste");
  assert.match(calls.findLast(x=>x.url.endsWith("/api/chat")).b.messages[1].content,/histórico anterior/);
  assert.deepEqual(await req("/api/cards"),before);
  await req("/api/nucleo-assistant/chat",{prompt:"Teste",model:"embedding:local"},400);
  await req("/api/nucleo-assistant/chat",{prompt:"Teste",model:"remote:local"},400);
  await req("/api/desktop-mode",{mode:"online",confirmed:true});
  assert.equal((await req("/api/nucleo-assistant/status")).mode,"online");
  assert.equal((await req("/api/nucleo-assistant/chat",{prompt:"Ainda local?"})).model,"chat:local");
  await req("/api/desktop-mode",{mode:"offline",confirmed:true});
  empty=true;assert.equal((await req("/api/nucleo-assistant/status")).state,"no-model");await req("/api/nucleo-assistant/chat",{prompt:"Teste"},503);
  available=false;assert.equal((await req("/api/nucleo-assistant/status")).state,"unavailable");await req("/api/nucleo-assistant/chat",{prompt:"Teste"},503);
  assert.deepEqual(await req("/api/cards"),before);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Parser real do Desktop: conversa não vira nota, comandos explícitos preservados",async()=>{
 const {readFile}=await import("node:fs/promises");
 const {stripTypeScriptTypes}=await import("node:module");
 const source=await readFile(new URL("../src/localNucleo.ts",import.meta.url),"utf8");
 // Replace only module adapters, keeping the entire production parser.
 const stub=`const isDesktop=true,isAndroid=false;
 const canUseTool=()=>true;
 const writes=[];
 const api={post:async(path,body)=>{writes.push({path,body});return {undoToken:"test"};},get:async()=>({tasks:[{title:"Tarefa teste"}],balanceCents:100,incomeCents:100,expenseCents:0})};
 const cacheGet=api.get,parseRecall=()=>null,formatRecall=()=>"";
 export {writes};`;
 const code=stripTypeScriptTypes(source).replace(/^import .*;\s*$/gm,"");
 const {localNucleo,writes}=await import("data:text/javascript;base64,"+Buffer.from(stub+"\n"+code).toString("base64"));
 const spaces=[{id:1,name:"Teste"}];
 for(const t of ["Funcionando legal?","Como organizar minhas tarefas?","Explique como funciona um saldo bancário."]){
  const r=await localNucleo(t,spaces,"organizar");
  assert.equal(r.needsAssistant,true,t);assert.equal(r.changed,false);
 }
 assert.equal(writes.length,0);
 assert.match((await localNucleo("minhas tarefas",spaces,"organizar")).text,/Tarefa teste/);
 const note=await localNucleo("anote: testar sem rede",spaces,"organizar");
 assert.equal(note.changed,true);assert.equal(writes.length,1);assert.equal(writes[0].body.kind,"cards");
});
