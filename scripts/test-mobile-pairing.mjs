// Chromium real, IndexedDB, service worker and HTTP/SQLite; only fictitious records.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {createServer} from "node:net";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const prefix=process.env.PLANB_PLAYWRIGHT;
const {chromium}=prefix?await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href):createRequire(import.meta.url)("playwright");
const pkg=resolve(process.env.PLANB_MOBILE_PACKAGE??"desktop-release/Plan-B");
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
const distDir=join(pkg,"dist"),temp=await mkdtemp(join(tmpdir(),"pb-pair-browser-"));
const portProbe=createServer();await new Promise(r=>portProbe.listen(0,"127.0.0.1",r));
const mobilePort=portProbe.address().port;await new Promise((r,j)=>portProbe.close(e=>e?j(e):r()));
let pc,browser,context,page,origin;
async function start(name){
 pc=await startDesktop({distDir,dataDir:join(temp,name),port:0,mobilePort});
 const status=await desktop("start",{origin:""});origin=status.localUrl;
}
async function desktop(action,body){
 const r=await fetch(pc.url+"/api/mobile-bridge/"+action,{method:body?"POST":"GET",headers:{origin:pc.url,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify({...body,confirmed:true})}:{})});
 assert.equal(r.status,200,action+": "+await r.clone().text());return r.json();
}
async function condition(selector,text){await page.waitForFunction(({selector,text})=>document.querySelector(selector)?.textContent.includes(text),{selector,text});}
async function pair(permissions={}){
 const ticket=await desktop("pair",permissions);assert.equal(new URL(ticket.pairingUrl).hash,"#pair="+ticket.code);
 const before=(await desktop("status")).devices.length;
 await page.goto(ticket.pairingUrl);
 await page.waitForFunction(code=>document.querySelector("#code")?.value===code&&!location.hash,ticket.code);
 assert.equal((await desktop("status")).devices.length,before,"Opening link must not pair");
 assert.equal(await page.evaluate(code=>Object.values(localStorage).some(v=>v.includes(code)),ticket.code),false);
 await page.locator("#pair").click();await condition("#connection","PC conectado");
 await page.waitForFunction(()=>!document.querySelector("#pair").disabled);
}
async function clearLink(){
 const device=(await desktop("status")).devices.at(-1);
 await desktop("revoke",{id:device.id});await page.locator("#sync").click();
 await condition("#connection","Sem vínculo · fila do último PC");
 assert.equal(await page.evaluate(()=>localStorage.getItem("pb-mobile-session")),null);
}
async function capture(text,count){
 await page.locator("#text").fill(text);await page.locator("#save").click();
 await condition("#captureStatus","Guardado no aparelho");await condition("#pending",String(count));
}
async function document(name,count){
 await page.locator("#documentFile").setInputFiles({name,mimeType:"text/plain",buffer:Buffer.from("Documento fictício "+name)});
 await page.locator("#saveDocument").click();await condition("#documentCount",String(count)+" documento(s)");
}
async function cards(){return await fetch(pc.url+"/api/quick-capture",{headers:{origin:pc.url}}).then(r=>r.json());}
try{
 await start("pc-a");const instanceA=pc.instance,stableOrigin=origin;
 browser=await chromium.launch({headless:true,...(process.env.PLANB_CHROMIUM?{executablePath:process.env.PLANB_CHROMIUM}:prefix?{channel:"chromium"}:{})});
 context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 page=await context.newPage();page.on("dialog",d=>d.accept());
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await pair();assert.equal(await page.evaluate(()=>localStorage.getItem("pb-mobile-last-instance")),instanceA);
 // Simulate the browser-provided install event, not a real OS installation.
 await page.waitForFunction(()=>!document.querySelector("#installStatus").textContent.includes("Verificando"));
 await page.evaluate(()=>{
  const e=new Event("beforeinstallprompt",{cancelable:true});
  Object.assign(e,{prompt:async()=>{},userChoice:Promise.resolve({outcome:"dismissed"})});window.dispatchEvent(e);
 });
 await page.locator("#installDevice").click();
 await condition("#installResult","Instalação cancelada");
 assert.equal(await page.locator("#installDevice").isHidden(),true);

 await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 await condition("#capabilityStatus","Permissões confirmadas");
 assert.equal(await page.locator('[data-capability="chat"]').isDisabled(),true);
 assert.equal(await page.locator('[data-capability="capture"]').isEnabled(),true);
 // Browser-side stored permission flags are not authority. Reload must confirm actual token scope.
 await page.evaluate(()=>{const saved=JSON.parse(localStorage.getItem("pb-mobile-session"));Object.assign(saved,{chatModel:"forged:model",memoryAllowed:true,voiceAllowed:true,archiveReadAllowed:true,alertsAllowed:true});localStorage.setItem("pb-mobile-session",JSON.stringify(saved));});
 await page.reload();await condition("#capabilityStatus","Permissões confirmadas");
 for(const k of ["chat","memory","voice","archives","alerts"])assert.equal(await page.locator('[data-capability="'+k+'"]').isDisabled(),true);
 assert.equal(await page.locator("#ask").isDisabled(),true);
 assert.equal(await page.locator("#memoryPanel").isHidden(),true);

 await clearLink();
 await capture("Anotação sem vínculo A",1);await document("offline-a.txt",1);
 // Reload the actual cached PWA while network is physically disabled in the browser.
 await context.setOffline(true);await page.reload();await condition("#connection","Sem vínculo · fila do último PC");
 await condition("#pending","1");await page.waitForFunction(()=>!document.querySelector("#installStatus").textContent.includes("Verificando"));await capture("Anotação offline A",2);
 await context.setOffline(false);
 await pc.close();pc=null;await start("pc-a");assert.equal(pc.instance,instanceA);assert.equal(origin,stableOrigin);
 await pair();await condition("#pending","0");await condition("#sent","2");assert.equal((await cards()).length,2);
 await page.locator("#sendDocument").click();await condition("#documentCount","0 documento(s)");
 console.log("PASS: fragment, confirmação manual, offline com reload, reinício SQLite e recuperação das filas");
 await clearLink();await capture("Somente para PC A",1);await document("somente-a.txt",1);
 await pc.close();pc=null;await start("pc-b");assert.notEqual(pc.instance,instanceA);assert.equal(origin,stableOrigin);
 await pair();await condition("#syncStatus","outra instalação");await condition("#pending","1");
 assert.equal((await cards()).length,0);assert.equal(await page.locator("#sendDocument").isDisabled(),true);
 assert.match(await page.locator("#documentRows").innerText(),/Outra instalação/);
 await pc.close();pc=null;await start("pc-a");await pair();await condition("#pending","0");
 await page.locator("#sendDocument").click();await condition("#documentCount","0 documento(s)");
 assert.equal((await cards()).filter(x=>x.card.body==="Somente para PC A").length,1);
 // Independent archive/alert scopes without chat: same universal catalog enables only granted destinations.
 await clearLink();await pair({archiveReadAllowed:true,alertsAllowed:true});await condition("#capabilityStatus","Permissões confirmadas");
 for(const key of ["archives","alerts"])assert.equal(await page.locator('[data-capability="'+key+'"]').isEnabled(),true);
 assert.equal(await page.locator('[data-capability="chat"]').isDisabled(),true);
 await page.locator('[data-capability="archives"]').click();assert.equal(await page.locator("#pcArchiveQuery").evaluate(e=>document.activeElement===e),true);
 await context.setOffline(true);await condition("#capabilityStatus","Aguardando confirmação");
 assert.equal(await page.locator('[data-capability="archives"]').isDisabled(),true);
 assert.equal(await page.locator('[data-capability="capture"]').isEnabled(),true);
 await context.setOffline(false);await condition("#capabilityStatus","Permissões confirmadas");
 const lastDevice=(await desktop("status")).devices.at(-1);
 await desktop("revoke",{id:lastDevice.id});
 await page.locator("#testConnection").evaluate(e=>e.closest("details").open=true);
 await page.locator("#testConnection").click();
 await condition("#connection","Sem vínculo · fila do último PC");
 assert.equal(await page.locator('[data-capability="alerts"]').isDisabled(),true);
 assert.equal(await page.evaluate(()=>localStorage.getItem("pb-mobile-session")),null);
 assert.deepEqual(errors,[]);
 console.log("PASS: escopos confirmados, flags adulteradas rejeitadas na interface, revogação, offline e atalhos");
 console.log("PASS: outra instalação na mesma origem não recebe dados; recuperação de A mantém recibos");
}finally{await context?.close();await browser?.close();await pc?.close();await rm(temp,{recursive:true,force:true});}
