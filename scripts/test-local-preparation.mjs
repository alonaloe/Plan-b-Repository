// Real compiled UI, HTTP/SQLite and filesystem. No real third-party execution.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,rm,writeFile,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createServer} from "node:net";
import {request} from "node:http";
import {EventEmitter} from "node:events";
const prefix=process.env.PLANB_PLAYWRIGHT;
const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B"),temp=await mkdtemp(join(tmpdir(),"pb-prep-browser-")),dataDir=join(temp,"data");
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
const probe=createServer();await new Promise(r=>probe.listen(0,"127.0.0.1",r));const mobilePort=probe.address().port;await new Promise(r=>probe.close(r));
const privateOrigin="https://pc.fixture.ts.net",start=()=>startDesktop({distDir:join(pkg,"dist"),dataDir,port:0,mobilePort,privateProbe:async()=>({state:"ready",origin:privateOrigin}),ollama:{models:async()=>[],chatModels:async()=>[]}});
let run,browser;
async function online(){const r=await fetch(run.url+"/api/desktop-mode",{method:"POST",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify({mode:"online",confirmed:true})});assert.equal(r.status,200);}
try{
 run=await start();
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
 // Real UI and local HTTP fixture; no actual Tailscale or external network.
 await online();await page.reload();
 await page.getByRole("button",{name:"Verificar Tailscale neste PC"}).click();
 await page.getByRole("button",{name:"Ativar ponte verificada"}).click();
 const remember=page.getByLabel("Manter vínculo por 7 dias após reiniciar",{exact:false});
 await remember.waitFor();assert.equal(await remember.isChecked(),false);
 await page.getByLabel("Permitir consultar títulos e prazos",{exact:false}).check();
 assert.equal(await remember.isDisabled(),true);
 await page.getByLabel("Permitir consultar títulos e prazos",{exact:false}).uncheck();
 await remember.check();
 await page.getByRole("button",{name:"Gerar link e código de pareamento"}).click();
 const codeField=page.getByLabel("Código válido por 10 minutos");await codeField.waitFor();
 const payload=JSON.stringify({name:"Telefone de teste",code:await codeField.inputValue()}),url="http://127.0.0.1:"+mobilePort+"/pair";
 const linked=await new Promise((resolve,reject)=>{const req=request(url,{method:"POST",headers:{host:new URL(privateOrigin).host,origin:privateOrigin,"content-type":"application/json","content-length":Buffer.byteLength(payload)}},r=>{const parts=[];r.on("data",c=>parts.push(c));r.on("end",()=>{try{assert.equal(r.statusCode,201);resolve(JSON.parse(Buffer.concat(parts).toString()));}catch(e){reject(e);}});});req.on("error",reject);req.end(payload);});
 assert.equal(linked.persistent,true);
 await run.close();run=await start();await online();await page.goto(run.url+"/#/captura");
 await page.getByText("Vínculo guardado, inativo",{exact:false}).waitFor();
 await page.getByRole("button",{name:"Verificar Tailscale neste PC"}).click();
 page.once("dialog",d=>d.accept());
 await page.getByRole("button",{name:"Ativar e retomar vínculos salvos"}).click();
 await page.getByText("Vínculo ativo",{exact:false}).waitFor();
 await page.getByRole("button",{name:"Desligar ponte e revogar sessões"}).click();
 await page.getByText("Ponte desligada",{exact:true}).waitFor();
 console.log("PASS: controle de escopo, vínculo opt-in, retomada explícita e revogação na interface");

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
 // Alpha 136: a real browser submits one question after an externally
 // available fixture stops. The same prepared server then answers once.
 await run.close();run=null;
 let available=true,launches=0,inferences=0;
 const model={name:"fixture:chat",size:42};
 const localOllama={models:async()=>{if(!available)throw Error("offline");return [model];},chatModels:async()=>localOllama.models(),chat:async({model:chosen})=>{inferences++;assert.equal(chosen,model.name);return {model:chosen,text:"RESPOSTA FICTÍCIA ALPHA 136",truncated:false};}};
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir:join(temp,"demand"),port:0,mobilePort,autoStartDefault:true,ollama:localOllama,localEngineOptions:{findExecutable:()=>join(temp,"fixture-ollama.exe"),portBusy:async()=>false,recoveryPressure:()=>[],spawnProcess:()=>{launches++;available=true;const proc=new EventEmitter();proc.kill=()=>{available=false;proc.emit("exit",0);return true;};return proc;}}});
 await page.setViewportSize({width:800,height:700});await page.goto(run.url+"/#/nucleo");
 await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
 const motor=page.locator("summary").filter({hasText:"Motor de IA local"}).locator("..");
 await motor.locator("summary").click();
 const auto=motor.getByLabel("Preparar Ollama ao abrir e quando necessário no chat");
 await auto.waitFor();assert.equal(await auto.isChecked(),true);
 await motor.getByText("IA conversacional local disponível",{exact:true}).waitFor();
 available=false;
 await motor.getByRole("button",{name:"Detectar IA"}).click();
 await motor.getByText("IA local: Ollama não acessível",{exact:true}).waitFor();
 assert.equal(launches,0);
 await page.getByRole("button",{name:"Voltar à conversa"}).click();
 await page.getByRole("textbox",{name:"Escrever mensagem ao Núcleo"}).fill("Qual é o significado de uma metáfora literária?");
 await page.getByRole("button",{name:"Enviar",exact:true}).click();
 await page.getByText("RESPOSTA FICTÍCIA ALPHA 136",{exact:false}).waitFor();
 assert.equal(launches,1);assert.equal(inferences,1);
 await page.getByRole("button",{name:"Configurações do Núcleo"}).click();
 if(await motor.getAttribute("open")===null)await motor.locator("summary").click();
 await motor.getByText("Motor respondeu após preparação do chat",{exact:false}).waitFor();
 assert.match(await motor.innerText(),/1\/2 tentativas nesta sessão/);
 console.log("PASS: Alpha 136 — recuperação sob demanda antes de uma única consulta simulada no chat real");

}finally{await browser?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:3});}
