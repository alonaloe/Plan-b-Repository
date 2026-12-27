// Real compiled interface and Desktop HTTP; Ollama and registry simulated.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const prefix=process.env.PLANB_PLAYWRIGHT;
const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B"),temp=await mkdtemp(join(tmpdir(),"pb-model-prep-browser-"));
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
let browser,run;
try{
 let models=[],calls=0,release;
 const ollama={models:async()=>models,chatModels:async()=>models};
 const modelPreparationClient={acquire:async(name,{signal,onProgress})=>{
  calls++;assert.equal(name,"qwen2.5:3b");
  onProgress({phase:"downloading",layer:"fixture",completedBytes:10,totalBytes:20});
  return new Promise((resolve,reject)=>{release=()=>{models=[{name,size:1900000000}];resolve({alreadyInstalled:false});};signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true});});
 }};
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir:join(temp,"data"),port:0,mobilePort:0,ollama,modelPreparationClient,modelPreparationPressure:()=>[]});
 browser=await chromium.launch({headless:true,...(process.env.PLANB_TEST_BROWSER?{executablePath:process.env.PLANB_TEST_BROWSER}:prefix?{channel:"chromium"}:{}),args:["--disable-background-networking","--disable-component-update"]});
 const page=await browser.newPage({viewport:{width:800,height:700}});
 page.setDefaultTimeout(20000);
 await page.goto(run.url+"/#/nucleo");
 await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
 const section=page.locator("summary").filter({hasText:"Preparação local · IA, voz e documentos"}).locator("..");await section.locator("summary").click();
 await section.getByText("Modo Desktop: Offline",{exact:true}).waitFor();assert.equal(calls,0);
 const download=section.getByRole("button",{name:"Baixar modelo local"});assert.equal(await download.isDisabled(),true);
 page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Permitir rede para preparar"}).click();
 await section.getByText("Modo Desktop: Online",{exact:true}).waitFor();assert.equal(calls,0);
 await section.getByRole("combobox",{name:"Modelo inicial"}).selectOption("qwen2.5:3b");
 page.once("dialog",d=>d.dismiss());await download.click();assert.equal(calls,0);
 page.once("dialog",d=>d.accept());await download.click();
 await section.getByLabel("Progresso de transferência").waitFor();assert.equal(await section.getByLabel("Progresso de transferência").getAttribute("value"),"10");assert.equal(calls,1);
 assert.equal(await download.isDisabled(),true);
 page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Cancelar preparação"}).click();
 await section.getByText("Solicitação interrompida.",{exact:false}).waitFor();
 page.once("dialog",d=>d.accept());await download.click();await section.getByLabel("Progresso de transferência").waitFor();assert.equal(calls,2);release();
 await section.getByText("Modelo encontrado no catálogo e declarado conversacional local.",{exact:false}).waitFor();
 await section.getByText("Modelos GGUF detectados",{exact:true}).waitFor();
 page.once("dialog",d=>d.accept());await section.getByRole("button",{name:"Voltar ao modo offline"}).click();await section.getByText("Modo Desktop: Offline",{exact:true}).waitFor();
 const status=await (await fetch(run.url+"/api/nucleo-assistant/status")).json();assert.equal(status.state,"ready");assert.equal(status.mode,"offline");assert.equal(status.models[0].name,"qwen2.5:3b");
 assert.deepEqual(await (await fetch(run.url+"/api/cards")).json(),[]);
 console.log("PASS: Alpha 137 — seleção, consentimento, progresso, cancelamento, catálogo e retorno offline na interface real");
}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:3});}
