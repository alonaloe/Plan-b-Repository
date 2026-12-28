import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,symlink,access} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as delay} from "node:timers/promises";
import {ENGINE_PROBES,createEngineCheckClient,createEngineCheck,probeAudio,probeImage,probePdf,executeProbe,runEngineProbe} from "../desktop/engine-check.mjs";
import {startDesktop} from "../desktop/server.mjs";
const sig=()=>new AbortController().signal;
const pe=()=>{const b=Buffer.alloc(128);b.write("MZ");b.writeUInt32LE(64,60);b.write("PE",64);b.writeUInt16LE(0x8664,68);b.writeUInt16LE(2,86);return b;};
const temp=async fn=>{const root=await mkdtemp(join(tmpdir(),"pb-engine-"));try{await fn(root);}finally{await rm(root,{recursive:true,force:true,maxRetries:4});}};
async function seed(root){
 for(const p of ENGINE_PROBES){const dir=join(root,...p.folder);await mkdir(dir,{recursive:true});await writeFile(join(dir,p.exe),pe());if(p.language){await mkdir(join(dir,"tessdata"),{recursive:true});await writeFile(join(dir,"tessdata",p.language+".traineddata"),"fixture");}}
}
const wait=async fn=>{for(let i=0;i<200;i++){const x=await fn();if(x)return x;await delay(20);}assert.fail("Timeout");};
const mockResult=(file,args,input)=>{
 const result=stdout=>({code:0,stdout:Buffer.from(stdout),stderr:Buffer.alloc(0)});
 if(file.endsWith("ffmpeg.exe")){assert.deepEqual(input,probeAudio().wav);assert.ok(args.includes("file,pipe"));return result(probeAudio().pcm);}
 if(file.endsWith("whisper-cli.exe")){assert.deepEqual(args,["--help"]);assert.equal(input.length,0);return {code:1,stdout:Buffer.alloc(0),stderr:Buffer.from("usage: whisper-cli --model MODEL")};}
 if(file.endsWith("pdftotext.exe")){assert.deepEqual(input,probePdf());return result("PLAN B TESTE\n");}
 if(file.endsWith("pdftoppm.exe")){assert.deepEqual(input,probePdf());return result(probeImage());}
 assert.ok(file.endsWith("tesseract.exe"));assert.deepEqual(input,probeImage());assert.ok(["eng","por"].includes(args[args.indexOf("-l")+1]));assert.match(args.at(-1),/tessdata$/);return result("PLAN B TESTE\n");
};
test("Alpha 141: inspeção passiva, formato PE, pastas redirecionadas e idioma local",()=>temp(async root=>{
 const c=createEngineCheckClient({dataDir:root,platform:"win32",run:()=>assert.fail("consulta passiva executou processo")});
 assert.ok(c.inspect().every(x=>x.availability==="missing"));assert.deepEqual(await readdir(root),[]);
 await mkdir(join(root,"Voz"));await writeFile(join(root,"Voz","ffmpeg.exe"),"not PE");assert.equal(c.inspect()[0].availability,"blocked");
 await rm(join(root,"Voz"),{recursive:true});const outside=join(root,"elsewhere");await mkdir(outside);await writeFile(join(outside,"whisper-cli.exe"),pe());
 await symlink(outside,join(root,"Voz"),"junction");assert.deepEqual(c.inspect().slice(0,2).map(x=>x.availability),["blocked","blocked"]);
 await rm(join(root,"Voz"),{recursive:true,force:true});await seed(root);assert.ok(c.inspect().every(x=>x.availability==="available"));await rm(join(root,"Documentos","Tesseract","tessdata","por.traineddata"));assert.equal(c.inspect().at(-1).reason,"language");assert.equal(c.inspect().at(-1).availability,"missing");assert.equal(JSON.stringify(c.inspect()).includes(root),false);
}));
test("Alpha 141: seis testes fixos, sem arquivo pessoal, CLIs não equivalem a inferência",()=>temp(async root=>{
 await seed(root);let calls=0;const c=createEngineCheckClient({dataDir:root,platform:"win32",run:async(file,args,input)=>{calls++;return mockResult(file,args,input);}});
 for(const p of ENGINE_PROBES)assert.deepEqual(await c.probe(p.id,sig()),{state:p.id==="whisper"?"cli-ok":"passed",reason:null});
 assert.equal(calls,6);assert.deepEqual(await readFile(join(root,"Voz","ffmpeg.exe")),pe());await assert.rejects(c.probe("../cmd.exe",sig()),{status:400});assert.equal(calls,6);
 const unsupported=createEngineCheckClient({dataDir:root,platform:"linux",run:()=>assert.fail()});await assert.rejects(unsupported.probe("ffmpeg",sig()),{status:405});
}));
test("Alpha 141: falha de processo, resultado divergente e ausência não são declarados prontos",()=>temp(async root=>{
 await seed(root);let calls=0;const c=createEngineCheckClient({dataDir:root,platform:"win32",run:async(file)=>{calls++;if(file.endsWith("ffmpeg.exe"))throw Error("fixture failure");return {code:0,stdout:Buffer.from("unknown"),stderr:Buffer.alloc(0)};}});
 assert.deepEqual(await c.probe("ffmpeg",sig()),{state:"failed",reason:"process-error"});assert.deepEqual(await c.probe("pdf-text",sig()),{state:"failed",reason:"unexpected-result"});
 await rm(join(root,"Documentos","Tesseract","tessdata","por.traineddata"));assert.deepEqual(await c.probe("ocr-por",sig()),{state:"skipped",reason:"language"});assert.equal(calls,2);
}));
test("Alpha 141: fila exclusiva, cancelamento aguarda processo e resultado histórico",()=>temp(async root=>{
 await seed(root);let release,entered=false,finished=0,calls=0;
 const c=createEngineCheckClient({dataDir:root,platform:"win32",run:async(file,args,input,signal)=>{calls++;entered=true;await new Promise(r=>{release=r;});assert.equal(signal.aborted,true);return mockResult(file,args,input);}});
 const m=createEngineCheck({client:c,onFinished:()=>finished++});const started=m.start();assert.throws(()=>m.start(),{status:409});await wait(()=>entered);assert.throws(()=>m.cancel("other"),{status:409});m.cancel(started.job.id);assert.equal(m.status().active,true);assert.equal(finished,0);release();await wait(()=>!m.status().active);assert.equal(m.status().job.state,"cancelled");assert.equal(calls,1);assert.equal(finished,1);assert.ok(m.status().job.steps.every(s=>s.state==="cancelled"));await m.close();assert.throws(()=>m.start(),{status:405});
}));
test("Alpha 141: subprocesso real, argumentos fixos via exec sem shell, cancelamento e saída limitada",async()=>{
 const r=await runEngineProbe(process.execPath,["-e","process.stdin.pipe(process.stdout)"],Buffer.from("fixture"),sig());assert.equal(r.code,0);assert.equal(r.stdout.toString(),"fixture");
 const c=new AbortController();const pending=runEngineProbe(process.execPath,["-e","setInterval(()=>{}, 1000)"],Buffer.alloc(0),c.signal);await delay(100);c.abort();await assert.rejects(pending);
 await assert.rejects(runEngineProbe(process.execPath,["-e","process.stdout.write(Buffer.alloc(5*1024*1024))"],Buffer.alloc(0),sig()));
});
test("Alpha 141: HTTP SQLite real, confirmação, offline, exclusão, lock e cancelamento",()=>temp(async root=>{
 const dataDir=join(root,"data"),distDir=join(root,"dist");await mkdir(dataDir);await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");await seed(dataDir);
 let calls=0,entered=false,run,cookie="",release;let hold=true;
 const client=createEngineCheckClient({dataDir,platform:"win32",run:async(file,args,input,signal)=>{calls++;entered=true;if(hold)await new Promise((resolve,reject)=>{release=resolve;signal.addEventListener("abort",()=>reject(Error("cancelled")),{once:true});});return mockResult(file,args,input);}});
 const path="/api/ai-setup/engine-check";
 async function req(p,b,code=200,origin=run.url){const r=await fetch(run.url+p,{method:b===undefined?"GET":"POST",headers:{origin,cookie,"content-type":"application/json"},body:b===undefined?undefined:JSON.stringify(b)});assert.equal(r.status,code,await r.clone().text());return r;}
 const status=async()=> (await req(path)).json(),action={action:"start",confirmed:true};
 try{
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0,engineCheckClient:client,ollama:{models:async()=>[],chatModels:async()=>[]},modelPreparationPressure:()=>[]});
  assert.equal((await status()).engineCheck.job,null);assert.equal(calls,0);
  await req(path,{...action,confirmed:false},400);await req(path,{...action,path:"cmd.exe"},400);await req(path,action,403,"https://evil.example");
  await req(path,action,202);await wait(()=>entered);const a=await status();assert.equal(a.mode,"offline");assert.equal(a.busy,true);assert.equal(JSON.stringify(a.engineCheck).includes(root),false);
  await req(path,action,409);await req("/api/nucleo-assistant/engine-start",{confirmed:true},409);await req(path,{action:"cancel",id:a.engineCheck.job.id,confirmed:true});
  await wait(async()=>!(await status()).engineCheck.active);assert.equal((await status()).engineCheck.job.state,"cancelled");assert.equal(calls,1);
  hold=false;await req(path,action,202);await wait(async()=>!(await status()).engineCheck.active);assert.deepEqual((await status()).engineCheck.job.steps.map(s=>s.state),["passed","cli-ok","passed","passed","passed","passed"]);
  const creds={username:"fixture",password:"fixture-password-123"};const setup=await req("/api/owner-access/setup",{...creds,confirmed:true});cookie=setup.headers.get("set-cookie").split(";")[0];
  hold=true;entered=false;await req(path,action,202);await wait(()=>entered);await req("/api/owner-access/lock",{confirmed:true});await req(path,undefined,401);
  const unlock=await req("/api/owner-access/unlock",creds);cookie=unlock.headers.get("set-cookie").split(";")[0];await wait(async()=>!(await status()).engineCheck.active);assert.equal((await status()).engineCheck.job.state,"cancelled");assert.deepEqual(await (await req("/api/cards")).json(),[]);
 }finally{release?.();await run?.close();}
}));
test("Alpha 141: ferramentas reais Linux com entradas sintéticas (quando disponíveis)",{skip:process.platform!=="linux"},async t=>{
 const paths={ffmpeg:"/usr/bin/ffmpeg","pdf-text":"/usr/bin/pdftotext","pdf-render":"/usr/bin/pdftoppm","ocr-eng":"/usr/bin/tesseract"};
 for(const [id,file] of Object.entries(paths)){
  try{await access(file);if(id==="ocr-eng")await access("/usr/share/tesseract-ocr/5/tessdata/eng.traineddata");}catch{continue;}
  await t.test(id,async()=>assert.equal(await executeProbe(ENGINE_PROBES.find(p=>p.id===id),{file,dir:"/usr/share/tesseract-ocr/5/tessdata"},sig()),"passed"));
 }
});
