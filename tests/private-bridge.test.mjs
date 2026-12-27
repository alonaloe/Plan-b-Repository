import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:net";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {classifyPrivateBridge,createTailscaleProbe} from "../desktop/mobile-gateway.mjs";
import {startDesktop} from "../desktop/server.mjs";

const host="pc-demo.tail-example.ts.net",origin="https://"+host;
const status={BackendState:"Running",Self:{DNSName:host+".",Online:true},Peer:{"private-peer":"not returned"}};
const config=(port=4190)=>({TCP:{"443":{HTTPS:true}},Web:{[host+":443"]:{Handlers:{"/":{Proxy:"http://127.0.0.1:"+port}}}}});
test("Tailscale: valida apenas Serve HTTPS dedicado, sem Funnel nem configuração desconhecida",()=>{
 assert.deepEqual(classifyPrivateBridge(status,config()),{state:"ready",origin});
 assert.deepEqual(classifyPrivateBridge(status,{}),{state:"not-configured",origin,command:"tailscale serve --bg --https=443 http://127.0.0.1:4190"});
 assert.equal(classifyPrivateBridge(status,{...config(),AllowFunnel:{[host+":443"]:true}}).state,"public-funnel");
 assert.equal(classifyPrivateBridge(status,{...config(),Foreground:{session:config()}}).state,"unverified");
 assert.equal(classifyPrivateBridge(status,config(4187)).state,"conflict");
 assert.equal(classifyPrivateBridge(status,config(),4187).state,"invalid-port");
 assert.equal(classifyPrivateBridge(status,{...config(),Web:{[host+":443"]:{Handlers:{"/":{Proxy:"http://127.0.0.1:4190"},"/admin":{Proxy:"http://127.0.0.1:4187"}}}}}).state,"conflict");
 assert.equal(classifyPrivateBridge({...status,BackendState:"Stopped"},{}).state,"not-connected");
 assert.equal(classifyPrivateBridge({...status,Self:{DNSName:"x.example.com"}},{}).state,"not-connected");
});
test("Tailscale: somente comandos de leitura fixos e diagnóstico sem dados brutos",async()=>{
 const calls=[];const probe=createTailscaleProbe({run:async args=>{calls.push(args);return JSON.stringify(args[0]==="status"?status:config());}});
 assert.deepEqual(await probe(4190),{state:"ready",origin});assert.deepEqual(calls,[["status","--json"],["serve","status","--json"]]);
 assert.equal((await createTailscaleProbe({run:async()=>{throw Object.assign(Error("private"),{code:"ENOENT"});}})(4190)).state,"not-installed");
 assert.equal((await createTailscaleProbe({run:async()=>"<invalid>"})(4190)).state,"unverified");
});
test("Desktop: ativação verificada exige online, recusa Funnel, para e revoga ao mudar rota",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-bridge-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const socket=createServer();await new Promise(resolve=>socket.listen(0,"127.0.0.1",resolve));const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
 let run,serve=config(port),cookie="";
 const privateProbe=createTailscaleProbe({run:async args=>JSON.stringify(args[0]==="status"?status:serve)});
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:port,privateProbe,bridgeVerifyIntervalMs:40});
  async function req(path,b,code=200){const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json",...(cookie?{cookie}:{})},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());if(r.headers.has("set-cookie"))cookie=r.headers.get("set-cookie").split(";")[0];return r.json();}
  const base="/api/mobile-bridge/",confirmed={confirmed:true};
  assert.equal((await req(base+"diagnostics")).state,"ready");
  await req(base+"start-verified",confirmed,409);
  await req("/api/desktop-mode",{mode:"online",confirmed:true});
  serve={...config(port),AllowFunnel:{[host+":443"]:true}};
  await req(base+"start-verified",confirmed,409);
  serve=config(port);const started=await req(base+"start-verified",confirmed);
  assert.equal(started.verification,"verified");assert.equal(started.phoneUrl,origin);
  await req(base+"pair",confirmed);
  assert.ok((await req(base+"status")).pairExpiresAt);
  serve={...config(port),AllowFunnel:{[host+":443"]:true}};
  let stopped;
  for(let i=0;i<50;i++){await new Promise(r=>setTimeout(r,30));stopped=await req(base+"status");if(!stopped.enabled)break;}
  assert.equal(stopped.enabled,false);assert.equal(stopped.verifyFailure,"public-funnel");assert.equal(stopped.pairExpiresAt,null);
  serve=config(port);await req(base+"start-verified",confirmed);
  await req("/api/desktop-mode",{mode:"offline",confirmed:true});assert.equal((await req(base+"status")).enabled,false);
  const manual=await req(base+"start",{...confirmed,origin:""});assert.equal(manual.verification,null);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Tailscale: configura apenas a rota vazia com argumentos fixos e verifica de novo",async()=>{
 const {createTailscaleSetup}=await import("../desktop/mobile-gateway.mjs");
 let serve={},calls=[];
 const setup=createTailscaleSetup({run:async args=>{
  calls.push(args);
  if(args[0]==="status")return JSON.stringify(status);
  if(args[1]==="status")return JSON.stringify(serve);
  serve=config();return "";
 }});
 assert.deepEqual(await setup(4190),{state:"ready",origin});
 assert.deepEqual(calls,[["status","--json"],["serve","status","--json"],["serve","--bg","--https=443","http://127.0.0.1:4190"],["status","--json"],["serve","status","--json"]]);
 for(const existing of [config(4187),{...config(),AllowFunnel:{[host+":443"]:true}},{Services:{test:{}}},config()]){
  serve=existing;calls=[];
  await setup(4190);
  assert.deepEqual(calls,[["status","--json"],["serve","status","--json"]]);
 }
 serve={};calls=[];
 await assert.rejects(setup(4190,()=>false),/cancelada/);
 assert.equal(calls.length,2);
 const failed=createTailscaleSetup({run:async args=>{
  if(args[0]==="status")return JSON.stringify(status);
  if(args[1]==="status")return "{}";
  throw Error("secret account URL");
 }});
 assert.deepEqual(await failed(4190),{state:"setup-failed",origin,command:"tailscale serve --bg --https=443 http://127.0.0.1:4190"});
});
test("Desktop: configurar Serve não ativa ponte, bloqueia offline e concorrência, exige nova ativação",async()=>{
 const {createTailscaleSetup}=await import("../desktop/mobile-gateway.mjs");
 const root=await mkdtemp(join(tmpdir(),"pb-setup-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const socket=createServer();await new Promise(resolve=>socket.listen(0,"127.0.0.1",resolve));const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
 let run,serve={},release,entered,hold,commands=0;
 const runner=async args=>{
  if(args[0]==="status")return JSON.stringify(status);
  if(args[1]==="status")return JSON.stringify(serve);
  assert.deepEqual(args,["serve","--bg","--https=443","http://127.0.0.1:"+port]);
  commands++;entered?.();if(hold)await hold;serve=config(port);return "";
 };
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:port,privateProbe:createTailscaleProbe({run:runner}),privateSetup:createTailscaleSetup({run:runner})});
  const base="/api/mobile-bridge/",confirmed={confirmed:true};
  async function req(path,b,code=200){const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
  await req(base+"configure-private",confirmed,409);
  await req("/api/desktop-mode",{mode:"online",confirmed:true});
  await req(base+"configure-private",{...confirmed,command:"funnel"},400);
  assert.equal(commands,0);
  hold=new Promise(r=>release=r);const waiting=new Promise(r=>entered=r);
  const configuring=req(base+"configure-private",confirmed,409);await waiting;
  await req(base+"configure-private",confirmed,409);await req(base+"start-verified",confirmed,409);
  await req("/api/desktop-mode",{mode:"offline",confirmed:true});release();await configuring;
  assert.equal((await req(base+"status")).enabled,false);
  hold=null;entered=null;serve={};await req("/api/desktop-mode",{mode:"online",confirmed:true});
  assert.equal((await req(base+"configure-private",confirmed)).state,"ready");
  assert.equal(commands,2);
  assert.equal((await req(base+"status")).enabled,false);
  assert.equal((await req(base+"start-verified",confirmed)).verification,"verified");
  await req(base+"configure-private",confirmed,409);
 }finally{release?.();await run?.close();await rm(root,{recursive:true,force:true});}
});
