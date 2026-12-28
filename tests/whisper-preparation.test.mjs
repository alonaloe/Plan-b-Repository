import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {WHISPER_ARCHIVE,WHISPER_FOLDER,WHISPER_FILES,createWhisperClient,createWhisperPreparation,extractPinnedWhisper,inspectManagedWhisper,verifyManagedWhisper} from "../desktop/whisper-preparation.mjs";
import {startDesktop} from "../desktop/server.mjs";
import {voicePaths} from "../desktop/local-voice.mjs";
import {createEngineCheckClient} from "../desktop/engine-check.mjs";
const signal=()=>new AbortController().signal;
const free=async()=>({state:"measured",freeMiB:4096});
const eventually=async p=>{for(let i=0;i<200;i++){if(await p())return;await new Promise(r=>setTimeout(r,10));}assert.fail("Condição não atingida");};
const fixture=async fn=>{const root=await mkdtemp(join(tmpdir(),"pb-whisper-test-"));try{await fn(root);}finally{await rm(root,{recursive:true,force:true,maxRetries:3});}};
test("Alpha 144: pacote fixo, rejeição de ZIP não correspondente e seleção x64",()=>fixture(async root=>{
 assert.equal(WHISPER_FILES.length,13);assert.equal(WHISPER_ARCHIVE.size,9168428);assert.ok(WHISPER_FILES.every(f=>f.offset+f.compressed<=WHISPER_ARCHIVE.size));
 assert.throws(()=>extractPinnedWhisper(Buffer.alloc(8)),/divergente/);
 assert.throws(()=>extractPinnedWhisper(Buffer.alloc(WHISPER_ARCHIVE.size)),/divergente/);
 const c=createWhisperClient({dataDir:root,platform:"win32",arch:"arm64",storage:free});
 assert.equal(c.supported,false);await assert.rejects(c.acquire(signal()),/Windows x64/);
}));
test("Alpha 144: pré-verificação do espaço, pasta bloqueada/existente e nenhum download",()=>fixture(async root=>{
 let calls=0;const c=createWhisperClient({dataDir:root,platform:"win32",arch:"x64",storage:async()=>({state:"measured",freeMiB:250}),fetchImpl:async()=>{calls++;throw Error("não autorizado");}});
 await assert.rejects(c.acquire(signal()),/Espaço/);assert.deepEqual(await readdir(root),[]);
 const redirected=createWhisperPreparation({client:createWhisperClient({dataDir:root,platform:"win32",arch:"x64",storage:async()=>({state:"unknown",freeMiB:null,reason:"redirected"}),fetchImpl:async()=>{calls++;throw Error("não autorizado");}})});
 redirected.start("download");await eventually(()=>!redirected.status().active);
 assert.equal(redirected.status().job.state,"failed");assert.equal(redirected.status().job.errorCode,"507");assert.match(redirected.status().job.error,/Pasta de dados redirecionada/);assert.deepEqual(await readdir(root),[]);await redirected.close();
 await mkdir(join(root,"Voz"));await mkdir(join(root,"Voz",WHISPER_FOLDER));await writeFile(join(root,"Voz",WHISPER_FOLDER,"owner.txt"),"owner");
 assert.equal(c.status().state,"different");await assert.rejects(c.acquire(signal()),/Destino/);assert.equal(await readFile(join(root,"Voz",WHISPER_FOLDER,"owner.txt"),"utf8"),"owner");assert.equal(calls,0);
 assert.equal(await verifyManagedWhisper(root,signal()),false);assert.equal(voicePaths(root).source,"missing");
}));
test("Alpha 144: tamanho/digest divergente limpa somente preparação, preserva motor manual e modelo",()=>fixture(async root=>{
 await mkdir(join(root,"Voz"));await writeFile(join(root,"Voz","whisper-cli.exe"),"owner");await writeFile(join(root,"Voz","ggml-base.bin"),"model");
 const c=createWhisperClient({dataDir:root,platform:"win32",arch:"x64",storage:free,fetchImpl:async()=>new Response(Buffer.alloc(WHISPER_ARCHIVE.size))});
 await assert.rejects(c.acquire(signal()),/Integridade/);
 assert.deepEqual((await readdir(join(root,"Voz"))).sort(),["ggml-base.bin","whisper-cli.exe"]);
 assert.equal(await readFile(join(root,"Voz","whisper-cli.exe"),"utf8"),"owner");assert.equal(voicePaths(root).source,"manual");
}));
test("Alpha 144: cancelamento do download limpa temporário, rejeita redirecionamento não autorizado",()=>fixture(async root=>{
 let entered=false;
 const c=createWhisperClient({dataDir:root,platform:"win32",arch:"x64",storage:free,fetchImpl:async(url,{signal})=>{
  entered=true;return new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));}});
 const m=createWhisperPreparation({client:c});m.start("download");await eventually(()=>entered);
 const id=m.status().job.id;m.cancel(id);await eventually(()=>!m.status().active);assert.equal(m.status().job.state,"cancelled");assert.deepEqual(await readdir(join(root,"Voz")),[]);
 const other=createWhisperClient({dataDir:root,platform:"win32",arch:"x64",storage:free,fetchImpl:async()=>new Response(null,{status:302,headers:{location:"https://example.invalid/file.zip"}})});
 await assert.rejects(other.acquire(signal()),/não autorizado/);assert.deepEqual(await readdir(join(root,"Voz")),[]);await m.close();
}));
test("Alpha 144: pastas redirecionadas não são seguidas e pasta incompleta não é resolvida",()=>fixture(async root=>{
 const outside=join(root,"outside");await mkdir(outside);await writeFile(join(outside,"owner"),"owner");
 await symlink(outside,join(root,"Voz"),process.platform==="win32"?"junction":"dir");
 assert.equal(inspectManagedWhisper(root).state,"blocked");
 const c=createWhisperClient({dataDir:root,platform:"win32",arch:"x64",storage:free});await assert.rejects(c.acquire(signal()),/Destino/);
 assert.deepEqual(await readdir(outside),["owner"]);assert.equal(voicePaths(root).ready,false);
 assert.equal((await createEngineCheckClient({dataDir:root,platform:"win32",run:async()=>assert.fail("processo")}).probe("whisper",signal())).state,"skipped");
}));
test("Alpha 144: HTTP proprietário, rede, exclusão, cancelamento por bloqueio e nenhuma execução",()=>fixture(async root=>{
 const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html/>");
 let entered=0;
 const client=createWhisperClient({dataDir,platform:"win32",arch:"x64",storage:free,fetchImpl:async(url,{signal})=>{
  entered++;return new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));}});
 const run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,whisperClient:client,ollama:{models:async()=>[],chatModels:async()=>[]},modelPreparationPressure:()=>[]});let cookie="";
 const req=async(path,body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method:body===undefined?"GET":"POST",headers:{origin,"content-type":"application/json",cookie},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r;};
 const p="/api/ai-setup/whisper-portable",b={action:"download",confirmed:true};
 try{
  await req(p,{...b,url:"https://example.invalid"},400);await req(p,b,403,"https://foreign.invalid");await req(p,b,409);
  const creds={username:"fixture",password:"fixture-password-144"};cookie=(await req("/api/owner-access/setup",{...creds,confirmed:true})).headers.get("set-cookie").split(";")[0];
  await req("/api/desktop-mode",{mode:"online",confirmed:true});await req(p,b,202);await eventually(()=>entered===1);await req(p,b,409);
  await req("/api/nucleo-assistant/engine-start",{confirmed:true},409);
  await req("/api/ai-setup/component-data",{action:"download",asset:"whisper-base",confirmed:true},409);
  await req("/api/owner-access/lock",{confirmed:true});await req(p,undefined,401);
  cookie=(await req("/api/owner-access/unlock",creds)).headers.get("set-cookie").split(";")[0];
  await eventually(async()=>!(await (await req(p)).json()).whisper.active);
  assert.equal((await (await req(p)).json()).whisper.job.state,"cancelled");assert.equal(entered,1);
  assert.deepEqual(await (await req("/api/cards")).json(),[]);
 }finally{await run.close();}
}));
test("Alpha 144: publicação crítica não libera trava nem é interrompida após autorização",async()=>{
 let finish,done=0,phase;const gate=new Promise(r=>finish=r);
 const client={supported:true,status:()=>({state:"missing",downloadBytes:10,installedBytes:20}),acquire:async(signal,progress,onPhase)=>{phase=signal;progress(10);onPhase("publishing");await gate;assert.equal(signal.aborted,false);return "installed";}};
 const m=createWhisperPreparation({client,onFinished:()=>done++});m.start("download");
 await eventually(()=>m.status().job.state==="publishing");
 assert.throws(()=>m.cancel(m.status().job.id),/não pode/);m.cancelActive();assert.equal(phase.aborted,false);
 const closing=m.close();assert.equal(done,0);assert.equal(m.status().active,true);finish();await closing;
 assert.equal(done,1);assert.equal(m.status().job.state,"installed");assert.equal(m.status().active,false);
});
