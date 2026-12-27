// Explicit, local-only API client for acquiring a small starter model.
// No arbitrary tags, URLs, installers, credentials, prompts or model updates.
import {randomUUID} from "node:crypto";
const base="http://127.0.0.1:11434";
const MiB=1024*1024;
export const STARTER_MODELS=Object.freeze([
 Object.freeze({name:"qwen2.5:1.5b",label:"Leve · Qwen 2.5 1.5B",estimatedBytes:986000000,recommendedFreeGiB:3}),
 Object.freeze({name:"qwen2.5:3b",label:"Maior · Qwen 2.5 3B",estimatedBytes:1900000000,recommendedFreeGiB:5})
]);
const known=name=>STARTER_MODELS.some(m=>m.name===name);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const remote=o=>!!(o?.remote_model||o?.remote_host||o?.remoteModel||o?.remoteHost);
const isInt=v=>Number.isSafeInteger(v)&&v>=0;
const readyModel=details=>!remote(details)&&details?.details?.format==="gguf"&&Array.isArray(details.capabilities)&&details.capabilities.includes("completion");
const canceled=signal=>{if(signal?.aborted)throw Error("Operação cancelada");};

// Bounded JSON (service metadata) and NDJSON streaming (pull).
async function readJson(response,max=2*MiB){
 if(!response.ok||!response.body){await response.body?.cancel().catch(()=>{});fail(503,"Serviço Ollama local indisponível");}
 const reader=response.body.getReader(),chunks=[];let length=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max)fail(503,"Resposta de catálogo muito grande");chunks.push(Buffer.from(value));}
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail(503,"Resposta de catálogo inválida");}
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
function progressOf(row){
 if(!row||typeof row!=="object"||Array.isArray(row)||typeof row.status!=="string"||row.status.length>256||row.error)fail(503,"Resposta de download inválida ou falha no Ollama");
 if(row.status==="success")return {phase:"verifying",layer:null,completedBytes:null,totalBytes:null,success:true};
 if(row.status.startsWith("pulling ")&&typeof row.digest==="string"&&/^sha256:(?:[0-9a-f]{64}|model)$/.test(row.digest)){
  if(!isInt(row.total)||row.total<=0||(row.completed!==undefined&&(!isInt(row.completed)||row.completed>row.total)))fail(503,"Progresso de camada inválido");
  return {phase:"downloading",layer:row.digest==="sha256:model"?"model":row.digest.slice(7,19),completedBytes:row.completed??null,totalBytes:row.total,success:false};
 }
 // Never display/store arbitrary remote messages. Byte counters describe a
 // single content layer, not a percentage for the whole model.
 return {phase:row.status.includes("verifying")||row.status.includes("writing")?"verifying":"preparing",layer:null,completedBytes:null,totalBytes:null,success:false};
}
export function createModelPreparationClient({fetchImpl=fetch,deadlineMs=60*60*1000,idleMs=120000}={}){
 async function request(path,body,signal){
  canceled(signal);
  const res=await fetchImpl(base+path,{method:body===undefined?"GET":"POST",headers:body===undefined?{}:{"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});
  return readJson(res);
 }
 async function existing(name,signal){
  const r=await request("/api/tags",undefined,signal);
  if(!Array.isArray(r.models)||r.models.length>10000)fail(503,"Catálogo Ollama inválido");
  const exact=r.models.filter(m=>m?.name===name||m?.model===name);
  if(!exact.length)return false;
  if(exact.length!==1||remote(exact[0])||exact[0].details?.format!=="gguf"||!isInt(exact[0].size)||exact[0].size===0)fail(409,"A tag já existe, mas não é um modelo GGUF local confirmado. Não será substituída.");
  const details=await request("/api/show",{model:name},signal);
  if(!readyModel(details))fail(409,"A tag já existe, mas não declara conversação local. Não será substituída.");
  return true;
 }
 async function acquire(name,{signal,onProgress=()=>{}}={}){
  if(!known(name))fail(400,"Escolha um modelo inicial do catálogo fixo");
  canceled(signal);
  if(await existing(name,signal))return {alreadyInstalled:true};
  canceled(signal);
  const idle=new AbortController(),deadline=AbortSignal.timeout(deadlineMs);
  const combined=AbortSignal.any([idle.signal,deadline,...(signal?[signal]:[])]);
  let timer=null,reader=null,finished=false,buffer="",rows=0,bytes=0;
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>idle.abort(),idleMs);timer.unref?.();};
  const decoder=new TextDecoder("utf-8",{fatal:true});
  function line(text){
   if(!text.trim())return;
   if(finished||text.length>16384||++rows>500000)fail(503,"Fluxo de download inválido ou excedeu o limite");
   let parsed;try{parsed=JSON.parse(text);}catch{fail(503,"Fluxo de download inválido");}
   const p=progressOf(parsed);finished=p.success;onProgress(p);
  }
  try{
   touch();
   const res=await fetchImpl(base+"/api/pull",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({model:name,stream:true,insecure:false}),redirect:"error",signal:combined});
   if(!res.ok||!res.body){await res.body?.cancel().catch(()=>{});fail(503,"Ollama não aceitou o download do modelo");}
   reader=res.body.getReader();
   while(true){
    canceled(combined);
    const {done,value}=await reader.read();if(done)break;
    touch();bytes+=value.byteLength;if(bytes>64*MiB)fail(503,"Fluxo de progresso excedeu o limite");
    buffer+=decoder.decode(value,{stream:true});let at;
    while((at=buffer.indexOf("\n"))!==-1){line(buffer.slice(0,at).replace(/\r$/,""));buffer=buffer.slice(at+1);}
    if(buffer.length>16384)fail(503,"Linha de progresso grande demais");
   }
   buffer+=decoder.decode();if(buffer.trim())line(buffer.replace(/\r$/,""));
   canceled(combined);
   if(!finished)fail(503,"Ollama não confirmou a conclusão do download");
  }finally{clearTimeout(timer);if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();}}
  canceled(signal);
  // A completion event alone does not establish availability. Verify both
  // the installed catalog and the declared conversational capability.
  if(!await existing(name,signal))fail(503,"O modelo não aparece no catálogo após o download");
  return {alreadyInstalled:false};
 }
 return {acquire};
}

// One task per process. State is volatile and never stores prompts or errors
// from remote providers. No automatic retry, update, deletion or inference.
export function createModelPreparation({client=createModelPreparationClient(),ensureReady=async()=>{},onFinished=()=>{}}={}){
 let current=null,task=null,controller=null;
 const status=()=>({models:STARTER_MODELS,active:!!task,job:current?{...current}:null});
 function start(name){
  if(!known(name))fail(400,"Escolha um modelo inicial do catálogo fixo");
  if(task)fail(409,"Já existe uma preparação de modelo em andamento");
  const mine=new AbortController();controller=mine;
  const id=randomUUID();
  current={id,model:name,state:"preparing",phase:"preparing",layer:null,completedBytes:null,totalBytes:null,error:null};
  // Defer work until after task is assigned, even if a dependency throws.
  task=Promise.resolve().then(async()=>{
   await ensureReady(mine.signal);canceled(mine.signal);
   const result=await client.acquire(name,{signal:mine.signal,onProgress:p=>{
    if(mine.signal.aborted)return;
    current={...current,state:"running",phase:p.phase,layer:p.layer,completedBytes:p.completedBytes,totalBytes:p.totalBytes};
   }});
   canceled(mine.signal);current={...current,state:result.alreadyInstalled?"already-installed":"ready",phase:"verifying",layer:null,completedBytes:null,totalBytes:null};
  }).catch(e=>{
   const message=mine.signal.aborted?null:(e?.status===409?"O modelo existente não será substituído. Verifique o catálogo.":e?.status===424?"Ollama não está pronto. Verifique a instalação local.":"Não foi possível concluir e verificar o modelo. Confira Ollama, conexão e armazenamento.");
   current={...current,state:mine.signal.aborted?"cancelled":"failed",error:message,layer:null,completedBytes:null,totalBytes:null};
  }).finally(()=>{task=null;controller=null;onFinished();});
  return status();
 }
 function cancel(id){
  if(!current||id!==current.id)fail(409,"A preparação selecionada não é a atual");
  if(!task)return status();
  current={...current,state:"cancelling"};controller.abort();return status();
 }
 function cancelActive(){if(task)cancel(current.id);}
 async function close(){cancelActive();await task;}
 return {status,start,cancel,cancelActive,close};
}
