import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
test("Vínculos de memória: evidência, confirmação, duplicatas, persistência, alteração e remoção sem apagar fontes",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-memory-links-")),distDir=join(root,"dist"),dataDir=join(root,"data");let run;
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0});
  run=await start();
  const req=async(path,b,status=200,method=b===undefined?"GET":"POST")=>{
   const r=await fetch(run.url+path,{method,headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});
   assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  const card=await req("/api/cards",{type:"tarefa",title:"Instalação solar",body:"Organizar painéis telhado"},201);
  await req("/api/conversationArchives",{title:"Instalação solar",source:"ChatGPT",text:"Painéis telhado: discussão anterior"},201);
  const unrelated=await req("/api/cards",{type:"ideia",title:"Música guitarra",body:"Compor acordes"},201);
  const filters={query:"",includeArchives:true};
  const rows=(await req("/api/personal-recall",filters)).items;
  const a=rows.find(r=>r.archiveId!=null),c=rows.find(r=>r.cardId===card.id),u=rows.find(r=>r.cardId===unrelated.id);
  assert.ok(a&&c&&u);
  const refs=[{archiveId:a.archiveId,digest:a.digest},{cardId:c.cardId,fileId:c.fileId,digest:c.digest},{cardId:u.cardId,fileId:u.fileId,digest:u.digest}];
  const b={filters,refs};
  const p=(await req("/api/memory-links/preview",b)).suggestions;
  assert.equal(p.length,1);assert.ok(p[0].terms.includes("solar"));assert.ok(p[0].terms.includes("paineis"));
  assert.equal((await req("/api/memory-links/list")).total,0);
  await req("/api/memory-links/accept",{...b,digest:p[0].digest},400);
  await req("/api/memory-links/accept",{...b,digest:"0".repeat(64),confirmed:true},409);
  const accepted=await req("/api/memory-links/accept",{...b,digest:p[0].digest,confirmed:true},201);
  assert.equal((await req("/api/memory-links/accept",{...b,refs:[...refs].reverse(),digest:p[0].digest,confirmed:true})).duplicate,true);
  assert.equal((await req("/api/memory-links/list")).items[0].status,"current");
  await run.close();run=await start();
  assert.equal((await req("/api/memory-links/list")).items[0].id,accepted.id);
  await req("/api/cards/"+card.id,{body:"Alterado"},200,"PATCH");
  const changed=(await req("/api/memory-links/list")).items[0];assert.equal(changed.status,"changed");assert.deepEqual(changed.terms,[]);
  await req("/api/memory-links/accept",{...b,digest:p[0].digest,confirmed:true},409);
  await req("/api/conversationArchives/"+a.archiveId,undefined,200,"DELETE");
  assert.equal((await req("/api/memory-links/list")).items[0].status,"missing");
  await req("/api/memory-links/remove",{id:accepted.id},400);
  await req("/api/memory-links/remove",{id:accepted.id,confirmed:true});
  assert.equal((await req("/api/memory-links/list")).total,0);
  assert.equal((await req("/api/cards/"+card.id)).body,"Alterado");
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
