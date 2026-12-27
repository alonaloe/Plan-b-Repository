import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {consumePairingFragment,restoreMobileLink,validMobileSession,rememberTarget,captureTarget} from "../public/mobile/pairing.js";
import {deliverPending} from "../public/mobile/queue.js";
import {deliverDocuments} from "../public/mobile/document-queue.js";

test("Link: código válido no fragmento é removido sem persistir, inválido é descartado",()=>{
 const code=randomBytes(16).toString("base64url"),state={existing:true};
 for(const [fragment,expected] of [["#pair="+code,{code}],["#pair="+code+"&extra=x",{code:null}],["#pair=%20",{code:null}],["#section",null]]){
  const updates=[],location={hash:fragment,pathname:"/",search:""};
  assert.deepEqual(consumePairingFragment(location,{state,replaceState(...args){updates.push(args);}}),expected);
  assert.deepEqual(updates,expected?[[state,"","/"]]:[]);
 }
 assert.throws(()=>consumePairingFragment({hash:"#pair="+code,pathname:"/",search:""},{replaceState(){throw Error("history blocked");}}),/blocked/);
});

test("Migração do vínculo e destino não secreto preservado sem sessão, isolamento ao parear outro PC",async()=>{
 const a={token:randomBytes(32).toString("base64url"),instance:randomUUID()},b={...a,instance:randomUUID()};
 const map=new Map([["pb-mobile-session",JSON.stringify(a)]]),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
 assert.equal(validMobileSession(a),true);assert.equal(validMobileSession({...a,instance:"bad"}),false);
 assert.deepEqual(restoreMobileLink(storage),{session:a,lastTarget:a.instance});
 map.delete("pb-mobile-session");let {session,lastTarget}=restoreMobileLink(storage);
 assert.equal(session,null);assert.equal(lastTarget,a.instance);assert.equal(captureTarget(session,lastTarget),a.instance);
 const row={id:randomUUID(),state:"pending",target:captureTarget(session,lastTarget),payload:{text:"fictício"}};
 const doc={id:randomUUID(),target:row.target,document:{name:"teste.txt"}};
 assert.equal(rememberTarget(storage,b.instance),true);
 assert.equal(captureTarget(b,a.instance),b.instance);
 const send=()=>{throw Error("não deve enviar a outra instalação");};
 assert.deepEqual(await deliverPending({rows:[row],session:b,send,update:send}),{sent:0,blocked:1});
 assert.deepEqual(await deliverDocuments({rows:[doc],session:b,send,remove:send}),{sent:0,blocked:1});
 assert.deepEqual(await deliverPending({rows:[row],session:a,send:async()=>({saved:true,captureId:row.id,instance:a.instance}),update:async()=>{}}),{sent:1,blocked:0});
 assert.deepEqual(await deliverDocuments({rows:[doc],session:a,send:async()=>({saved:true,requestId:doc.id,instance:a.instance}),remove:async()=>{}}),{sent:1,blocked:0});
 assert.equal(captureTarget(null,null),null);
 const unavailable={getItem(){throw Error("storage");},setItem(){throw Error("storage");}};
 assert.deepEqual(restoreMobileLink(unavailable),{session:null,lastTarget:null});
 assert.equal(rememberTarget(unavailable,a.instance),false);
});
