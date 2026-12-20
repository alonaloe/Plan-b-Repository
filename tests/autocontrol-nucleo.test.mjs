import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,appendFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {autoControlSummary} from "../desktop/autocontrol.mjs";
import {startDesktop} from "../desktop/server.mjs";

test("Resumo AutoControl limitado e sanitizado, sem dados de arquivos ou sessão",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-summary-"));
 try{
  assert.equal((await autoControlSummary(root)).history,"empty");
  const log=join(root,"atividades.jsonl");
  const at=new Date().toISOString();
  const line=JSON.stringify({at,operation:"list",status:"completed",session:"SECRET-SESSION",path:"SECRET-PATH",content:"SECRET-TEXT"});
  await writeFile(log,(line+"\n").repeat(500)+JSON.stringify({at,operation:"preview",status:"blocked_or_failed",title:"PRIVATE"})+"\n"+JSON.stringify({at,operation:"evil",status:"completed"})+"\n"+JSON.stringify({at,operation:"windows",status:"completed"}));
  const result=await autoControlSummary(root);
  assert.equal(result.history,"available");assert.ok(result.recent.completed<=120&&result.recent.completed>0);assert.equal(result.recent.blockedOrFailed,1);
  assert.deepEqual(result.last,{at,operation:"preview",status:"blocked_or_failed"});
  assert.doesNotMatch(JSON.stringify(result),/SECRET|PRIVATE|evil/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test("API local de AutoControl: consultas restritas, consentimento e contagens sem nomes",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-api-auto-"));let run;
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head><body>test</body></html>");
  run=await startDesktop({distDir,dataDir,port:0});
  const call=async(path,method="GET",body,expected=200,origin=run.url)=>{
   const r=await fetch(run.url+path,{method,headers:{origin,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,expected,await r.clone().text());return r.json();
  };
  assert.equal((await call("/api/autocontrol/status")).history,"empty");
  await call("/api/autocontrol/status","GET",undefined,403,"https://untrusted.example");
  await call("/api/autocontrol/status?path=secret","GET",undefined,404);
  await call("/api/autocontrol/inventory","POST",{kind:"processes",confirmed:false},400);
  await call("/api/autocontrol/inventory","POST",{kind:"processes",confirmed:true,command:"anything"},400);
  await call("/api/autocontrol/inventory","POST",{kind:"shell",confirmed:true},400);
  await call("/api/autocontrol/inventory","POST",{kind:"processes",confirmed:true},403,"https://untrusted.example");
  assert.equal((await fetch(run.url+"/api/autocontrol/inventory",{method:"POST",body:"{}"})).status,403);
  await call("/api/autocontrol/preview","POST",{path:"x"},404);
  const auditDir=join(dataDir,"AutoControl");await mkdir(auditDir,{recursive:true});
  await appendFile(join(auditDir,"atividades.jsonl"),JSON.stringify({at:new Date().toISOString(),operation:"list",status:"completed",path:"SENSITIVE",session:"PRIVATE"})+"\n");
  assert.doesNotMatch(JSON.stringify(await call("/api/autocontrol/status")),/SENSITIVE|PRIVATE/);
  if(process.platform==="win32"){
   for(const kind of ["processes","windows"]){
    const v=await call("/api/autocontrol/inventory","POST",{kind,confirmed:true});
    assert.deepEqual(Object.keys(v).sort(),["at","count","kind","limit","limitReached"]);
    assert.equal(v.kind,kind);assert.ok(Number.isInteger(v.count)&&v.count>=0&&v.count<=v.limit);if(kind==="processes")assert.ok(v.count>0);
   }
   assert.ok((await call("/api/autocontrol/status")).recent.completed>=3);
  }else await call("/api/autocontrol/inventory","POST",{kind:"processes",confirmed:true},501);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
