import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from "node:fs/promises";
import {join,parse} from "node:path";
import {createAutoControl} from "../desktop/autocontrol.mjs";
async function fixture(){
 const tmp=await mkdtemp(join(process.cwd(),"pb-ac-"));
 const folder=join(tmp,"allowed"),outside=join(tmp,"outside"),auditDir=join(tmp,"audit");
 await mkdir(folder);await mkdir(outside);await mkdir(join(folder,"sub"));
 await writeFile(join(folder,"note.txt"),"CONTEUDO-DE-TESTE");
 await writeFile(join(folder,"sub","hello.md"),"hello");
 await writeFile(join(folder,".env"),"PRIVATE");
 await writeFile(join(folder,"passwords.txt"),"PRIVATE");
 await writeFile(join(folder,"big.txt"),"x".repeat(17000));
 await writeFile(join(folder,"binary.txt"),Buffer.from([0,3,7]));
 await writeFile(join(outside,"outside.txt"),"PRIVATE");
 await symlink(outside,join(folder,"jump"),process.platform==="win32"?"junction":"dir");
 return {tmp,folder,outside,auditDir,agent:createAutoControl({auditDir})};
}
test("AutoControl exige autorização, limita escopo e lê texto sem gravar conteúdo nos logs",async()=>{
 const f=await fixture();
 try{
  await assert.rejects(f.agent.list(),/Nenhuma pasta/);
  await assert.rejects(f.agent.authorize(f.folder,false),/Confirmação/);
  await assert.rejects(f.agent.authorize(parse(f.folder).root,true),/unidade inteira/);
  await f.agent.authorize(f.folder,true);
  assert.equal(f.agent.status().authorized,true);
  const list=await f.agent.list();
  assert.ok(list.entries.some(x=>x.name==="note.txt"));
  assert.ok(!list.entries.some(x=>[".env","passwords.txt","jump"].includes(x.name)));
  const result=await f.agent.preview("note.txt");assert.equal(result.text,"CONTEUDO-DE-TESTE");
  assert.equal((await f.agent.preview("sub/hello.md")).text,"hello");
  for(const path of ["../outside/outside.txt","..\\outside\\outside.txt",join(f.outside,"outside.txt"),"jump/outside.txt",".env","passwords.txt","big.txt","binary.txt","note.txt:stream"])await assert.rejects(f.agent.preview(path));
  await assert.rejects(f.agent.authorize(join(f.folder,"jump"),true),/Links|junções/);
  await f.agent.revoke();await assert.rejects(f.agent.preview("note.txt"),/Nenhuma pasta/);
  const log=await readFile(join(f.auditDir,"atividades.jsonl"),"utf8");
  assert.ok(log.includes("blocked_or_failed"));assert.ok(!log.includes("CONTEUDO-DE-TESTE"));assert.ok(!log.includes("note.txt"));assert.ok(!log.includes(f.folder));
  assert.equal(await readFile(join(f.folder,"note.txt"),"utf8"),"CONTEUDO-DE-TESTE");
 }finally{await f.agent.stop();await rm(f.tmp,{recursive:true,force:true});}
});
test("parar durante operação revoga autorização e impede novos pedidos",async()=>{
 const f=await fixture();
 try{
  await f.agent.authorize(f.folder,true);
  const pending=assert.rejects(f.agent.list());
  await f.agent.stop();await pending;
  assert.equal(f.agent.status().stopped,true);
  assert.equal(f.agent.status().authorized,false);
  await assert.rejects(f.agent.list(),/Sessão encerrada/);
  const log=await readFile(join(f.auditDir,"atividades.jsonl"),"utf8");
  assert.ok(log.includes("cancelled"));
 }finally{await rm(f.tmp,{recursive:true,force:true});}
});
test("inventário Windows real: somente campos permitidos; sem execução arbitrária",async(t)=>{
 const f=await fixture();
 try{
  await assert.rejects(f.agent.inventory("processes",false),/Confirmação/);
  if(process.platform!=="win32"){await assert.rejects(f.agent.inventory("processes",true),/somente no Windows/);return;}
  const processes=await f.agent.inventory("processes",true);assert.ok(processes.length>0);
  assert.ok(processes.every(p=>Object.keys(p).sort().join(",")==="hasWindow,name,pid"&&Number.isInteger(p.pid)));
  const windows=await f.agent.inventory("windows",true);assert.ok(Array.isArray(windows));
  assert.ok(windows.every(p=>Object.keys(p).sort().join(",")==="name,pid,title"));
  await assert.rejects(f.agent.inventory("arbitrary-command",true),/Inventário inválido/);
  t.diagnostic("Processos encontrados: "+processes.length+"; janelas: "+windows.length);
 }finally{await f.agent.stop();await rm(f.tmp,{recursive:true,force:true});}
});
