import {test} from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {supervise,startupShortcut} from "../desktop/supervisor.mjs";
const version=()=>({dir:"fixed-root"});
function child({exitCode=1,exit=true,onStop}={}){
 const c=new EventEmitter();c.connected=true;
 c.send=m=>{assert.equal(m.type,"shutdown");onStop?.();queueMicrotask(()=>c.emit("exit",0,null));};
 queueMicrotask(()=>{c.emit("message",{type:"ready",url:"http://127.0.0.1:4187"});if(exit)c.emit("exit",exitCode,null);});return c;
}
test("Supervisão: reinício limitado, atraso crescente, não remove locks",async()=>{
 const ac=new AbortController();let starts=0;const waits=[],logs=[];
 const result=await supervise({getVersion:version,dataDir:"data",signal:ac.signal,locked:()=>false,spawnChild:(path,args,opts)=>{starts++;assert.match(path,/desktop[\\/]server\.mjs$/);assert.deepEqual(args,["--managed"]);assert.equal(opts.env.PLANB_DATA_DIR,"data");return child();},wait:async ms=>waits.push(ms),log:(...s)=>logs.push(s)});
 assert.deepEqual(result,{reason:"retry-limit",restarts:3});assert.equal(starts,4);assert.deepEqual(waits,[2000,4000,6000]);assert.ok(logs.some(l=>l.join(" ").includes("Limite")));
 let blocked=false;
 const stopped=await supervise({getVersion:version,dataDir:"data",signal:ac.signal,locked:()=>blocked,spawnChild:()=>{blocked=true;return child();},log:()=>{}});
 assert.deepEqual(stopped,{reason:"locked",restarts:0});
});
test("Supervisão: cancelamento solicita fechamento gracioso e impede reinício",async()=>{
 const ac=new AbortController();let sent=0,starts=0;
 const promise=supervise({getVersion:version,dataDir:"data",signal:ac.signal,locked:()=>false,spawnChild:()=>{starts++;return child({exit:false,onStop:()=>sent++});},log:()=>{}});
 ac.abort();assert.deepEqual(await promise,{reason:"stopped",restarts:0});assert.equal(sent,1);assert.equal(starts,1);
});
test("Atalho Windows: ação explícita e escopo por instalação, argumentos fixos sem interpolação no script",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb startup "));try{
  await mkdir(join(root,"runtime"));await mkdir(join(root,"desktop"));await writeFile(join(root,"runtime","node.exe"),"fixture");await writeFile(join(root,"desktop","launcher.mjs"),"fixture");
  const calls=[],env={SystemRoot:"C:\\Windows"};
  const run=(exe,args,options)=>{calls.push({exe,args,options});return options.env.PLANB_STARTUP_ACTION==="disable"?"absent\n":"configured\n";};
  const call=action=>startupShortcut({root,action,platform:"win32",run,env});
  const result=call("enable"),status=call("status"),removed=call("disable");
  assert.equal(result.state,"configured");assert.equal(removed.state,"absent");assert.equal(result.shortcut,status.shortcut);
  assert.equal(calls[0].args[0],"-NoProfile");assert.equal(calls[0].options.env.PLANB_STARTUP_ROOT,root);assert.equal(calls[0].options.env.PLANB_STARTUP_ARGS,'"'+join(root,"desktop","launcher.mjs")+'" supervise');
  assert.ok(!calls[0].args.at(-1).includes(root));assert.match(calls[0].args.at(-1),/Existing shortcut is different/);assert.match(calls[0].args.at(-1),/GetFolderPath\('Startup'\)/);
  assert.throws(()=>startupShortcut({root,action:"enable",platform:"linux",run}),/Windows/);
  assert.throws(()=>startupShortcut({root,action:"other",platform:"win32",run}),/inválida/);
 }finally{await rm(root,{recursive:true,force:true});}
});
