import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
test("Rede de memória: atravessa vínculos confirmados fora da pesquisa, distingue níveis, exclui arquivos opcionais e fontes alteradas",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-graph-")),distDir=join(root,"dist");let run;
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir:join(root,"data"),port:0,mobilePort:0});
  const req=async(path,b,status=200,method=b===undefined?"GET":"POST")=>{
   const r=await fetch(run.url+path,{method,headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});
   assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  const a=await req("/api/cards",{type:"ideia",title:"Alphaprojeto",body:"Elétrico painel"},201);
  const b=await req("/api/cards",{type:"tarefa",title:"Painel elétrico telhado montagem",body:"Preparar etapa"},201);
  const c=await req("/api/conversationArchives",{title:"Telhado montagem",source:"ChatGPT",text:"Histórico anterior"},201);
  const d=await req("/api/cards",{type:"nota",title:"Elétrico painel",body:"Inspeção"},201);
  await req("/api/cards",{type:"nota",title:"Não conectado",body:"segredo externo"},201);
  const filters={query:"",includeArchives:true};
  const rows=(await req("/api/personal-recall",filters)).items;
  const ref=r=>r.archiveId!=null?{archiveId:r.archiveId,digest:r.digest}:{cardId:r.cardId,fileId:r.fileId,digest:r.digest};
  const A=ref(rows.find(r=>r.cardId===a.id)),B=ref(rows.find(r=>r.cardId===b.id)),C=ref(rows.find(r=>r.archiveId===c.id)),D=ref(rows.find(r=>r.cardId===d.id));
  for(const refs of [[A,B],[B,C],[A,D],[B,D]]){
   const p=(await req("/api/memory-links/preview",{filters,refs})).suggestions[0];assert.ok(p);
   await req("/api/memory-links/accept",{filters,refs,digest:p.digest,confirmed:true},201);
  }
  const f={query:"Alphaprojeto",includeArchives:false},r=(await req("/api/personal-recall",f)).items;assert.equal(r.length,1);
  const base={filters:f,ref:ref(r[0]),includeArchives:true};
  const one=await req("/api/memory-links/neighborhood",{...base,depth:1});
  assert.equal(one.nodes.length,3);assert.equal(one.edges.length,2);assert.ok(one.nodes.every(n=>n.depth<=1));
  const two=await req("/api/memory-links/neighborhood",{...base,depth:2});
  assert.equal(two.nodes.length,4);assert.equal(two.edges.length,4);assert.equal(two.nodes.find(n=>n.archiveId===c.id).depth,2);
  assert.doesNotMatch(JSON.stringify(two),/segredo externo/);
  const filtered=await req("/api/memory-links/neighborhood",{...base,depth:2,includeArchives:false});assert.equal(filtered.nodes.length,3);assert.ok(filtered.nodes.every(n=>!n.archiveId));
  await req("/api/memory-links/neighborhood",{...base,depth:3},400);
  await req("/api/memory-links/neighborhood",{...base,depth:2,ref:{...base.ref,digest:"0".repeat(64)}},409);
  await req("/api/cards/"+b.id,{body:"Alterado"},200,"PATCH");
  const changed=await req("/api/memory-links/neighborhood",{...base,depth:2});assert.equal(changed.nodes.length,2);assert.equal(changed.edges.length,1);assert.equal(changed.unavailable,2);
  assert.equal((await req("/api/memory-links/list")).total,4);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
