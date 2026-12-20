import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";

test("Veículos: CRUD, vínculos, validação, persistência e restauração SQLite",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-vehicles-"));let run;
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0});
  const call=async(path,method="GET",body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method,headers:{origin,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const base="/api/vehicleRecords";
  const space=(await call("/api/spaces"))[0];
  const card=await call("/api/cards","POST",{spaceId:space.id,title:"Documento fictício",type:"documento"},201);
  const geo=await call("/api/geoPlaces","POST",{name:"Oficina fictícia",category:"Veículos"},201);
  const tx=await call("/api/transactions","POST",{description:"Seguro fictício",amountCents:12345,kind:"saida",status:"pago"},201);
  const car=await call(base,"POST",{kind:"veiculo",title:"Veículo fictício",make:"Exemplo",model:"Demo",year:2009,odometer:120000,unit:"mi",amountCents:500000,currency:"USD"},201);
  const payload={kind:"seguro",title:"Apólice fictícia",vehicleId:car.id,cardId:card.id,geoId:geo.id,transactionId:tx.id,amountCents:12345,currency:"USD",date:"2026-12-20",dueDate:"2027-01-20",provider:"Seguradora fictícia",url:"https://example.test/insurance"};
  const policy=await call(base,"POST",payload,201);
  const ad=await call(base,"POST",{kind:"anuncio",title:"Anúncio fictício",vehicleId:car.id,amountCents:440000,currency:"BRL",url:"https://example.test/listing"},201);
  for(const patch of [{amountCents:-1},{amountCents:1.5},{currency:"XXX"},{dueDate:"2027-02-30"},{url:"javascript:alert(1)"},{url:"https://user:pass@example.test"},{vehicleId:policy.id},{year:99},{odometer:-1},{kind:"veiculo"}])await call(base+"/"+policy.id,"PATCH",patch,400);
  await call(base+"/"+policy.id,"PATCH",{geoId:999999},404);
  await call(base,"POST",{title:"Erro",kind:"veiculo",vehicleId:car.id},400);
  await call(base,"POST",payload,403,"https://untrusted.example");
  await call(base+"/"+policy.id,"PATCH",{notes:"Revisão pendente"});
  await run.close();run=await startDesktop({distDir,dataDir,port:0});
  assert.equal((await call(base+"/"+policy.id)).notes,"Revisão pendente");
  const backup=await call("/api/export");assert.equal(backup.vehicleRecords.length,3);
  await call(base+"/"+car.id,"DELETE");assert.equal((await call(base+"/"+policy.id)).vehicleId,null);
  await call("/api/cards/"+card.id,"DELETE");assert.equal((await call(base+"/"+policy.id)).cardId,null);
  await call("/api/geoPlaces/"+geo.id,"DELETE");assert.equal((await call(base+"/"+policy.id)).geoId,null);
  await call("/api/transactions/"+tx.id,"DELETE");assert.equal((await call(base+"/"+policy.id)).transactionId,null);
  await call(base+"/"+policy.id,"DELETE");await call(base+"/"+ad.id,"DELETE");
  await call("/api/import","POST",backup);
  const restored=await call(base),v=restored.find(r=>r.kind==="veiculo"),p=restored.find(r=>r.kind==="seguro"),a=restored.find(r=>r.kind==="anuncio");
  assert.notEqual(v.id,car.id);assert.equal(p.vehicleId,v.id);assert.equal(a.vehicleId,v.id);assert.equal(a.currency,"BRL");
  assert.equal((await call("/api/cards/"+p.cardId)).title,"Documento fictício");
  assert.equal((await call("/api/geoPlaces/"+p.geoId)).name,"Oficina fictícia");
  assert.equal((await call("/api/transactions/"+p.transactionId)).description,"Seguro fictício");
  assert.equal((await call("/api/transactions")).length,1);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
