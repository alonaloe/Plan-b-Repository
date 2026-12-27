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
 // A real narrow Desktop window shows its local role, not a browser installer.
 await page.setViewportSize({width:390,height:844});
 await page.goto(run.url+"/#/sistema");
 await page.getByText("Plan-B neste dispositivo",{exact:true}).waitFor();
 await page.getByText("Núcleo central neste computador",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Abrir Captura rápida e ponte celular"}).click();
 await page.getByText("Ponte celular",{exact:true}).waitFor();

 // Cloud-shell presentation only: same compiled HTML, private marker removed
 // on this test page, with temporary SQLite fixture and no external traffic.
 const cloud=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
 const web=await cloud.newPage();
 await web.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==run.url)return route.abort();
  if(route.request().isNavigationRequest()){
   const r=await route.fetch();return route.fulfill({response:r,body:(await r.text()).replace(/<meta name="planb-desktop" content="local">/g,"")});
  }
  if(u.pathname==="/api/ping")return route.fulfill({json:{ok:true}});
  return route.continue();
 });
 await web.goto(run.url+"/#/sistema");
 await web.getByText("Plan-B pelo navegador",{exact:true}).waitFor();
 await web.evaluate(()=>{
  const e=new Event("beforeinstallprompt",{cancelable:true});
  Object.assign(e,{prompt:async()=>{},userChoice:Promise.resolve({outcome:"accepted"})});window.dispatchEvent(e);
 });
 await web.getByRole("button",{name:"Instalar o Plan-B neste dispositivo"}).click();
 await web.getByText("Pedido aceito.",{exact:false}).waitFor();
 await web.evaluate(()=>window.dispatchEvent(new Event("appinstalled")));
 await web.waitForFunction(()=>document.querySelector('[data-testid="device-install-status"]')?.textContent.includes("Instalação confirmada pelo navegador."));
 assert.equal(await web.getByRole("button",{name:"Baixar atalho web (.zip)"}).isVisible(),false);
 await cloud.close();
 console.log("PASS: painel universal local e web, tela de 390px e ciclo de instalação simulado");
 console.log("PASS: abertura automática do painel, pastas, atualização de motores e nenhuma inferência real");
}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:3});}
