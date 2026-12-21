import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
import {readHistory,setHistoryEnabled,saveTurn,setHistorySync,pendingHistory,syncHistory,removeConfirmed,turnDigest,archiveText,clearHistory} from "../public/mobile/history.js";
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
const turn={question:"Ideia sobre o projeto 🚀",text:"Resposta extensa. ".repeat(750),model:"test:local",at:"2026-12-20T12:00:00.000Z",sources:["M1 · Nota"]};
test("Sincronização de diálogos: opt-in separado, perda de conexão, recibo inválido, reenvio e limpeza seletiva",async()=>{
 const s=storage(),session={instance:"pc",token:"abc"};setHistoryEnabled(s,"pc",true);saveTurn(s,"pc",turn);let calls=0;
 assert.equal(await syncHistory({storage:s,session,send:()=>{calls++;}}),0);assert.equal(calls,0);
 setHistorySync(s,"pc",true);setHistoryEnabled(s,"other",true);saveTurn(s,"other",turn);
 await assert.rejects(syncHistory({storage:s,session,send:async()=>{throw Error("offline");}}),/offline/);
 await assert.rejects(syncHistory({storage:s,session,send:async()=>({instance:"outro",receipts:[]})}),/Confirmação/);
 assert.equal((await pendingHistory(s,"pc")).pending.length,1);
 await assert.rejects(syncHistory({storage:s,session,send:async()=>({instance:"pc",receipts:[{id:1,digest:"0".repeat(64)}]})}),/Confirmação/);
 const send=async(p,k)=>{assert.equal(p.instance,"pc");assert.equal(k,"abc");return {instance:"pc",receipts:await Promise.all(p.turns.map(async t=>({id:1,digest:await turnDigest(t)})))};};
 assert.equal(await syncHistory({storage:s,session,send}),1);assert.equal(await syncHistory({storage:s,session,send}),0);
 assert.equal(readHistory(s,"pc").turns.length,1);saveTurn(s,"pc",{...turn,question:"Ainda pendente"});
 await removeConfirmed(s,"pc");assert.equal(readHistory(s,"pc").turns[0].question,"Ainda pendente");assert.equal(readHistory(s,"other").turns.length,1);
 await syncHistory({storage:s,session,send:async(p,k)=>{clearHistory(s,"pc");return send(p,k);}});assert.equal(readHistory(s,"pc").turns.length,0);assert.equal(readHistory(s,"pc").syncEnabled,false);
});
test("Sincronização: lote de 5, falha no segundo lote preserva confirmações anteriores e pendências",async()=>{
 const s=storage(),session={instance:"pc",token:"abc"};setHistoryEnabled(s,"pc",true);setHistorySync(s,"pc",true);
 for(let i=0;i<7;i++)saveTurn(s,"pc",{...turn,question:String(i)});
 let n=0;const send=async(p)=>{n++;if(n===2)throw Error("conexão perdida");return {instance:"pc",receipts:await Promise.all(p.turns.map(async(t,i)=>({id:i+1,digest:await turnDigest(t)})))};};
 await assert.rejects(syncHistory({storage:s,session,send}),/conexão perdida/);
 assert.equal((await pendingHistory(s,"pc")).pending.length,2);assert.equal(readHistory(s,"pc").receipts.length,5);
 assert.equal(await syncHistory({storage:s,session,send}),2);assert.equal(readHistory(s,"pc").turns.length,7);
});
test("HTTP SQLite: arquivo de diálogos completo, atomicidade, dedupe após reinício, revogação e nenhuma leitura móvel",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-mobile-sync-"));let run;
 const engine={models:async()=>[{name:"test:local",size:100}],chat:async()=>{throw Error("IA não deve ser chamada");}};
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:engine});run=await start();
  const post=async(url,path,b,status=200,key,origin=url)=>{const r=await fetch(url+path,{method:"POST",headers:{origin,"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:JSON.stringify(b)});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const desktop=(action,b)=>post(run.url,"/api/mobile-bridge/"+action,{...b,confirmed:true});
  let url=(await desktop("start",{origin:""})).localUrl;
  const paired=async opts=>{const code=await desktop("pair",opts);return post(url,"/pair",{code:code.code,name:"Telefone"},201);};
  const capture=await paired({});let chat=await paired({chatModel:"test:local"});
  const payload={instance:run.instance,turns:[turn]};
  await post(url,"/archive-chat",payload,401);await post(url,"/archive-chat",payload,403,capture.token);
  await post(url,"/archive-chat",payload,403,chat.token,"https://wrong.invalid");
  await post(url,"/archive-chat",{...payload,instance:"other"},400,chat.token);
  await post(url,"/archive-chat",{...payload,turns:[turn,{...turn,extra:true}]},400,chat.token);
  await post(url,"/archive-chat",{...payload,turns:Array(6).fill(turn)},400,chat.token);
  assert.equal((await fetch(run.url+"/api/conversationArchives").then(r=>r.json())).length,0);
  const first=await post(url,"/archive-chat",payload,200,chat.token);
  assert.deepEqual(first.receipts,[{id:first.receipts[0].id,digest:await turnDigest(turn),duplicate:false}]);
  const id=first.receipts[0].id;const retrieved=await fetch(run.url+"/api/conversationArchives/"+id).then(r=>r.json());assert.equal(retrieved.text,archiveText(turn));assert.match(retrieved.source,/histórico informado/);
  const search=await fetch(run.url+"/api/conversationArchives?q=projeto").then(r=>r.json());assert.equal(search.length,1);assert.equal(search[0].id,id);
  assert.equal((await fetch(url+"/api/conversationArchives")).status,404);assert.equal((await fetch(url+"/archive-chat")).status,404);
  await desktop("revoke",{id:chat.deviceId});await post(url,"/archive-chat",payload,401,chat.token);
  await run.close();run=await start();url=(await desktop("start",{origin:""})).localUrl;chat=await paired({chatModel:"test:local"});
  const dupe=await post(url,"/archive-chat",payload,200,chat.token);assert.deepEqual(dupe.receipts,[{id,digest:await turnDigest(turn),duplicate:true}]);
  assert.equal((await fetch(run.url+"/api/conversationArchives").then(r=>r.json())).length,1);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
