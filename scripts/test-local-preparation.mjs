// Real compiled UI, HTTP/SQLite and filesystem. No real third-party execution.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,rm,writeFile,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const prefix=process.env.PLANB_PLAYWRIGHT;
const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B"),temp=await mkdtemp(join(tmpdir(),"pb-prep-browser-")),dataDir=join(temp,"data");
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
let run,browser;
try{
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir,port:0,mobilePort:0,ollama:{models:async()=>[],chatModels:async()=>[]}});
 browser=await chromium.launch({headless:true,...(process.env.PLANB_TEST_BROWSER?{executablePath:process.env.PLANB_TEST_BROWSER}:prefix?{channel:"chromium"}:{}),args:["--disable-background-networking","--disable-component-update"]});
 const page=await browser.newPage({viewport:{width:800,height:700}});
 await page.goto(run.url+"/#/nucleo");
 await page.locator(".nucleo-form textarea").waitFor();
 await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
 const section=page.locator("summary").filter({hasText:"Preparação local · IA, voz e documentos"}).locator("..");
 await section.locator("summary").click();
 await section.getByText("Pastas da instalação",{exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelectorAll("#nucleo-desktop-settings [role=status]").length>=3);
 assert.equal(await section.getByText("Ausente",{exact:true}).count(),3);
 await section.getByRole("button",{name:"Preparar pastas locais"}).click();
 await section.getByText("Disponível",{exact:true}).first().waitFor();
 assert.equal(await section.getByText("Disponível",{exact:true}).count(),3);
 const report=await (await fetch(run.url+"/api/ai-setup")).json();assert.ok(report.folders.every(f=>f.state==="ready"));
 await writeFile(join(dataDir,"Voz","whisper-cli.exe"),"fixture, não executar");
 const pdf=join(dataDir,"Documentos","Poppler","bin","pdftotext.exe");await writeFile(pdf,"fixture, não executar");await chmod(pdf,0o755);
 await section.getByRole("button",{name:"Atualizar diagnóstico"}).click();
 await section.getByText("whisper-cli.exe — Encontrado",{exact:true}).waitFor();
 const refreshed=await (await fetch(run.url+"/api/ai-setup")).json();assert.equal(refreshed.documents.pdfText,true);
 await section.getByText("Motores de documentos",{exact:true}).waitFor();
 assert.ok(await section.getByText("Motor encontrado",{exact:true}).count()>0);
 assert.equal((await (await fetch(run.url+"/api/cards")).json()).length,0);
 console.log("PASS: abertura automática do painel, pastas, atualização de motores e nenhuma inferência real");
}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:3});}
