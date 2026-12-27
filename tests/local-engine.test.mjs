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

test("Alpha 131: abertura Windows prepara antes de retornar, desativação anterior preservada e falha opcional não impede tarefas",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-startup-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const f=fixture();let run;
 const open=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:f.opts,autoStartDefault:true});
 const request=async(path,b,code=200)=>{
  const r=await fetch(run.url+path,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});
  assert.equal(r.status,code,await r.clone().text());return r.json();
 };
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await open();
  assert.equal(f.counters().launches,1); // no polling after ready
  const a=await request("/api/nucleo-assistant/status");
  assert.equal(a.engine.autoStart,true);assert.equal(a.engine.starting,false);assert.equal(a.state,"ready");
  assert.equal((await request("/api/nucleo-assistant/chat",{prompt:"Teste fictício"})).text,"Resposta fictícia");
  await run.close();run=null;f.installed(false);
  run=await open();
  const missing=await request("/api/nucleo-assistant/status");
  assert.equal(missing.engine.result,"not-installed");assert.equal(missing.state,"unavailable");
  assert.ok((await request("/api/spaces")).length);
  assert.match((await request("/api/nucleo-assistant/chat",{prompt:"Teste"},503)).error,/Ollama não foi encontrado/);
  await request("/api/nucleo-assistant/engine-auto",{confirmed:true,enabled:false});
  await run.close();run=null;f.installed(true);
  run=await open();
  assert.equal((await request("/api/nucleo-assistant/status")).engine.autoStart,false);
  assert.equal(f.counters().launches,1);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Alpha 131: deadline e cancelamento interrompem a preparação sem iniciar processo tardio",async()=>{
 const f=fixture();
 const stalled={models:signal=>new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}))};
 const manager=createLocalEngineManager({...f.opts,ollama:stalled,startTimeoutMs:40});
 try{
  const out=await manager.start();assert.equal(out.result,"unresponsive");assert.equal(out.starting,false);assert.equal(f.counters().launches,0);
  const task=manager.start();manager.cancelStart();assert.equal((await task).result,"cancelled");assert.equal(f.counters().launches,0);
 }finally{await manager.close();}
});

test("Alpha 131: preparação pode iniciar motor sem modelo; nunca baixa nem usa modelo de nuvem",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-startup-model-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const f=fixture();let run;
 f.ollama.chatModels=async()=>{await f.ollama.models();return [];};
 f.ollama.chat=async()=>assert.fail("Não pode executar inferência sem modelo");
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:f.opts,autoStartDefault:true});
  const status=await (await fetch(run.url+"/api/nucleo-assistant/status")).json();
  assert.equal(status.engine.result,"running");assert.equal(status.state,"no-model");
  const r=await fetch(run.url+"/api/nucleo-assistant/chat",{method:"POST",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify({prompt:"Teste"})});
  assert.equal(r.status,503);assert.match((await r.json()).error,/Nenhum modelo conversacional/);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Alpha 131: pergunta feita durante preparação manual espera a mesma tentativa de inicialização",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-engine-wait-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const f=fixture();let run,release,gate=new Promise(r=>release=r),probes=0;
 const models=f.ollama.models;
 f.ollama.models=async signal=>{if(++probes===1){await gate;}return models(signal);};
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:f.opts});
  const post=(action,body)=>fetch(run.url+"/api/nucleo-assistant/"+action,{method:"POST",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await post("engine-start",{confirmed:true})).status,202);
  const chat=post("chat",{prompt:"Teste fictício"});
  await new Promise(r=>setTimeout(r,50));
  assert.equal(f.counters().launches,0);assert.equal(probes,1);
  release();const response=await chat;
  assert.equal(response.status,200);assert.equal((await response.json()).text,"Resposta fictícia");assert.equal(f.counters().launches,1);
 }finally{release();await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Alpha 131: prazo esgotado encerra apenas o processo próprio em preparação",async()=>{
 const f=fixture();let launched=0,killed=0;
 const manager=createLocalEngineManager({...f.opts,startTimeoutMs:50,ollama:{models:async signal=>{
  if(!launched)throw Error("offline");
  return new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));
 }},spawnProcess:()=>{launched++;const child=new EventEmitter();child.kill=()=>{killed++;child.emit("exit",1);};return child;}});
 try{
  const out=await manager.start();assert.equal(out.result,"unresponsive");assert.equal(out.managed,false);assert.equal(launched,1);assert.equal(killed,1);
 }finally{await manager.close();}
});

test("Alpha 136: preparação sob demanda tem preferência, pressão, intervalo, limite e não mata serviço pronto",async()=>{
 const f=fixture();let t=1000,pressure=[];
 const manager=createLocalEngineManager({...f.opts,clock:()=>t,recoveryPressure:()=>pressure});
 try{
  assert.equal(await manager.prepareForQuestion({enabled:false}),false);
  assert.equal(manager.status().onDemand.state,"disabled");assert.equal(f.counters().launches,0);
  pressure=["memory"];assert.equal(await manager.prepareForQuestion({enabled:true}),false);
  assert.equal(manager.status().onDemand.state,"pressure");assert.equal(manager.status().onDemand.attempts,0);pressure=[];
  assert.equal(await manager.prepareForQuestion({enabled:true}),true);assert.equal(manager.status().onDemand.state,"ready");assert.equal(f.counters().launches,1);
  f.available(false);assert.equal(await manager.prepareForQuestion({enabled:true}),false);assert.equal(manager.status().onDemand.state,"managed-unresponsive");assert.equal(f.counters().kills,0);
  f.crash();assert.equal(await manager.prepareForQuestion({enabled:true}),false);assert.equal(manager.status().onDemand.state,"cooldown");
  t+=30000;assert.equal(await manager.prepareForQuestion({enabled:true}),true);assert.equal(f.counters().launches,2);
  f.crash();t+=30000;assert.equal(await manager.prepareForQuestion({enabled:true}),false);
  assert.equal(manager.status().onDemand.state,"limit");assert.equal(manager.status().onDemand.attempts,2);
  // Manual start remains available after the automatic budget.
  assert.equal((await manager.start()).result,"running");assert.equal(f.counters().launches,3);
 }finally{await manager.close();}
});

test("Alpha 136: abortar durante a preparação sob demanda não inicia CLI tardiamente",async()=>{
 const f=fixture();let entered;
 const started=new Promise(r=>entered=r),request=new AbortController();
 const manager=createLocalEngineManager({...f.opts,ollama:{models:async signal=>{entered();await new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));}}});
 try{
  const task=manager.prepareForQuestion({enabled:true,signal:request.signal});await started;request.abort();
  assert.equal(await task,false);assert.equal(manager.status().onDemand.state,"cancelled");
  assert.equal(f.counters().launches,0);assert.equal(manager.status().starting,false);
 }finally{await manager.close();}
});

test("Alpha 136: HTTP recupera instalação tardia antes de primeira inferência; não repete inferência nem troca modelo",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-demand-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const f=fixture();let run,t=1000,chats=0,badChat=false,modelSeen;
 f.installed(false);
 f.ollama.chat=async b=>{chats++;modelSeen=b.model;if(badChat)throw Object.assign(Error("Falha durante inferência"),{status:503});return {model:b.model,text:"Resposta fictícia",truncated:false};};
 async function req(action,b,code=200){const r=await fetch(run.url+"/api/nucleo-assistant/"+action,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:{...f.opts,clock:()=>t,recoveryPressure:()=>[]},autoStartDefault:true});
  assert.equal((await req("status")).state,"unavailable");
  f.installed(true);
  assert.equal((await req("status")).state,"unavailable");assert.equal(f.counters().launches,0); // GET is passive
  assert.equal((await req("chat",{prompt:"Consulta fictícia",model:"chat:local"})).text,"Resposta fictícia");
  assert.equal(chats,1);assert.equal(modelSeen,"chat:local");assert.equal(f.counters().launches,1);
  assert.deepEqual((await req("status")).engine.onDemand,{state:"ready",attempts:1,limit:2,nextAt:new Date(t+30000).toISOString()});
  badChat=true;assert.match((await req("chat",{prompt:"Consulta fictícia"},503)).error,/Falha durante inferência/);
  assert.equal(chats,2);assert.equal(f.counters().launches,1); // inference never retried
  f.crash();t+=30000;badChat=false;
  await req("chat",{prompt:"Não trocar modelo",model:"outro:local"},400);
  assert.equal(chats,2);assert.equal(f.counters().launches,2);
  f.crash();t+=30000;
  assert.match((await req("chat",{prompt:"Terceira recuperação"},503)).error,/Limite/);assert.equal(chats,2);
  assert.equal((await req("status")).engine.onDemand.state,"limit");
  assert.deepEqual(await (await fetch(run.url+"/api/cards")).json(),[]);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Alpha 136: HTTP respeita opção desativada, serviço externo e ausência de modelo; nenhuma preparação por GET",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-demand-external-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const f=fixture();let run,chats=0;
 f.available(true);
 f.ollama.chat=async b=>{chats++;return {model:b.model,text:"Resposta fictícia",truncated:false};};
 async function req(action,b,code=200){const r=await fetch(run.url+"/api/nucleo-assistant/"+action,{method:b===undefined?"GET":"POST",headers:{origin:run.url,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:{...f.opts,recoveryPressure:()=>[]},autoStartDefault:true});
  assert.equal((await req("status")).engine.result,"external");
  await req("engine-auto",{confirmed:true,enabled:false});f.available(false);
  await req("chat",{prompt:"não preparar"},503);
  assert.equal((await req("status")).engine.onDemand.state,"disabled");assert.equal(f.counters().launches,0);assert.equal(chats,0);
  await req("engine-auto",{confirmed:true,enabled:true});
  await req("chat",{prompt:"preparar"});assert.equal(f.counters().launches,1);assert.equal(chats,1);
  f.ollama.chatModels=async()=>[];
  assert.match((await req("chat",{prompt:"sem modelo"},503)).error,/Nenhum modelo conversacional/);
  assert.equal(chats,1);assert.equal((await req("status")).engine.onDemand.attempts,1);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Alpha 136: desligar preferência durante preparação cancela tentativa, preserva pergunta sem inferência",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-demand-cancel-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const f=fixture();let run,entered,hold=false,chats=0;
 const started=new Promise(r=>entered=r);
 const models=f.ollama.models;
 f.ollama.models=async signal=>{if(hold){entered();return await new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));}return models(signal);};
 f.ollama.chatModels=async()=>{throw Error("offline");};
 f.ollama.chat=async()=>{chats++;assert.fail("No inference");};
 async function post(action,b){return fetch(run.url+"/api/nucleo-assistant/"+action,{method:"POST",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify(b)});}
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:{...f.opts,recoveryPressure:()=>[]},autoStartDefault:false});
  assert.equal((await post("engine-auto",{confirmed:true,enabled:true})).status,200);
  hold=true;const chat=post("chat",{prompt:"Cancelado"});await started;
  const pref=await post("engine-auto",{confirmed:true,enabled:false});assert.equal(pref.status,200);
  const response=await chat;assert.equal(response.status,503);assert.match((await response.json()).error,/cancelada/);
  assert.equal(chats,0);assert.equal(f.counters().launches,0);
  const status=await (await fetch(run.url+"/api/nucleo-assistant/status")).json();assert.equal(status.engine.autoStart,false);assert.equal(status.engine.onDemand.state,"cancelled");
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});

test("Alpha 136: bloquear sessão do proprietário durante preparação impede iniciar inferência",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-demand-lock-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 const f=fixture();let run,entered,chats=0;
 const started=new Promise(r=>entered=r);
 f.ollama.models=async signal=>{entered();return await new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));};
 f.ollama.chatModels=async()=>{throw Error("offline");};
 f.ollama.chat=async()=>{chats++;assert.fail("No inference");};
 const credentials={username:"fixture",password:"fixture-password-123"};
 let cookie="";
 async function post(path,b){return fetch(run.url+"/api/"+path,{method:"POST",headers:{origin:run.url,"content-type":"application/json",cookie},body:JSON.stringify(b)});}
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama:f.ollama,localEngineOptions:{...f.opts,recoveryPressure:()=>[]},autoStartDefault:false});
  const setup=await post("owner-access/setup",{...credentials,confirmed:true});assert.equal(setup.status,200);
  cookie=setup.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("nucleo-assistant/engine-auto",{confirmed:true,enabled:true})).status,200);
  const chat=post("nucleo-assistant/chat",{prompt:"Não encaminhar após bloquear"});await started;
  assert.equal((await post("owner-access/lock",{confirmed:true})).status,200);
  const response=await chat;assert.equal(response.status,401);assert.match((await response.json()).error,/bloqueado/);
  assert.equal(chats,0);assert.equal(f.counters().launches,0);
  const unlock=await post("owner-access/unlock",credentials);assert.equal(unlock.status,200);
  cookie=unlock.headers.get("set-cookie").split(";")[0];
  const status=await (await fetch(run.url+"/api/nucleo-assistant/status",{headers:{cookie}})).json();assert.equal(status.engine.onDemand.state,"cancelled");
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
