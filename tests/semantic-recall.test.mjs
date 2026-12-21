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

test("Busca ampliada encontra o final de uma conversa, retorna apenas o melhor trecho e pagina sem expor originais",async()=>{
 const {DatabaseSync}=await import("node:sqlite"),{searchSemanticMemory,searchPersonalMemory}=await import("../desktop/personal-recall.mjs");
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE records(id INTEGER,kind TEXT,data TEXT); CREATE TABLE voice_jobs(file_id INTEGER,card_id INTEGER,raw_text TEXT,edited_text TEXT,status TEXT)");
  const content="Introdução. "+"x".repeat(2100)+"🧠 lembrete de dentista";
  db.prepare("INSERT INTO records VALUES(?,?,?)").run(1,"conversationArchives",JSON.stringify({title:"Diálogo",source:"teste",text:content,createdAt:"2025-01-01T00:00:00Z"}));
  const cards=Array.from({length:60},(_,i)=>({id:i+1,spaceId:1,type:"nota",title:"Nota "+i,body:"texto",status:"aberta",data:{},createdAt:"2026-12-20T12:00:00Z"}));
  const store={db,list:k=>k==="cards"?cards:[]};
  const b={model:"test:local",filters:{query:"",includeArchives:true},query:"consulta médica",confirmed:true,localOnlyConfirmed:true};
  let count=0;const embed=async(m,input)=>{assert.ok(input.length<=6&&input.every(x=>x.length<=600));count+=input.length;return input.map(t=>/dentista|consulta médica/.test(t)?[1,0]:[0,1]);};
  const first=await searchSemanticMemory(store,{...b,depth:"deep"},embed);assert.equal(first.scanned,60);assert.equal(first.total,61);assert.equal(first.items.some(i=>i.archiveId),false);
  const r=await searchSemanticMemory(store,{...b,depth:"deep",page:2},embed);
  assert.equal(r.scanned,1);assert.equal(r.passages,4);assert.equal(r.partial,1);assert.equal(r.items.length,1);
  assert.equal(r.items[0].score,1);assert.match(r.items[0].excerpt,/dentista/);assert.equal(r.items[0].passageEnd,content.length);assert.ok(!("_content" in r.items[0]));
  assert.equal((await searchSemanticMemory(store,{...b,page:2},embed)).items[0].score,0);
  assert.equal((await searchSemanticMemory(store,{...b,page:3},embed)).scanned,0);
  await assert.rejects(()=>searchSemanticMemory(store,{...b,page:0},embed),e=>e.status===400);
  await assert.rejects(()=>searchSemanticMemory(store,{...b,depth:"unlimited"},embed),e=>e.status===400);
  assert.ok(searchPersonalMemory(store,{query:"dentista",kind:"conversation"}).items[0].excerpt.includes("dentista"));
  assert.equal(JSON.parse(db.prepare("SELECT data FROM records WHERE id=1").get().data).text,content);
 }finally{db.close();}
});
test("Busca ampliada cobre até 1200 caracteres e preserva limites Unicode",async()=>{
 const {DatabaseSync}=await import("node:sqlite"),{searchSemanticMemory}=await import("../desktop/personal-recall.mjs");
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE records(id INTEGER,kind TEXT,data TEXT); CREATE TABLE voice_jobs(file_id INTEGER,card_id INTEGER,raw_text TEXT,edited_text TEXT,status TEXT)");
  const text="a".repeat(299)+"😀"+"b".repeat(599)+"fim";
  const store={db,list:k=>k==="cards"?[{id:1,type:"nota",title:"Nota",body:text,status:"aberta",data:{}}]:[]};
  const inputs=[];const r=await searchSemanticMemory(store,{model:"test:local",filters:{query:""},query:"fim",confirmed:true,localOnlyConfirmed:true,depth:"deep"},async(m,input)=>{inputs.push(...input);return input.map(x=>x.includes("fim")?[1,0]:[0,1]);});
  assert.equal(r.partial,0);assert.equal(r.passages,4);assert.equal(r.truncated,false);
  assert.equal(r.items[0].passageEnd,text.length);assert.ok(inputs.every(x=>x.isWellFormed()));
 }finally{db.close();}
});

test("Cache HTTP opt-in persiste após reinício, invalida fonte e modelo, permite limpar sem alterar registros",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-cache-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run,calls=[],digest="a".repeat(64),mutate;
 const ollama={embeddingIdentity:async()=>digest,embed:async(model,input,signal,identity)=>{
  assert.ok(!identity||identity===digest);calls.push(input);if(mutate){const fn=mutate;mutate=null;await fn();}
  return input.map(t=>/reserva|Poupar/.test(t)?[1,0]:[0,1]);
 }};
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama});
  run=await start();
  const req=async(path,b,status=200,method=b===undefined?"GET":"POST")=>{
   const r=await fetch(run.url+path,{method,headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  const c=await req("/api/cards",{type:"nota",title:"Poupar",body:"Recursos"},201);
  const b={model:"test:local",filters:{query:""},query:"reserva",confirmed:true,localOnlyConfirmed:true,cache:true};
  const query=()=>req("/api/semantic-recall",b);
  await req("/api/semantic-recall",{...b,cache:false});assert.equal((await req("/api/semantic-cache")).count,0);
  assert.equal((await query()).computed,1);assert.equal((await req("/api/semantic-cache")).count,1);
  await run.close();run=await start();calls=[];
  let r=await query();assert.equal(r.reused,1);assert.equal(r.computed,0);assert.equal(calls.flat().length,1);
  await req("/api/cards/"+c.id,{body:"Texto editado"},200,"PATCH");
  assert.equal((await req("/api/semantic-cache")).count,0);assert.equal((await query()).computed,1);
  digest="b".repeat(64);assert.equal((await query()).computed,1);assert.equal((await req("/api/semantic-cache")).count,2);
  await req("/api/semantic-cache",{confirmed:false},400);
  assert.equal((await req("/api/semantic-cache",{confirmed:true})).count,0);
  assert.equal((await req("/api/personal-recall",{query:"editado"})).total,1);
  mutate=()=>req("/api/cards/"+c.id,{body:"Concorrente"},200,"PATCH");
  await req("/api/semantic-recall",b,409);assert.equal((await req("/api/semantic-cache")).count,0);
  await query();await req("/api/cards/"+c.id,undefined,200,"DELETE");assert.equal((await req("/api/semantic-cache")).count,0);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Identidade Ollama do cache vincula digest local e rejeita troca antes de enviar texto",async()=>{
 let digest="a".repeat(64),sent=0,remote=false;
 const client=createOllamaClient(async(url,opts)=>{
  const value=url.endsWith("/api/tags")?{models:[{name:"model:local",size:100,digest,details:{format:"gguf"},...(remote?{remote_host:"cloud"}:{})}]}:url.endsWith("/api/show")?{details:{format:"gguf"},capabilities:["embedding"]}:(sent++,{model:"model:local",embeddings:[[1,0]]});
  return new Response(JSON.stringify(value),{status:200});
 });
 const id=await client.embeddingIdentity("model:local");
 assert.equal(id,digest);await client.embed("model:local",["texto"],undefined,id);assert.equal(sent,1);
 digest="b".repeat(64);await assert.rejects(()=>client.embed("model:local",["texto"],undefined,id),e=>e.status===409);assert.equal(sent,1);
 remote=true;await assert.rejects(()=>client.embeddingIdentity("model:local"),e=>e.status===400);
});
