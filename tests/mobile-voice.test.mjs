import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {startDesktop} from "../desktop/server.mjs";
test("Voz móvel: autorização, formato, idioma, instância, exclusão de IA, revogação e áudio não persistido",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-mobile-voice-"));let run;
 let ready=false,hold=false,started,signalSeen;const calls=[];
 const engine={status:()=>({ready}),transcribe:async({bytes,mime,language,signal})=>{
  calls.push({bytes,mime,language});
  if(hold){signalSeen=signal;started();await new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error("abort"));signal.addEventListener("abort",()=>reject(Error("abort")),{once:true});});}
  return {text:"Pergunta de teste",seconds:0.1,engine:"whisper.cpp",model:"ggml-base.bin",language};
 }};
 const llm={models:async()=>[{name:"test:local",size:100}],chat:async({model})=>({model,text:"Resposta",truncated:false})};
 try{
  const distDir=join(root,"dist");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html></html>");
  run=await startDesktop({distDir,dataDir:join(root,"data"),port:0,mobilePort:0,voiceEngine:engine,ollama:llm});
  const post=async(url,path,b,status=200,key,origin=url)=>{
   const r=await fetch(url+path,{method:"POST",headers:{origin,"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:JSON.stringify(b)});
   assert.equal(r.status,status,await r.clone().text());return r.json();
  };
  const desktop=(action,b,status=200)=>post(run.url,"/api/mobile-bridge/"+action,{...b,confirmed:true},status);
  const state=await desktop("start",{origin:""}),url=state.localUrl;
  const mobile=(path,b,status,key,origin)=>post(url,path,b,status,key,origin);
  const paired=async(options)=>{const pair=await desktop("pair",options);return mobile("/pair",{code:pair.code,name:"Telefone"},201);};
  await desktop("pair",{voiceAllowed:true},400);
  const isolated=await paired({chatModel:"test:local"}),voice=await paired({chatModel:"test:local",voiceAllowed:true});
  assert.equal(voice.voiceAllowed,true);assert.equal(isolated.voiceAllowed,undefined);
  const wav=Buffer.alloc(44+3200);wav.write("RIFF");wav.writeUInt32LE(wav.length-8,4);wav.write("WAVE",8);wav.write("fmt ",12);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(3200,40);
  const payload={instance:run.instance,language:"pt",audio:{mime:"audio/wav",base64:wav.toString("base64")}};
  await mobile("/transcribe",payload,401);
  await mobile("/transcribe",payload,403,isolated.token);
  await mobile("/transcribe",payload,403,voice.token,"https://wrong.invalid");
  await mobile("/transcribe",{...payload,instance:"wrong"},400,voice.token);
  await mobile("/transcribe",{...payload,language:"xx"},400,voice.token);
  await mobile("/transcribe",{...payload,audio:{...payload.audio,base64:"AAAA"}},400,voice.token);
  await mobile("/transcribe",payload,409,voice.token);
  ready=true;const answer=await mobile("/transcribe",payload,200,voice.token);
  assert.deepEqual(answer,{instance:run.instance,text:"Pergunta de teste",seconds:0.1,engine:"whisper.cpp",model:"ggml-base.bin"});
  assert.deepEqual(calls[0],{bytes:wav,mime:"audio/wav",language:"pt"});
  assert.equal((await fetch(run.url+"/api/quick-capture").then(r=>r.json())).length,0);
  hold=true;const entered=new Promise(r=>{started=r;});const pending=mobile("/transcribe",payload,401,voice.token);await entered;
  await mobile("/chat",{instance:run.instance,prompt:"Consulta junto"},409,isolated.token);
  await desktop("revoke",{id:voice.deviceId});await pending;assert.equal(signalSeen.aborted,true);
  await mobile("/transcribe",payload,401,voice.token);
  hold=false;await mobile("/chat",{instance:run.instance,prompt:"Consulta após revogação"},200,isolated.token);
  await post(run.url,"/api/quick-capture",{captureId:randomUUID(),category:"Ideia",text:"Salvar explicitamente",audio:payload.audio},201);
  assert.equal((await fetch(run.url+"/api/quick-capture").then(r=>r.json())).length,1);
  assert.equal((await fetch(url+"/transcribe")).status,404);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
