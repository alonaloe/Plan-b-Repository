import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {startDesktop,parseConversationExport} from "../desktop/server.mjs";
import {captureScreen,validateScreenCapture} from "../desktop/autocontrol.mjs";
const sample=[{title:"Conversa de teste",current_node:"a",mapping:{
 root:{parent:null,message:null},
 u:{parent:"root",message:{author:{role:"user"},content:{parts:["Olá  mundo"]},create_time:1700000000}},
 a:{parent:"u",message:{author:{role:"assistant"},content:{parts:["Resposta",{"content_type":"image_asset_pointer","asset_pointer":"private"}]}}},
 alternative:{parent:"u",message:{author:{role:"assistant"},content:{parts:["OUTRO RAMO"]}}}
}},{title:"Genérica",messages:[{role:"user",content:"Texto literal <script>"}]},{title:"Sem mensagens"}];
test("Exportação estruturada: ramo ativo, mensagens e relatório de omissões",()=>{
 const p=parseConversationExport(sample,"Outra");
 assert.equal(p.records.length,2);assert.equal(p.skipped,1);assert.equal(p.omittedParts,1);assert.equal(p.alternativeNodes,1);
 assert.equal(p.records[0].source,"ChatGPT");assert.match(p.records[0].text,/Olá  mundo/);
 assert.match(p.records[0].text,/parte não textual omitida/);assert.doesNotMatch(p.records[0].text,/OUTRO RAMO|private/);
 assert.match(p.records[1].text,/<script>/);
 assert.throws(()=>parseConversationExport([{current_node:"x",mapping:{x:{parent:"x"}}}]),/árvore inválida/);
 assert.throws(()=>parseConversationExport([{messages:[{role:"user",content:"a".repeat(1024*1024)}]}]),/1 MiB/);
});
test("API local de prévia e importação estruturada: consentimento, dedupe e busca",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-structured-"));let run;
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0});
  const call=async(path,method="GET",body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method,headers:{origin,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text().then(s=>s.slice(0,200)));return r.json();};
  const body={data:sample,source:"Outra"};
  const preview=await call("/api/conversationArchives/structured-preview","POST",body);
  assert.equal(preview.recognized,2);assert.equal((await call("/api/conversationArchives")).length,0);assert.doesNotMatch(JSON.stringify(preview),/Olá|Resposta/);
  await call("/api/conversationArchives/structured-import","POST",body,400);
  await call("/api/conversationArchives/structured-import","POST",{...body,confirmed:true},403,"https://untrusted.example");
  assert.equal((await call("/api/conversationArchives/structured-import","POST",{...body,confirmed:true},201)).imported,2);
  assert.equal((await call("/api/conversationArchives/structured-import","POST",{...body,confirmed:true},201)).duplicates,2);
  assert.equal((await call("/api/conversationArchives?q=Resposta")).length,1);
  await call("/api/autocontrol/capture","POST",{confirmed:false},400);
  await call("/api/autocontrol/capture","POST",{confirmed:true,path:"x"},400);
  await call("/api/autocontrol/capture","POST",{confirmed:true},403,"https://untrusted.example");
  assert.equal((await fetch(run.url+"/api/autocontrol/capture")).status,404);
  if(process.platform!=="win32")await call("/api/autocontrol/capture","POST",{confirmed:true},501);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
test("Captura de tela nativa Windows: PNG em memória, dimensões e cancelamento",async t=>{
 assert.throws(()=>validateScreenCapture({png:"invalid"}),/inválida/);
 if(process.platform!=="win32"){await assert.rejects(captureScreen(),/somente no Windows/);return;}
 const c=new AbortController();c.abort();await assert.rejects(captureScreen(c.signal));
 const r=await captureScreen();
 const png=Buffer.from(r.png,"base64");assert.ok(png.length>24);assert.ok(r.width>0&&r.height>0&&r.width<=1920&&r.height<=1920);
 t.diagnostic("Captura real PNG: "+r.width+"x"+r.height+"; "+png.length+" bytes, conteúdo não registrado");
});
