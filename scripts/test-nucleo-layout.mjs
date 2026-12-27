import {spawn} from "node:child_process";
import {mkdtemp,readFile,rm,writeFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
const pkg=resolve(process.argv[2]??"desktop-release/Plan-B"), baseline=false;
const candidates=process.platform==="win32"?[process.env["ProgramFiles(x86)"],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean).flatMap(base=>[join(base,"Microsoft","Edge","Application","msedge.exe"),join(base,"Google","Chrome","Application","chrome.exe")]):["/usr/bin/chromium","/usr/bin/google-chrome"];
const browserPath=process.env.PLANB_TEST_BROWSER??candidates.find(existsSync);
assert.ok(browserPath,"No Chromium-compatible browser found for UI test");
const screenshots=resolve("ui-checks");await mkdir(screenshots,{recursive:true});
const temp=await mkdtemp(join(tmpdir(),"planb-layout-"));
const {startDesktop}=await import(pathToFileURL(join(pkg,"desktop/server.mjs")).href);
const run=await startDesktop({distDir:join(pkg,"dist"),dataDir:join(temp,"data"),port:0,mobilePort:0});
const browser=spawn(browserPath,["--headless=new","--no-sandbox","--disable-gpu","--disable-background-networking","--disable-component-update","--no-first-run","--remote-debugging-port=0","--user-data-dir="+join(temp,"browser"),"about:blank"],{stdio:"ignore"});
let ws;
async function until(f,ms=15000){let error;for(let i=0;i<ms/100;i++){try{let r=await f();if(r)return r;}catch(e){error=e;}await sleep(100);}throw new Error("timeout: "+error)}
try{
 const port=await until(async()=>Number((await readFile(join(temp,"browser/DevToolsActivePort"),"utf8")).split("\n")[0]));
 const tab=(await (await fetch("http://127.0.0.1:"+port+"/json/list")).json()).find(x=>x.type==="page");
 ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((ok,bad)=>{ws.onopen=ok;ws.onerror=bad});
 let id=0;const pending=new Map();ws.onmessage=e=>{const r=JSON.parse(e.data);if(r.id&&pending.has(r.id)){const [ok,bad]=pending.get(r.id);pending.delete(r.id);r.error?bad(Error(JSON.stringify(r.error))):ok(r.result);}};
 function call(method,params={}){return new Promise((ok,bad)=>{const i=++id;pending.set(i,[ok,bad]);ws.send(JSON.stringify({id:i,method,params}));})}
 async function ev(expression){const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value}
 await call("Page.enable");
 async function size(width,height){await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});await sleep(200)}
 async function navigate(hash){await call("Page.navigate",{url:run.url+"/"+hash});await until(()=>ev("!!document.querySelector('.nucleo-form textarea')"));await sleep(500)}
 const metrics=()=>ev(`(()=>{let r=s=>{let e=document.querySelector(s);if(!e)return null;let a=e.getBoundingClientRect();return {top:Math.round(a.top),bottom:Math.round(a.bottom),height:Math.round(a.height),width:Math.round(a.width),visible:!!e.getClientRects().length,scroll:e.scrollHeight}};return {viewport:[innerWidth,innerHeight],list:r('.nucleo-list'),composer:r('.nucleo-form textarea'),input:r('.nucleo-input'),settings:r('#nucleo-desktop-settings'),toolbar:r('.nucleo-desktop-toolbar')}})()`);
 async function click(s){await ev(`document.querySelector(${JSON.stringify(s)}).click()`);await sleep(200)}
 async function screenshot(name){const x=await call("Page.captureScreenshot",{format:"png"});await writeFile(join(screenshots,name),Buffer.from(x.data,"base64"))}
 async function check(label){const m=await metrics();console.log(label,JSON.stringify(m));if(baseline)return m;assert.ok(m.composer.visible && m.composer.height>=40 && m.composer.bottom<=m.viewport[1], "composer visible "+label);assert.ok(m.list.height>100 && m.settings.height===0,"room for chat "+label);return m}
 await size(420,680);await navigate("#/central");await until(()=>ev("!!document.querySelector('.fab')"));await click(".fab");await sleep(300);await check("drawer 420x680");
 if(baseline)await screenshot("alpha122-before.png");
 else{
  await screenshot("alpha124-chat.png");
  await ev("document.querySelector('.nucleo-form textarea').focus()");
  await call("Input.insertText",{text:"Rascunho fictício preservado"});
  await click(".nucleo-settings-button");
  const open=await metrics();console.log("settings open",JSON.stringify(open));assert.ok(open.list.height===0&&open.settings.height>100&&open.settings.scroll>open.settings.height&&open.composer.bottom<=680);
  const labels=await ev("Array.from(document.querySelectorAll('#nucleo-desktop-settings summary')).map(e=>e.innerText)");
  for(const label of ["Motor de IA local","Desempenho da IA local","Comparar modelos locais","Claude na nuvem","AutoControl AI","conversas importadas","Preparação local · IA, voz e documentos","IA generativa local","Memória pessoal"])assert.ok(labels.some(x=>x.includes(label)),label);
  await screenshot("alpha124-settings.png");
  await click(".nucleo-settings-button");await check("drawer after settings");assert.equal(await ev("document.querySelector('.nucleo-form textarea').value"),"Rascunho fictício preservado");
  await click(".nucleo-settings-button");await ev("document.querySelector('#nucleo-desktop-settings summary').focus()");await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});await sleep(200);assert.equal(await ev("document.querySelector('.nucleo-settings-button').getAttribute('aria-expanded')"),"false");
  await size(360,620);await check("drawer 360x620");
 }
 await size(1280,760);await navigate("#/nucleo");await until(()=>ev("!!document.querySelector('.mod-nucleo')"));await sleep(250);await check("full 1280x760");
 if(!baseline){await size(360,620);await check("full 360x620");await click(".nucleo-settings-button");const m=await metrics();assert.ok(m.composer.bottom<=620&&m.settings.height>100);console.log("PASS: real compiled UI, draft, separate scrolling, Escape, panels and visible composer");}
 // Exercise the compiled mobile page in the same temporary Desktop, without a real phone or tailnet.
 async function bridge(action,data={}){
  const r=await fetch(run.url+"/api/mobile-bridge/"+action,{method:"POST",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify({confirmed:true,...data})});
  assert.equal(r.status,200,await r.clone().text());return r.json();
 }
 const mobile=await bridge("start",{origin:""}),pair=await bridge("pair");
 await size(390,720);await call("Page.navigate",{url:mobile.localUrl});
 // Wait for the module initialization, not just parsed HTML (the pairing click needs its listener).
 await until(()=>ev("!!document.querySelector('#testConnection') && document.querySelector('#sync').disabled && !document.querySelector('#pair').disabled && document.querySelector('#storageStatus').textContent.startsWith('Interface offline')"),20000);
 await ev(`document.querySelector('#code').value=${JSON.stringify(pair.code)};document.querySelector('#pair').click()`);
 try{await until(()=>ev("document.querySelector('#connection')?.textContent==='PC conectado' && !document.querySelector('#testConnection').disabled"),20000);}
 catch(e){console.log("Mobile pairing diagnostics",await ev("({connection:document.querySelector('#connection')?.textContent,pairStatus:document.querySelector('#pairStatus')?.textContent,syncStatus:document.querySelector('#syncStatus')?.textContent,storageStatus:document.querySelector('#storageStatus')?.textContent})"));throw e;}
 await ev("document.querySelector('#testConnection').closest('details').open=true;document.querySelector('#testConnection').click()");
 await until(()=>ev("document.querySelector('#connectionTestStatus')?.textContent.includes('3/3 confirmações')"));
 const diagnostic=await ev("document.querySelector('#connectionTestStatus').textContent");assert.match(diagnostic,/Conexão confirmada.*mediana.*ms/);
 assert.equal(await ev("document.querySelector('#pending').textContent"),"0");
 console.log("PASS: mobile paired loopback UI, 3/3 confirmations, queue empty (not a real phone or tailnet)");
 await bridge("stop");
}finally{ws?.close();browser.kill();await run.close();await sleep(600);await rm(temp,{recursive:true,force:true,maxRetries:3}).catch(e=>console.warn("Temporary test folder cleanup:",e.code));}
