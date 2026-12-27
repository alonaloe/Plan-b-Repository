import {test} from "node:test";
import assert from "node:assert/strict";
import {measureConnection} from "../public/mobile/connection-test.js";
import {createMobileGateway} from "../desktop/mobile-gateway.mjs";
import {mkdtemp,mkdir,writeFile,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const session={token:"synthetic",instance:"pc-test"};
const ok={connected:true,instance:session.instance};
test("Conexão móvel: três verificações vazias e tempos monotônicos, mediana exata",async()=>{
 const times=[0,21,30,35,50,90],calls=[];
 const r=await measureConnection({session,now:()=>times.shift(),send:async (...args)=>{calls.push(args);return ok;}});
 assert.equal(calls.length,3);assert.ok(calls.every(([p,k])=>Object.keys(p).length===0&&k===session.token));
 assert.deepEqual(r,{state:"complete",attempted:3,received:3,failed:0,samples:[21,5,40],minMs:5,medianMs:21,maxMs:40});
});
test("Conexão móvel: falha parcial, indisponibilidade, limitação e vínculo inválido",async()=>{
 let count=0,time=0;const now=()=>time+=10;
 const partial=await measureConnection({session,now,send:async()=>{if(++count===2)throw Error("sem rede");return ok}});
 assert.equal(partial.state,"partial");assert.equal(partial.received,2);assert.equal(partial.failed,1);assert.equal(partial.medianMs,10);
 const none=await measureConnection({session,now,send:async()=>{throw Error("sem rede")}});assert.equal(none.state,"unreachable");assert.equal(none.minMs,null);
 count=0;const limited=await measureConnection({session,now,send:async()=>{if(++count===2)throw Object.assign(Error("wait"),{status:429});return ok}});assert.equal(count,2);assert.equal(limited.state,"rate-limit");assert.equal(limited.received,1);
 for(const [state,response] of [["invalid-instance",{connected:true,instance:"wrong"}],["revoked",null]]){
  count=0;const r=await measureConnection({session,now,send:async()=>{if(++count===1)return ok;if(response)return response;throw Object.assign(Error("expired"),{status:401});}});
  assert.equal(count,2);assert.equal(r.state,state);assert.equal(r.received,0);assert.deepEqual(r.samples,[]);
 }
});
test("Conexão móvel: cancelar ou trocar o vínculo não inicia outra requisição",async()=>{
 const ctl=new AbortController();let count=0;
 const r=await measureConnection({session,signal:ctl.signal,send:async()=>{count++;ctl.abort();return ok}});
 assert.equal(count,1);assert.equal(r.state,"cancelled");assert.equal(r.received,0);
 let current=true;count=0;const changed=await measureConnection({session,isCurrent:()=>current,send:async()=>{count++;current=false;return ok}});
 assert.equal(count,1);assert.equal(changed.state,"cancelled");
 const invalid=await measureConnection({session,now:()=>NaN,send:async()=>ok});assert.equal(invalid.state,"invalid-clock");
});
test("Ponte real HTTP: módulo estático, ligação autenticada somente /check, sem alterar capturas",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-rtt-"));let metaReads=0,time=Date.now();
 const store={meta(k){assert.equal(k,"instance");metaReads++;return session.instance;}};
 const bridge=createMobileGateway({store,distDir:root,port:0,clock:()=>++time});
 try{
  await mkdir(join(root,"mobile"));const script=await readFile(new URL("../public/mobile/connection-test.js",import.meta.url));await writeFile(join(root,"mobile","connection-test.js"),script);
  const {localUrl}=await bridge.start("");const file=await fetch(localUrl+"/connection-test.js");assert.equal(file.status,200);assert.equal(await file.text(),script.toString());
  const {code}=bridge.issue();
  async function post(path,payload,key){const r=await fetch(localUrl+path,{method:"POST",headers:{origin:localUrl,"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:JSON.stringify(payload)});const b=await r.json();if(!r.ok)throw Object.assign(Error(b.error),{status:r.status});return b;}
  const paired=await post("/pair",{name:"Teste",code});
  const before=metaReads;const r=await measureConnection({session:paired,send:(p,k)=>post("/check",p,k)});
  assert.equal(r.state,"complete");assert.equal(r.received,3);assert.equal(metaReads-before,3);
  const d=bridge.status().devices[0];assert.ok(d.lastContact);assert.equal(d.lastSeen,null);assert.equal(d.chatModel,null);
  await assert.rejects(post("/check",{text:"do not send"},paired.token),e=>e.status===400);
  bridge.revoke(d.id);const stopped=await measureConnection({session:paired,send:(p,k)=>post("/check",p,k)});assert.equal(stopped.state,"revoked");assert.equal(stopped.attempted,1);
 }finally{await bridge.stop();await rm(root,{recursive:true,force:true});}
});
test("PWA: diagnóstico recolhido e módulo incluído no cache de assets",async()=>{
 const html=await readFile(new URL("../public/mobile/index.html",import.meta.url),"utf8"),app=await readFile(new URL("../public/mobile/app.js",import.meta.url),"utf8"),sw=await readFile(new URL("../public/mobile/sw.js",import.meta.url),"utf8");
 assert.match(html,/<details class="panel"><summary><strong>Diagnóstico da conexão com o PC/);
 for(const id of ["testConnection","cancelConnectionTest","connectionTestStatus"])assert.ok(html.includes('id="'+id+'"')&&app.includes('$("'+id+'")')||html.includes('id="'+id+'"')&&app.includes('"'+id+'"'));
 assert.match(sw,/planb-mobile-capture-v16/);assert.match(sw,/"\/connection-test.js"/);
 assert.match(app,/post\("\/check",p,k,5000,signal\)/);
});
