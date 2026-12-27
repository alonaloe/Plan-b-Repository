import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {randomUUID} from "node:crypto";
import {createMobileGateway} from "../desktop/mobile-gateway.mjs";
import {mobileCapabilities,parseMobileCapabilities,capabilitySessionPatch,verifyMobileCapabilities,mobileModules,isMobileModuleAllowed} from "../desktop/mobile-capabilities.mjs";
const session={token:"test",instance:"pc"};
const basic=mobileCapabilities({});
const full=mobileCapabilities({chatModel:"test:local",memoryAllowed:true,voiceAllowed:true,archiveReadAllowed:true,alertsAllowed:true});
test("catálogo comum reflete somente permissões e conserva dependências",()=>{
 assert.equal(mobileModules.length,7);
 assert.deepEqual(mobileModules.filter(m=>isMobileModuleAllowed(basic,m.key)).map(m=>m.key),["capture","documents"]);
 assert.ok(mobileModules.every(m=>isMobileModuleAllowed(full,m.key)));
 assert.deepEqual(mobileCapabilities({memoryAllowed:true,voiceAllowed:true,archiveReadAllowed:true,alertsAllowed:true}),{...basic,archives:true,alerts:true});
 for(const value of [null,{...full,token:"secret"},{...full,schema:2},{...full,chatModel:null},{...full,capture:false},{...full,voice:"true"},{...full,chatModel:""}])assert.throws(()=>parseMobileCapabilities(value),/Permissões/);
 assert.deepEqual(capabilitySessionPatch(null),{chatModel:null,memoryAllowed:false,voiceAllowed:false,archiveReadAllowed:false,alertsAllowed:false});
 assert.deepEqual(capabilitySessionPatch(full),{chatModel:"test:local",memoryAllowed:true,voiceAllowed:true,archiveReadAllowed:true,alertsAllowed:true});
});
test("verificação v1: identidade exata, esquema estrito, token não incluído no resultado",async()=>{
 const r=await verifyMobileCapabilities(session,async(p,k)=>{assert.deepEqual(p,{capabilities:1});assert.equal(k,"test");return {connected:true,instance:"pc",capabilities:full};});
 assert.deepEqual(r,{kind:"verified",capabilities:full});
 await assert.rejects(verifyMobileCapabilities(session,async()=>({connected:true,instance:"different",capabilities:full})),/Computador diferente/);
 await assert.rejects(verifyMobileCapabilities(session,async()=>({connected:true,instance:"pc"})),/Permissões/);
});
test("compatibilidade: servidor anterior apenas fila; 401/403/429 não acionam downgrade",async()=>{
 const requests=[];
 const r=await verifyMobileCapabilities(session,async(p)=>{requests.push(p);if(p.capabilities)throw Object.assign(Error("versão antiga"),{status:400});return {connected:true,instance:"pc"};});
 assert.deepEqual(requests,[{capabilities:1},{}]);assert.deepEqual(r,{kind:"legacy",capabilities:null});
 for(const status of [401,403,429,500]){let count=0;await assert.rejects(verifyMobileCapabilities(session,async()=>{count++;throw Object.assign(Error("falha"),{status});}),e=>e.status===status);assert.equal(count,1);}
 await assert.rejects(verifyMobileCapabilities(session,async(p)=>{if(p.capabilities)throw Object.assign(Error("versão antiga"),{status:400});return {connected:true,instance:"wrong"};}),/Computador diferente/);
});
test("HTTP real: inventário limitado por token e origem, sem acessar registros ou motores",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-capability-")),instance=randomUUID();let reads=0;
 const never=()=>{throw Error("Não deveria executar serviço");};
 const bridge=createMobileGateway({store:{meta(k){assert.equal(k,"instance");reads++;return instance;}},distDir:root,port:0,chat:never,searchMemory:never,transcribe:never,alerts:never});
 try{
  const {localUrl:url}=await bridge.start("");
  const post=async(path,payload,token,origin=url,status=200)=>{const r=await fetch(url+path,{method:"POST",headers:{origin,"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},body:JSON.stringify(payload)});assert.equal(r.status,status,await r.clone().text());if(status===200)assert.equal(r.headers.get("cache-control"),"no-store");return r.json();};
  const pair=async(ticket,name)=>post("/pair",{code:ticket.code,name},null,url,201);
  const a=await pair(bridge.issue(),"Somente fila"),b=await pair(bridge.issue("test:local",true,true,true,true),"Completo");
  await post("/check",{capabilities:1},null,url,401);
  await post("/check",{capabilities:1},a.token,"https://wrong.invalid",403);
  for(const invalid of [{capabilities:2},{capabilities:true},{capabilities:1,query:"dados"},{capabilities:"1"}])await post("/check",invalid,a.token,url,400);
  const before=reads;
  const minimal=await post("/check",{capabilities:1},a.token);
  const allowed=await post("/check",{capabilities:1},b.token);
  assert.deepEqual(minimal,{connected:true,instance,capabilities:basic});assert.deepEqual(allowed,{connected:true,instance,capabilities:full});
  assert.deepEqual(await post("/check",{},a.token),{connected:true,instance});
  assert.equal(reads-before,3);assert.ok(bridge.status().devices.every(d=>d.lastSeen===null&&d.lastContact));
  assert.equal((await fetch(url+"/check")).status,404);
  bridge.revoke(b.deviceId);await post("/check",{capabilities:1},b.token,url,401);
  assert.deepEqual((await post("/check",{capabilities:1},a.token)).capabilities,basic);
 }finally{await bridge.stop();await rm(root,{recursive:true,force:true});}
});
