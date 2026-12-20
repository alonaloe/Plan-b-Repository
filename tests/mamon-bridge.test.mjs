import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
import {parseStatement,statementPreview,reconcile,createAlpacaPaper} from "../desktop/mamon-bridge.mjs";
const csv='\uFEFFid,date,description,amount\r\n001,2026-12-01,"Depósito, teste",100.25\r\n002,2026-12-02,"Compra ""teste""",-25.25\r\n';
test("Extrato CSV: aspas, BOM, hash de ID, conflito e conciliação exata",()=>{
 const rows=parseStatement(csv);assert.equal(rows.length,2);assert.equal(rows[0].description,"Depósito, teste");assert.equal(rows[1].description,'Compra "teste"');assert.equal(rows[0].amountCents,10025);assert.equal(rows[1].amountCents,-2525);assert.match(rows[0].key,/^[a-f0-9]{64}$/);
 const p=statementPreview(1,rows,[]);assert.equal(p.added,2);assert.equal(p.totalCents,7500);
 const q=statementPreview(1,rows,rows.map(r=>({...r,accountId:1})));assert.equal(q.duplicates,2);assert.equal(q.added,0);assert.equal(q.digest,p.digest);
 assert.equal(statementPreview(1,rows,[{...rows[0],accountId:1,amountCents:1}]).conflicts,1);
 assert.equal(reconcile(rows,"2026-12-01","2026-12-02",10000,17500).matched,true);
 assert.equal(reconcile(rows,"2026-12-01","2026-12-02",10000,17499).differenceCents,-1);
 for(const bad of ["date,amount\n2026-12-01,1",csv+"001,2026-12-03,Outra,5",csv+"003,2026-02-30,Erro,1",csv+"003,2026-12-01,Erro,0",csv+'003,2026-12-01,"x,3'])assert.throws(()=>parseStatement(bad));
});
test("Alpaca Paper simulado: GET fixo, sem credenciais na resposta, expiração e falha",async()=>{
 let now=Date.parse("2026-12-20T12:00:00Z"),calls=[],reject=false;
 const alpaca=createAlpacaPaper({clock:()=>now,fetchImpl:async(url,o)=>{calls.push(url);assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.equal(o.headers["APCA-API-KEY-ID"],"PK_TEST12345");assert.equal(o.headers["APCA-API-SECRET-KEY"],"fake_secret_test_123");if(reject)return new Response("secret should never leak",{status:403});if(url.endsWith("/account"))return Response.json({equity:"100000.00",cash:"99900.00",buying_power:"200000",currency:"USD",account_number:"private"});return Response.json([{symbol:"DEMO",qty:"1",market_value:"100",unrealized_pl:"-2",asset_id:"private"}]);}});
 await assert.rejects(alpaca.connect("LIVE_TEST123","fake_secret_test_123"),/Paper/);assert.equal(calls.length,0);
 const r=await alpaca.connect("PK_TEST12345","fake_secret_test_123");assert.equal(r.mode,"paper-read-only");assert.equal(r.positions[0].unrealizedPL,"-2");assert.equal(JSON.stringify(r).includes("private"),false);
 assert.deepEqual(calls,["https://paper-api.alpaca.markets/v2/account","https://paper-api.alpaca.markets/v2/positions"]);assert.equal(alpaca.status().connected,true);
 await alpaca.read();reject=true;await assert.rejects(alpaca.read(),/recusou/);assert.equal(alpaca.status().connected,false);
 reject=false;await alpaca.connect("PK_TEST12345","fake_secret_test_123");now+=3600001;assert.equal(alpaca.status().connected,false);await assert.rejects(alpaca.read(),/Conecte/);
});
test("HTTP/SQLite: importação confirmada, dedupe e backup de extratos; Paper sem ordens",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-mbridge-"));let run;
 const alpaca=createAlpacaPaper({fetchImpl:async(url)=>Response.json(url.endsWith("/account")?{equity:"1000",cash:"1000",buying_power:"1000",currency:"USD"}:[])});
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0,alpaca});
  const call=async(path,method="GET",body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method,headers:{origin,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const account=await call("/api/financeAccounts","POST",{name:"Teste",kind:"ativo",currency:"USD",balanceCents:10000,asOf:"2026-12-01"},201),base="/api/mamon-statement/";
  const body={accountId:account.id,csv},p=await call(base+"preview","POST",body);
  await call(base+"import","POST",{...body,digest:p.digest},400);await call(base+"import","POST",{...body,digest:"wrong",confirmed:true},400);
  await call(base+"import","POST",{...body,digest:p.digest,confirmed:true},403,"https://foreign.example");
  const imported=await call(base+"import","POST",{...body,digest:p.digest,confirmed:true},201);assert.equal(imported.added,2);
  const duplicate=await call(base+"import","POST",{...body,digest:p.digest,confirmed:true},201);assert.equal(duplicate.added,0);
  const changed={...body,csv:csv.replace("100.25","100.26")},conflict=await call(base+"preview","POST",changed);assert.equal(conflict.conflicts,1);await call(base+"import","POST",{...changed,digest:conflict.digest,confirmed:true},409);
  await call("/api/financeMovements","GET",undefined,405);await call("/api/financeAccounts/"+account.id,"DELETE",undefined,409);await call("/api/financeAccounts/"+account.id,"PATCH",{currency:"BRL"},409);
  assert.equal((await call(base+"reconcile","POST",{accountId:account.id,from:"2026-12-01",to:"2026-12-02",openingCents:10000,closingCents:17500})).matched,true);
  await call("/api/desktop-mode","POST",{mode:"online",confirmed:true});
  const paper="/api/alpaca-paper/";await call(paper+"connect","POST",{key:"PK_TEST12345",secret:"fake_secret_test_123"},400);
  await call(paper+"connect","POST",{key:"PK_TEST12345",secret:"fake_secret_test_123",confirmed:true});await call(paper+"orders","POST",{confirmed:true},404);
  const backup=await call("/api/export");assert.equal(backup.financeMovements.length,2);assert.equal(JSON.stringify(backup).includes("fake_secret_test_123"),false);assert.equal(backup.transactions.length,0);
  await run.close();run=await startDesktop({distDir,dataDir,port:0});assert.equal((await call(paper+"status")).connected,false);assert.equal((await call(base+"list","POST",{accountId:account.id})).total,2);
  await call("/api/import","POST",backup);const all=(await call("/api/financeAccounts")).filter(a=>a.name==="Teste");assert.equal(all.length,2);const newAccount=all.find(a=>a.id!==account.id);assert.equal((await call(base+"list","POST",{accountId:newAccount.id})).total,2);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
