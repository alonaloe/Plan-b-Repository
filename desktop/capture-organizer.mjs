// Deterministic, local suggestions only. Source text is data, never executable.
import {createHash} from "node:crypto";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const norm=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const idOk=n=>Number.isSafeInteger(n)&&n>0;
export function classifyCapture(text){
 const pieces=text.split(/\r?\n|(?<=[.!?;])\s+/).map(s=>s.trim()).filter(Boolean);
 const items=[],seen=new Set();let omitted=0;
 for(const excerpt of pieces){
  const n=norm(excerpt).replace(/^[-•*]\s*/,"");
  // Explicit intentions only. Questions and negations are not actionable.
  let kind="nota",reason="Registro geral";
  if(!/[?]/.test(n)&&!/\b(nao|nunca|talvez|se eu)\b/.test(n)){
   if(/\b(me lembre|lembrete|lembrar de)\b/.test(n)){kind="tarefa";reason="Pedido de lembrança";}
   else if(/\b(preciso|tenho que|devo|vou|tarefa:|to do:|need to|must)\b/.test(n)){kind="tarefa";reason="Intenção de ação";}
   else if(/\b(reuniao|consulta marcada|compromisso|appointment|meeting)\b/.test(n)){kind="evento";reason="Possível compromisso";}
   else if(/\b(ideia|projeto|imagina|poderia|idea)\b/.test(n)){kind="ideia";reason="Ideia ou projeto";}
  }
  if(kind==="nota")continue;
  if(excerpt.length>2000){omitted++;continue;}
  if(seen.has(excerpt))continue;seen.add(excerpt);
  if(items.length>=15){omitted++;continue;}
  items.push({kind,reason,excerpt,title:excerpt.replace(/\s+/g," ").slice(0,100)});
 }
 return {items,omitted};
}
export function createCaptureOrganizer(store,voice){
 function source(cardId,fileId){
  if(!idOk(cardId)||fileId!==null&&!idOk(fileId))fail(400,"Origem inválida");
  const card=store.get("cards",cardId);
  if(!card?.data?.quickCapture)fail(404,"Captura não encontrada");
  let text=card.body,origin="nota";
  if(fileId!==null){
   const job=voice.get(fileId);
   if(job.cardId!==cardId||job.status!=="done")fail(409,"Transcrição não pertence à captura ou não está concluída");
   text=job.editedText??job.rawText;origin=job.editedText!==null?"transcrição revisada":"transcrição automática";
  }
  if(typeof text!=="string"||text.length>40000||!text.trim())fail(400,"A origem ainda não tem texto");
  return {card,text,origin,digest:hash([cardId,fileId,text,origin,card.spaceId])};
 }
 function preview(cardId,fileId=null){
  const s=source(cardId,fileId),r=classifyCapture(s.text);
  const linked=new Set(store.list("links").filter(l=>l.fromId===cardId&&l.label==="Organizado a partir da captura").map(l=>l.toId));
  const existing=new Map(store.list("cards").filter(c=>linked.has(c.id)&&typeof c.data?.captureSuggestion==="string").map(c=>[c.data.captureSuggestion,c.id]));
  return {cardId,fileId,origin:s.origin,digest:s.digest,omitted:r.omitted,items:r.items.map(i=>{
   const key=hash([s.card.data.quickCapture.id,fileId,i.excerpt]);return {...i,key,createdCardId:existing.get(key)??null};
  })};
 }
 function accept(b){
  if(!b||b.confirmed!==true||!idOk(b.cardId)||b.fileId!==null&&!idOk(b.fileId)||typeof b.digest!=="string"||!/^[a-f0-9]{64}$/.test(b.digest)||typeof b.key!=="string"||!/^[a-f0-9]{64}$/.test(b.key)||!["tarefa","evento","ideia"].includes(b.kind))fail(400,"Confirme uma sugestão válida");
  return store.transaction(()=>{
   const p=preview(b.cardId,b.fileId);if(p.digest!==b.digest)fail(409,"Origem alterada; analise novamente");
   const i=p.items.find(i=>i.key===b.key);if(!i)fail(404,"Sugestão não encontrada");
   if(i.createdCardId)return {card:store.requireRecord("cards",i.createdCardId),duplicate:true};
   const original=store.requireRecord("cards",b.cardId);
   const card=store.add("cards",{spaceId:original.spaceId,type:b.kind,title:i.title,body:i.excerpt,status:"aberta",dueAt:null,data:{captureSuggestion:i.key,captureSourceFileId:b.fileId===null?"":String(b.fileId),captureSourceDigest:p.digest,captureOrigin:p.origin}});
   store.add("links",{fromId:b.cardId,toId:card.id,label:"Organizado a partir da captura"});
   return {card,duplicate:false};
  });
 }
 return {preview,accept};
}

// Inbox triage uses existing captures; original ID, text, audio and receipts remain unchanged.
const hubStates=["pendente","estudar","guardar","arquivado"];
const hubInfo=card=>{
 const h=card.data?.captureHub;
 return {state:hubStates.includes(h?.state)?h.state:"pendente",topic:typeof h?.topic==="string"?h.topic:"",note:typeof h?.note==="string"?h.note:""};
};
const hubDigest=card=>hash([card.id,card.spaceId,card.title,card.body,card.updatedAt,card.data]);
export function createCaptureHub(store){
 function list(body){
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["state","query","page"].includes(k)))fail(400,"Filtros do hub inválidos");
  const {state="pendente",query="",page=1}=body;
  if(!["todos",...hubStates].includes(state)||typeof query!=="string"||query.length>200||!Number.isSafeInteger(page)||page<1||page>100000)fail(400,"Filtros do hub inválidos");
  const spaces=store.list("spaces").map(({id,name})=>({id,name}));
  const names=new Map(spaces.map(s=>[s.id,s.name]));
  const captures=store.list("cards").filter(c=>c.data?.quickCapture);
  const counts={todos:captures.length,pendente:0,estudar:0,guardar:0,arquivado:0};
  for(const c of captures)counts[hubInfo(c).state]++;
  const needle=norm(query.trim());
  const results=captures.filter(c=>{
   const h=hubInfo(c);
   return (state==="todos"||state===h.state)&&norm([c.title,c.body,c.data.quickCapture.category,c.data.captureImport?.origin??"",h.topic,h.note,names.get(c.spaceId)].join(" ")).includes(needle);
  });
  const items=results.slice((page-1)*20,page*20).map(c=>{
   const h=hubInfo(c),body=String(c.body??""),links=(body.match(/https?:\/\/[^\s<>"']+/gi)||[]).length;
   return {id:c.id,title:c.title,text:body,createdAt:c.createdAt,spaceId:c.spaceId,spaceName:names.get(c.spaceId)??"",category:c.data.quickCapture.category,hasAudio:!!c.data.quickCapture.hasAudio,importOrigin:typeof c.data.captureImport?.origin==="string"?c.data.captureImport.origin:null,links,digest:hubDigest(c),...h};
  });
  return {counts,total:results.length,page,items,spaces};
 }
 function review(b){
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["id","digest","state","topic","note","spaceId","confirmed"].includes(k))||!idOk(b.id)||typeof b.digest!=="string"||!/^[a-f0-9]{64}$/.test(b.digest)||!hubStates.includes(b.state)||typeof b.topic!=="string"||b.topic.length>100||typeof b.note!=="string"||b.note.length>2000||b.spaceId!==null&&!idOk(b.spaceId)||b.confirmed!==true)fail(400,"Confirme a classificação e o destino");
  return store.transaction(()=>{
   const card=store.get("cards",b.id);
   if(!card?.data?.quickCapture)fail(404,"Captura não encontrada");
   if(hubDigest(card)!==b.digest)fail(409,"Captura alterada; recarregue o hub");
   const destination=b.spaceId===null?card.spaceId:b.spaceId;
   store.requireRecord("spaces",destination);
   const updated=store.save("cards",card.id,{spaceId:destination,data:{...card.data,captureHub:{state:b.state,topic:b.topic.trim(),note:b.note.trim(),reviewedAt:new Date().toISOString()}}});
   return {id:updated.id,spaceId:updated.spaceId,digest:hubDigest(updated),...hubInfo(updated)};
  });
 }
 function analysisInput(b){
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["id","digest","model","confirmed","localOnlyConfirmed"].includes(k))||!idOk(b.id)||typeof b.digest!=="string"||!/^[a-f0-9]{64}$/.test(b.digest)||b.confirmed!==true||b.localOnlyConfirmed!==true)fail(400,"Confirme a captura e o envio ao modelo local");
  const card=store.get("cards",b.id);
  if(!card?.data?.quickCapture)fail(404,"Captura não encontrada");
  if(hubDigest(card)!==b.digest)fail(409,"Captura alterada; recarregue o hub");
  if(typeof card.body!=="string"||!card.body.trim())fail(400,"A análise precisa de texto. Transcreva ou escreva uma nota antes.");
  let end=Math.min(card.body.length,8000);
  if(end<card.body.length&&/[\uDC00-\uDFFF]/.test(card.body[end]))end--;
  return {id:card.id,title:String(card.title??"").slice(0,200),text:card.body.slice(0,end),truncated:end<card.body.length};
 }
 function duplicateInfo(id){
  const card=store.get("cards",id);
  if(!card?.data?.quickCapture)fail(404,"Captura não encontrada");
  const key=v=>String(v??"").trim().replace(/\s+/g," ");
  const original=key(card.body);
  if(!original)return {count:0,ids:[]};
  const matches=store.list("cards").filter(c=>c.id!==id&&c.data?.quickCapture&&key(c.body)===original);
  return {count:matches.length,ids:matches.slice(0,10).map(c=>c.id)};
 }
 // Local lexical links, not factual verification or semantic similarity.
 function relatedInfo(id){
  const card=store.get("cards",id);if(!card?.data?.quickCapture)fail(404,"Captura não encontrada");
  const stop=new Set("para pelo pela pelos pelas sobre entre como quando onde porque então mais muito este esta isso esse essa aquilo foram sendo ainda pode você temos tenho tema the and with from this that about your have will what when where".split(" ").map(norm));
  const words=v=>new Set((norm(String(v??"").slice(0,8000)).match(/[\p{L}\p{N}]{4,}/gu)||[]).filter(w=>!stop.has(w)&&!/^[0-9]+$/.test(w)));
  const query=words(card.body),key=v=>String(v??"").trim().replace(/\s+/g," ");
  const candidates=store.list("cards").filter(c=>c.id!==id&&c.data?.quickCapture);
  const compared=candidates.slice(0,500),matches=[];
  for(const other of compared){
   if(key(other.body)===key(card.body))continue;
   const tokens=words(other.body),shared=[...query].filter(w=>tokens.has(w));
   if(shared.length<2)continue;
   matches.push({id:other.id,title:String(other.title??"").slice(0,200),shared:shared.length,score:shared.length/Math.sqrt(query.size*tokens.size)});
  }
  matches.sort((a,b)=>b.score-a.score||a.id-b.id);
  return {method:"lexical",scanned:compared.length,total:candidates.length,items:matches.slice(0,5).map(({id,title,shared})=>({id,title,shared}))};
 }
 return {list,review,analysisInput,duplicateInfo,relatedInfo};
}
