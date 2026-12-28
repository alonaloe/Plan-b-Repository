// Real browser, compiled package, local HTTP/SQLite/filesystem; small controlled downloads.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,rm,readFile,readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const prefix=process.env.PLANB_PLAYWRIGHT;
const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B"),temp=await mkdtemp(join(tmpdir(),"pb-batch-browser-")),dataDir=join(temp,"data");
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
const {createComponentClient,COMPONENT_DATA}=await import(pathToFileURL(join(pkg,"desktop/component-preparation.mjs")).href);
const bytes=Buffer.from("batch fixture not executable"),catalog=COMPONENT_DATA.map(a=>({...a,size:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")}));
const calls=[];let complete,browser,run;
const client=createComponentClient({dataDir,platform:"win32",catalog,storage:async()=>({state:"measured",freeMiB:4096}),fetchImpl:async(url,o)=>{
 calls.push(url);return new Response(new ReadableStream({start(c){const cancel=()=>c.error(Error("cancelled"));o.signal.addEventListener("abort",cancel,{once:true});c.enqueue(bytes.subarray(0,4));complete=()=>{o.signal.removeEventListener("abort",cancel);c.enqueue(bytes.subarray(4));c.close();};}}));
}});
try{
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir,port:0,mobilePort:0,componentClient:client,ollama:{models:async()=>[],chatModels:async()=>[]},modelPreparationPressure:()=>[]});
 browser=await chromium.launch({headless:true,...(process.env.PLANB_TEST_BROWSER?{executablePath:process.env.PLANB_TEST_BROWSER}:prefix?{channel:"chromium"}:{}),args:["--disable-background-networking","--disable-component-update"]});
 const page=await browser.newPage({viewport:{width:800,height:700}});page.setDefaultTimeout(20000);
 await page.goto(run.url+"/#/nucleo");await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
 const section=page.locator("summary").filter({hasText:"Preparação local · IA, voz e documentos"}).locator("..");await section.locator("summary").click();
 await section.getByText("Dados de voz e idiomas OCR · Windows",{exact:true}).waitFor();
 const batch=section.locator('[aria-label="Lote de dados"]'),start=section.getByRole("button",{name:"Preparar todos os dados ausentes",exact:true}),verify=section.getByRole("button",{name:"Verificar todos os dados presentes",exact:true});
 const progress=name=>section.locator('progress[aria-label="Lote: '+name+'"][value="4"]');
 const status=async()=> (await (await fetch(run.url+"/api/ai-setup/component-data")).json()).components;
 assert.equal(await start.isDisabled(),true);assert.equal(await verify.isDisabled(),true);assert.equal(calls.length,0);
 page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Permitir rede para preparar"}).click();await section.getByText("Modo Desktop: Online",{exact:true}).waitFor();
 page.once("dialog",d=>d.dismiss());await start.click();assert.equal(calls.length,0);
 let consent="";page.once("dialog",d=>{consent=d.message();return d.accept();});await start.click();
 assert.ok(consent.includes("ggml-base.bin")&&consent.includes("por.traineddata")&&consent.includes("eng.traineddata"));
 await progress("ggml-base.bin").waitFor();assert.equal(await start.isDisabled(),true);assert.equal(await verify.isDisabled(),true);assert.equal(calls.length,1);complete();
 await progress("por.traineddata").waitFor();assert.deepEqual(calls,catalog.slice(0,2).map(a=>a.url));
 await batch.getByText(/1 de 3 arquivo/).waitFor();
 const total=await batch.locator('progress[aria-label="Progresso total do lote"]').getAttribute("value");assert.equal(Number(total),bytes.length+4);
 page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Cancelar dados de componente",exact:true}).click();
 await batch.getByText(/Lote interrompido/).waitFor();assert.deepEqual(await readFile(join(dataDir,"Voz","ggml-base.bin")),bytes);assert.deepEqual(await readdir(join(dataDir,"Documentos","Tesseract","tessdata")),[]);
 let retryConsent="";page.once("dialog",d=>{retryConsent=d.message();return d.accept();});await start.click();assert.ok(!retryConsent.includes("ggml-base.bin")&&retryConsent.includes("por.traineddata")&&retryConsent.includes("eng.traineddata"));
 await progress("por.traineddata").waitFor();complete();await progress("eng.traineddata").waitFor();complete();
 await batch.getByText(/Lote concluído · 2 de 2/).waitFor();assert.deepEqual(calls,[catalog[0].url,catalog[1].url,catalog[1].url,catalog[2].url]);assert.equal(await start.isDisabled(),true);
 page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Voltar ao modo offline"}).click();await section.getByText("Modo Desktop: Offline",{exact:true}).waitFor();
 page.once("dialog",d=>d.accept());await verify.click();await batch.getByText(/Lote concluído · 3 de 3/).waitFor();
 const result=await status();assert.deepEqual(result.batch.items.map(i=>i.state),["verified","verified","verified"]);assert.equal(calls.length,4);assert.deepEqual(await (await fetch(run.url+"/api/cards")).json(),[]);
 console.log("PASS: Alpha 142 — lote de dados, confirmação única, progresso total, cancelamento, retomada dos ausentes, verificação offline (transferência simulada)");
}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:3});}
