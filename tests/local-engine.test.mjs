import {test} from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createLocalEngineManager,startDesktop} from "../desktop/server.mjs";

function fixture(){
 let available=false,busy=false,installed=true,launches=0,kills=0,current=null;
 const models=[{name:"chat:local",size:42}];
 const ollama={models:async()=>{if(!available)throw Error("offline");return models},chatModels:async()=>ollama.models(),chat:async()=>({model:"chat:local",text:"Resposta fictícia",truncated:false})};
 const opts={ollama,findExecutable:()=>installed?join(tmpdir(),"trusted","ollama.exe"):null,portBusy:async()=>busy,wait:async()=>{},spawnProcess:(exe,args,options)=>{
  assert.equal(exe,join(tmpdir(),"trusted","ollama.exe"));assert.deepEqual(args,["serve"]);assert.equal(options.shell,false);assert.equal(options.env.OLLAMA_HOST,"127.0.0.1:11434");assert.equal(options.env.OLLAMA_NO_CLOUD,"1");assert.equal(options.env.OLLAMA_ORIGINS,"");
  launches++;available=true;const child=new EventEmitter();current=child;child.kill=()=>{kills++;available=false;child.emit("exit",0);return true;};return child;
 }};
 return {ollama,opts,counters:()=>({launches,kills}),available:v=>{available=v;},busy:v=>{busy=v;},installed:v=>{installed=v;},crash:()=>{if(current){available=false;current.emit("exit",1);current=null;}}};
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

const eventually=async(predicate)=>{for(let i=0;i<100;i++){if(await predicate())return;await new Promise(r=>setTimeout(r,10));}assert.fail("Condição não atingida");};
test("Recuperação local: apenas após serviço próprio pronto, espera e respeita máximo de duas tentativas",async()=>{
 const f=fixture();let t=1000;const manager=createLocalEngineManager({...f.opts,clock:()=>t,recoveryEnabled:()=>true});
 try{
  await manager.start();f.crash();assert.equal(manager.status().recovery.state,"waiting");
  manager.tickRecovery();assert.equal(f.counters().launches,1);
  t+=5000;manager.tickRecovery();await eventually(()=>manager.status().recovery.state==="recovered");
  assert.equal(f.counters().launches,2);assert.equal(manager.status().recovery.attempts,1);
  f.crash();t+=9999;manager.tickRecovery();assert.equal(f.counters().launches,2);
  t++;manager.tickRecovery();await eventually(()=>manager.status().recovery.state==="recovered");
  assert.equal(f.counters().launches,3);f.crash();t+=60000;manager.tickRecovery();
  assert.equal(manager.status().recovery.state,"limit");assert.equal(f.counters().launches,3);
  await manager.start();assert.equal(f.counters().launches,4);f.crash();manager.tickRecovery();assert.equal(f.counters().launches,4);
 }finally{await manager.close();}
});
test("Recuperação local: pressão bloqueia, desativação cancela, motor externo não é relançado e fechamento não reinicia",async()=>{
 const f=fixture();let t=1000,enabled=true,pressure=[],busy=false;
 const manager=createLocalEngineManager({...f.opts,clock:()=>t,recoveryEnabled:()=>enabled,recoveryPressure:()=>pressure,recoveryBusy:()=>busy});
 try{
  await manager.start();f.crash();t+=5000;busy=true;manager.tickRecovery();assert.equal(manager.status().recovery.state,"busy");assert.equal(f.counters().launches,1);
  busy=false;pressure=["memory"];manager.tickRecovery();assert.equal(manager.status().recovery.state,"blocked");assert.equal(f.counters().launches,1);
  pressure=[];t+=60000;manager.tickRecovery();assert.equal(f.counters().launches,1);
  await manager.start();f.crash();enabled=false;t+=5000;manager.tickRecovery();assert.equal(manager.status().recovery.state,"cancelled");assert.equal(f.counters().launches,2);
  enabled=true;f.available(true);await manager.start();assert.equal(manager.status().result,"external");f.available(false);t+=60000;manager.tickRecovery();assert.equal(f.counters().launches,2);
  await manager.start();f.crash();await manager.close();t+=60000;manager.tickRecovery();assert.equal(f.counters().launches,3);
 }finally{await manager.close();}
});
test("Recuperação local: falha durante inicialização não cria ciclo de reinício",async()=>{
 const f=fixture();let t=0,launches=0;
 const manager=createLocalEngineManager({...f.opts,clock:()=>t,recoveryEnabled:()=>true,attempts:1,spawnProcess:()=>{launches++;const child=new EventEmitter();child.kill=()=>child.emit("exit",1);return child;}});
 try{await manager.start();t+=60000;manager.tickRecovery();assert.equal(launches,1);assert.equal(manager.status().recovery.attempts,0);}finally{await manager.close();}
});
test("Desktop: recuperação opt-in persistente, recursos locais e recuperação HTTP real sem reenviar perguntas",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-recovery-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run,t=1000,chats=0;const f=fixture();const chat=f.ollama.chat;f.ollama.chat=async(...args)=>{chats++;return chat(...args);};
 async function open(){return startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,engineRecoveryTickMs:10,localEngineOptions:{...f.opts,clock:()=>t,recoveryPressure:()=>[]}});}
 async function req(path,b,code=200){const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
 const base="/api/nucleo-assistant/";
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");run=await open();
  const initial=await req(base+"status");assert.equal(initial.engine.recovery.enabled,false);assert.ok(initial.resources.memoryTotalMiB>0);assert.ok(initial.resources.serverRssMiB>0);assert.ok(Array.isArray(initial.resources.pressure));assert.equal(initial.mode,"offline");
  await req(base+"engine-recovery",{confirmed:false,enabled:true},400);
  await req(base+"engine-recovery",{confirmed:true,enabled:true});
  await req(base+"engine-start",{confirmed:true},202);
  await eventually(async()=>{const r=await req(base+"status");return r.state==="ready"&&!r.engine.starting;});
  await req(base+"chat",{prompt:"Teste"});assert.equal(chats,1);
  f.crash();assert.equal((await req(base+"status")).engine.recovery.state,"waiting");t+=5000;
  await eventually(async()=>{const r=await req(base+"status");return r.engine.recovery.state==="recovered"&&r.state==="ready";});
  assert.equal(chats,1);assert.equal(f.counters().launches,2);
  await run.close();run=null;run=await open();assert.equal((await req(base+"status")).engine.recovery.enabled,true);
  await req(base+"engine-recovery",{confirmed:true,enabled:false});await run.close();run=null;run=await open();assert.equal((await req(base+"status")).engine.recovery.enabled,false);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
