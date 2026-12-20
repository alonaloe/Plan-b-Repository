import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
test("SQLite local: CRUD, segurança básica, anexos, reabertura e importação",async()=>{
 const folder=mkdtempSync(join(tmpdir(),"plan-b-test-"));
 const distDir=join(folder,"dist"),dataDir=join(folder,"dados");
 mkdirSync(distDir);writeFileSync(join(distDir,"index.html"),"<html><head></head><body>Plan-B</body></html>");
 let run;
 try {
 run=await startDesktop({distDir,dataDir,port:0});
 const call=async(path,method="GET",body,expected=200)=>{
  const r=await fetch(run.url+path,{method,headers:{origin:run.url,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  assert.equal(r.status,expected,await r.clone().text());return r.json();
 };
 assert.match(await (await fetch(run.url)).text(),/planb-desktop/);
 assert.equal((await call("/api/ping")).mode,"local");
 assert.equal((await fetch(run.url+"/api/cards",{method:"POST",body:"{}"})).status,403);
 assert.equal((await fetch(run.url+"/api/spaces",{headers:{origin:"https://example.org"}})).status,403);
 const spaces=await call("/api/spaces");
 const card=await call("/api/cards","POST",{spaceId:spaces[0].id,title:"Teste",type:"tarefa"},201);
 await call("/api/cards/"+card.id,"PATCH",{body:"Persistente"});
 await call("/api/transactions","POST",{kind:"entrada",amountCents:1234,description:"Teste"},201);
 assert.equal((await call("/api/overview")).balanceCents,1234);
 const upload=await fetch(run.url+"/api/files?card="+card.id,{method:"POST",headers:{origin:run.url,"content-type":"text/plain","x-file-name":"teste.txt"},body:"conteúdo"});
 assert.equal(upload.status,201);const f=await upload.json();
 const attachment=await fetch(run.url+"/api/files/"+f.id);
 assert.match(attachment.headers.get("content-disposition"),/^attachment/);
 assert.equal(await attachment.text(),"conteúdo");
 await run.close();run=null;
 run=await startDesktop({distDir,dataDir,port:0});
 assert.equal((await call("/api/cards/"+card.id)).body,"Persistente");
 assert.equal((await call("/api/cards/"+card.id)).attachments.length,1);
 const backup={formato:"plan-b-backup-v2",spaces:[{id:111,name:"Importado"}],cards:[{id:900,spaceId:111,title:"Cartão importado",type:"nota"}]};
 await call("/api/import","POST",backup);
 const imported=(await call("/api/cards")).find(c=>c.title==="Cartão importado");
 assert.equal((await call("/api/spaces")).find(s=>s.id===imported.spaceId).name,"Importado");
 await call("/api/import","POST",backup,409);
 await call("/api/import","POST",{formato:"plan-b-backup-v2",spaces:[{id:100,name:"Rollback"}],cards:[{id:5,spaceId:99,title:"Inválido"}]},400);
 assert.ok(!(await call("/api/spaces")).some(s=>s.name==="Rollback"));
 await call("/api/cards/"+card.id,"DELETE");
 await call("/api/cards/"+card.id,"GET",undefined,404);
 }finally{if(run)await run.close();rmSync(folder,{recursive:true,force:true});}
});
