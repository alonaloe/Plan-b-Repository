import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {randomUUID,createHash} from "node:crypto";
import {createServer} from "node:net";
import {request} from "node:http";
import {startDesktop} from "../desktop/server.mjs";
import {createMobileGateway} from "../desktop/mobile-gateway.mjs";
import {createMobileLinkRegistry,LINK_LIFETIME_MS} from "../desktop/mobile-links.mjs";
const origin="https://pc.example.ts.net",host=new URL(origin).host;
async function portAvailable(){const s=createServer();await new Promise(r=>s.listen(0,"127.0.0.1",r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function post(url,path,b,code=200,key,external=false){
 // Raw HTTP client is required for a proxy-host fixture: fetch normalizes Host.
 const payload=JSON.stringify(b),headers={origin:external?origin:url,...(external?{host}:{}),"content-type":"application/json","content-length":Buffer.byteLength(payload),...(key?{authorization:"Bearer "+key}:{})};
 const r=await new Promise((resolve,reject)=>{const req=request(url+path,{method:"POST",headers},res=>{const chunks=[];res.on("data",c=>chunks.push(c));res.on("end",()=>resolve({status:res.statusCode,text:Buffer.concat(chunks).toString()}));});req.on("error",reject);req.end(payload);});
 assert.equal(r.status,code,r.text);return JSON.parse(r.text);
}
test("registry: strict instance, hashes only, invalid records and redirected files rejected",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-links-reg-")),instance=randomUUID(),file=join(root,"mobile-links-v1.json");
 try{
  const reg=createMobileLinkRegistry({dataDir:root,instance});assert.deepEqual(reg.read(),[]);
  const createdAt=Date.now(),row={id:randomUUID(),name:"Celular",hash:"a".repeat(64),createdAt,expiresAt:createdAt+LINK_LIFETIME_MS,origin,port:4190};
  reg.write([row]);assert.deepEqual(reg.read(),[row]);
  for(const bad of [{...row,token:"secret"},{...row,origin:"https://public.example"},{...row,expiresAt:createdAt+LINK_LIFETIME_MS+1},{...row,hash:"bad"}])assert.throws(()=>reg.write([bad]),/inválido/);
  assert.throws(()=>createMobileLinkRegistry({dataDir:root,instance:randomUUID()}).read(),/inválido/);
  await writeFile(file,"corrupt");assert.throws(()=>reg.read());assert.throws(()=>reg.write([]));assert.equal(await readFile(file,"utf8"),"corrupt");
  if(process.platform!=="win32"){
   await rm(file);const outside=join(root,"outside");await writeFile(outside,"private");await symlink(outside,file);assert.throws(()=>reg.read());assert.throws(()=>reg.write([]));assert.equal(await readFile(outside,"utf8"),"private");
  }
 }finally{await rm(root,{recursive:true,force:true});}
});
test("Desktop: durable capture-only token survives process shutdown and explicit verified resume, gets revoked offline",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-links-desktop-")),distDir=join(root,"dist"),dataDir=join(root,"data"),port=await portAvailable();let run;
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,mobilePort:port,privateProbe:async()=>({state:"ready",origin}),bridgeVerifyIntervalMs:60000});
  const desktop=(path,b,code=200)=>post(run.url,"/api/mobile-bridge/"+path,{confirmed:true,...b},code);
  const online=()=>post(run.url,"/api/desktop-mode",{confirmed:true,mode:"online"});
  run=await start();await online();let state=await desktop("start",{origin:""});
  await desktop("pair",{remember:true},400);
  await desktop("stop",{});state=await desktop("start-verified",{});assert.equal(state.verification,"verified");
  for(const flags of [{archiveReadAllowed:true},{alertsAllowed:true},{chatModel:"test:local"}])await desktop("pair",{remember:true,...flags},400);
  const ticket=await desktop("pair",{remember:true});assert.equal(ticket.remember,true);
  await post(state.localUrl,"/pair",{name:"Telefone",code:ticket.code},403); // no durable credential over ordinary loopback
  const linked=await post(state.localUrl,"/pair",{name:"Telefone",code:ticket.code},201,null,true);assert.equal(linked.persistent,true);
  const secret=linked.token,instance=run.instance,deviceId=linked.deviceId;
  const raw=await readFile(join(dataDir,"mobile-links-v1.json"),"utf8");assert.ok(!raw.includes(secret));assert.ok(raw.includes(createHash("sha256").update(secret).digest("hex")));
  await post(state.localUrl,"/check",{},401,secret,false);
  assert.equal((await post(state.localUrl,"/check",{capabilities:1},200,secret,true)).capabilities.chatModel,null);
  await post(state.localUrl,"/archive-search",{instance,query:""},403,secret,true);
  const capture={captureId:randomUUID(),category:"Ideia",text:"Teste durável",audio:null,confirmed:true};
  // Capture requests use normalized fixed payload, without owner-confirmation fields.
  delete capture.confirmed;
  await post(state.localUrl,"/capture",capture,201,secret,true);
  await run.close();run=null;
  run=await start();assert.equal(run.instance,instance);
  let status=await fetch(run.url+"/api/mobile-bridge/status").then(r=>r.json());assert.equal(status.enabled,false);assert.equal(status.devices[0].active,false);assert.ok(!JSON.stringify(status).includes(secret));
  await online();state=await desktop("start-verified",{resumeSaved:true});assert.equal(state.devices[0].active,true);
  assert.deepEqual(await post(state.localUrl,"/check",{},200,secret,true),{connected:true,instance});
  await post(state.localUrl,"/capture",capture,200,secret,true);
  await post(run.url,"/api/desktop-mode",{confirmed:true,mode:"offline"});
  assert.deepEqual((await fetch(run.url+"/api/mobile-bridge/status").then(r=>r.json())).devices,[]);
  await run.close();run=null;run=await start();await online();state=await desktop("start-verified",{resumeSaved:true});await post(state.localUrl,"/check",{},401,secret,true);
  assert.equal(JSON.parse(await readFile(join(dataDir,"mobile-links-v1.json"),"utf8")).rows.length,0);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
test("expiration, no automatic resume, durable individual revocation and changed route",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-links-exp-")),instance=randomUUID(),port=await portAvailable();let wall=Date.now(),bridge,route=origin;
 const reg=createMobileLinkRegistry({dataDir:root,instance});const make=()=>createMobileGateway({store:{meta:()=>instance},distDir:root,port,clock:()=>wall,linkRegistry:reg,privateProbe:async()=>({state:"ready",origin:route}),verifyIntervalMs:60000});
 try{
  bridge=make();let state=await bridge.startVerified();const ticket=bridge.issue(null,false,false,false,false,true);const linked=await post(state.localUrl,"/pair",{name:"A",code:ticket.code},201,null,true);
  await bridge.stop({preserveSaved:true});bridge=make();state=await bridge.startVerified();assert.equal(state.devices[0].active,false);await post(state.localUrl,"/check",{},401,linked.token,true);
  await bridge.stop({preserveSaved:true});bridge=make();state=await bridge.startVerified(true);await post(state.localUrl,"/check",{},200,linked.token,true);
  bridge.revoke(linked.deviceId);assert.deepEqual(reg.read(),[]);await post(state.localUrl,"/check",{},401,linked.token,true);
  const b=await post(state.localUrl,"/pair",{name:"B",code:bridge.issue(null,false,false,false,false,true).code},201,null,true);
  wall+=LINK_LIFETIME_MS;await post(state.localUrl,"/check",{},401,b.token,true);assert.equal(bridge.status().devices.length,0);
  const c=await post(state.localUrl,"/pair",{name:"C",code:bridge.issue(null,false,false,false,false,true).code},201,null,true);
  await bridge.stop({preserveSaved:true});bridge=make();route="https://different.example.ts.net";state=await bridge.startVerified(true);assert.equal(state.devices.length,0);assert.deepEqual(reg.read(),[]);assert.ok(c.token);
 }finally{await bridge?.stop();await rm(root,{recursive:true,force:true});}
});
test("failure to persist a revocation blocks the token without pretending the old disk grant was erased",async()=>{
 const instance=randomUUID(),port=await portAvailable();let rows=[],broken=false;
 const reg={read:()=>rows,write:r=>{if(broken)throw Error("disk fault");rows=r;}};
 const bridge=createMobileGateway({store:{meta:()=>instance},distDir:".",port,linkRegistry:reg,privateProbe:async()=>({state:"ready",origin}),verifyIntervalMs:60000});
 try{
  const state=await bridge.startVerified(),ticket=bridge.issue(null,false,false,false,false,true);
  const d=await post(state.localUrl,"/pair",{name:"A",code:ticket.code},201,null,true);broken=true;
  assert.throws(()=>bridge.revoke(d.deviceId),/Não foi possível gravar/);
  await post(state.localUrl,"/check",{},401,d.token,true);
  assert.equal(bridge.status().persistence,"unavailable");assert.equal(rows.length,1);
  await assert.rejects(bridge.stop(),/Armazenamento de vínculos indisponível/);
  assert.equal(bridge.status().enabled,false);
 }finally{await bridge.stop({preserveSaved:true});}
});
