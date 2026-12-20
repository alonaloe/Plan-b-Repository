import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createAutopilot} from "../desktop/autopilot.mjs";
import {startDesktop} from "../desktop/server.mjs";
import {createAlpacaPaper} from "../desktop/mamon-bridge.mjs";
import {createGoogleCalendar} from "../desktop/google-calendar.mjs";

test("Autopilot: agenda persistente, contagens, pausa, histórico limitado, sem mutações de registros",()=>{
 let now=Date.parse("2026-12-20T12:00:00Z");
 const data={cards:[{type:"tarefa",status:"aberta",dueAt:"2026-12-19T00:00:00Z"},{type:"evento",status:"aberta",dueAt:"2026-12-21T10:00:00Z"},{type:"tarefa",status:"feita",dueAt:"2026-12-19T00:00:00Z"}],transactions:[{status:"pendente"}],work:[{paid:false}],vehicleRecords:[{status:"ativo",dueDate:"2026-12-18"},{status:"pendente",dueDate:"2026-12-21"}],rateObservations:[{validUntil:"2026-12-19"}]};
 const meta=new Map(),store={list:k=>data[k]??[],meta:k=>meta.get(k),setMeta:(k,v)=>meta.set(k,v)};
 const before=JSON.stringify(data),pilot=createAutopilot({store,clock:()=>now});
 assert.equal(pilot.status().enabled,false);pilot.tick();assert.equal(pilot.status().history.length,0);
 assert.throws(()=>pilot.configure({enabled:true,intervalMinutes:1,confirmed:true}),/configuração/);
 pilot.configure({enabled:true,intervalMinutes:5,confirmed:true});pilot.tick();
 assert.deepEqual(pilot.status().history[0].counts,{overdue:1,dueSoon:1,pendingTransactions:1,unpaidWork:1,vehiclesExpired:1,vehiclesDueSoon:1,expiredRates:1});
 now+=299999;pilot.tick();assert.equal(pilot.status().history.length,1);
 now+=1;pilot.tick();assert.equal(pilot.status().history.length,2);
 const resumed=createAutopilot({store,clock:()=>now});assert.equal(resumed.status().enabled,true);assert.equal(resumed.status().history.length,2);resumed.tick();assert.equal(resumed.status().history.length,3);
 resumed.configure({enabled:false,intervalMinutes:5,confirmed:true});now+=600000;resumed.tick();assert.equal(resumed.status().history.length,3);
 for(let i=0;i<40;i++)resumed.run();assert.equal(resumed.status().history.length,30);assert.equal(resumed.status().history[0].trigger,"manual");assert.equal(JSON.stringify(data),before);
});
test("Desktop: modo offline bloqueia APIs externas, cancela sessão em curso, mantém SQLite e Autopilot",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-pilot-"));let run;
 const calls=[];let started;const entered=new Promise(r=>started=r);
 const alpaca=createAlpacaPaper({fetchImpl:async(url,o)=>{calls.push(String(url));started();return new Promise((resolve,reject)=>{o.signal.addEventListener("abort",()=>reject(Error("aborted")),{once:true});});}});
 const google=createGoogleCalendar({fetchImpl:async()=>{calls.push("google");throw Error("not expected");}});
 try{
 const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
 run=await startDesktop({distDir,dataDir,port:0,alpaca,google});
 const call=async(path,method="GET",body,status=200,site="same-origin")=>{const r=await fetch(run.url+path,{method,headers:{origin:run.url,"sec-fetch-site":site,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
 const mode="/api/desktop-mode",paper="/api/alpaca-paper/",gb="/api/google-calendar/",pilot="/api/autopilot/";
 const key={key:"PK_TEST12345",secret:"fake_secret_test_123",confirmed:true},creds={credentials:{installed:{client_id:"fake-test.apps.googleusercontent.com",client_secret:"fake-secret-TEST"}},confirmed:true};
 assert.equal((await call(mode)).mode,"offline");await call(paper+"connect","POST",key,409);await call(gb+"connect","POST",creds,409);assert.equal(calls.length,0);
 await call(mode,"POST",{mode:"online"},400);await call(mode,"POST",{mode:"online",confirmed:true},403,"cross-site");await call(mode,"POST",{mode:"online",confirmed:true});
 const auth=await call(gb+"connect","POST",creds);const state=new URL(auth.url).searchParams.get("state");
 const connection=call(paper+"connect","POST",key,503);await entered;
 assert.equal((await call(mode,"POST",{mode:"offline",confirmed:true})).mode,"offline");await connection;assert.equal(calls.length,1);assert.equal((await call(paper+"status")).connected,false);
 const callback=await fetch(run.url+"/oauth/google/callback?state="+encodeURIComponent(state)+"&code=fake");assert.equal(callback.status,400);
 await call(gb+"events","POST",{confirmed:true},409);assert.equal(calls.length,1);
 const space=(await call("/api/spaces"))[0];await call("/api/cards","POST",{spaceId:space.id,type:"tarefa",title:"Teste",dueAt:"2020-01-01T00:00:00Z"},201);
 await call(pilot+"configure","POST",{enabled:true,intervalMinutes:5,confirmed:true});
 const manual=await call(pilot+"run","POST",{confirmed:true});assert.equal(manual.history[0].counts.overdue,1);
 await call(mode,"POST",{mode:"online",confirmed:true});await run.close();run=await startDesktop({distDir,dataDir,port:0});
 assert.equal((await call(mode)).mode,"offline");assert.equal((await call("/api/cards")).length,1);assert.equal((await call(pilot+"status")).enabled,true);assert.equal((await call(pilot+"status")).history[0].counts.overdue,1);
 await call(pilot+"configure","POST",{enabled:false,intervalMinutes:5,confirmed:true});
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
