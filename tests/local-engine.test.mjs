import {test} from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createLocalEngineManager,startDesktop} from "../desktop/server.mjs";

function fixture(){
 let available=false,busy=false,installed=true,launches=0,kills=0;
 const models=[{name:"chat:local",size:42}];
 const ollama={models:async()=>{if(!available)throw Error("offline");return models},chatModels:async()=>ollama.models(),chat:async()=>({model:"chat:local",text:"Resposta fictícia",truncated:false})};
 const opts={ollama,findExecutable:()=>installed?join(tmpdir(),"trusted","ollama.exe"):null,portBusy:async()=>busy,wait:async()=>{},spawnProcess:(exe,args,options)=>{
  assert.equal(exe,join(tmpdir(),"trusted","ollama.exe"));assert.deepEqual(args,["serve"]);assert.equal(options.shell,false);assert.equal(options.env.OLLAMA_HOST,"127.0.0.1:11434");assert.equal(options.env.OLLAMA_NO_CLOUD,"1");assert.equal(options.env.OLLAMA_ORIGINS,"");
  launches++;available=true;const child=new EventEmitter();child.kill=()=>{kills++;available=false;child.emit("exit",0);return true;};return child;
 }};
 return {ollama,opts,counters:()=>({launches,kills}),available:v=>{available=v;},busy:v=>{busy=v;},installed:v=>{installed=v;}};
}
test("Motor local: inicia somente CLI instalada com configuração local, deduplica e encerra apenas processo próprio",async()=>{
 const f=fixture(),manager=createLocalEngineManager(f.opts);
 assert.equal(manager.status().result,"idle");
 const a=manager.start(),b=manager.start();
 assert.equal(manager.status().starting,true);
 assert.equal((await a).result,"running");assert.equal((await b).result,"running");
 assert.deepEqual(f.counters(),{launches:1,kills:0});
 assert.equal((await manager.start()).managed,true);
 await manager.close();assert.deepEqual(f.counters(),{launches:1,kills:1});
 await manager.start();assert.equal(f.counters().launches,1);
});
test("Motor local: reaproveita serviço externo, não disputa porta ocupada nem inicia instalação ausente",async()=>{
 const f=fixture();let manager=createLocalEngineManager(f.opts);
 f.available(true);assert.equal((await manager.start()).result,"external");await manager.close();assert.deepEqual(f.counters(),{launches:0,kills:0});
 f.available(false);f.busy(true);manager=createLocalEngineManager(f.opts);
 assert.equal((await manager.start()).result,"port-in-use");
 f.busy(false);f.installed(false);assert.equal((await manager.start()).result,"not-installed");await manager.close();assert.deepEqual(f.counters(),{launches:0,kills:0});
});
test("Motor local: cancelamento durante detecção não inicia processo depois de fechar",async()=>{
 const f=fixture();let release;const gate=new Promise(r=>{release=r;});
 const manager=createLocalEngineManager({...f.opts,ollama:{models:async()=>{await gate;throw Error("offline");}}});
 const first=manager.start(),closing=manager.close();release();await first;await closing;assert.deepEqual(f.counters(),{launches:0,kills:0});
});
test("Desktop: iniciar Ollama offline, preferência persistente, reiniciar e consultar sem nuvem",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-engine-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run;const f=fixture();
 async function open(){return startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:f.opts});}
 async function req(path,b,code=200){const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
 const base="/api/nucleo-assistant/";
 async function ready(){for(let i=0;i<40;i++){const r=await req(base+"status");if(r.state==="ready"&&!r.engine.starting)return r;await new Promise(r=>setTimeout(r,25));}assert.fail("Motor não respondeu");}
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");run=await open();
  assert.equal((await req(base+"status")).engine.autoStart,false);
  await req(base+"engine-start",{confirmed:false},400);
  await req(base+"engine-start",{confirmed:true,command:"arbitrario"},400);
  assert.equal(f.counters().launches,0);
  await req(base+"engine-start",{confirmed:true},202);assert.equal((await ready()).mode,"offline");
  assert.equal((await req(base+"chat",{prompt:"Teste fictício"})).text,"Resposta fictícia");
  await req(base+"engine-auto",{confirmed:true,enabled:true});
  await run.close();run=null;assert.deepEqual(f.counters(),{launches:1,kills:1});
  run=await open();assert.equal((await ready()).engine.autoStart,true);assert.equal(f.counters().launches,2);
  await req(base+"engine-auto",{confirmed:true,enabled:false});await run.close();run=null;
  run=await open();assert.equal((await req(base+"status")).engine.autoStart,false);assert.equal(f.counters().launches,2);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
