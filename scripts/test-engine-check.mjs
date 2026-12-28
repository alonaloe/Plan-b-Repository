// Real compiled UI, real HTTP/SQLite and filesystem; engine execution simulated.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const prefix=process.env.PLANB_PLAYWRIGHT;
const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B"),temp=await mkdtemp(join(tmpdir(),"pb-engine-browser-")),dataDir=join(temp,"data");
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
const {createEngineCheckClient,probeAudio}=await import(pathToFileURL(join(pkg,"desktop/engine-check.mjs")).href);
const pe=Buffer.alloc(128);pe.write("MZ");pe.writeUInt32LE(64,60);pe.write("PE",64);pe.writeUInt16LE(0x8664,68);pe.writeUInt16LE(2,86);
await mkdir(join(dataDir,"Voz"),{recursive:true});await writeFile(join(dataDir,"Voz","ffmpeg.exe"),pe);await writeFile(join(dataDir,"Voz","whisper-cli.exe"),pe);
let calls=0,finish,browser,run;
const client=createEngineCheckClient({dataDir,platform:"win32",run:async(file,args,input,signal)=>{
 calls++;
 if(file.endsWith("ffmpeg.exe")){assert.deepEqual(input,probeAudio().wav);return new Promise((resolve,reject)=>{finish=()=>resolve({code:0,stdout:probeAudio().pcm,stderr:Buffer.alloc(0)});signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true});});}
 assert.deepEqual(args,["--help"]);return {code:0,stdout:Buffer.from("usage: whisper-cli --model MODEL"),stderr:Buffer.alloc(0)};
}});
try{
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir,port:0,mobilePort:0,engineCheckClient:client,ollama:{models:async()=>[],chatModels:async()=>[]},modelPreparationPressure:()=>[]});
 browser=await chromium.launch({headless:true,...(process.env.PLANB_TEST_BROWSER?{executablePath:process.env.PLANB_TEST_BROWSER}:prefix?{channel:"chromium"}:{}),args:["--disable-background-networking","--disable-component-update"]});
 const page=await browser.newPage({viewport:{width:800,height:700}});page.setDefaultTimeout(20000);
 await page.goto(run.url+"/#/nucleo");await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
 const section=page.locator("summary").filter({hasText:"Preparação local · IA, voz e documentos"}).locator("..");await section.locator("summary").click();
 await section.getByText("Testar motores portáteis · Windows",{exact:true}).waitFor();
 const start=section.getByRole("button",{name:"Testar motores instalados",exact:true});assert.equal(calls,0);
 await section.getByText("Modo Desktop: Offline",{exact:true}).waitFor();
 page.once("dialog",d=>d.dismiss());await start.click();assert.equal(calls,0);
 page.once("dialog",d=>d.accept());await start.click();await section.getByText("Testando…",{exact:true}).waitFor();assert.equal(calls,1);
 assert.equal(await start.isDisabled(),true);
 page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Interromper testes dos motores",exact:true}).click();
 await section.getByText(/Última verificação interrompida/).waitFor();assert.equal(calls,1);
 page.once("dialog",d=>d.accept());await start.click();await section.getByText("Testando…",{exact:true}).waitFor();assert.equal(calls,2);finish();
 await section.getByText("Teste funcional aprovado",{exact:true}).waitFor();await section.getByText("CLI respondeu · inferência não testada",{exact:true}).waitFor();await section.getByText(/Última verificação concluída/).waitFor();
 assert.equal(calls,3);assert.deepEqual(await (await fetch(run.url+"/api/cards")).json(),[]);
 console.log("PASS: Alpha 141 — diagnóstico funcional offline, confirmação, cancelamento, resultados distintos e motores ausentes (processos simulados)");
}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:3});}
