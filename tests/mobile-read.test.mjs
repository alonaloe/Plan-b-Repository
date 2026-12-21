import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
import {readHistory,setHistoryEnabled,setHistorySync,saveTurn,pendingHistory,turnDigest,archiveText,decodeArchivedTurn,restoreArchivedTurn,textDigest} from "../public/mobile/history.js";
const turn={question:"Projeto de música",text:"Resposta longa. ".repeat(1000),model:"test:local",at:"2026-12-20T12:00:00.000Z",sources:["M1 · Nota"]};
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};}
test("Recuperação móvel: opt-in local, digest, formato, isolamento, dedupe e confirmação sem reenvio",async()=>{
 const s=storage(),record={instance:"pc",source:"Plan-B celular (histórico informado)",text:archiveText(turn),digest:await turnDigest(turn)};
 assert.deepEqual(decodeArchivedTurn(record),turn);assert.equal(decodeArchivedTurn({...record,source:"ChatGPT"}),null);assert.equal(decodeArchivedTurn({...record,text:record.text+" "}),null);
 await assert.rejects(restoreArchivedTurn(s,"pc",record),/Ative/);
 setHistoryEnabled(s,"pc",true);setHistorySync(s,"pc",true);
 await assert.rejects(restoreArchivedTurn(s,"outro",record),/não corresponde/);await assert.rejects(restoreArchivedTurn(s,"pc",{...record,digest:"0".repeat(64)}),/não corresponde/);
 await restoreArchivedTurn(s,"pc",record);await restoreArchivedTurn(s,"pc",record);
 assert.deepEqual(readHistory(s,"pc").turns,[turn]);assert.equal((await pendingHistory(s,"pc")).pending.length,0);
 for(let i=0;i<29;i++)saveTurn(s,"pc",{...turn,question:String(i)});
 const extra={...turn,question:"extra"},r={...record,text:archiveText(extra),digest:await turnDigest(extra)};
 await assert.rejects(restoreArchivedTurn(s,"pc",r),/cheio/);assert.equal(readHistory(s,"pc").turns.length,30);
});
test("HTTP SQLite: pesquisa e leitura separadas, referências por aparelho, íntegra, exclusão e revogação",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-mobile-read-"));let run;
 const engine={models:async()=>[{name:"test:local",size:100}],chat:async()=>{throw Error("IA não deve ser chamada");}};
 try{
  const distDir=join(root,"dist");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir:join(root,"data"),port:0,mobilePort:0,ollama:engine});
  const post=async(url,path,b,status=200,key,origin=url)=>{const r=await fetch(url+path,{method:"POST",headers:{origin,"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:JSON.stringify(b)});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const desktop=(action,b,status=200)=>post(run.url,"/api/mobile-bridge/"+action,{...b,confirmed:true},status);
  const url=(await desktop("start",{origin:""})).localUrl;
  const paired=async opts=>{const p=await desktop("pair",opts);return post(url,"/pair",{code:p.code,name:"Telefone"},201);};
  await desktop("pair",{archiveReadAllowed:"true"},400);
  const capture=await paired({}),chat=await paired({chatModel:"test:local"}),reader=await paired({archiveReadAllowed:true}),other=await paired({archiveReadAllowed:true});
  assert.equal(reader.archiveReadAllowed,true);assert.equal(reader.chatModel,undefined);assert.equal(chat.archiveReadAllowed,undefined);
  await post(url,"/archive-chat",{instance:run.instance,turns:[turn]},200,chat.token);
  const importedText="Histórico geral "+ "texto\n".repeat(20000);
  const imported=await post(run.url,"/api/conversationArchives",{title:"Histórico teste",source:"ChatGPT",text:importedText},201);
  const query={instance:run.instance,query:""};
  await post(url,"/archive-search",query,401);await post(url,"/archive-search",query,403,capture.token);await post(url,"/archive-search",query,403,chat.token);
  await post(url,"/archive-search",query,403,reader.token,"https://wrong.invalid");
  await post(url,"/archive-search",{...query,query:"x"},400,reader.token);
  await post(url,"/archive-search",{...query,instance:"other"},400,reader.token);
  const list=await post(url,"/archive-search",query,200,reader.token);assert.equal(list.items.length,2);
  assert.ok(list.items.every(x=>!Object.hasOwn(x,"text")&&x.preview.length<=180));
  const ref=list.items.find(x=>x.id===imported.id),req={instance:run.instance,id:ref.id,digest:ref.digest};
  await post(url,"/archive-read",req,409,other.token);await post(url,"/archive-read",{...req,digest:"0".repeat(64)},409,reader.token);
  const detail=await post(url,"/archive-read",req,200,reader.token);assert.equal(detail.text,importedText);assert.equal(detail.digest,await textDigest(importedText));assert.equal(decodeArchivedTurn(detail),null);
  const result=await post(url,"/archive-search",{...query,query:"música"},200,reader.token);assert.equal(result.items.length,1);
  await post(url,"/archive-read",req,409,reader.token);
  const mobile=result.items[0],mobileReq={instance:run.instance,id:mobile.id,digest:mobile.digest};
  const read=await post(url,"/archive-read",mobileReq,200,reader.token);assert.deepEqual(decodeArchivedTurn(read),turn);
  const deleted=await fetch(run.url+"/api/conversationArchives/"+mobile.id,{method:"DELETE",headers:{origin:run.url}});assert.equal(deleted.status,200);
  await post(url,"/archive-read",mobileReq,409,reader.token);
  await post(url,"/archive-chat",{instance:run.instance,turns:[turn]},403,reader.token);
  await desktop("revoke",{id:reader.deviceId});await post(url,"/archive-search",query,401,reader.token);
  assert.equal((await fetch(url+"/api/conversationArchives")).status,404);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
