import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {inspectAiSetup,testLocalModel} from "../desktop/local-voice.mjs";
import {startDesktop} from "../desktop/server.mjs";
const MiB=1024*1024;
test("Preparação IA: componentes individuais, recursos reais/fixture, serviço ausente e modelos detectados",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-prep-"));try{
 const dataDir=join(d,"dados"),system={platform:()=>"win32",arch:()=>"x64",totalmem:()=>8*1024*MiB,freemem:()=>1024*MiB,availableParallelism:()=>4},disk=()=>({bavail:1000,bsize:MiB});
 const check=ollama=>inspectAiSetup({dataDir,ollama,system,disk});
 const missing=await check({models:async()=>{throw Error("unavailable");}});
 assert.equal(missing.ollama.status,"unavailable");assert.equal(missing.voice.ready,false);assert.equal(missing.ramFreeMiB,1024);assert.equal(missing.diskFreeMiB,1000);assert.equal(missing.advisories.length,2);
 assert.deepEqual(missing.voice.files.map(x=>x.found),[false,false,false]);
 await mkdir(join(dataDir,"Voz"),{recursive:true});await writeFile(join(dataDir,"Voz","whisper-cli.exe"),"fixture");
 const partial=await check({models:async()=>[]});assert.equal(partial.ollama.status,"no-local-models");assert.deepEqual(partial.voice.files.map(x=>x.found),[true,false,false]);
 await writeFile(join(dataDir,"Voz","ffmpeg.exe"),"fixture");await writeFile(join(dataDir,"Voz","ggml-base.bin"),Buffer.alloc(MiB));
 const found=await check({models:async()=>[{name:"local:TEST",size:42}]});assert.equal(found.voice.ready,true);assert.equal(found.ollama.status,"models-found");assert.deepEqual(found.ollama.models,[{name:"local:TEST",size:42}]);
 const unknown=await inspectAiSetup({dataDir,ollama:{models:async()=>[]},system,disk:()=>{throw Error("disk");}});assert.equal(unknown.diskFreeMiB,null);
 }finally{await rm(d,{recursive:true,force:true});}
});
test("Teste Ollama usa marcador fictício, não confunde resposta divergente com sucesso",async()=>{
 let received;const mock={chat:async b=>{received=b;return {model:b.model,text:"PLANB_TESTE_OK",truncated:false};}};
 const ok=await testLocalModel(mock,"modelo:local");assert.deepEqual(ok,{responded:true,matched:true,model:"modelo:local",truncated:false});
 assert.deepEqual(received.references,[]);assert.match(received.prompt,/PLANB_TESTE_OK/);
 const no=await testLocalModel({chat:async()=>({model:"modelo:local",text:"Resposta diferente",truncated:true})},"modelo:local");assert.equal(no.matched,false);assert.equal(no.responded,true);assert.equal(no.truncated,true);
 await assert.rejects(testLocalModel({chat:async()=>{throw Error("offline");}},"modelo:local"),/offline/);
});
test("HTTP: diagnóstico local em modo offline, sem gravação, sem aceitar POST/cross-site",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-prep-http-"));let run;
 try{
  const distDir=join(d,"dist"),dataDir=join(d,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0,ollama:{models:async()=>[{name:"fixture",size:123}]}});
  const r=await fetch(run.url+"/api/ai-setup");assert.equal(r.status,200);const data=await r.json();assert.equal(data.ollama.models[0].name,"fixture");assert.equal(data.voice.ready,false);assert.ok(data.cores>0);
  assert.equal((await fetch(run.url+"/api/ai-setup",{method:"POST",headers:{origin:run.url}})).status,405);
  assert.equal((await fetch(run.url+"/api/ai-setup",{headers:{origin:"https://other.invalid"}})).status,403);
  assert.deepEqual(await (await fetch(run.url+"/api/cards")).json(),[]);
  assert.equal((await (await fetch(run.url+"/api/desktop-mode")).json()).mode,"offline");
 }finally{if(run)await run.close();await rm(d,{recursive:true,force:true});}
});

test("Alpha 132: pastas fixas criadas na abertura, sem tocar nos arquivos, diagnóstico consistente",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-prep-start-"));let run;
 try{
  const distDir=join(d,"dist"),dataDir=join(d,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  const open=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0,prepareFoldersOnStartup:true,ollama:{models:async()=>[]}});
  run=await open();
  const status=async()=>await (await fetch(run.url+"/api/ai-setup")).json();
  const report=await status();assert.deepEqual(report.folders.map(f=>[f.path,f.state]),[["Dados/Voz","ready"],["Dados/Documentos/Poppler/bin","ready"],["Dados/Documentos/Tesseract","ready"]]);
  assert.equal(report.voice.ready,false);
  assert.equal(report.documents.pdfText,(await (await fetch(run.url+"/api/document-pdf/status")).json()).available);
  assert.equal(report.documents.imageOcr,(await (await fetch(run.url+"/api/document-ocr/status")).json()).available);
  const marker=join(dataDir,"Voz","whisper-cli.exe");await writeFile(marker,"fixture do proprietário");
  await run.close();run=null;run=await open();
  const {readFile,stat}=await import("node:fs/promises");assert.equal(await readFile(marker,"utf8"),"fixture do proprietário");
  assert.ok((await status()).voice.files.find(f=>f.name==="whisper-cli.exe").found);assert.ok((await stat(join(dataDir,"Documentos","Poppler","bin"))).isDirectory());
 }finally{await run?.close();await rm(d,{recursive:true,force:true});}
});

test("Alpha 132: GET somente leitura; POST limitado a pastas fixas, origem e confirmação",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-prep-post-"));let run;
 try{
  const distDir=join(d,"dist"),dataDir=join(d,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:{models:async()=>{throw Error("offline");}}});
  const status=async()=>await (await fetch(run.url+"/api/ai-setup")).json();
  const {access}=await import("node:fs/promises");
  assert.ok((await status()).folders.every(f=>f.state==="missing"));
  await assert.rejects(access(join(dataDir,"Voz")));
  const post=(body,origin=run.url)=>fetch(run.url+"/api/ai-setup/prepare-folders",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await post({confirmed:false})).status,400);
  assert.equal((await post({confirmed:true,path:d})).status,400);
  assert.equal((await post({confirmed:true},"https://example.invalid")).status,403);
  await assert.rejects(access(join(dataDir,"Voz")));
  const response=await post({confirmed:true});assert.equal(response.status,200);
  assert.ok((await response.json()).folders.every(f=>f.state==="ready"));
  assert.ok((await status()).folders.every(f=>f.state==="ready"));
  assert.deepEqual(await (await fetch(run.url+"/api/cards")).json(),[]);
 }finally{await run?.close();await rm(d,{recursive:true,force:true});}
});

test("Alpha 132: bloqueia arquivo e pasta redirecionada sem alterar destino; outras pastas continuam",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-prep-safe-"));
 try{
  const {inspectDependencyFolders,documentEnginePaths}=await import("../desktop/document-text.mjs");
  const {readFile,readdir,symlink}=await import("node:fs/promises");
  const data=join(d,"data"),outside=join(d,"outside");await mkdir(data);await mkdir(outside);
  await writeFile(join(data,"Voz"),"não substituir");
  await symlink(outside,join(data,"Documentos"),process.platform==="win32"?"junction":"dir");
  assert.deepEqual(inspectDependencyFolders(data,{prepare:true}).map(x=>x.state),["blocked","blocked","blocked"]);
  assert.equal(await readFile(join(data,"Voz"),"utf8"),"não substituir");assert.deepEqual(await readdir(outside),[]);
  await rm(join(data,"Documentos"),{recursive:true,force:true});await mkdir(join(data,"Documentos"));
  assert.deepEqual(inspectDependencyFolders(data,{prepare:true}).map(x=>x.state),["blocked","ready","ready"]);
  // A portable executable redirected outside Dados is not selected automatically.
  const exe=join(outside,"pdftotext.exe");await writeFile(exe,"fixture");const {chmod}=await import("node:fs/promises");await chmod(exe,0o755);
  if(process.platform!=="win32"){await symlink(exe,join(data,"Documentos","Poppler","bin","pdftotext.exe"));assert.equal(documentEnginePaths(data,{env:{},platform:"win32"}).pdfText,null);}
 }finally{await rm(d,{recursive:true,force:true});}
});

test("Alpha 132: descoberta dinâmica sem reiniciar; seleção explícita inválida não usa fallback",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-prep-dynamic-"));
 try{
  const {createRefreshableDocumentEngines,inspectDependencyFolders,documentEnginePaths}=await import("../desktop/document-text.mjs");
  const {chmod}=await import("node:fs/promises");
  const opts={env:{},platform:"win32"};
  const engines=createRefreshableDocumentEngines(d,{pathOptions:opts});
  assert.equal(engines.pdf.status().available,false);assert.equal(engines.ocr.status().available,false);
  inspectDependencyFolders(d,{prepare:true});
  const p=documentEnginePaths(d,opts).candidates;
  await writeFile(p.pdfText,"fixture sem execução");await chmod(p.pdfText,0o755);
  assert.equal(engines.pdf.status().available,true);assert.equal(engines.ocr.status().pdfAvailable,false);
  for(const f of [p.ocr,p.pdfRender]){await writeFile(f,"fixture sem execução");await chmod(f,0o755);}
  assert.equal(engines.ocr.status().available,true);assert.equal(engines.ocr.status().pdfAvailable,true);
  opts.env.PLAN_B_PDFTOTEXT="invalido";
  assert.equal(engines.pdf.status().available,false);
  delete opts.env.PLAN_B_PDFTOTEXT;
  assert.equal(engines.pdf.status().available,true);
  await rm(p.pdfRender);assert.equal(engines.ocr.status().pdfAvailable,false);
  await rm(p.pdfText);assert.equal(engines.pdf.status().available,false);
 }finally{await rm(d,{recursive:true,force:true});}
});
