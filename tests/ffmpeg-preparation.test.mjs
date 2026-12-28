import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {FFMPEG_ARCHIVE,FFMPEG_FILES,FFMPEG_FOLDER,FFMPEG_REQUIRED_MIB,createFFmpegClient,createFFmpegPreparation,inspectManagedFFmpeg,verifyManagedFFmpeg} from "../desktop/ffmpeg-preparation.mjs";
import {startDesktop} from "../desktop/server.mjs";
import {voicePaths} from "../desktop/local-voice.mjs";
import {createEngineCheckClient} from "../desktop/engine-check.mjs";
const sig=()=>new AbortController().signal,free=async()=>({state:"measured",freeMiB:4096});
const fixture=async fn=>{const root=await mkdtemp(join(tmpdir(),"pb-ffmpeg-unit-"));try{await fn(root);}finally{await rm(root,{recursive:true,force:true,maxRetries:3});}};
const eventually=async p=>{for(let i=0;i<300;i++){if(await p())return;await new Promise(r=>setTimeout(r,10));}assert.fail("Condição não atingida");};
test("Alpha 145: catálogo imutável LGPL x64, 8 binários e licença, espaço requerido",()=>fixture(async root=>{
 assert.equal(FFMPEG_FILES.length,9);assert.equal(FFMPEG_FILES.filter(f=>f.name.endsWith(".dll")).length,7);
 assert.equal(FFMPEG_FILES.reduce((n,f)=>n+f.size,0),168218083);assert.equal(FFMPEG_REQUIRED_MIB,495);assert.ok(FFMPEG_FILES.every(f=>f.offset+f.compressed<=FFMPEG_ARCHIVE.size));
 assert.ok(Object.isFrozen(FFMPEG_ARCHIVE)&&FFMPEG_FILES.every(Object.isFrozen));
 const c=createFFmpegClient({dataDir:root,platform:"win32",arch:"arm64",storage:free});assert.equal(c.supported,false);await assert.rejects(c.acquire(sig()),/Windows x64/);
}));
test("Alpha 145: falta de espaço, caminho redirecionado e pasta existente impedem transferência",()=>fixture(async root=>{
 let calls=0;const blocked=storage=>createFFmpegClient({dataDir:root,platform:"win32",arch:"x64",storage,fetchImpl:async()=>{calls++;throw Error("transferência indevida");}});
 await assert.rejects(blocked(async()=>({state:"measured",freeMiB:494})).acquire(sig()),/Espaço/);
 const job=createFFmpegPreparation({client:blocked(async()=>({state:"unknown",reason:"redirected"}))});job.start("download");await eventually(()=>!job.status().active);assert.match(job.status().job.error,/Pasta de dados redirecionada/);await job.close();
 assert.deepEqual(await readdir(root),[]);await mkdir(join(root,"Voz"));await mkdir(join(root,"Voz",FFMPEG_FOLDER));await writeFile(join(root,"Voz",FFMPEG_FOLDER,"owner.txt"),"owner");
 const c=blocked(free);assert.equal(c.status().state,"different");await assert.rejects(c.acquire(sig()),/Destino/);assert.equal(await readFile(join(root,"Voz",FFMPEG_FOLDER,"owner.txt"),"utf8"),"owner");assert.equal(calls,0);assert.equal(await verifyManagedFFmpeg(root,sig()),false);
}));
test("Alpha 145: tamanho e redirecionamento HTTPS divergentes preservam motor manual e modelo",()=>fixture(async root=>{
 await mkdir(join(root,"Voz"));await writeFile(join(root,"Voz","ffmpeg.exe"),"manual");await writeFile(join(root,"Voz","ggml-base.bin"),"model");
 const client=fetchImpl=>createFFmpegClient({dataDir:root,platform:"win32",arch:"x64",storage:free,fetchImpl});
 await assert.rejects(client(async()=>new Response(Buffer.alloc(99),{headers:{"content-length":"99"}})).acquire(sig()),/Tamanho/);
 await assert.rejects(client(async()=>new Response(null,{status:302,headers:{location:"https://example.invalid/archive.zip"}})).acquire(sig()),/não autorizado/);
 assert.deepEqual((await readdir(join(root,"Voz"))).sort(),["ffmpeg.exe","ggml-base.bin"]);assert.equal(await readFile(join(root,"Voz","ffmpeg.exe"),"utf8"),"manual");assert.equal(voicePaths(root).ffmpegSource,"manual");
}));
test("Alpha 145: cancelamento de download e limpeza do temporário, sem perder trava prematuramente",()=>fixture(async root=>{
 let entered=false;
 const client=createFFmpegClient({dataDir:root,platform:"win32",arch:"x64",storage:free,fetchImpl:async(url,{signal})=>{entered=true;return new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));}});
 const job=createFFmpegPreparation({client});job.start("download");await eventually(()=>entered);job.cancel(job.status().job.id);await eventually(()=>!job.status().active);assert.equal(job.status().job.state,"cancelled");assert.deepEqual(await readdir(join(root,"Voz")),[]);await job.close();
}));
test("Alpha 145: junction/pasta redirecionada e conjunto parcial não resolvem motor gerenciado",()=>fixture(async root=>{
 const outside=join(root,"outside");await mkdir(outside);await writeFile(join(outside,"owner"),"owner");await symlink(outside,join(root,"Voz"),process.platform==="win32"?"junction":"dir");
 assert.equal(inspectManagedFFmpeg(root).state,"blocked");const c=createFFmpegClient({dataDir:root,platform:"win32",arch:"x64",storage:free});await assert.rejects(c.acquire(sig()),/Destino/);
 assert.deepEqual(await readdir(outside),["owner"]);assert.equal(voicePaths(root).ready,false);assert.equal((await createEngineCheckClient({dataDir:root,platform:"win32",run:async()=>assert.fail("processo")}).probe("ffmpeg",sig())).state,"skipped");
}));
test("Alpha 145: HTTP exige sessão, confirmação, online e exclusão mútua; revogação cancela",()=>fixture(async root=>{
 const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html/>");let entered=0;
 const client=createFFmpegClient({dataDir,platform:"win32",arch:"x64",storage:free,fetchImpl:async(url,{signal})=>{entered++;return new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));}});
 const run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ffmpegClient:client,ollama:{models:async()=>[],chatModels:async()=>[]},modelPreparationPressure:()=>[]});let cookie="";
 const req=async(path,body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method:body===undefined?"GET":"POST",headers:{origin,"content-type":"application/json",cookie},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r;};
 const p="/api/ai-setup/ffmpeg-portable",b={action:"download",confirmed:true};
 try{
  await req(p,{...b,url:"https://example.invalid"},400);await req(p,b,403,"https://foreign.invalid");await req(p,b,409);
  const creds={username:"fixture",password:"fixture-password-145"};cookie=(await req("/api/owner-access/setup",{...creds,confirmed:true})).headers.get("set-cookie").split(";")[0];
  await req("/api/desktop-mode",{mode:"online",confirmed:true});await req(p,b,202);await eventually(()=>entered===1);await req(p,b,409);
  await req("/api/ai-setup/whisper-portable",b,409);await req("/api/ai-setup/component-data",{...b,asset:"whisper-base"},409);await req("/api/nucleo-assistant/engine-start",{confirmed:true},409);
  await req("/api/owner-access/lock",{confirmed:true});await req(p,undefined,401);cookie=(await req("/api/owner-access/unlock",creds)).headers.get("set-cookie").split(";")[0];
  await eventually(async()=>!(await (await req(p)).json()).ffmpeg.active);assert.equal((await (await req(p)).json()).ffmpeg.job.state,"cancelled");assert.equal(entered,1);assert.deepEqual(await readdir(join(dataDir,"Voz")),[]);
 }finally{await run.close();}
}));
