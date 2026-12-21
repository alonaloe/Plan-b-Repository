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
