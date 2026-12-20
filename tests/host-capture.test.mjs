import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {createHostHealth,pressureOf} from "../desktop/host-health.mjs";
import {createAutopilot} from "../desktop/autopilot.mjs";
import {startDesktop} from "../desktop/server.mjs";
test("Recursos locais: CPU por diferença, RAM, disco, ocupação do processo e pressão",()=>{
 let idle=100,total=200,mem=1000*1024*1024;
 const system={cpus:()=>[{times:{idle,user:total-idle}}],totalmem:()=>4000*1024*1024,freemem:()=>mem,platform:()=>"win32",uptime:()=>10};
 const h=createHostHealth({dataDir:".",system,disk:()=>({bavail:200000,bsize:4096}),processMemory:()=>30*1024*1024,processUptime:()=>42});
 assert.equal(h.status().cpuPercent,null);idle+=20;total+=100;assert.equal(h.sample().cpuPercent,80);
 assert.equal(h.status().serverRssMiB,30);assert.equal(h.status().memoryFreeMiB,1000);
 mem=100*1024*1024;total+=100;assert.deepEqual(h.sample().pressure,["memory","cpu"]);
 assert.deepEqual(pressureOf({memoryFreeMiB:1000,memoryTotalMiB:4000,cpuPercent:null,diskFreeMiB:50}),["disk"]);
});
test("Autopilot: pressão adia rotina sem perder configuração, retoma automaticamente",()=>{
 let now=Date.parse("2026-12-20T12:00:00Z"),reasons=["cpu"];const meta=new Map();
 const p=createAutopilot({store:{meta:k=>meta.get(k),setMeta:(k,v)=>meta.set(k,v),list:()=>[]},clock:()=>now,pressure:()=>reasons});
 p.configure({enabled:true,intervalMinutes:5,confirmed:true});p.tick();assert.equal(p.status().history.length,0);assert.deepEqual(p.status().deferred.reasons,["cpu"]);assert.equal(p.status().enabled,true);
 reasons=[];now+=59999;p.tick();assert.equal(p.status().history.length,0);now++;p.tick();assert.equal(p.status().history.length,1);assert.equal(p.status().deferred,null);
});
function wave(){
 const b=Buffer.alloc(44+32);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVE",8);b.write("fmt ",12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(32,40);return b;
}
test("Captura rápida: áudio WAV e texto gravados juntos, retentativa idempotente, recuperação SQLite e saúde real",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-capture-"));let run;
 try{
 const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
 run=await startDesktop({distDir,dataDir,port:0});
 const call=async(path,method="GET",body,status=200,site="same-origin")=>{const r=await fetch(run.url+path,{method,headers:{origin:run.url,"sec-fetch-site":site,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
 const host=await call("/api/desktop-health");assert.ok(host.host.cores>0);assert.ok(host.host.memoryTotalMiB>0);assert.equal(host.networkMode,"offline");assert.equal(host.autocontrol.history,"empty");assert.equal("hostname" in host.host,false);
 const b={captureId:randomUUID(),category:"Trabalho",text:"Ideia fictícia para projeto",audio:{mime:"audio/wav",base64:wave().toString("base64")}};
 await call("/api/quick-capture","POST",b,403,"cross-site");
 await call("/api/quick-capture","POST",{...b,audio:{mime:"audio/wav",base64:Buffer.from("not WAV test").toString("base64")}},400);
 const first=await call("/api/quick-capture","POST",b,201);assert.equal(first.card.body,b.text);assert.equal(first.attachments.length,1);
 const duplicate=await call("/api/quick-capture","POST",b);assert.equal(duplicate.duplicate,true);assert.equal(duplicate.card.id,first.card.id);
 await call("/api/quick-capture","POST",{...b,text:"Mudou"},409);assert.equal((await call("/api/quick-capture")).length,1);
 const onlyText=await call("/api/quick-capture","POST",{captureId:randomUUID(),category:"Família",text:"Lembrete fictício"},201);assert.equal(onlyText.attachments.length,0);
 const path="/api/quick-capture/audio/"+first.attachments[0].id;let file=await fetch(run.url+path);assert.equal(file.headers.get("content-type"),"audio/wav");assert.deepEqual(Buffer.from(await file.arrayBuffer()),wave());
 await run.close();run=await startDesktop({distDir,dataDir,port:0});assert.equal((await call("/api/quick-capture")).length,2);
 file=await fetch(run.url+path);assert.deepEqual(Buffer.from(await file.arrayBuffer()),wave());assert.equal((await call("/api/cards")).length,2);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
