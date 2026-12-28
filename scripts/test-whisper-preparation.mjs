// Actual reviewed upstream archive. Windows CI uses the production HTTPS
// client and executes the installed CLI help; local fixture mode never runs
// the Windows executable. No model, real user audio or data is used.
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,readdir,rm,unlink,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createRequire} from "node:module";
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B");
// Use the actual physical runner workspace rather than a possibly
// redirected or short-name Windows TEMP alias. The production storage
// probe remains real and retains its redirected-directory refusal.
const testRoot=await realpath(process.env.RUNNER_TEMP??tmpdir());
const temp=await mkdtemp(join(testRoot,"pb-whisper-real-")),dataDir=join(temp,"data");
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
const {createWhisperClient,WHISPER_ARCHIVE,WHISPER_FOLDER,WHISPER_FILES,verifyManagedWhisper}=await import(pathToFileURL(join(pkg,"desktop/whisper-preparation.mjs")).href);
const {createStorageProbe}=await import(pathToFileURL(join(pkg,"desktop/model-preparation.mjs")).href);
const {voicePaths,transcribeAudio}=await import(pathToFileURL(join(pkg,"desktop/local-voice.mjs")).href);
const {createEngineCheckClient,probeAudio}=await import(pathToFileURL(join(pkg,"desktop/engine-check.mjs")).href);
const fixture=process.env.PLANB_WHISPER_ARCHIVE;
const bytes=fixture?await readFile(fixture):null;
let transfers=0,probes=0,browser,run;
const whisperClient=fixture?createWhisperClient({dataDir,platform:"win32",arch:"x64",storage:async()=>({state:"measured",freeMiB:4096}),fetchImpl:async()=>{transfers++;return new Response(bytes);}}):createWhisperClient({dataDir});
const engineCheckClient=fixture?createEngineCheckClient({dataDir,platform:"win32",run:async(file,args)=>{
 probes++;assert.equal(file,join(dataDir,"Voz",WHISPER_FOLDER,"whisper-cli.exe"));assert.deepEqual(args,["--help"]);return {code:1,stdout:Buffer.alloc(0),stderr:Buffer.from("usage: whisper-cli --model MODEL")};
}}):createEngineCheckClient({dataDir});
const wait=async p=>{for(let i=0;i<600;i++){const v=await p();if(v)return v;await new Promise(r=>setTimeout(r,200));}assert.fail("Operação não terminou");};
try{
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir,port:0,mobilePort:0,ollama:{models:async()=>[],chatModels:async()=>[]},whisperClient,engineCheckClient,modelPreparationPressure:()=>[]});
 const p="/api/ai-setup/whisper-portable";
 const req=async(path,body,status=200)=>{const r=await fetch(run.url+path,{method:body===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();};
 const status=async()=> (await req(p)).whisper;
 assert.equal((await status()).package.state,"missing");
 if(!fixture){const measurement=await createStorageProbe()(join(dataDir,"Voz"));console.log("Medição inicial de armazenamento Windows:",JSON.stringify(measurement));assert.equal(measurement.state,"measured",JSON.stringify(measurement));}
 if(!process.argv.includes("--api-only")){
  const prefix=process.env.PLANB_PLAYWRIGHT;
  const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
  browser=await chromium.launch({headless:true,...(process.env.PLANB_TEST_BROWSER?{executablePath:process.env.PLANB_TEST_BROWSER}:prefix?{channel:"chromium"}:{}),args:["--disable-background-networking","--disable-component-update"]});
  const page=await browser.newPage({viewport:{width:800,height:700}});page.setDefaultTimeout(120000);
  await page.goto(run.url+"/#/nucleo");await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
  const section=page.locator("summary").filter({hasText:"Preparação local · IA, voz e documentos"}).locator("..");await section.locator("summary").click();
  const panel=section.getByRole("region",{name:"Whisper portátil"}),start=panel.getByRole("button",{name:"Preparar motor Whisper"});
  await panel.getByText("Motor portátil ausente",{exact:true}).waitFor();assert.equal(await start.isDisabled(),true);
  page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Permitir rede para preparar"}).click();
  await section.getByText("Modo Desktop: Online",{exact:true}).waitFor();
  page.once("dialog",d=>d.dismiss());await start.click();assert.equal((await status()).job,null);
  let consent;page.once("dialog",d=>{consent=d.message();return d.accept();});await start.click();
  assert.ok(consent.includes("b5907")&&consent.includes("SHA-256")&&consent.includes("não executa"));
  const job=await wait(async()=>{const s=await status();if(!s.active&&s.job)return s.job;return null;});
  console.log("Resultado da preparação Whisper:",JSON.stringify(job));
  assert.equal(job.state,"installed",JSON.stringify(job));
  await panel.getByText("Motor instalado e verificado nesta tentativa",{exact:true}).waitFor();
  page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Voltar ao modo offline"}).click();
  await section.getByText("Modo Desktop: Offline",{exact:true}).waitFor();
  page.once("dialog",d=>d.accept());await panel.getByRole("button",{name:"Verificar integridade do Whisper"}).click();
  await panel.getByText("Todos os arquivos correspondem ao catálogo",{exact:true}).waitFor();
 }else{
  await req(p,{action:"download",confirmed:true},409);
  await req("/api/desktop-mode",{mode:"online",confirmed:true});await req(p,{action:"download",confirmed:true},202);
  const j=await wait(async()=>{const s=await status();return !s.active&&s.job;});assert.equal(j.state,"installed",JSON.stringify(j));
  await req("/api/desktop-mode",{mode:"offline",confirmed:true});await req(p,{action:"verify",confirmed:true},202);
  assert.equal((await wait(async()=>{const s=await status();return !s.active&&s.job;})).state,"verified");
 }
 const folder=join(dataDir,"Voz",WHISPER_FOLDER),files=await readdir(folder);
 assert.deepEqual(files.sort(),[...WHISPER_FILES.map(f=>f.name),"LICENSE.txt"].sort());
 assert.equal(await verifyManagedWhisper(dataDir,new AbortController().signal),true);
 assert.equal(voicePaths(dataDir).source,"managed");
 assert.equal(voicePaths(dataDir).ready,false); // FFmpeg and model intentionally absent
 assert.equal((await req("/api/ai-setup")).voice.source,"managed");
 const test=await engineCheckClient.probe("whisper",new AbortController().signal);
 assert.equal(test.state,"cli-ok",JSON.stringify(test));
 // A same-size modified DLL passes the cheap presence check but must fail
 // the explicit verifier and must never be executed by the functional probe.
 const dll=join(folder,"whisper.dll"),original=await readFile(dll),tampered=Buffer.from(original);tampered[tampered.length-1]^=1;await writeFile(dll,tampered);
 assert.equal((await status()).package.state,"present");
 assert.equal(await verifyManagedWhisper(dataDir,new AbortController().signal),false);
 assert.deepEqual(await engineCheckClient.probe("whisper",new AbortController().signal),{state:"skipped",reason:"integrity"});
 // Runtime transcriber uses the same guarded managed path. Simulated
 // FFmpeg creates a synthetic PCM WAV, but tampered Whisper must not launch.
 const fakeFfmpeg=join(dataDir,"Voz","ffmpeg.exe"),fakeModel=join(dataDir,"Voz","ggml-base.bin");
 await writeFile(fakeFfmpeg,"fixture");await writeFile(fakeModel,Buffer.alloc(1048576));
 const audio=probeAudio().wav;
 let conversions=0;
 const transcribe=()=>transcribeAudio({bytes:audio,mime:"audio/wav",language:"pt",paths:voicePaths(dataDir),signal:new AbortController().signal,run:async(file,args)=>{
  if(file===fakeFfmpeg){conversions++;await writeFile(args.at(-1),audio);return;}
  assert.fail("Whisper adulterado não pode executar");
 }});
 await assert.rejects(transcribe(),/diverge do catálogo/);assert.equal(conversions,1);
 await unlink(fakeFfmpeg);await unlink(fakeModel);

 await req(p,{action:"verify",confirmed:true},202);assert.equal((await wait(async()=>{const s=await status();return !s.active&&s.job;})).state,"different");
 assert.deepEqual(await readFile(dll),tampered);
 await writeFile(dll,original);await req("/api/desktop-mode",{mode:"online",confirmed:true});await req(p,{action:"download",confirmed:true},409);
 const manual=join(dataDir,"Voz","whisper-cli.exe");await writeFile(manual,"manual owner file");assert.equal(voicePaths(dataDir).source,"manual");assert.equal(await readFile(manual,"utf8"),"manual owner file");await unlink(manual);
 await writeFile(join(folder,"extra.dll"),"unexpected");assert.equal(voicePaths(dataDir).source,"missing");await unlink(join(folder,"extra.dll"));
 assert.equal(await verifyManagedWhisper(dataDir,new AbortController().signal),true);
 if(fixture){assert.equal(transfers,1);assert.equal(probes,1);}
 assert.deepEqual(await req("/api/cards"),[]);
 console.log("PASS: Alpha 144 — pacote Whisper b5907, SHA-256 ZIP e 13 binários, licença, seleção segura, verificação offline, adulteração bloqueada, preservação de instalação manual; "+(fixture?"bytes oficiais por fixture, CLI simulada":"HTTPS oficial e CLI Windows real"));
}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:5});}
