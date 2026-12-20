import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {coordinatePair,googleMapsUrl,projectGeo,unprojectGeo} from "../src/geo.ts";
import {startDesktop} from "../desktop/server.mjs";
test("Coordenadas, projeção e links Google Maps corretamente codificados",async()=>{
 assert.deepEqual(coordinatePair("42,36","-71,05"),{latitude:42.36,longitude:-71.05});
 assert.deepEqual(coordinatePair("",""),{latitude:null,longitude:null});
 for(const pair of [["91","0"],["4",""],["-90","-181"],["0x10","0"],["NaN","12"]])assert.throws(()=>coordinatePair(...pair));
 const p={name:"A",address:"Rua A & destino=outro",latitude:null,longitude:null};
 const u=new URL(googleMapsUrl(p,"dir"));assert.equal(u.hostname,"www.google.com");assert.equal(u.pathname,"/maps/dir/");assert.equal(u.searchParams.get("destination"),p.address);assert.equal(u.searchParams.get("api"),"1");assert.equal(u.searchParams.size,2);
 assert.equal(new URL(googleMapsUrl({...p,latitude:0,longitude:0},"search")).searchParams.get("query"),"0,0");
 const view={latitude:42,longitude:-71,zoom:8},point=projectGeo(42.25,-71.3,view,1000,500),inverse=unprojectGeo(point.x,point.y,view,1000,500);assert.ok(Math.abs(inverse.latitude-42.25)<1e-8);assert.ok(Math.abs(inverse.longitude+71.3)<1e-8);
 const land=JSON.parse(await readFile(new URL("../public/geo-land.json",import.meta.url),"utf8"));assert.ok(land.length>100);for(const poly of land)for(const ring of poly){assert.ok(ring.length>=4);assert.deepEqual(ring[0],ring.at(-1));for(const [lon,lat] of ring){assert.ok(Math.abs(lat)<=90&&Math.abs(lon)<=180);}}
});
test("Geografia local: CRUD, vínculo de cartão, exportação e importação sem perder relações",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-geo-"));let run;
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0});
  const call=async(path,method="GET",body,status=200,origin=run.url)=>{const r=await fetch(run.url+path,{method,headers:{origin,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const space=(await call("/api/spaces"))[0];
  const card=await call("/api/cards","POST",{spaceId:space.id,title:"Tarefa fictícia",type:"tarefa"},201);
  const payload={name:"Local fictício",category:"Trabalho",address:"Rua Teste",latitude:42.1,longitude:-71.2,cardId:card.id,notes:"teste"};
  const place=await call("/api/geoPlaces","POST",payload,201);assert.equal(place.cardId,card.id);
  await call("/api/geoPlaces","POST",{...payload,latitude:91},400);
  await call("/api/geoPlaces","POST",{...payload,longitude:null},400);
  await call("/api/geoPlaces","POST",{...payload,category:"unknown"},400);
  await call("/api/geoPlaces","POST",{...payload,cardId:99999},404);
  await call("/api/geoPlaces","POST",payload,403,"https://untrusted.example");
  await call("/api/geoPlaces/"+place.id,"PATCH",{notes:"atualizadas"});
  await run.close();run=await startDesktop({distDir,dataDir,port:0});
  assert.equal((await call("/api/geoPlaces/"+place.id)).notes,"atualizadas");
  const backup=await call("/api/export");assert.equal(backup.geoPlaces.length,1);
  await call("/api/cards/"+card.id,"DELETE");assert.equal((await call("/api/geoPlaces/"+place.id)).cardId,null);
  await call("/api/geoPlaces/"+place.id,"DELETE");await call("/api/import","POST",backup);
  const imported=(await call("/api/geoPlaces"))[0];assert.ok(imported.cardId!==card.id);assert.equal((await call("/api/cards/"+imported.cardId)).title,"Tarefa fictícia");
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
