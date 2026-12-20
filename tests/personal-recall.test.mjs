import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {startDesktop} from "../desktop/server.mjs";
import {searchPersonalMemory,recallWindow} from "../desktop/personal-recall.mjs";
import {parseRecall,formatRecall} from "../src/personalRecall.ts";
const date=new Date(2026,11,20,15,0); // Sunday in PC-local time
const iso=(day,h=12)=>new Date(2026,11,day,h,0).toISOString();
const cards=[
 {id:1,spaceId:1,type:"nota",title:"Áudio sobre a família",body:"Visitar minha irmã",data:{quickCapture:{category:"Família"}},createdAt:iso(20),status:"aberta"},
 {id:2,spaceId:2,type:"tarefa",title:"Comprar ferramentas",body:"",data:{},createdAt:iso(19),dueAt:iso(20,18),status:"aberta"},
 {id:3,spaceId:2,type:"tarefa",title:"Tarefa vencida",body:"",data:{},createdAt:iso(15),dueAt:iso(19),status:"aberta"},
 {id:4,spaceId:2,type:"tarefa",title:"Sem data",body:"",data:{},createdAt:iso(20),status:"aberta"},
 {id:5,spaceId:2,type:"tarefa",title:"Tarefa finalizada",body:"",data:{},createdAt:iso(20),dueAt:iso(20),status:"concluida"},
 {id:6,spaceId:1,type:"nota",title:"Projeto solar",body:"Ideia antiga",data:{quickCapture:{category:"Ideia"}},createdAt:iso(13),status:"aberta"},
 {id:7,spaceId:1,type:"nota",title:"Projeto novo",body:"Ideia solar",data:{quickCapture:{category:"Ideia"}},createdAt:iso(14),status:"aberta"},
 {id:8,spaceId:1,type:"tarefa",title:"Comprar painel",body:"",data:{captureSuggestion:"abc"},createdAt:iso(20),status:"aberta"},
 {id:9,spaceId:2,type:"tarefa",title:"Amanhã",body:"",data:{},createdAt:iso(20),dueAt:iso(21),status:"aberta"},
 {id:10,spaceId:1,type:"contato",title:"Privado",body:"Não pesquisar",data:{},createdAt:iso(20),status:"aberta"}
];
test("Memória: calendário local, prazos, categorias, transcrição revisada, limites e busca literal",()=>{
 const db=new DatabaseSync(":memory:");db.exec("CREATE TABLE voice_jobs(file_id INTEGER,card_id INTEGER,raw_text TEXT,edited_text TEXT,status TEXT)");
 db.prepare("INSERT INTO voice_jobs VALUES (?,?,?,?,?)").run(10,1,"texto antigo","Viagem de férias", "done");
 db.prepare("INSERT INTO voice_jobs VALUES (?,?,?,?,?)").run(11,1,"segredo pendente",null,"queued");
 db.prepare("INSERT INTO voice_jobs VALUES (?,?,?,?,?)").run(12,100,"órfão",null,"done");
 const store={db,list:k=>k==="cards"?cards:k==="spaces"?[{id:1,name:"Pessoal"},{id:2,name:"Trabalho"}]:[{fromId:7,toId:8,label:"Organizado a partir da captura"}]};
 try{
  assert.equal(recallWindow("week",date).from,"2026-12-14");
  assert.equal(recallWindow("last7",date).from,"2026-12-14");
  const search=b=>searchPersonalMemory(store,b,date);
  const p=search({kind:"task",period:"dueToday",openOnly:true});assert.deepEqual(p.items.map(x=>x.cardId),[3,2]);assert.equal(p.items[0].overdue,true);assert.equal(p.unscheduled,2);
  assert.deepEqual(search({category:"Trabalho",kind:"task",openOnly:true}).items.map(x=>x.cardId).sort(),[2,3,4,9]);
  assert.deepEqual(search({kind:"idea",period:"week"}).items.map(x=>x.cardId),[7]);
  assert.equal(search({kind:"task",category:"Ideia"}).items[0].sourceCardId,7);
  const voice=search({query:"FERIAS viagem",category:"Família"});assert.equal(voice.total,1);assert.equal(voice.items[0].source,"transcrição revisada");assert.equal(voice.items[0].fileId,10);
  for(const query of ["texto antigo","segredo pendente","órfão","Privado"])assert.equal(search({query}).total,0);
  assert.equal(search({query:"irma"}).total,1);
  assert.throws(()=>search({kind:"all",period:"dueToday"}),e=>e.status===400);
  assert.throws(()=>search({query:"x".repeat(201)}),e=>e.status===400);
  const many={...store,list:k=>k==="cards"?Array.from({length:35},(_,i)=>({...cards[0],id:1000+i})):store.list(k)};
  assert.equal(searchPersonalMemory(many,{},date).total,35);assert.equal(searchPersonalMemory(many,{},date).items.length,30);
 }finally{db.close();}
});
test("Núcleo: perguntas de memória identificadas sem criar tarefas e saída com fonte",()=>{
 assert.equal(parseRecall("O que eu preciso resolver hoje?").period,"dueToday");
 assert.equal(parseRecall("Quais ideias tive nesta semana?").kind,"idea");
 assert.equal(parseRecall("O que ficou pendente no trabalho?").category,"Trabalho");
 assert.equal(parseRecall("O que preciso lembrar sobre minha família?").category,"Família");
 assert.equal(parseRecall("buscar memória: instalação solar").query,"instalação solar");
 assert.equal(parseRecall("Preciso resolver a dívida hoje"),null);
 assert.equal(parseRecall("Crie uma tarefa"),null);
 const r=formatRecall({total:1,limit:30,period:"all",today:"2026-12-20",from:null,unscheduled:0,items:[{cardId:1,fileId:3,source:"transcrição revisada",title:"[clique](https://exemplo.com)",excerpt:"<img>",dueAt:null}]});
 assert.match(r,/Cartão #1 \/ áudio #3/);assert.ok(!r.includes("https://"));assert.ok(!r.includes("<img>"));
});
test("HTTP SQLite offline: memória de captura, cartão originado, transcrição revisada, reinício e exclusão",async()=>{
 const d=await mkdtemp(join(tmpdir(),"pb-recall-"));let run;
 const engine={status:()=>({ready:true,files:[]}),transcribe:async()=>({text:"Viagem de férias",seconds:.1,engine:"whisper.cpp",model:"ggml-base.bin"})};
 try{
  const distDir=join(d,"dist"),dataDir=join(d,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,voiceEngine:engine});run=await start();
  const call=async(path,method="GET",b,status=200,site="same-origin")=>{const r=await fetch(run.url+path,{method,headers:{origin:run.url,"sec-fetch-site":site,...(b?{"content-type":"application/json"}:{})},body:b?JSON.stringify(b):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  const wave=Buffer.alloc(44);wave.write("RIFF");wave.write("WAVE",8);
  const {card,attachments}=await call("/api/quick-capture","POST",{captureId:randomUUID(),category:"Família",text:"Preciso visitar minha irmã.",audio:{mime:"audio/wav",base64:wave.toString("base64")}},201);
  const p=await call("/api/capture-organizer/preview","POST",{cardId:card.id,fileId:null});
  const {card:task}=await call("/api/capture-organizer/accept","POST",{cardId:card.id,fileId:null,key:p.items[0].key,digest:p.digest,kind:"tarefa",confirmed:true},201);
  const path="/api/personal-recall",find=b=>call(path,"POST",b);
  const fileId=attachments[0].id;
  await call("/api/voice/enqueue","POST",{fileId,language:"pt",confirmed:true},202);
  for(let i=0;i<100;i++){const j=await call("/api/voice/job?id="+fileId);if(j.status==="done")break;await new Promise(r=>setTimeout(r,20));}
  await call("/api/voice/review","POST",{fileId,text:"Viagem de natal",confirmed:true});
  assert.equal((await find({query:"natal"})).items[0].fileId,fileId);
  assert.equal((await find({query:"férias"})).total,0);
  assert.equal((await find({kind:"task",category:"Família"})).items[0].cardId,task.id);
  assert.equal((await find({query:"irmã"})).total,3);
  await call(path,"POST",{query:"x"},403,"cross-site");
  assert.equal((await call("/api/cards")).length,2);
  await run.close();run=await start();
  assert.equal((await find({query:"natal"})).total,1);
  await call("/api/cards/"+card.id,"DELETE");
  assert.equal((await find({query:"natal"})).total,0);
  assert.equal((await find({query:"irmã",kind:"task"})).total,1);
 }finally{if(run)await run.close();await rm(d,{recursive:true,force:true});}
});
