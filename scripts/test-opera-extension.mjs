// Real Chromium extension integration, temporary browser profile and database.
// Use the pinned Playwright-bundled Chromium (branded browsers may disable side-loading).
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {selectionFromPage,draftFromSelection} from "../extension/opera/shared.mjs";
const prefix=process.env.PLANB_PLAYWRIGHT;
assert.ok(prefix,"Set PLANB_PLAYWRIGHT to the isolated Playwright installation");
const {chromium}=await import(pathToFileURL(join(prefix,"node_modules/playwright/index.mjs")).href);
const pkg=resolve("desktop-release/Plan-B"),ext=join(pkg,"dist","opera-extension"),temp=await mkdtemp(join(tmpdir(),"planb-opera-ci-"));
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
let run,context;
try{
 run=await startDesktop({distDir:join(pkg,"dist"),dataDir:join(temp,"data"),port:4187,mobilePort:0});
 assert.equal(run.url,"http://127.0.0.1:4187");
 const credentials={username:"test-owner",password:"fictitious-test-128-password"};
 const localPost=(path,body,cookie="")=>fetch(run.url+path,{method:"POST",headers:{origin:run.url,"content-type":"application/json",cookie},body:JSON.stringify(body)});
 const setup=await localPost("/api/owner-access/setup",{...credentials,confirmed:true});assert.equal(setup.status,200);
 const ownerCookie=setup.headers.get("set-cookie").split(";")[0];
 context=await chromium.launchPersistentContext(join(temp,"browser"),{...(process.env.PLANB_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLANB_CHROMIUM_EXECUTABLE}:{channel:"chromium"}),headless:true,args:["--disable-extensions-except="+ext,"--load-extension="+ext,"--no-proxy-server","--host-resolver-rules=MAP chatgpt.com ~NOTFOUND"]});
 const worker=context.serviceWorkers()[0]??await context.waitForEvent("serviceworker",{timeout:20000});
 const extensionId=new URL(worker.url()).hostname;
 assert.match(extensionId,/^[a-p]{32}$/);
 await context.route("https://example.com/planb-fixture**",route=>route.fulfill({status:200,contentType:"text/html; charset=utf-8",body:'<html><head><meta charset="utf-8"></head><body><p id="selection">Trecho fictício para o Hub</p><textarea id="editable">não capturar</textarea></body></html>'}));
 const source=await context.newPage();
 const sourceUrl="https://example.com/planb-fixture?secret=fictitious#fragment";
 await source.goto(sourceUrl);
 await source.evaluate(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector("#selection"));getSelection().removeAllRanges();getSelection().addRange(r);});
 const snapshot=await source.evaluate(selectionFromPage);
 const draft=draftFromSelection(snapshot,sourceUrl);
 assert.equal(draft,"Origem: https://example.com/planb-fixture\n\nTrecho fictício para o Hub");
 console.log("PASS: selected text and sanitized address in synthetic HTTPS page");
 await source.locator("#editable").focus();assert.equal((await source.evaluate(selectionFromPage)).blocked,true);
 // The direct extension tab simulates a popup's reviewed editable input. No test-only host grants.
 // The activeTab grant on the real Opera toolbar remains a physical acceptance test.
 const popup=await context.newPage();
 await popup.goto("chrome-extension://"+extensionId+"/popup.html");
 async function handoff(){
  await popup.bringToFront();
  await popup.locator("#draft").fill(draft);
  const [review]=await Promise.all([context.waitForEvent("page",{timeout:20000}),popup.locator("#send").click()]);
  await review.waitForURL(run.url+"/extension-capture.html",{timeout:20000});
  await review.waitForFunction(expected=>document.querySelector("#capture")?.value===expected,draft,{timeout:20000});
  return review;
 }
 let review=await handoff();console.log("PASS: extension popup opens and fills local review");
 const before=await (await localPost("/api/capture-hub/list",{state:"pendente"},ownerCookie)).json();
 assert.equal(before.total,0,"Extension handoff must not store automatically");
 await review.locator("#save").click();
 await review.locator("#status").filter({hasText:"Acesso bloqueado"}).waitFor({timeout:15000});
 assert.equal(await review.locator("#capture").inputValue(),draft);
 const unlock=await review.evaluate(async credentials=>{const r=await fetch("/api/owner-access/unlock",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(credentials)});return r.status;},credentials);
 assert.equal(unlock,200);
 await review.locator("#save").click();
 await review.locator("#status").filter({hasText:"Salvo no Hub"}).waitFor({timeout:15000});
 assert.equal(await review.locator("#capture").inputValue(),"");
 const saved=await (await localPost("/api/capture-hub/list",{state:"pendente"},ownerCookie)).json();
 // Unlock can replace session; use the browser's authenticated API if needed.
 const hub=saved.items??await review.evaluate(async()=>{const r=await fetch("/api/capture-hub/list",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({state:"pendente"})});return (await r.json()).items;});
 assert.equal(hub.length,1);assert.equal(hub[0].text,draft);assert.equal(hub[0].importOrigin,"Extensão Opera · Plan-B");
 await review.close();review=await handoff();
 await review.locator("#save").click();
 await review.locator("#status").filter({hasText:"Já existente no Hub"}).waitFor({timeout:15000});
 const count=await review.evaluate(async()=>{const r=await fetch("/api/capture-hub/list",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({state:"pendente"})});return (await r.json()).total;});
 assert.equal(count,1);
 console.log("PASS: packaged Chromium MV3 popup/worker -> local review, no automatic write, owner lock, receipt, duplicate, selected-text helper with synthetic HTTPS page.");
 // Alpha 146: fixture-only conversation, not a real ChatGPT account or history.
 const link="https://chatgpt.com/g/g-p-fictitious-planb/c/11111111-2222-3333-4444-555555555555";
 // The fixture must never contact the live ChatGPT service. Block it both via DNS
 // (including browser-followed redirects) and via Playwright. Verify the actual
 // browser navigation request instead of assuming interception of redirected URLs.
 await context.route("https://chatgpt.com/**",route=>route.abort("blockedbyclient"));
 // Simulate the toolbar handoff message from the extension's actual popup page.
 // activeTab permission and click on branded Opera toolbar remain physical checks.
 const sendLink=expected=>popup.evaluate(async url=>chrome.runtime.sendMessage({type:"conversation",url}),expected);
 assert.deepEqual(await sendLink("https://chatgpt.com/share/invalid"),{ok:false});
 const [workspace,response]=await Promise.all([context.waitForEvent("page",{timeout:20000}),sendLink(link)]);
 assert.equal(response.ok,true);
 await workspace.waitForURL(run.url+"/chatgpt-workspace.html",{timeout:20000});
 await workspace.waitForFunction(expected=>document.querySelector("#conversation-url")?.value===expected,link,{timeout:20000});
 const getState=()=>workspace.evaluate(async()=>await (await fetch("/api/chatgpt-continuity",{cache:"no-store"})).json());
 assert.deepEqual(await getState(),{url:null,revision:null},"Extension must not write the link automatically");
 await workspace.locator("#save").click();
 await workspace.locator("#status").filter({hasText:"Vínculo salvo"}).waitFor({timeout:15000});
 assert.equal((await getState()).url,link);
 // Native/private navigation route verifies the current revision and sends no referrer.
 const activation=await workspace.locator("#open").getAttribute("href");
 const [thread,redirectRequest]=await Promise.all([
  context.waitForEvent("page",{timeout:20000}),
  context.waitForEvent("request",{predicate:r=>r.isNavigationRequest()&&r.url()===link,timeout:20000}),
  workspace.locator("#open").click()
 ]);
 const first=redirectRequest.redirectedFrom();
 assert.equal(first?.url(),run.url+activation);
 const redirectResponse=await first.response();
 assert.equal(redirectResponse?.status(),303);
 assert.equal(await redirectResponse.headerValue("location"),link);
 assert.equal(await redirectResponse.headerValue("referrer-policy"),"no-referrer");
 assert.equal(await redirectRequest.headerValue("referer"),null);
 console.log("PASS: browser requested exact fictional thread after HTTP 303, without Referer; destination blocked from real network.");
 await thread.close();
 await workspace.reload();await workspace.locator("#open").waitFor({state:"visible"});
 assert.equal((await getState()).url,link);
 assert.equal(await workspace.locator("#linked-state").textContent(),link);
 // Lock must block even a previously obtained navigation URL.
 const previous=await workspace.locator("#open").getAttribute("href");
 assert.equal(await workspace.evaluate(async()=>{const r=await fetch("/api/owner-access/lock",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({confirmed:true})});return r.status;}),200);
 assert.equal(await workspace.evaluate(async p=>(await fetch(p,{redirect:"manual"})).status,previous),401);
 await workspace.locator("#refresh").click();
 await workspace.locator("#status").filter({hasText:"Acesso bloqueado"}).waitFor({timeout:15000});
 assert.equal(await workspace.locator("#open").isVisible(),false);
 // Pin again while locked: draft is retained until this browser unlocks and explicitly confirms.
 const [locked,lockedResponse]=await Promise.all([context.waitForEvent("page",{timeout:20000}),sendLink(link)]);
 assert.equal(lockedResponse.ok,true);
 await locked.waitForURL(run.url+"/chatgpt-workspace.html");
 await locked.waitForFunction(expected=>document.querySelector("#conversation-url")?.value===expected,link);
 assert.equal(await locked.locator("#save").isDisabled(),true);
 assert.equal(await locked.evaluate(async credentials=>(await fetch("/api/owner-access/unlock",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(credentials)})).status,credentials),200);
 await locked.locator("#refresh").click();await locked.locator("#open").waitFor({state:"visible"});
 assert.equal(await locked.locator("#conversation-url").inputValue(),link);
 locked.once("dialog",dialog=>dialog.accept());
 await locked.locator("#remove").click();
 await locked.locator("#status").filter({hasText:"Vínculo removido"}).waitFor({timeout:15000});
 assert.equal(await locked.locator("#open").isVisible(),false);
 console.log("PASS: Alpha 146 — link privado fictício do projeto, extensão MV3 -> revisão explícita, persistência, navegador inicia navegação para destino exato sem referer (rede externa bloqueada), bloqueio, desbloqueio e remoção local. Sem login ChatGPT ou Opera real.");

}finally{await context?.close();await run?.close();await rm(temp,{recursive:true,force:true,maxRetries:3}).catch(()=>{});}
