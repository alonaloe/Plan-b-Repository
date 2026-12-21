import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
test("Vínculos semânticos: fontes sem palavras em comum, evidência literal, rejeição de citações falsas e confirmação persistente",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-semantic-")),distDir=join(root,"dist"),dataDir=join(root,"data");let run,reply,change;
 const calls=[],ollama={models:async()=>[{name:"test:local",size:100}],chat:async args=>{calls.push(args);if(change)await change();return {model:args.model,text:JSON.stringify(reply),truncated:false};}};
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama});
  run=await start();
  const req=async(path,b,status=200,method=b===undefined?"GET":"POST")=>{
   const r=await fetch(run.url+path,{method,headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});
   assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  const c=await req("/api/cards",{type:"ideia",title:"Conservar dinheiro",body:"Guardar parte do salário"},201);
  await req("/api/conversationArchives",{title:"Reserva de emergência",source:"ChatGPT",text:"Poupar recursos para imprevistos"},201);
  await req("/api/cards",{type:"nota",title:"Não selecionado",body:"Segredo único"},201);
  const filters={query:"",includeArchives:true},rows=(await req("/api/personal-recall",filters)).items;
  const a=rows.find(r=>r.archiveId!=null),card=rows.find(r=>r.cardId===c.id);
  const refs=[{archiveId:a.archiveId,digest:a.digest},{cardId:card.cardId,fileId:card.fileId,digest:card.digest}];
  const b={filters,refs,model:"test:local",confirmed:true,localOnlyConfirmed:true};
  const valid={a:"M1",b:"M2",quoteA:"Poupar recursos",quoteB:"Guardar parte",reason:"Ambos tratam de formação de reserva."};
  reply=[valid,{...valid,a:"M9"},{...valid,quoteA:"citação inventada"},{...valid,a:"M2",b:"M1",quoteA:"Guardar parte",quoteB:"Poupar recursos"}];
  assert.equal((await req("/api/memory-links/preview",{filters,refs})).suggestions.length,0);
  await req("/api/memory-links/semantic",{...b,localOnlyConfirmed:false},400);assert.equal(calls.length,0);
  const r=await req("/api/memory-links/semantic",b);assert.equal(r.suggestions.length,1);assert.equal(r.discarded,3);
  assert.equal(calls[0].references.length,2);assert.doesNotMatch(JSON.stringify(calls[0]),/Segredo único/);
  const p=r.suggestions[0];assert.equal(p.semantic.quoteA,"Poupar recursos");assert.equal(p.semantic.quoteB,"Guardar parte");
  assert.equal((await req("/api/memory-links/list")).total,0);
  await req("/api/memory-links/accept",{semantic:true,digest:"fake",confirmed:true},409);
  await req("/api/memory-links/accept",{semantic:true,digest:p.digest},400);
  const saved=await req("/api/memory-links/accept",{semantic:true,digest:p.digest,confirmed:true,reason:"inventada"},201);
  assert.equal((await req("/api/memory-links/accept",{semantic:true,digest:p.digest,confirmed:true})).duplicate,true);
  assert.equal((await req("/api/memory-links/list")).items[0].semantic.reason,valid.reason);
  const another=(await req("/api/memory-links/semantic",b)).suggestions[0];
  await req("/api/cards/"+c.id,{body:"Texto modificado"},200,"PATCH");
  await req("/api/memory-links/accept",{semantic:true,digest:another.digest,confirmed:true},409);
  await run.close();run=await start();
  const result=(await req("/api/memory-links/list")).items[0];assert.equal(result.id,saved.id);assert.equal(result.status,"changed");assert.equal(result.semantic,null);
  await req("/api/memory-links/accept",{semantic:true,digest:p.digest,confirmed:true},409);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
test("Migração Alpha 32: preserva vínculo textual existente e acrescenta coluna semântica",async()=>{
 const {DatabaseSync}=await import("node:sqlite");
 const {createMemoryLinks}=await import("../desktop/memory-links.mjs");
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE memory_links (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT NOT NULL,b TEXT NOT NULL,digest_a TEXT NOT NULL,digest_b TEXT NOT NULL,terms TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(a,b))");
  db.prepare("INSERT INTO memory_links(a,b,digest_a,digest_b,terms,created_at) VALUES(?,?,?,?,?,?)").run("a:1","c:2","a","b",'["solar","paineis"]',"2026-12-20");
  createMemoryLinks({db,get:()=>null});
  const row=db.prepare("SELECT * FROM memory_links").get();
  assert.equal(row.id,1);assert.equal(row.terms,'["solar","paineis"]');assert.equal(row.semantic,null);
  createMemoryLinks({db,get:()=>null});
 }finally{db.close();}
});
