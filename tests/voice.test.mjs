import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {randomUUID} from "node:crypto";
import {startDesktop} from "../desktop/server.mjs";
import {transcribeAudio,wavSeconds,voicePaths} from "../desktop/local-voice.mjs";
function wave(rate=16000,seconds=.1){
 const size=Math.floor(rate*seconds)*2,b=Buffer.alloc(44+size);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVE",8);b.write("fmt ",12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(size,40);return b;
}
test("Whisper local: comandos fixos, conversão restrita, idioma, resultado e limpeza (processos simulados)",async()=>{
 const seen=[];let work;
 const paths={ready:true,ffmpeg:"fixed-ffmpeg",exe:"fixed-whisper",model:"ggml-base.bin"};
 const result=await transcribeAudio({bytes:wave(),mime:"audio/wav",language:"pt",paths,run:async(exe,args,opts)=>{
  seen.push({exe,args,opts});work=opts.cwd;assert.equal(opts.windowsHide,true);assert.equal("shell" in opts,false);
  if(exe===paths.ffmpeg){assert.deepEqual(args.slice(args.indexOf("-protocol_whitelist"),args.indexOf("-protocol_whitelist")+2),["-protocol_whitelist","file,pipe"]);assert.equal(args[args.indexOf("-f")+1],"wav");await writeFile(args.at(-1),wave());}
  else{assert.equal(args[args.indexOf("-l")+1],"pt");assert.ok(args.includes("-ng"));assert.equal(args.includes("-tr"),false);await writeFile(args[args.indexOf("-of")+1]+".txt","Ideia fictícia em português.");}
 }});
 assert.equal(result.text,"Ideia fictícia em português.");assert.equal(result.seconds,.1);assert.equal(seen.length,2);await assert.rejects(access(work));
 await assert.rejects(transcribeAudio({bytes:wave(),mime:"audio/wav",language:"cmd",paths,run:async()=>{throw Error("should not run");}}),/inválido/);
 await assert.rejects(transcribeAudio({bytes:wave(),mime:"audio/wav",language:"auto",paths:{ready:false}}),/Instale/);
 await assert.rejects(transcribeAudio({bytes:wave(),mime:"audio/wav",language:"pt",paths,run:async(exe,args,opts)=>{work=opts.cwd;await writeFile(args.at(-1),wave(16000,181));}}),/maior que 3 minutos/);await assert.rejects(access(work));
 assert.throws(()=>wavSeconds(wave(8000)),/16 kHz/);
});
test("Pasta fixa local: arquivos ausentes não são apresentados como motor pronto",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-voice-install-"));
 try{assert.equal(voicePaths(d).ready,false);const fld=join(d,"Voz");await mkdir(fld);await writeFile(join(fld,"whisper-cli.exe"),"fixture");await writeFile(join(fld,"ffmpeg.exe"),"fixture");assert.equal(voicePaths(d).ready,false);await writeFile(join(fld,"ggml-base.bin"),Buffer.alloc(1024*1024));assert.equal(voicePaths(d).ready,true);}
 finally{await rm(d,{recursive:true,force:true});}
});
const wait=async(fn,check)=>{for(let n=0;n<100;n++){const r=await fn();if(check(r))return r;await new Promise(r=>setTimeout(r,30));}throw Error("Fila não concluiu");};
test("HTTP SQLite: transcrição offline, revisão sem sobrescrever original, busca, reinício, cancelamento e falha",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-voice-"));let run,ready=true,mode="good",enteredResolve;
 let entered=new Promise(r=>enteredResolve=r);let calls=0;
 const engine={status:()=>({ready,model:"ggml-base.bin",engine:"whisper.cpp",files:[]}),transcribe:async({signal,bytes,language})=>{
  calls++;assert.deepEqual(bytes,wave());assert.equal(language,"pt");
  if(mode==="bad")throw Error("simulado");
  if(mode==="wait"){enteredResolve();return new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(Error("aborted")),{once:true}));}
  return {text:"Projeto de instalação solar",seconds:.1,engine:"whisper.cpp",model:"ggml-base.bin",language};
 }};
 try{
  const distDir=join(d,"dist"),dataDir=join(d,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,voiceEngine:engine});
  run=await start();
  const call=async(path,method="GET",b,status=200,site="same-origin")=>{const r=await fetch(run.url+path,{method,headers:{origin:run.url,"sec-fetch-site":site,...(b?{"content-type":"application/json"}:{})},body:b?JSON.stringify(b):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const capture=async()=>{const r=await call("/api/quick-capture","POST",{captureId:randomUUID(),category:"Trabalho",text:"Nota original",audio:{mime:"audio/wav",base64:wave().toString("base64")}},201);return r.attachments[0].id;};
  const voice="/api/voice/",job=id=>call(voice+"job?id="+id);
  const first=await capture();
  await call(voice+"enqueue","POST",{fileId:first,language:"pt",confirmed:true},403,"cross-site");
  await call(voice+"enqueue","POST",{fileId:first,language:"pt"},400);
  await call(voice+"enqueue","POST",{fileId:first,language:"pt",confirmed:true},202);
  const j=await wait(()=>job(first),r=>r.status==="done");assert.equal(j.rawText,"Projeto de instalação solar");assert.equal(calls,1);
  await call(voice+"enqueue","POST",{fileId:first,language:"pt",confirmed:true},202);assert.equal(calls,1);
  const review=await call(voice+"review","POST",{fileId:first,text:"Projeto solar revisado",confirmed:true});assert.equal(review.rawText,j.rawText);assert.equal(review.editedText,"Projeto solar revisado");
  const results=await call(voice+"search?q="+encodeURIComponent("solar revisado"));assert.equal(results[0].fileId,first);assert.equal(results[0].reviewed,true);
  const cards=await call("/api/quick-capture");assert.equal(cards[0].card.body,"Nota original");const audio=await fetch(run.url+"/api/quick-capture/audio/"+first);assert.deepEqual(Buffer.from(await audio.arrayBuffer()),wave());
  mode="wait";const second=await capture();await call(voice+"enqueue","POST",{fileId:second,language:"pt",confirmed:true},202);await entered;
  await call(voice+"cancel","POST",{fileId:second,confirmed:true});assert.equal((await job(second)).status,"cancelled");await wait(()=>call(voice+"status"),r=>r.activeId===null);
  mode="bad";await call(voice+"enqueue","POST",{fileId:second,language:"pt",confirmed:true},202);assert.equal((await wait(()=>job(second),r=>r.status==="failed")).rawText,null);
  await wait(()=>call(voice+"status"),r=>r.activeId===null);mode="good";ready=false;const third=await capture();await call(voice+"enqueue","POST",{fileId:third,language:"pt",confirmed:true},202);assert.equal((await job(third)).status,"queued");
  await call(voice+"configure","POST",{paused:true,automatic:false,language:"pt",confirmed:true});
  await run.close();run=await start();assert.equal((await job(first)).editedText,"Projeto solar revisado");assert.equal((await job(third)).status,"queued");assert.equal((await call(voice+"status")).config.paused,true);
  ready=true;await call(voice+"configure","POST",{paused:false,automatic:false,language:"pt",confirmed:true});await wait(()=>job(third),r=>r.status==="done");
  const thirdCard=(await job(third)).cardId;await call("/api/cards/"+thirdCard,"DELETE");await call(voice+"job?id="+third,"GET",undefined,404);
 }finally{if(run)await run.close();await rm(d,{recursive:true,force:true});}
});
test("Fila automática: somente novos áudios, pausa por recursos, recuperação após reiniciar",async()=>{
 const {DatabaseSync}=await import("node:sqlite"),{createVoiceJobs}=await import("../desktop/voice-jobs.mjs");
 const db=new DatabaseSync(":memory:");db.exec("CREATE TABLE records(id INTEGER PRIMARY KEY,kind TEXT,data TEXT); CREATE TABLE files(id INTEGER PRIMARY KEY,card_id INTEGER,mime TEXT,content BLOB,created_at TEXT)");
 const meta=new Map(),store={db,meta:k=>meta.get(k),setMeta:(k,v)=>meta.set(k,v),get:(kind,id)=>{const r=db.prepare("SELECT data FROM records WHERE kind=? AND id=?").get(kind,id);return r?{...JSON.parse(r.data),id}:null;}};
 let time=Date.parse("2026-12-20T12:00:00Z"),pressure=["cpu"],calls=0,release;
 const engine={status:()=>({ready:true}),transcribe:async({signal})=>{calls++;return new Promise((resolve,reject)=>{release=()=>resolve({text:"Texto automático simulado",seconds:.1,engine:"whisper.cpp",model:"ggml-base.bin"});signal.addEventListener("abort",()=>reject(Error("abort")),{once:true});});}};
 const add=(id,at)=>{db.prepare("INSERT INTO records VALUES(?,?,?)").run(id,"cards",JSON.stringify({title:"Teste",data:{quickCapture:{id:"x"}}}));db.prepare("INSERT INTO files VALUES(?,?,?,?,?)").run(id,id,"audio/wav",wave(),new Date(at).toISOString());};
 let v=createVoiceJobs({store,engine,clock:()=>time,pressure:()=>pressure});
 try{
  add(1,time-10000);v.configure({paused:false,automatic:true,language:"auto"});time+=1000;add(2,time);v.tick();assert.equal(v.status().counts.queued,1);assert.equal(v.status().jobs[0].fileId,2);assert.equal(calls,0);
  pressure=[];v.tick();assert.equal(calls,1);assert.equal(v.status().activeId,2);await v.close();
  v=createVoiceJobs({store,engine,clock:()=>time,pressure:()=>pressure});assert.equal(v.get(2).status,"queued");assert.equal(v.status().jobs.length,1);v.tick();assert.equal(calls,2);release();
  await wait(async()=>v.get(2),r=>r.status==="done");assert.equal(v.status().jobs.length,1);
 }finally{await v.close();db.close();}
});
