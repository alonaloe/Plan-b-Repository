import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import {setTimeout as delay} from "node:timers/promises";
import {parseOllamaRelease,createInstallerRegistry,runInstallerGate,createOllamaInstallerClient,createOllamaInstallation} from "../desktop/ollama-installer.mjs";
import {startDesktop} from "../desktop/server.mjs";
const bytes=Buffer.from("not a real executable"),sha=createHash("sha256").update(bytes).digest("hex");
const asset={name:"OllamaSetup.exe",state:"uploaded",size:bytes.length,digest:"sha256:"+sha,browser_download_url:"https://github.com/ollama/ollama/releases/download/v1.2.3/OllamaSetup.exe"};
const info={tag_name:"v1.2.3",draft:false,prerelease:false,assets:[asset]},release=parseOllamaRelease(info);
const signal=()=>new AbortController().signal;
const manifest=async()=>release;
async function until(fn){for(let i=0;i<150;i++){const v=await fn();if(v)return v;await delay(20);}assert.fail("Timeout");}
test("Alpha 139: metadados oficiais fixos, estáveis, tamanho e SHA-256 obrigatórios",()=>{
 assert.deepEqual(release,{tag:"v1.2.3",size:bytes.length,sha256:sha,url:asset.browser_download_url});
 for(const r of [{...info,draft:true},{...info,prerelease:true},{...info,tag_name:"v1.2.3-rc1"},{...info,assets:[asset,asset]},...["size","digest","browser_download_url","state"].map(k=>({...info,assets:[{...asset,[k]:null}]}))])assert.throws(()=>parseOllamaRelease(r),{status:503});
 assert.throws(()=>parseOllamaRelease({...info,assets:[{...asset,size:3*1024**3+1}]}),{status:503});
});
test("Alpha 139: fluxo HTTPS restrito e transferência fragmentada; rejeita redirecionamento, hash e comprimento divergentes",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"pb-installer-"));
 try{
  const calls=[],progress=[];
  const make=(location="https://release-assets.githubusercontent.com/foo",payload=bytes,headers={})=>createInstallerRegistry({fetchImpl:async(u,o)=>{
   calls.push(u);
   if(u.includes("api.github.com")){assert.equal(o.redirect,"error");return new Response(JSON.stringify(info));}
   assert.equal(o.redirect,"manual");
   if(u===release.url)return new Response(null,{status:302,headers:{location}});
   return new Response(new ReadableStream({start(c){c.enqueue(payload.subarray(0,4));c.enqueue(payload.subarray(4));c.close();}}),{headers});
  }});
  const client=make();assert.deepEqual(await client.manifest(signal()),release);
  const file=join(dir,"valid.exe");await client.download(release,file,{signal:signal(),onProgress:n=>progress.push(n)});assert.deepEqual(await readFile(file),bytes);assert.deepEqual(progress,[4,bytes.length]);
  for(const [i,c] of [make("https://evil.example/x"),make("http://release-assets.githubusercontent.com/x"),make(undefined,Buffer.alloc(bytes.length,2)),make(undefined,bytes.subarray(0,5)),make(undefined,Buffer.concat([bytes,bytes])),make(undefined,bytes,{"content-length":"1"})].entries())await assert.rejects(c.download(release,join(dir,"bad"+i),{signal:signal()}));
  assert.ok(!calls.some(x=>x.includes("evil.example")));
  const abort=new AbortController();abort.abort();await assert.rejects(client.download(release,join(dir,"cancel"),{signal:abort.signal}));
  await assert.rejects(client.download(release,file,{signal:signal()}));assert.deepEqual(await readFile(file),bytes);
 }finally{await rm(dir,{recursive:true,force:true});}
});
function mockedGate({accept=true,valid=true,abort=false}={}){
 let sent="",calls=0,opts;const controller=new AbortController();
 const spawnImpl=(exe,args,options)=>{
  calls++;opts=options;assert.equal(exe,"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");assert.equal(args.at(-2),"-EncodedCommand");assert.equal(options.shell,false);
  const c=new EventEmitter();c.stdin=new PassThrough();c.stdout=new PassThrough();c.kill=()=>{queueMicrotask(()=>c.emit("close",1));};
  c.stdin.on("data",d=>sent+=d.toString());c.stdin.on("end",()=>{if(sent==="OPEN\n"){c.stdout.write("OPENED\n");c.emit("close",0);}});
  queueMicrotask(()=>{if(abort)controller.abort();if(valid)c.stdout.write("VERIFIED\n");else c.emit("close",5);});
  return c;
 };
 const pending=runInstallerGate({op:"launch",artifact:{file:"C:\\Temp\\fixture.exe"},release,signal:controller.signal,onOpen:()=>accept,spawnImpl,platform:"win32",env:{SystemRoot:"C:\\Windows",OPENAI_API_KEY:"secret",PATH:"untrusted"},timeoutMs:1000});
 return {pending,inspect:()=>({sent,calls,opts})};
}
test("Alpha 139: somente a confirmação após assinatura autoriza token OPEN; ambiente mínimo, sem segredos",async()=>{
 const ok=mockedGate();assert.equal(await ok.pending,true);assert.equal(ok.inspect().sent,"OPEN\n");assert.equal(ok.inspect().opts.env.OPENAI_API_KEY,undefined);assert.ok(!ok.inspect().opts.env.PATH.includes("untrusted"));
 for(const opts of [{accept:false},{valid:false},{abort:true}]){const x=mockedGate(opts);await assert.rejects(x.pending);assert.equal(x.inspect().sent,"");}
});
test("Alpha 139: verificador Windows real rejeita executável sem assinatura Ollama",{skip:process.platform!=="win32"},async()=>{
 const dir=await mkdtemp(join(tmpdir(),"pb-installer-gate-"));
 try{const file=join(dir,"fake.exe");await writeFile(file,bytes);await assert.rejects(runInstallerGate({op:"verify",artifact:{file},release,signal:signal(),timeoutMs:20000}));}finally{await rm(dir,{recursive:true,force:true});}
});
function fixture(){
 const calls=[];
 return {calls,client:{supported:true,absent:async()=>true,manifest:async()=>{calls.push("check");return release;},stage:async(r,s,p)=>{calls.push("download");p(r.size);return {file:"private-path"};},discard:async()=>{calls.push("discard");},launch:async(a,r,s,allow)=>{assert.equal(allow(),true);calls.push("launch");}}};
}
test("Alpha 139: etapas independentes, ticket volátil, expiração, posse da janela e bloqueio do motor",async()=>{
 let time=1000;const f=fixture(),m=createOllamaInstallation({client:f.client,clock:()=>time});
 assert.equal(m.status().job,null);let j=m.start("check").job;assert.throws(()=>m.start("check"),{status:409});await until(()=>m.status().job.state==="available"&&!m.status().active);
 assert.deepEqual(f.calls,["check"]);assert.throws(()=>m.start("launch",j.id),{status:409});assert.throws(()=>m.start("download","stale"),{status:409});
 m.start("download",j.id);await until(()=>m.status().job.state==="verified"&&!m.status().active);assert.deepEqual(f.calls,["check","download"]);assert.ok(!JSON.stringify(m.status()).includes("private-path"));
 time+=31*60000;m.start("launch",j.id);await until(()=>m.status().job.state==="opened"&&!m.status().active);assert.deepEqual(f.calls,["check","download","launch"]);assert.equal(m.blocksEngine(),true);await assert.rejects(m.cancel(j.id),{status:409});m.cancelActive();assert.equal(m.status().job.state,"opened");
 m.finish(j.id);assert.equal(m.blocksEngine(),false);await m.close();assert.equal(m.status().job.state,"finished");
});
test("Alpha 139: cliente não baixa quando espaço é desconhecido e limpa preparação falha",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"pb-installer-client-"));let downloads=0;
 try{const c=createOllamaInstallerClient({platform:"win32",env:{LOCALAPPDATA:"C:\\Users\\fixture\\AppData\\Local"},temp:()=>dir,storage:async()=>({state:"unknown"}),registry:{manifest,download:async()=>downloads++},gate:async()=>true});await assert.rejects(c.stage(release,signal(),()=>{}),{status:507});assert.equal(downloads,0);}finally{await rm(dir,{recursive:true,force:true});}
});
test("Alpha 139: HTTP real passivo, consentimento, modo online, exclusão de operações e conclusão offline",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-installer-http-")),distDir=join(root,"dist"),dataDir=join(root,"data");let run;
 const f=fixture(),ollama={models:async()=>{throw Error("offline");},chatModels:async()=>[]};
 const path="/api/ai-setup/ollama-installer";
 async function req(p,b,code=200,origin=run.url){const r=await fetch(run.url+p,{method:b===undefined?"GET":"POST",headers:{origin,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r.json();}
 const state=async expected=>until(async()=>{const s=await req(path);return s.installer.job?.state===expected&&!s.installer.active?s.installer.job:false;});
 const body={action:"check",confirmed:true};
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,ollama,ollamaInstallerClient:f.client,installerPortBusy:async()=>false,localEngineOptions:{findExecutable:()=>null},modelPreparationPressure:()=>[]});
  assert.equal((await req(path)).installer.job,null);assert.deepEqual(f.calls,[]);await req(path,body,409);await req(path,{...body,confirmed:false},400);await req(path,{...body,url:"evil"},400);await req(path,body,403,"https://evil.test");
  await req("/api/desktop-mode",{mode:"online",confirmed:true});await req(path,body,202);let j=await state("available");await req(path,{action:"launch",confirmed:true,id:j.id},409);
  await req(path,{action:"download",confirmed:true,id:j.id},202);await state("verified");assert.deepEqual(f.calls,["check","download"]);
  await req(path,{action:"launch",confirmed:true,id:j.id},202);await state("opened");await req("/api/nucleo-assistant/engine-start",{confirmed:true},409);await req("/api/ai-setup/model-download",{action:"start",confirmed:true,model:"qwen2.5:1.5b",allowUnknownStorage:false},409);
  await req("/api/desktop-mode",{mode:"offline",confirmed:true});await state("opened");await req(path,{action:"finish",confirmed:true,id:j.id});await state("finished");
  assert.deepEqual(f.calls,["check","download","launch"]);assert.deepEqual(await req("/api/cards"),[]);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
test("Alpha 139: cancelamento de download e bloqueio em preparação impedem abertura automática",async()=>{
 const f=fixture();let entered=false;
 f.client.stage=async(r,s,progress)=>{entered=true;progress(1);return new Promise((resolve,reject)=>s.addEventListener("abort",()=>reject(Error("cancelled")),{once:true}));};
 const m=createOllamaInstallation({client:f.client});
 const {id}=m.start("check").job;await until(()=>m.status().job.state==="available"&&!m.status().active);
 m.start("download",id);await until(()=>entered);assert.equal(m.blocksEngine(),true);m.cancelActive();await until(()=>m.status().job.state==="cancelled"&&!m.status().active);
 assert.equal(m.blocksEngine(),false);assert.throws(()=>m.start("launch",id),{status:409});assert.deepEqual(f.calls,["check"]);await m.close();
});
