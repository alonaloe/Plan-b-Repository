import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {catalog,moneyInput,summarize,estimateAnnual,compound,freshness} from "../src/mamon.ts";
import {startDesktop} from "../desktop/server.mjs";
const observation={productId:"BANK_PLUS",name:"Exemplo fictício",currency:"USD",apyBps:470,feeMonthlyCents:1000,capCents:2000000,fallbackBps:330,promoMonths:12,observedOn:"2026-12-18",validUntil:"2026-12-20",eligibility:"unknown",sourceUrl:"https://example.test/rates",notes:"fixture"};
test("Mamon: taxas por faixa, promoção, mensalidade, cenários negativos, moedas e validade",()=>{
 assert.equal(moneyInput("1000,05"),100005);for(const v of ["-1","1e3","1.234,56","","1.123","Infinity"])assert.equal(moneyInput(v),null);
 assert.equal(estimateAnnual(100000,observation).netCents,-7300);
 assert.equal(estimateAnnual(2000000,observation).netCents,82000);
 assert.equal(estimateAnnual(3000000,observation).netCents,115000);
 assert.equal(estimateAnnual(100000,{...observation,apyBps:440,feeMonthlyCents:0,capCents:null,promoMonths:6}).netCents,3849);
 assert.deepEqual(compound(100000,0,400,1),{balance:104000,deposited:100000,gain:4000});
 assert.deepEqual(compound(100000,10000,0,1),{balance:220000,deposited:220000,gain:0});
 assert.equal(compound(100000,0,-2000,1).balance,80000);
 assert.throws(()=>compound(-100,0,400,1));
 assert.equal(freshness(observation,"2026-12-21"),"expired");assert.equal(freshness(observation,"2026-12-17"),"future");assert.equal(freshness(observation,"2026-12-20"),"valid");
 const totals=summarize([{currency:"USD",kind:"ativo",balanceCents:100000},{currency:"USD",kind:"passivo",balanceCents:25000},{currency:"BRL",kind:"ativo",balanceCents:50000}]);
 assert.deepEqual(totals.map(x=>[x.currency,x.net]),[["USD",75000],["BRL",50000]]);
 assert.equal(catalog.flatMap(x=>x[1]).length,40);
});
test("Mamon: contas e observações locais, validação, backup e persistência",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-mamon-"));let run;
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0});
  const call=async(path,method="GET",body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method,headers:{origin,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const a=await call("/api/financeAccounts","POST",{name:"Conta fictícia",provider:"Teste",kind:"ativo",currency:"USD",balanceCents:100000,asOf:"2026-12-18"},201);
  const r=await call("/api/rateObservations","POST",observation,201);
  for(const patch of [{apyBps:1.4},{feeMonthlyCents:-1},{capCents:0},{fallbackBps:null},{promoMonths:0},{validUntil:"2026-12-17"},{observedOn:"2026-02-30"},{sourceUrl:"javascript:alert(1)"},{eligibility:"certain"}])await call("/api/rateObservations/"+r.id,"PATCH",patch,400);
  await call("/api/financeAccounts/"+a.id,"PATCH",{balanceCents:-100},400);await call("/api/financeAccounts/"+a.id,"PATCH",{asOf:"2026-02-30"},400);
  await call("/api/rateObservations","POST",observation,403,"https://foreign.example");
  await call("/api/financeAccounts/"+a.id,"PATCH",{balanceCents:123456});
  await run.close();run=await startDesktop({distDir,dataDir,port:0});
  assert.equal((await call("/api/financeAccounts/"+a.id)).balanceCents,123456);
  assert.equal((await call("/api/rateObservations/"+r.id)).eligibility,"unknown");
  const backup=await call("/api/export");assert.equal(backup.financeAccounts.length,1);assert.equal(backup.rateObservations.length,1);
  await call("/api/financeAccounts/"+a.id,"DELETE");await call("/api/rateObservations/"+r.id,"DELETE");await call("/api/import","POST",backup);
  assert.equal((await call("/api/financeAccounts"))[0].balanceCents,123456);assert.equal((await call("/api/rateObservations"))[0].sourceUrl,observation.sourceUrl);
  assert.equal((await call("/api/transactions")).length,0);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
