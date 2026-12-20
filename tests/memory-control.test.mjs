import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
import {validateDesktopAction,executeDesktopAction,createAutoControl} from "../desktop/autocontrol.mjs";

test("Arquivo de conversas: importação exata, duplicatas, busca, reabertura, exportação e restauração",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-memory-"));let run;
 const distDir=join(root,"dist"),dataDir=join(root,"data");
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0});
  const call=async(path,method="GET",body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method,headers:{origin,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const text="Usuário: olá\nAssistente:  histórico   <script>\n";
  const payload={title:"Teste de histórico",source:"ChatGPT",text};
  const first=await call("/api/conversationArchives","POST",payload,201);
  assert.equal(first.duplicate,false);
  assert.equal((await call("/api/conversationArchives","POST",{...payload,title:"outra"})).id,first.id);
  assert.equal((await call("/api/conversationArchives?q=histórico")).length,1);
  assert.equal((await call("/api/conversationArchives?q=sem-resultados")).length,0);
  assert.equal((await call("/api/conversationArchives/"+first.id)).text,text);
  await call("/api/conversationArchives","POST",{title:"",source:"x",text:"x"},400);
  await call("/api/conversationArchives","POST",payload,403,"https://untrusted.example");
  await call("/api/conversationArchives/"+first.id,"PATCH",{title:"changed"},404);
  await run.close();run=await startDesktop({distDir,dataDir,port:0});
  assert.equal((await call("/api/conversationArchives/"+first.id)).text,text);
  const backup=await call("/api/export");assert.equal(backup.conversationArchives[0].text,text);
  await call("/api/conversationArchives/"+first.id,"DELETE");
  assert.equal((await call("/api/conversationArchives")).length,0);
  await call("/api/import","POST",backup);
  assert.equal((await call("/api/conversationArchives")).length,1);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
test("Controle local: validação de mouse, teclado, executável e ativação da sessão",async()=>{
 assert.deepEqual(validateDesktopAction({kind:"move",x:-100,y:450}),{kind:"move",x:-100,y:450});
 assert.deepEqual(validateDesktopAction({kind:"key",keys:["CTRL","S"]}).keys,[17,83]);
 assert.equal(validateDesktopAction({kind:"type",text:"Olá + {texto}"}).text,"Olá + {texto}");
 assert.equal(validateDesktopAction({kind:"open",path:"C:\\Windows\\notepad.exe"}).kind,"open");
 for(const a of [{kind:"shell",command:"x"},{kind:"move",x:"1",y:2},{kind:"key",keys:["F12"]},{kind:"open",path:"\\\\network\\app.exe"},{kind:"type",text:"x\n"},{kind:"click",button:"left",command:"x"}])assert.throws(()=>validateDesktopAction(a));
 const root=await mkdtemp(join(tmpdir(),"pb-control-"));try{
  const agent=createAutoControl({auditDir:root});
  await assert.rejects(agent.desktopAction({kind:"position"}),/Ative/);
  await assert.rejects(agent.enableControl(false));
  if(process.platform==="win32"){await agent.enableControl(true);assert.equal(agent.status().mode,"local-control");await agent.disableControl();assert.equal(agent.status().mode,"read-only");}
  await agent.stop();
 }finally{await rm(root,{recursive:true,force:true});}
});
test("Windows: compilar ponte nativa e consultar posição do mouse",async t=>{
 if(process.platform!=="win32"){await assert.rejects(executeDesktopAction({kind:"position"}),/somente no Windows/);return;}
 const point=await executeDesktopAction({kind:"position"});
 assert.ok(Number.isInteger(point.x)&&Number.isInteger(point.y));
 t.diagnostic("Win32 GetCursorPos executado com sucesso");
});
