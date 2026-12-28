// Real pinned BtbN archive and Windows FFmpeg conversion; no real audio or inference.
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,readdir,rm,unlink,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {createReadStream} from "node:fs";
import {Readable} from "node:stream";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
const exec=promisify(execFile);
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B");
// Use the actual physical runner workspace rather than a possibly
// redirected or short-name Windows TEMP alias. The production storage
// probe remains real and retains its redirected-directory refusal.
const testRoot=await realpath(process.env.RUNNER_TEMP??tmpdir());
const temp=await mkdtemp(join(testRoot,"pb-ffmpeg-real-")),dataDir=join(temp,"data");
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
const {createFFmpegClient,FFMPEG_ARCHIVE,FFMPEG_FOLDER,FFMPEG_FILES,verifyManagedFFmpeg}=await import(pathToFileURL(join(pkg,"desktop/ffmpeg-preparation.mjs")).href);
const {createStorageProbe}=await import(pathToFileURL(join(pkg,"desktop/model-preparation.mjs")).href);
const {voicePaths,transcribeAudio}=await import(pathToFileURL(join(pkg,"desktop/local-voice.mjs")).href);
const {createEngineCheckClient,probeAudio}=await import(pathToFileURL(join(pkg,"desktop/engine-check.mjs")).href);
const fixture=process.env.PLANB_FFMPEG_ARCHIVE;

let transfers=0,probes=0,browser,run;
const ffmpegClient=fixture?createFFmpegClient({dataDir,platform:"win32",arch:"x64",storage:async()=>({state:"measured",freeMiB:4096}),fetchImpl:async()=>{transfers++;return new Response(Readable.toWeb(createReadStream(fixture)));}}):createFFmpegClient({dataDir});
const engineCheckClient=fixture?createEngineCheckClient({dataDir,platform:"win32",run:async(file,args,input)=>{
 probes++;assert.equal(file,join(dataDir,"Voz",FFMPEG_FOLDER,"ffmpeg.exe"));assert.ok(args.includes("file,pipe"));assert.deepEqual(input,probeAudio().wav);return {code:0,stdout:probeAudio().pcm,stderr:Buffer.alloc(0)};
}}):createEngineCheckClient({dataDir});
const wait=async p=>{for(let i=0;i<600;i++){const v=await p();if(v)return v;await new Promise(r=>setTimeout(r,200));}assert.fail("Operação não terminou");};
try{
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir,port:0,mobilePort:0,ollama:{models:async()=>[],chatModels:async()=>[]},ffmpegClient,engineCheckClient,modelPreparationPressure:()=>[]});
 const p="/api/ai-setup/ffmpeg-portable";
 const req=async(path,body,status=200)=>{const r=await fetch(run.url+path,{method:body===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();};
 const status=async()=> (await req(p)).ffmpeg;
 assert.equal((await status()).package.state,"missing");
 if(!fixture){const measurement=await createStorageProbe()(join(dataDir,"Voz"));console.log("Medição inicial de armazenamento Windows:",JSON.stringify(measurement));assert.equal(measurement.state,"measured",JSON.stringify(measurement));}
 if(!process.argv.includes("--api-only")){
  const prefix=process.env.PLANB_PLAYWRIGHT;
  const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
  browser=await chromium.launch({headless:true,...(process.env.PLANB_TEST_BROWSER?{executablePath:process.env.PLANB_TEST_BROWSER}:prefix?{channel:"chromium"}:{}),args:["--disable-background-networking","--disable-component-update"]});
  const page=await browser.newPage({viewport:{width:800,height:700}});page.setDefaultTimeout(120000);
  await page.goto(run.url+"/#/nucleo",{waitUntil:"domcontentloaded",timeout:30000});await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
  const section=page.locator("summary").filter({hasText:"Preparação local · IA, voz e documentos"}).locator("..");await section.locator("summary").click();
  const panel=section.getByRole("region",{name:"FFmpeg portátil"}),start=panel.getByRole("button",{name:"Preparar motor FFmpeg"});
  await panel.getByText("Motor portátil ausente",{exact:true}).waitFor();assert.equal(await start.isDisabled(),true);
  page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Permitir rede para preparar"}).click();
  await section.getByText("Modo Desktop: Online",{exact:true}).waitFor();
  page.once("dialog",d=>d.dismiss());await start.click();assert.equal((await status()).job,null);
  let consent;page.once("dialog",d=>{consent=d.message();return d.accept();});await start.click();
  assert.ok(consent.includes("n8.1.3-1018")&&consent.includes("SHA-256")&&consent.includes("não executa"));
  const job=await wait(async()=>{const s=await status();if(!s.active&&s.job)return s.job;return null;});
  console.log("Resultado da preparação FFmpeg:",JSON.stringify(job));
  assert.equal(job.state,"installed",JSON.stringify(job));
  await panel.getByText("Motor instalado e verificado nesta tentativa",{exact:true}).waitFor();
  page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Voltar ao modo offline"}).click();
  await section.getByText("Modo Desktop: Offline",{exact:true}).waitFor();
  page.once("dialog",d=>d.accept());await panel.getByRole("button",{name:"Verificar integridade do FFmpeg"}).click();
  await panel.getByText("Todos os arquivos correspondem ao catálogo",{exact:true}).waitFor();
 }else{
  await req(p,{action:"download",confirmed:true},409);
  await req("/api/desktop-mode",{mode:"online",confirmed:true});await req(p,{action:"download",confirmed:true},202);
  const j=await wait(async()=>{const s=await status();return !s.active&&s.job;});assert.equal(j.state,"installed",JSON.stringify(j));
  await req("/api/desktop-mode",{mode:"offline",confirmed:true});await req(p,{action:"verify",confirmed:true},202);
  assert.equal((await wait(async()=>{const s=await status();return !s.active&&s.job;})).state,"verified");
 }
 const folder=join(dataDir,"Voz",FFMPEG_FOLDER),files=await readdir(folder);
 assert.deepEqual(files.sort(),FFMPEG_FILES.map(f=>f.name).sort());
 assert.equal(await verifyManagedFFmpeg(dataDir,new AbortController().signal),true);
 assert.equal(voicePaths(dataDir).ffmpegSource,"managed");
 assert.equal(voicePaths(dataDir).ready,false); // Whisper + model absent
 assert.equal((await req("/api/ai-setup")).voice.ffmpegSource,"managed");
 assert.equal((await status()).package.license,"LGPL-3.0");
 const test=await engineCheckClient.probe("ffmpeg",new AbortController().signal);
 assert.equal(test.state,"passed",JSON.stringify(test));
 // A separate actual runtime conversion through transcribeAudio with
 // synthetic audio. Whisper is simulated; this is not speech inference.
 const fakeWhisper=join(dataDir,"Voz","whisper-cli.exe"),fakeModel=join(dataDir,"Voz","ggml-base.bin"),audio=probeAudio().wav;
 await writeFile(fakeWhisper,"fixture only");await writeFile(fakeModel,Buffer.alloc(1048576));
 let conversions=0,transcriptions=0;
 const transcribe=()=>transcribeAudio({bytes:audio,mime:"audio/wav",language:"pt",paths:voicePaths(dataDir),signal:new AbortController().signal,run:async(file,args,opts)=>{
  if(file===join(folder,"ffmpeg.exe")){conversions++;if(fixture)await writeFile(args.at(-1),audio);else await exec(file,args,opts);return;}
  assert.equal(file,fakeWhisper);transcriptions++;const output=args[args.indexOf("-of")+1]+".txt";await writeFile(output,"texto sintético de teste");
 }});
 const result=await transcribe();assert.equal(result.text,"texto sintético de teste");assert.equal(result.seconds,1024/16000);assert.equal(conversions,1);assert.equal(transcriptions,1);
 // A same-size modified DLL passes cheap presence only, and must not execute.
 const dll=join(folder,"swresample-6.dll"),original=await readFile(dll),tampered=Buffer.from(original);tampered[tampered.length-1]^=1;await writeFile(dll,tampered);
 assert.equal((await status()).package.state,"present");
 assert.equal(await verifyManagedFFmpeg(dataDir,new AbortController().signal),false);
 assert.deepEqual(await engineCheckClient.probe("ffmpeg",new AbortController().signal),{state:"skipped",reason:"integrity"});
 await assert.rejects(transcribe(),/FFmpeg preparado diverge do catálogo/);assert.equal(conversions,1);assert.equal(transcriptions,1);
 await req(p,{action:"verify",confirmed:true},202);
 assert.equal((await wait(async()=>{const s=await status();return !s.active&&s.job;})).state,"different");
 assert.deepEqual(await readFile(dll),tampered);await writeFile(dll,original);
 await req("/api/desktop-mode",{mode:"online",confirmed:true});await req(p,{action:"download",confirmed:true},409);
 const manual=join(dataDir,"Voz","ffmpeg.exe");await writeFile(manual,"manual owner file");assert.equal(voicePaths(dataDir).ffmpegSource,"manual");assert.equal(await readFile(manual,"utf8"),"manual owner file");await unlink(manual);
 await writeFile(join(folder,"extra.dll"),"unexpected");assert.equal(voicePaths(dataDir).ffmpegSource,"missing");await unlink(join(folder,"extra.dll"));
 assert.equal(await verifyManagedFFmpeg(dataDir,new AbortController().signal),true);await unlink(fakeWhisper);await unlink(fakeModel);
 if(fixture){assert.equal(transfers,1);assert.equal(probes,1);}
 assert.deepEqual(await req("/api/cards"),[]);
 console.log("PASS: Alpha 145 — FFmpeg pacote LGPL 8.1, ZIP e 8 binários + licença verificados; conversão PCM de áudio sintético; adulteração bloqueada em diagnóstico e transcrição; instalação manual preservada. "+(fixture?"Bytes oficiais por fixture, conversão simulada.":"HTTPS real e conversões FFmpeg Windows reais; inferência simulada."));
}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:5});}
