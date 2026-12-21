import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop,createOllamaClient} from "../desktop/server.mjs";
test("Busca semântica HTTP: recupera por significado, escopo, revalidação e ausência de escrita",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-semantic-recall-")),distDir=join(root,"dist");let run,invalid=false,change;
 const calls=[],ollama={embed:async(model,input)=>{calls.push(input);if(change){const fn=change;change=null;await fn();}return input.map(t=>invalid?[NaN,0]:/emergência|Poupar|salário/.test(t)?[2,0]:[0,3]);}};
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir:join(root,"data"),port:0,mobilePort:0,ollama});
  const req=async(path,b,status=200,method=b===undefined?"GET":"POST")=>{
   const r=await fetch(run.url+path,{method,headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});
   assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  const c=await req("/api/cards",{type:"ideia",title:"Poupar salário",body:"Alocar recursos"},201);
  await req("/api/cards",{type:"nota",title:"Guitarra",body:"Acordes"},201);
  await req("/api/conversationArchives",{title:"Arquivo privado",source:"ChatGPT",text:"Segredo arquivado"},201);
  const scope={query:"",kind:"all",includeArchives:false},b={query:"Reserva de emergência",filters:scope,model:"test:local",confirmed:true,localOnlyConfirmed:true};
  await req("/api/semantic-recall",{...b,localOnlyConfirmed:false},400);assert.equal(calls.length,0);
  assert.equal((await req("/api/personal-recall",{query:"emergência"})).total,0);
  const r=await req("/api/semantic-recall",b);assert.equal(r.scanned,2);assert.equal(r.items[0].cardId,c.id);assert.equal(r.items[0].score,1);assert.equal(r.items[1].score,0);
  assert.doesNotMatch(JSON.stringify(calls),/Segredo arquivado/);
  assert.equal((await req("/api/semantic-recall",{...b,filters:{...scope,includeArchives:true}})).scanned,3);
  invalid=true;await req("/api/semantic-recall",b,503);invalid=false;
  change=()=>req("/api/cards/"+c.id,{body:"Editado"},200,"PATCH");
  await req("/api/semantic-recall",b,409);
  assert.equal((await req("/api/memory-links/list")).total,0);
  assert.equal((await req("/api/personal-recall",scope)).total,2);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
test("Ollama embeddings: valida modelo GGUF local, capacidade, lote e bloqueia remoto",async()=>{
 let remote=false,capabilities=["embedding"],calls=[];
 const client=createOllamaClient(async(url,opts)=>{
  calls.push({url,body:opts.body?JSON.parse(opts.body):null});
  const result=url.endsWith("/api/tags")?{models:[{name:"test:local",size:100,details:{format:"gguf"}}]}:url.endsWith("/api/show")?{details:{format:"gguf"},capabilities,...(remote?{remote_host:"cloud"}:{})}:{model:"test:local",embeddings:[[1,0],[0,1]]};
  return new Response(JSON.stringify(result),{status:200});
 });
 assert.deepEqual(await client.embed("test:local",["a","b"]),[[1,0],[0,1]]);
 assert.deepEqual(calls.at(-1).body,{model:"test:local",input:["a","b"],truncate:false,keep_alive:"2m"});
 assert.ok(calls.every(c=>c.url.startsWith("http://127.0.0.1:11434/")));
 remote=true;await assert.rejects(()=>client.embed("test:local",["a"]),e=>e.status===400);
 remote=false;capabilities=["completion"];await assert.rejects(()=>client.embed("test:local",["a"]),e=>e.status===400);
});
test("Busca semântica limita lote a seis e escopo a 60; ordena dez resultados",async()=>{
 const {DatabaseSync}=await import("node:sqlite");
 const {searchSemanticMemory}=await import("../desktop/personal-recall.mjs");
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE records(id INTEGER,kind TEXT,data TEXT); CREATE TABLE voice_jobs(file_id INTEGER,card_id INTEGER,raw_text TEXT,edited_text TEXT,status TEXT)");
  const cards=Array.from({length:64},(_,i)=>({id:i+1,spaceId:1,type:"nota",title:"Registro "+(i+1),body:"Texto "+(i+1),status:"aberta",data:{},createdAt:"2026-12-20T12:00:00Z"}));
  const store={db,list:k=>k==="cards"?cards:k==="spaces"?[{id:1,name:"Test"}]:[]};
  let compared=0;
  const r=await searchSemanticMemory(store,{model:"test:local",filters:{query:""},query:"tema",confirmed:true,localOnlyConfirmed:true},async(m,input)=>{assert.ok(input.length<=6);compared+=input.length;return input.map(()=>[1,0]);});
  assert.equal(compared,61);assert.equal(r.total,64);assert.equal(r.scanned,60);assert.equal(r.items.length,10);assert.equal(r.truncated,true);
 }finally{db.close();}
});
