// Read-only personal memory search: cards, completed voice transcripts and explicitly included conversation archives.
import {createHash,randomUUID} from "node:crypto";
// Dates use the PC's local calendar; no interpretation of content as instructions.
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const kinds=["all","capture","task","event","idea","note","voice","conversation"];
const periods=["all","today","week","last7","dueToday"];
const categories=["all","Ideia","Trabalho","Família","Projeto","Pessoal","Outro"];
const text=v=>typeof v==="string"?v:"";
const stamp=v=>typeof v==="string"&&v.length?Date.parse(v):NaN;
const dateFmt=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
export function recallWindow(period,date=new Date()){
 const day=new Date(date.getFullYear(),date.getMonth(),date.getDate()),end=new Date(day);
 end.setDate(end.getDate()+1);
 const start=new Date(day);
 if(period==="week")start.setDate(start.getDate()-(start.getDay()+6)%7);
 if(period==="last7")start.setDate(start.getDate()-6);
 return {start:start.getTime(),end:end.getTime(),now:date.getTime(),today:dateFmt(day),from:dateFmt(start)};
}
function excerpt(body,terms){
 const hay=norm(body),positions=terms.map(t=>hay.indexOf(t)).filter(i=>i>=0);
 const start=positions.length?Math.max(0,Math.min(...positions)-90):0;
 return (start?"…":"")+body.slice(start,start+300)+(start+300<body.length?"…":"");
}
export function searchPersonalMemory(store,body,date=new Date(),internalLimit=30,internalOffset=0,includeContent=false,excludeCardId=null){
 if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["query","kind","period","category","openOnly","includeArchives"].includes(k)))fail(400,"Filtros inválidos");
 const {query="",kind="all",period="all",category="all",openOnly=false,includeArchives=false}=body;
 if(typeof query!=="string"||query.length>200||!kinds.includes(kind)||!periods.includes(period)||!categories.includes(category)||typeof openOnly!=="boolean"||typeof includeArchives!=="boolean"||(period==="dueToday"&&!["task","event"].includes(kind)))fail(400,"Filtros inválidos");
 const terms=[...new Set(norm(query.trim()).split(/\s+/).filter(Boolean))];
 if(terms.length>12)fail(400,"Use até 12 termos de pesquisa");
 const w=recallWindow(period,date),cards=store.list("cards"),byId=new Map(cards.map(c=>[c.id,c])),spaces=new Map(store.list("spaces").map(s=>[s.id,s.name]));
 const inherited=new Map();
 for(const l of store.list("links"))if(l.label==="Organizado a partir da captura"){
  const c=byId.get(l.fromId),target=byId.get(l.toId);
  if(c?.data?.quickCapture&&target?.data?.captureSuggestion)inherited.set(l.toId,c);
 }
 const results=[];let unscheduled=0;
 function add(c,item,source){
  const base=source??c,originCategory=base.data?.quickCapture?.category;
  if(excludeCardId!==null&&(c.id===excludeCardId||base.id===excludeCardId))return;
  const cat=categories.slice(1).includes(originCategory)?originCategory:null;
  const space=text(spaces.get(c.spaceId)).slice(0,160);
  if(category!=="all"&&cat!==category&&norm(space)!==norm(category))return;
  if(openOnly&&c.status!=="aberta")return;
  const title=text(c.title),content=text(item.content);
  if(!terms.every(t=>norm([title,content,cat,space].join(" ")).includes(t)))return;
  const due=stamp(c.dueAt),created=stamp(base.createdAt);
  if(period==="dueToday"){
   if(!Number.isFinite(due)){unscheduled++;return;}
   if(due>=w.end)return;
  }else if(period!=="all"&&(!Number.isFinite(created)||created<w.start||created>=w.end))return;
  const row={cardId:c.id,spaceId:c.spaceId,sourceCardId:base.id,fileId:item.fileId??null,kind:item.kind,source:item.source,title:title.slice(0,200),excerpt:excerpt(content,terms),category:cat,space,createdAt:text(base.createdAt).slice(0,40),dueAt:Number.isFinite(due)?text(c.dueAt).slice(0,40):null,status:text(c.status).slice(0,40),overdue:c.status==="aberta"&&Number.isFinite(due)&&due<w.now,_time:period==="dueToday"?due:created};
  const {_time,...visible}=row;
  row.digest=createHash("sha256").update(JSON.stringify([visible,content])).digest("hex");
  results.push(includeContent?{...row,_content:content}:row);
 }
 const types={tarefa:"task",evento:"event",ideia:"idea",nota:"note"};
 for(const c of cards){
  const isCapture=!!c.data?.quickCapture,origin=inherited.get(c.id),type=Object.hasOwn(types,c.type)?types[c.type]:null;
  if(!type)continue;
  const matches=kind==="all"||kind===type||(isCapture&&(kind==="capture"||kind==="idea"&&c.data.quickCapture.category==="Ideia"));
  if(matches)add(c,{kind:isCapture?"capture":type,source:isCapture?(c.data.captureVoice?"cópia de transcrição revisada":"captura de texto"):origin?"cartão de captura":"cartão",content:c.body},origin);
 }
 if(["all","capture","voice","idea"].includes(kind)){
  for(const j of store.db.prepare("SELECT file_id,card_id,raw_text,edited_text FROM voice_jobs WHERE status='done'").iterate()){
   const c=byId.get(j.card_id);
   if(!c?.data?.quickCapture||kind==="idea"&&c.data.quickCapture.category!=="Ideia")continue;
   const v=j.edited_text??j.raw_text;if(typeof v!=="string"||!v.trim())continue;
   add(c,{kind:"voice",source:j.edited_text!==null?"transcrição revisada":"transcrição automática",content:v,fileId:j.file_id});
  }
 }
 // Conversation archives have an import date, not a task status, due date, category or map.
 if((kind==="conversation"||kind==="all"&&includeArchives)&&category==="all"&&!openOnly&&period!=="dueToday"){
  for(const rec of store.db.prepare("SELECT id,data FROM records WHERE kind='conversationArchives'").iterate()){
   const a=JSON.parse(rec.data),raw=text(a.text),title=text(a.title),origin=text(a.source),created=stamp(a.createdAt);
   if(period!=="all"&&(!Number.isFinite(created)||created<w.start||created>=w.end))continue;
   let content=raw;
   if(origin==="Plan-B celular (histórico informado)"){
    try{const v=JSON.parse(raw);if(typeof v.pergunta==="string"&&typeof v.resposta==="string")content="Pergunta: "+v.pergunta+"\nResposta anterior da IA (não verificada): "+v.resposta;}catch{}
   }
   const hay=norm([title,content,origin].join(" "));if(!terms.every(t=>hay.includes(t)))continue;
   const row={archiveId:rec.id,cardId:null,spaceId:null,sourceCardId:null,fileId:null,kind:"conversation",source:"conversa arquivada · "+origin.slice(0,80),title:title.slice(0,200),excerpt:excerpt(content,terms),category:null,space:"",createdAt:text(a.createdAt).slice(0,40),dueAt:null,status:"arquivada",overdue:false};
   const digest=createHash("sha256").update(JSON.stringify([row,raw])).digest("hex");
   results.push({...row,digest,_time:created,...(includeContent?{_content:content}:{})});
  }
 }
 results.sort((a,b)=>period==="dueToday"?a._time-b._time||b.cardId-a.cardId:(b._time||0)-(a._time||0)||(b.cardId??b.archiveId)-(a.cardId??a.archiveId)||(b.fileId??0)-(a.fileId??0));
 return {total:results.length,limit:internalLimit,unscheduled,today:w.today,from:period==="all"||period==="dueToday"?null:w.from,period,items:results.slice(internalOffset,internalOffset+internalLimit).map(({_time,...r})=>r)};
}

// Resolve the exact preview again on the server. No caller-provided text is trusted.
export function resolvePersonalContext(store,filters,refs,date=new Date()){
 if(!Array.isArray(refs)||refs.length<1||refs.length>5)fail(400,"Selecione de 1 a 5 fontes da memória");
 const current=searchPersonalMemory(store,filters,date),seen=new Set();
 return refs.map((ref,i)=>{
  if(!ref||typeof ref!=="object"||Array.isArray(ref)||typeof ref.digest!=="string"||!/^[a-f0-9]{64}$/.test(ref.digest))fail(400,"Referência de memória inválida");
  const archive=Object.hasOwn(ref,"archiveId");
  if(archive?Object.keys(ref).length!==2||!Number.isSafeInteger(ref.archiveId)||ref.archiveId<1:Object.keys(ref).length!==3||Object.keys(ref).some(k=>!["cardId","fileId","digest"].includes(k))||!Number.isSafeInteger(ref.cardId)||ref.cardId<1||ref.fileId!==null&&(!Number.isSafeInteger(ref.fileId)||ref.fileId<1))fail(400,"Referência de memória inválida");
  const key=archive?"arquivo:"+ref.archiveId:"cartão:"+ref.cardId+":"+ref.fileId;
  if(seen.has(key))fail(400,"Fonte repetida");seen.add(key);
  const row=current.items.find(r=>archive?r.archiveId===ref.archiveId:r.cardId===ref.cardId&&r.fileId===ref.fileId);
  if(!row||row.digest!==ref.digest)fail(409,"Fonte da memória mudou ou saiu da pesquisa; pesquise novamente");
  const id="M"+(i+1);
  if(archive)return {id,title:row.title,source:row.source+" · arquivo #"+row.archiveId+" · importado: "+row.createdAt+" · diálogo histórico, não confirmação de fatos",excerpt:row.excerpt,archiveId:row.archiveId,cardId:null,fileId:null,spaceId:null};
  const source=[row.source,"cartão #"+row.cardId,row.fileId!==null?"áudio #"+row.fileId:null,row.category?"categoria: "+row.category:null,"mapa: "+row.space,"criado: "+row.createdAt,"estado: "+row.status,row.dueAt?"prazo: "+row.dueAt:null].filter(Boolean).join(" · ");
  return {id,title:row.title,source,excerpt:row.excerpt,cardId:row.cardId,fileId:row.fileId,spaceId:row.spaceId};
 });
}


// Opt-in derived cache, stored alongside local memory. Never stores queries or plain text.
const cacheDefault=4096,cacheChoices=[4096,8192,16384,32768],cacheCapacityKey="semanticCacheCapacityV1";
const hash=v=>createHash("sha256").update(v).digest("hex");
export function createSemanticCache(db){
 db.exec(`CREATE TABLE IF NOT EXISTS semantic_cache (
  key TEXT PRIMARY KEY, record_id INTEGER NOT NULL, file_id INTEGER, vector BLOB NOT NULL, touched INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS semantic_history_index (
  key TEXT PRIMARY KEY, model TEXT NOT NULL, identity TEXT NOT NULL, digest TEXT NOT NULL, window_index INTEGER NOT NULL
 );
 CREATE INDEX IF NOT EXISTS semantic_history_model ON semantic_history_index(model,identity);
 CREATE TABLE IF NOT EXISTS semantic_archive_optin (record_id INTEGER PRIMARY KEY, digest TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS semantic_optin_update AFTER UPDATE ON records BEGIN DELETE FROM semantic_archive_optin WHERE record_id=OLD.id; END;
 CREATE TRIGGER IF NOT EXISTS semantic_optin_delete AFTER DELETE ON records BEGIN DELETE FROM semantic_archive_optin WHERE record_id=OLD.id; END;
 CREATE TRIGGER IF NOT EXISTS semantic_history_cache_delete AFTER DELETE ON semantic_cache BEGIN DELETE FROM semantic_history_index WHERE key=OLD.key; END;
 CREATE INDEX IF NOT EXISTS semantic_cache_record ON semantic_cache(record_id);
 CREATE INDEX IF NOT EXISTS semantic_cache_file ON semantic_cache(file_id);
 CREATE TRIGGER IF NOT EXISTS semantic_record_update AFTER UPDATE ON records BEGIN DELETE FROM semantic_cache WHERE record_id=OLD.id; END;
 CREATE TRIGGER IF NOT EXISTS semantic_record_delete AFTER DELETE ON records BEGIN DELETE FROM semantic_cache WHERE record_id=OLD.id; END;
 CREATE TRIGGER IF NOT EXISTS semantic_voice_update AFTER UPDATE ON voice_jobs BEGIN DELETE FROM semantic_cache WHERE file_id=OLD.file_id; END;
 CREATE TRIGGER IF NOT EXISTS semantic_voice_delete AFTER DELETE ON voice_jobs BEGIN DELETE FROM semantic_cache WHERE file_id=OLD.file_id; END;
 CREATE TRIGGER IF NOT EXISTS semantic_file_delete AFTER DELETE ON files BEGIN DELETE FROM semantic_cache WHERE file_id=OLD.id; END;`);
 const get=db.prepare("SELECT vector FROM semantic_cache WHERE key=?");
 const put=db.prepare("INSERT INTO semantic_cache(key,record_id,file_id,vector,touched) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET vector=excluded.vector,touched=excluded.touched");
 const putHistory=db.prepare("INSERT INTO semantic_history_index(key,model,identity,digest,window_index) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET model=excluded.model,identity=excluded.identity,digest=excluded.digest,window_index=excluded.window_index");
 const listHistory=db.prepare("SELECT i.key,c.record_id AS id,i.digest,i.window_index AS idx FROM semantic_history_index i JOIN semantic_cache c ON c.key=i.key WHERE i.model=? AND i.identity=? AND c.file_id IS NULL ORDER BY c.record_id,i.window_index,i.key LIMIT ?");
 const readCapacity=db.prepare("SELECT value FROM meta WHERE key=?"),saveCapacity=db.prepare("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
 const capacity=()=>{const value=Number(readCapacity.get(cacheCapacityKey)?.value);return cacheChoices.includes(value)?value:cacheDefault;};
 const stat=()=>db.prepare("SELECT count(*) AS count,coalesce(sum(length(vector)),0) AS bytes FROM semantic_cache").get();
 return {
  read(key,dimensions){const blob=get.get(key)?.vector;if(!blob)return null;
   dimensions=dimensions??blob.byteLength/4;
   if(!Number.isSafeInteger(dimensions)||dimensions<2||dimensions>4096||blob.byteLength!==dimensions*4)return null;
   const b=Buffer.from(blob),v=Array.from({length:dimensions},(_,i)=>b.readFloatLE(i*4));
   if(v.some(x=>!Number.isFinite(x)))return null;
   const magnitude=Math.hypot(...v);return magnitude>1e-12&&Number.isFinite(magnitude)?v.map(x=>x/magnitude):null;},
  historyRows(model,identity){return listHistory.all(model,identity,capacity());},
  capacity,
  capacityStatus(){const n=capacity();return {...stat(),capacity:n,choices:[...cacheChoices],maxVectorBytes:n*4096*4};},
  configureCapacity(expected,next){
   if(!cacheChoices.includes(expected)||!cacheChoices.includes(next))fail(400,"Escolha uma capacidade válida");
   db.exec("BEGIN IMMEDIATE");
   try{
    if(capacity()!==expected)fail(409,"Capacidade alterada; consulte novamente");
    if(stat().count>next)fail(409,"Capacidade inferior à ocupação atual; nenhum vetor foi removido");
    saveCapacity.run(cacheCapacityKey,String(next));db.exec("COMMIT");
   }catch(e){db.exec("ROLLBACK");throw e;}
   return this.capacityStatus();
  },
  write(entries,{noEvict=false}={}){
   db.exec("BEGIN IMMEDIATE");
   try{
    const cacheLimit=capacity();
    if(noEvict&&stat().count+new Set(entries.filter(e=>!get.get(e.key)).map(e=>e.key)).size>cacheLimit)fail(409,"Cache sem espaço para indexação contínua");
    for(const {key,recordId,fileId,vector,history} of entries){
    const b=Buffer.alloc(vector.length*4);vector.forEach((x,i)=>b.writeFloatLE(x,i*4));put.run(key,recordId,fileId,b,Date.now());
    if(history)putHistory.run(key,history.model,history.identity,history.digest,history.index);
   }
   db.prepare("DELETE FROM semantic_cache WHERE key IN (SELECT key FROM semantic_cache ORDER BY touched DESC,key LIMIT -1 OFFSET ?)").run(cacheLimit);
   db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}
  },
  status:stat,
  clear(){db.exec("DELETE FROM semantic_cache");return stat();}
 };
}
// Bounded, on-demand search with configurable coverage. Optional local cache, scoped to the verified model.
// Character offsets are UTF-16, as in the original JavaScript string.
// Continuous windows: 300 UTF-16 units with 40 units of overlap, 4 per page.
// Count from length without allocating windows for the entire conversation.
const continuousCount=length=>Math.max(1,1+Math.ceil((length-300)/260));
const continuousPages=length=>Math.ceil(continuousCount(length)/4);
function passages(content,depth,passagePage,passagePages=1){
 const text=content??"",width=300;
 const length=text.length,max=4;
 let starts;
 if(depth==="continuous"){
  const first=(passagePage-1)*max,count=continuousCount(length);
  starts=Array.from({length:Math.max(0,Math.min(max*passagePages,count-first))},(_,i)=>(first+i)*260);
 }else if(depth==="preview")starts=[0];
 else starts=length<=width?[0]:length<=max*width?Array.from({length:Math.ceil(length/width)},(_,i)=>i*width):Array.from({length:max},(_,i)=>Math.round(i*(length-width)/(max-1)));
 return starts.map(start=>{let end=Math.min(length,start+width);
  // Do not split a surrogate pair at a passage boundary.
  if(start>0&&/[\uDC00-\uDFFF]/.test(text[start]))start--;
  if(end<length&&/[\uDC00-\uDFFF]/.test(text[end]))end++;
  return {start,end,text:(start?"…":"")+text.slice(start,end)+(end<length?"…":"")};});
}
export async function searchSemanticMemory(store,body,embed,signal,cacheOptions,excludeCardId=null){
 if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["query","filters","model","confirmed","localOnlyConfirmed","depth","page","cache","passagePage","sourcePages","passagePages"].includes(k))||body.confirmed!==true||body.localOnlyConfirmed!==true||typeof body.query!=="string"||!body.query.trim()||body.query.length>500||!body.filters||typeof body.filters!=="object"||Array.isArray(body.filters)||body.filters.query!=="")fail(400,"Confirme o escopo, modelo local e a consulta semântica");
 const {depth="preview",page=1,cache=false,passagePage=1,sourcePages=1,passagePages=1}=body;
 if(typeof cache!=="boolean")fail(400,"Preferência de cache inválida");
 if(cache&&(!cacheOptions?.cache||typeof cacheOptions.identity!=="function"))fail(503,"Cache local indisponível");
 if(!["preview","deep","continuous"].includes(depth)||!Number.isSafeInteger(page)||page<1||page>1000||!Number.isSafeInteger(passagePage)||passagePage<1||passagePage>4096||depth!=="continuous"&&passagePage!==1)fail(400,"Profundidade ou página inválida");
 // A single snapshot and query vector across a bounded rectangle of source/fragment pages.
 if(!Number.isSafeInteger(sourcePages)||sourcePages<1||sourcePages>4||!Number.isSafeInteger(passagePages)||passagePages<1||passagePages>4||sourcePages*passagePages>4||page+sourcePages-1>1000||passagePage+passagePages-1>4096||depth!=="continuous"&&passagePages!==1)fail(400,"Lote de páginas inválido (máximo quatro combinações)");
 const offset=(page-1)*60,limit=sourcePages*60,scope=searchPersonalMemory(store,body.filters,new Date(),limit,offset,true,excludeCardId);
 const sourcePageEnd=Math.max(page,Math.min(page+sourcePages-1,Math.ceil(scope.total/60)));
 const candidates=scope.items.flatMap(({_content,...r},i)=>passages(_content,depth,passagePage,passagePages).map(p=>({i,p,input:[r.title,p.text].filter(Boolean).join("\n")})));
 const scanned=new Set(candidates.map(c=>c.i)).size;
 const maxPassagePage=depth==="continuous"?Math.max(0,...scope.items.map(r=>continuousPages(r._content.length))):scope.items.length?1:0;
 const passagePageEnd=Math.max(passagePage,Math.min(passagePage+passagePages-1,maxPassagePage));
 const partial=scope.items.filter(r=>depth==="continuous"?continuousPages(r._content.length)>passagePageEnd||passagePage>1:r._content.length>(depth==="deep"?1200:300)).length;
 const remaining=depth==="continuous"?scope.items.filter(r=>continuousPages(r._content.length)>passagePageEnd).length:0;
 const coverage={total:scope.total,sourceCount:scope.items.length,scanned,passages:candidates.length,partial,page,sourcePages,sourcePageEnd,depth,passagePage,passagePages,passagePageEnd,maxPassagePage,remaining,truncated:scope.total>scope.items.length||partial>0};
 if(!candidates.length)return {...coverage,items:[],reused:0,computed:0};
 const vectors=[],entries=[];
 const identity=cache?await cacheOptions.identity(body.model,signal):null;
 if(cache&&(typeof identity!=="string"||!/^[a-f0-9]{64}$/.test(identity)))fail(503,"Identidade do modelo inválida");
 const q=await embed(body.model,[body.query.trim()],signal,identity);
 const normVector=v=>{
  if(!Array.isArray(v)||v.length<2||v.length>4096||v.some(x=>typeof x!=="number"||!Number.isFinite(x)))fail(503,"Vetor inválido do modelo local");
  const mag=Math.hypot(...v);if(!Number.isFinite(mag)||mag<=1e-12)fail(503,"Vetor sem magnitude válida");
  return v.map(x=>x/mag);
 };
 if(!Array.isArray(q)||q.length!==1)fail(503,"Resposta de vetores inválida");
 const query=normVector(q[0]);let reused=0;
 const misses=[];
 for(const [j,c] of candidates.entries()){
  const row=scope.items[c.i],key=cache?hash(JSON.stringify(["v1",body.model,identity,row.archiveId??row.cardId,row.fileId??null,row.digest,c.input])):null;
  const cached=key?cacheOptions.cache.read(key,query.length):null;
  if(cached){vectors[j]=cached;reused++;entries.push({key,recordId:row.archiveId??row.cardId,fileId:row.fileId??null,vector:cached});}
  else misses.push({j,key,c,row});
 }
 for(let i=0;i<misses.length;i+=6){
  if(signal?.aborted)throw signal.reason;
  const batch=misses.slice(i,i+6),out=await embed(body.model,batch.map(m=>m.c.input),signal,identity);
  if(!Array.isArray(out)||out.length!==batch.length)fail(503,"Quantidade incorreta de vetores");
  for(const [k,v] of out.entries()){const n=normVector(v);if(n.length!==query.length)fail(503,"Modelo retornou dimensões inconsistentes");const m=batch[k];vectors[m.j]=n;if(cache)entries.push({key:m.key,recordId:m.row.archiveId??m.row.cardId,fileId:m.row.fileId??null,vector:n});}
 }
 if(signal?.aborted)throw signal.reason;
 if(cache&&await cacheOptions.identity(body.model,signal)!==identity)fail(409,"Modelo alterado durante a pesquisa");
 if(signal?.aborted)throw signal.reason;
 const fresh=searchPersonalMemory(store,body.filters,new Date(),limit,offset,false,excludeCardId);
 if(fresh.total!==scope.total||JSON.stringify(fresh.items.map(r=>r.digest))!==JSON.stringify(scope.items.map(r=>r.digest)))fail(409,"Fontes alteradas durante a pesquisa; tente novamente");
 if(cache)cacheOptions.cache.write(entries);
 const best=new Map();
 for(const [j,c] of candidates.entries()){
  const score=Math.max(-1,Math.min(1,query.reduce((sum,x,k)=>sum+x*vectors[j][k],0)));
  if(!best.has(c.i)||score>best.get(c.i).score)best.set(c.i,{score,p:c.p});
 }
 const items=scope.items.flatMap(({_content,...r},i)=>{const winner=best.get(i);if(!winner)return [];const {score,p}=winner;return [{...r,excerpt:p.text,passageStart:p.start,passageEnd:p.end,sourceLength:_content.length,score}];}).sort((a,b)=>b.score-a.score).slice(0,10).map(r=>({...r,score:Number(r.score.toFixed(3))}));
 return {...coverage,items,reused,computed:misses.length};
}

// Volatile evidence tickets bind selections to actual ranked results. No text or query is retained.
export function createSemanticEvidence(store,{clock=Date.now,ttlMs=600000,maxTickets=32}={}){
 const tickets=new Map();
 const prune=()=>{for(const [id,t] of tickets)if(t.expires<=clock())tickets.delete(id);};
 return {
  issue(filters,result){
   prune();
   if(!result.items.length)return null;
   while(tickets.size>=maxTickets)tickets.delete(tickets.keys().next().value);
   const ticket=randomUUID();
   tickets.set(ticket,{expires:clock()+ttlMs,filters:structuredClone(filters),page:result.page,sourcePages:result.sourcePages,depth:result.depth,passagePage:result.passagePage,passagePages:result.passagePages,items:result.items.map(r=>({digest:r.digest,start:r.passageStart,end:r.passageEnd}))});
   return ticket;
  },
  resolve(ticket,selected){
   prune();
   if(typeof ticket!=="string"||!Array.isArray(selected)||selected.length<1||selected.length>5||selected.some(x=>typeof x!=="string"||!/^[a-f0-9]{64}$/.test(x))||new Set(selected).size!==selected.length)fail(400,"Selecione de uma a cinco fontes distintas");
   const t=tickets.get(ticket);if(!t)fail(409,"Pesquisa expirada; pesquise novamente");
   const scope=searchPersonalMemory(store,t.filters,new Date(),60*t.sourcePages,60*(t.page-1),true);
   return selected.map((digest,i)=>{
    const selected=t.items.find(r=>r.digest===digest);if(!selected)fail(400,"Fonte não pertence aos resultados selecionáveis");
    const row=scope.items.find(r=>r.digest===digest);if(!row)fail(409,"Fonte alterada ou fora do escopo; pesquise novamente");
    const p=passages(row._content,t.depth,t.passagePage,t.passagePages).find(p=>p.start===selected.start&&p.end===selected.end);
    if(!p)fail(409,"Trecho alterado; pesquise novamente");
    const source=[row.source,row.archiveId!=null?"arquivo #"+row.archiveId:"cartão #"+row.cardId,row.fileId!=null?"áudio #"+row.fileId:null,row.archiveId!=null?"diálogo histórico, não confirmação de fatos":null,"trecho "+(p.start+1)+"–"+p.end].filter(Boolean).join(" · ");
    return {id:"M"+(i+1),digest,title:row.title,source,excerpt:p.text,archiveId:row.archiveId,cardId:row.cardId,fileId:row.fileId,spaceId:row.spaceId,passageStart:p.start,passageEnd:p.end,sourceLength:row._content.length};
   });
  }
 };
}

// Historical consultations are plain, untrusted text. No parsing of user-controlled separators.
const semanticArchiveSource="Núcleo local · busca semântica";
export const hubArchiveSource="Hub local · captura incorporada";
export const isHistoricalArchiveSource=source=>source===semanticArchiveSource||source===hubArchiveSource;
const historicalWhere="(json_extract(data,'$.source') IN (?,?) OR id IN (SELECT record_id FROM semantic_archive_optin))";
const archiveDigest=row=>hash(JSON.stringify([row.title,row.source,row.text]));
export function isHistoricalArchive(store,row){
 if(!row||typeof row.text!=="string")return false;
 if(isHistoricalArchiveSource(row.source))return true;
 return store.db.prepare("SELECT digest FROM semantic_archive_optin WHERE record_id=?").get(row.id)?.digest===archiveDigest(row);
}
export function listArchiveOptIns(store,b){
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).join(",")!=="before"||!(b.before===null||Number.isSafeInteger(b.before)&&b.before>0))fail(400,"Página de arquivos inválida");
 const rows=store.db.prepare("SELECT id FROM records WHERE kind='conversationArchives' AND json_extract(data,'$.source') NOT IN (?,?) AND (? IS NULL OR id<?) ORDER BY id DESC LIMIT 21").all(semanticArchiveSource,hubArchiveSource,b.before,b.before);
 const items=rows.slice(0,20).map(({id})=>{const r=store.get("conversationArchives",id);return {id,title:r.title,source:r.source,digest:archiveDigest(r),length:r.text.length,included:isHistoricalArchive(store,r)};});
 return {items,nextBefore:rows.length>20?items.at(-1).id:null};
}
function checkOptIn(store,b){
 const r=store.get("conversationArchives",b.id);
 if(!r||typeof r.text!=="string"||archiveDigest(r)!==b.digest)fail(409,"Arquivo alterado ou excluído; consulte novamente");
 if(isHistoricalArchiveSource(r.source))fail(400,"Esta origem já integra o histórico");
 return r;
}
function applyOptIn(store,r,digest,include){
 if(include)store.db.prepare("INSERT INTO semantic_archive_optin(record_id,digest) VALUES(?,?) ON CONFLICT(record_id) DO UPDATE SET digest=excluded.digest").run(r.id,digest);
 else{
  store.db.prepare("DELETE FROM semantic_cache WHERE record_id=? AND key IN (SELECT key FROM semantic_history_index)").run(r.id);
  store.db.prepare("DELETE FROM semantic_archive_optin WHERE record_id=?").run(r.id);
 }
 return {id:r.id,included:include};
}
const validOptInRef=b=>b&&typeof b==="object"&&!Array.isArray(b)&&Number.isSafeInteger(b.id)&&b.id>0&&typeof b.digest==="string"&&/^[a-f0-9]{64}$/.test(b.digest);
export function configureArchiveOptIn(store,b){
 if(!validOptInRef(b)||Object.keys(b).sort().join(",")!=="confirmed,digest,id,include"||b.confirmed!==true||typeof b.include!=="boolean")fail(400,"Confirme o arquivo e a escolha");
 return store.transaction(()=>applyOptIn(store,checkOptIn(store,b),b.digest,b.include));
}
export function configureArchiveOptInBatch(store,b){
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).sort().join(",")!=="confirmed,include,refs"||b.confirmed!==true||typeof b.include!=="boolean"||!Array.isArray(b.refs)||b.refs.length<1||b.refs.length>20||b.refs.some(r=>!validOptInRef(r)||Object.keys(r).sort().join(",")!=="digest,id,included"||typeof r.included!=="boolean")||new Set(b.refs.map(r=>r.id)).size!==b.refs.length)fail(400,"Confirme de um a vinte arquivos distintos");
 return store.transaction(()=>{
  const rows=b.refs.map(ref=>{
   const r=checkOptIn(store,ref);
   if(isHistoricalArchive(store,r)!==ref.included)fail(409,"Escolha de inclusão alterada; recarregue a página");
   return {r,ref};
  });
  const changed=rows.filter(({ref})=>ref.included!==b.include);
  for(const {r,ref} of changed)applyOptIn(store,r,ref.digest,b.include);
  return {selected:rows.length,changed:changed.length,included:b.include};
 });
}
export function semanticHistoryList(store){
 return store.db.prepare("SELECT id, json_extract(data,'$.title') AS title, json_extract(data,'$.createdAt') AS createdAt FROM records WHERE kind='conversationArchives' AND "+historicalWhere+" ORDER BY id DESC LIMIT 50").all(semanticArchiveSource,hubArchiveSource);
}
export function semanticHistoryPreview(store,id){
 if(!Number.isSafeInteger(id)||id<1)fail(400,"Arquivo inválido");
 const row=store.get("conversationArchives",id);
 if(!isHistoricalArchive(store,row))fail(404,"Consulta semântica arquivada não encontrada");
 let end=Math.min(row.text.length,8000);
 if(end<row.text.length&&/[\uDC00-\uDFFF]/.test(row.text[end]))end--;
 return {id,title:row.title,...(row.source!==semanticArchiveSource?{source:row.source}:{}),digest:hash(JSON.stringify([row.title,row.source,row.text])),text:row.text.slice(0,end),truncated:end<row.text.length};
}
export function resolveSemanticHistory(store,ref){
 if(!ref||typeof ref!=="object"||Array.isArray(ref)||Object.keys(ref).some(k=>!["id","digest"].includes(k))||!Number.isSafeInteger(ref.id)||ref.id<1||typeof ref.digest!=="string"||!/^[a-f0-9]{64}$/.test(ref.digest))fail(400,"Selecione uma consulta arquivada");
 let preview;
 try{preview=semanticHistoryPreview(store,ref.id);}catch(e){if(e.status===404)fail(409,"Consulta anterior excluída; escolha novamente");throw e;}
 if(preview.digest!==ref.digest)fail(409,"Consulta anterior alterada; abra novamente");
 return preview;
}

// Each selected archive is independently reviewed and revalidated. No implicit traversal.
export function resolveSemanticHistories(store,refs){
 if(!Array.isArray(refs)||refs.length<1||refs.length>3)fail(400,"Selecione de uma a três consultas arquivadas");
 const seen=new Set();
 return refs.map(ref=>{
  const preview=resolveSemanticHistory(store,ref);
  if(seen.has(preview.id))fail(400,"Consulta arquivada duplicada");
  seen.add(preview.id);return preview;
 });
}

// Search within explicitly selected historical records, not just their initial preview.
const historyWidth=600,historyStride=500,historyPageSize=12;
const historyCount=length=>Math.max(1,1+Math.ceil((length-historyWidth)/historyStride));
const historyCacheKey=(model,identity,p)=>hash(JSON.stringify(["history-window-v2",model,identity,p.id,p.digest,p.index,p.start,p.end]));
function historyWindow(raw,index){
 let start=index*historyStride,end=Math.min(raw.length,start+historyWidth);
 if(start>0&&/[\uDC00-\uDFFF]/.test(raw[start]))start--;
 end=Math.min(end,start+historyWidth);
 if(end<raw.length&&/[\uDC00-\uDFFF]/.test(raw[end]))end--;
 return {start,end,text:raw.slice(start,end)};
}
export function resolveHistoryPassages(store,refs){
 if(!Array.isArray(refs)||refs.length<1||refs.length>4)fail(400,"Selecione de um a quatro trechos históricos");
 const seen=new Set(),archives=new Map();
 return refs.map(ref=>{
  if(!ref||typeof ref!=="object"||Array.isArray(ref)||Object.keys(ref).some(k=>!["id","digest","index"].includes(k))||!Number.isSafeInteger(ref.index)||ref.index<0)fail(400,"Trecho histórico inválido");
  const key=ref.id+":"+ref.index;if(seen.has(key))fail(400,"Trecho repetido");seen.add(key);
  let a=archives.get(ref.id);
  if(!a){const p=resolveSemanticHistory(store,{id:ref.id,digest:ref.digest});a={p,raw:store.get("conversationArchives",ref.id).text};archives.set(ref.id,a);}
  if(a.p.digest!==ref.digest)fail(409,"Consulta anterior alterada");
  if(ref.index>=historyCount(a.raw.length))fail(400,"Trecho fora do arquivo");
  return {id:a.p.id,title:a.p.title,...(a.p.source?{source:a.p.source}:{}),digest:a.p.digest,index:ref.index,...historyWindow(a.raw,ref.index),sourceLength:a.raw.length,truncated:true};
 });
}
export async function searchHistoryPassages(store,b,embed,signal,cacheOptions,prepare=false){
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!(prepare?["model","historyRefs","page","pageCount","confirmed","localOnlyConfirmed"]:["model","query","historyRefs","page","confirmed","localOnlyConfirmed","cache"]).includes(k))||b.confirmed!==true||b.localOnlyConfirmed!==true||(!prepare&&(typeof b.query!=="string"||!b.query.trim()||b.query.length>500)))fail(400,"Confirme busca local de trechos históricos");
 const cache=prepare?true:b.cache===undefined?false:b.cache;
 if(typeof cache!=="boolean")fail(400,"Preferência de cache inválida");
 if(cache&&(!cacheOptions?.cache||typeof cacheOptions.identity!=="function"))fail(503,"Cache local indisponível");
 const page=b.page??1;if(!Number.isSafeInteger(page)||page<1||page>1000)fail(400,"Página inválida");
 const pageCount=prepare?(b.pageCount??1):1;
 if(!Number.isSafeInteger(pageCount)||pageCount<1||pageCount>2||page+pageCount-1>1000)fail(400,"Lote de páginas inválido");
 const previews=resolveSemanticHistories(store,b.historyRefs),candidates=[];
 let maxPage=0;
 for(const p of previews){
  const raw=store.get("conversationArchives",p.id).text,count=historyCount(raw.length);
  maxPage=Math.max(maxPage,Math.ceil(count/historyPageSize));
  for(let index=(page-1)*historyPageSize;index<Math.min((page+pageCount-1)*historyPageSize,count);index++){
   const window=historyWindow(raw,index);
   if(window.text.trim())candidates.push({id:p.id,title:p.title,...(p.source?{source:p.source}:{}),digest:p.digest,index,...window,sourceLength:raw.length});
  }
 }
 const pageEnd=Math.min(page+pageCount-1,Math.max(page,maxPage));
 const coverage={page,maxPage,scanned:candidates.length,hasMore:pageEnd<Math.min(maxPage,1000),...(prepare?{pageEnd,nextPage:pageEnd<Math.min(maxPage,1000)?pageEnd+1:null}:{})};
 if(!candidates.length)return {...coverage,...(prepare?{}:{items:[]}),reused:0,computed:0};
 const identity=cache?await cacheOptions.identity(b.model,signal):null;
 if(cache&&(typeof identity!=="string"||!/^[a-f0-9]{64}$/.test(identity)))fail(503,"Identidade do modelo inválida");
 const normalize=v=>{
  if(!Array.isArray(v)||v.length<2||v.length>4096||v.some(x=>typeof x!=="number"||!Number.isFinite(x)))fail(503,"Vetor inválido do modelo local");
  const mag=Math.hypot(...v);if(!Number.isFinite(mag)||mag<=1e-12)fail(503,"Vetor sem magnitude válida");
  return v.map(x=>x/mag);
 };
 // Query vector is always recomputed, never persisted. Keys are distinct from general memory search.
 let query=null,dimensions;
 if(!prepare){
  const q=await embed(b.model,[b.query.trim()],signal,identity);
  if(!Array.isArray(q)||q.length!==1)fail(503,"Quantidade incorreta de vetores");
  query=normalize(q[0]);dimensions=query.length;
 }
 const vectors=[query],entries=[],misses=[];
 let reused=0;
 for(const [i,p] of candidates.entries()){
  const key=cache?historyCacheKey(b.model,identity,p):null;
  const vector=key?cacheOptions.cache.read(key,dimensions):null;
  if(vector){dimensions??=vector.length;vectors[i+1]=vector;entries.push({key,recordId:p.id,fileId:null,vector,history:{model:b.model,identity,digest:p.digest,index:p.index}});reused++;}
  else misses.push({i,p,key});
 }
 for(let i=0;i<misses.length;i+=6){
  if(signal?.aborted)throw signal.reason;
  const batch=misses.slice(i,i+6),out=await embed(b.model,batch.map(m=>m.p.text),signal,identity);
  if(!Array.isArray(out)||out.length!==batch.length)fail(503,"Quantidade incorreta de vetores");
  for(const [j,v] of out.entries()){
   const vector=normalize(v),m=batch[j];
   dimensions??=vector.length;
   if(vector.length!==dimensions)fail(503,"Modelo retornou vetor inconsistente");
   vectors[m.i+1]=vector;
   if(cache)entries.push({key:m.key,recordId:m.p.id,fileId:null,vector,history:{model:b.model,identity,digest:m.p.digest,index:m.p.index}});
  }
 }
 if(signal?.aborted)throw signal.reason;
 if(cache&&await cacheOptions.identity(b.model,signal)!==identity)fail(409,"Modelo alterado durante a pesquisa");
 if(signal?.aborted)throw signal.reason;
 resolveSemanticHistories(store,b.historyRefs);
 if(cache)cacheOptions.cache.write(entries,{noEvict:cacheOptions.noEvict===true});
 if(prepare)return {...coverage,reused,computed:misses.length};
 const items=candidates.map((p,i)=>({...p,score:Math.max(-1,Math.min(1,vectors[0].reduce((sum,x,k)=>sum+x*vectors[i+1][k],0)))})).sort((a,b)=>b.score-a.score||a.id-b.id||a.index-b.index).slice(0,8);
 return {...coverage,items,reused,computed:misses.length};
}

// Search only registered, still-present historical vectors for the verified local model.
export async function searchIndexedHistory(store,b,embed,signal,cacheOptions){
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).sort().join(",")!=="confirmed,localOnlyConfirmed,model,query"||b.confirmed!==true||b.localOnlyConfirmed!==true||typeof b.query!=="string"||!b.query.trim()||b.query.length>500)fail(400,"Confirme a busca no índice histórico local");
 if(!cacheOptions?.cache||typeof cacheOptions.identity!=="function")fail(503,"Índice local indisponível");
 const identity=await cacheOptions.identity(b.model,signal);
 if(typeof identity!=="string"||!/^[a-f0-9]{64}$/.test(identity))fail(503,"Identidade do modelo inválida");
 const rows=cacheOptions.cache.historyRows(b.model,identity);
 const indexed=rows.length;
 if(!indexed)return {indexed,scanned:0,sourceCount:0,skipped:0,items:[]};
 const out=await embed(b.model,[b.query.trim()],signal,identity);
 const v=out?.[0];
 if(!Array.isArray(out)||out.length!==1||!Array.isArray(v)||v.length<2||v.length>4096||v.some(x=>typeof x!=="number"||!Number.isFinite(x)))fail(503,"Vetor inválido do modelo local");
 const mag=Math.hypot(...v);if(!Number.isFinite(mag)||mag<=1e-12)fail(503,"Vetor sem magnitude válida");
 const query=v.map(x=>x/mag),best=[],sources=new Set(),seen=new Set();
 let currentId=null,record=null,digest=null,scanned=0;
 for(const [i,row] of rows.entries()){
  if(i%64===0){await new Promise(resolve=>setImmediate(resolve));if(signal?.aborted)throw signal.reason;}
  if(row.id!==currentId){
   currentId=row.id;record=store.get("conversationArchives",row.id);
   digest=isHistoricalArchive(store,record)?hash(JSON.stringify([record.title,record.source,record.text])):null;
  }
  if(!digest||digest!==row.digest||!Number.isSafeInteger(row.idx)||row.idx<0||row.idx>=historyCount(record.text.length))continue;
  const p={id:row.id,title:record.title,...(record.source!==semanticArchiveSource?{source:record.source}:{}),digest,index:row.idx,...historyWindow(record.text,row.idx),sourceLength:record.text.length};
  if(!p.text.trim()||historyCacheKey(b.model,identity,p)!==row.key||seen.has(p.id+":"+p.index))continue;
  const vector=cacheOptions.cache.read(row.key,query.length);if(!vector)continue;
  seen.add(p.id+":"+p.index);sources.add(p.id);scanned++;
  const score=Math.max(-1,Math.min(1,query.reduce((sum,x,k)=>sum+x*vector[k],0)));
  best.push({...p,score});best.sort((a,b)=>b.score-a.score||a.id-b.id||a.index-b.index);if(best.length>12)best.pop();
 }
 if(await cacheOptions.identity(b.model,signal)!==identity)fail(409,"Modelo alterado durante a pesquisa");
 if(signal?.aborted)throw signal.reason;
 const fresh=cacheOptions.cache.historyRows(b.model,identity);
 if(JSON.stringify(fresh)!==JSON.stringify(rows))fail(409,"Índice alterado durante a pesquisa; tente novamente");
 const verified=new Set();for(const p of best){if(!verified.has(p.id)){resolveSemanticHistory(store,{id:p.id,digest:p.digest});verified.add(p.id);}}
 return {indexed,scanned,sourceCount:sources.size,skipped:indexed-scanned,items:best};
}

// Read-only coverage of a bounded page of archives for the exact local model.
// Count usable registered vectors separately from reusable legacy cache entries.
async function historyCoverageIdentity(store,b,signal,cacheOptions){
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).sort().join(",")!=="before,confirmed,localOnlyConfirmed,model"||b.confirmed!==true||b.localOnlyConfirmed!==true||!(b.before===null||Number.isSafeInteger(b.before)&&b.before>0))fail(400,"Confirme a consulta local de cobertura");
 if(!cacheOptions?.cache||typeof cacheOptions.identity!=="function")fail(503,"Índice local indisponível");
 const identity=await cacheOptions.identity(b.model,signal);
 if(signal?.aborted)throw signal.reason;
 if(typeof identity!=="string"||!/^[a-f0-9]{64}$/.test(identity))fail(503,"Identidade do modelo inválida");
 return identity;
}
function historyCoveragePage(store,model,identity,before,cache){
 const rows=store.db.prepare("SELECT id FROM records WHERE kind='conversationArchives' AND "+historicalWhere+" AND json_type(data,'$.text')='text' AND (? IS NULL OR id<?) ORDER BY id DESC LIMIT 11").all(semanticArchiveSource,hubArchiveSource,before,before);
 const totalSources=store.db.prepare("SELECT count(*) AS n FROM records WHERE kind='conversationArchives' AND "+historicalWhere+" AND json_type(data,'$.text')='text'").get(semanticArchiveSource,hubArchiveSource).n;
 const registered=new Map(cache.historyRows(model,identity).map(r=>[r.key,r]));
 const items=[];
 for(const {id} of rows.slice(0,10)){
  const record=store.get("conversationArchives",id);if(!isHistoricalArchive(store,record))continue;const digest=hash(JSON.stringify([record.title,record.source,record.text]));
  const count=historyCount(record.text.length),maxPage=Math.min(1000,Math.ceil(count/historyPageSize));
  let total=0,indexed=0,reusable=0,missing=0,nextPage=null,pageCount=0,previousPending=null,batchMissing=0,batchReusable=0;
  for(let page=1;page<=maxPage;page++){
   let pending=false,pageMissing=0,pageReusable=0;
   for(let index=(page-1)*historyPageSize;index<Math.min(page*historyPageSize,count);index++){
    const p={id,digest,index,...historyWindow(record.text,index)};
    if(!p.text.trim())continue;
    total++;
    const key=historyCacheKey(model,identity,p),vector=cache.read(key);
    const entry=registered.get(key);
    if(vector&&entry?.id===id&&entry.digest===digest&&entry.idx===index)indexed++;
    else{pending=true;if(vector){reusable++;pageReusable++;}else{missing++;pageMissing++;}}
   }
   if(pending){if(nextPage===null){nextPage=page;pageCount=1;batchMissing=pageMissing;batchReusable=pageReusable;}else if(previousPending===page-1&&page===nextPage+pageCount&&pageCount<32){pageCount++;batchMissing+=pageMissing;batchReusable+=pageReusable;}previousPending=page;}
  }
  items.push({id,title:record.title,...(record.source!==semanticArchiveSource?{source:record.source}:{}),digest,total,indexed,reusable,missing,maxPage,nextPage,pageCount,batchMissing,batchReusable,truncated:Math.ceil(count/historyPageSize)>1000});
 }
 return {totalSources,items,nextBefore:rows.length>10?rows[9].id:null,capacity:cache.capacity(),cacheCount:cache.status().count};
}

export async function historyIndexCoverage(store,b,signal,cacheOptions){
 const identity=await historyCoverageIdentity(store,b,signal,cacheOptions);
 return historyCoveragePage(store,b.model,identity,b.before,cacheOptions.cache);
}

// Locate a pending batch across up to five bounded pages. No embeddings or writes.
// Keep a continuation cursor if more archives remain; never repeatedly scan without user action.
export async function discoverHistoryIndexBatch(store,b,signal,cacheOptions){
 const identity=await historyCoverageIdentity(store,b,signal,cacheOptions);
 let before=b.before,scanned=0,pages=0,found=null,coverage;
 for(;pages<5;){
  if(signal?.aborted)throw signal.reason;
  coverage=historyCoveragePage(store,b.model,identity,before,cacheOptions.cache);
  pages++;
  // Inspect in newest-first order; all counts refer to this snapshot, not whole-database coverage.
  for(const item of coverage.items){
   scanned++;
   if(item.nextPage!==null){found=item;break;}
  }
  if(found||coverage.nextBefore===null)break;
  before=coverage.nextBefore;
  await new Promise(resolve=>setImmediate(resolve));
 }
 if(signal?.aborted)throw signal.reason;
 if(await cacheOptions.identity(b.model,signal)!==identity)fail(409,"Modelo alterado durante a descoberta; consulte novamente");
 if(signal?.aborted)throw signal.reason;
 if(found)resolveSemanticHistory(store,{id:found.id,digest:found.digest});
 const cacheCount=cacheOptions.cache.status().count,limit=cacheOptions.cache.capacity();
 return {scanned,pages,totalSources:coverage.totalSources,candidate:found,nextBefore:found?null:coverage.nextBefore,capacity:limit,cacheCount,
  mayEvict:!!found&&found.batchMissing>Math.max(0,limit-cacheCount)};
}

// Durable cursor for owner-selected historical indexing. No text, query, or vector in queue metadata.
export function createHistoryIndexQueue(store){
 const key="historyIndexQueueV1",read=()=>store.meta(key)??null,write=q=>store.setMeta(key,q);
 const exact=(b,keys)=>b&&typeof b==="object"&&!Array.isArray(b)&&Object.keys(b).sort().join(",")===keys;
 const summary=()=>{const q=read();return q?{id:q.id,revision:q.revision,model:q.model,createdAt:q.createdAt,sourceCount:q.refs.length,origin:q.origin==="continuous"?"continuous":"manual",startPage:q.startPage,endPage:q.endPage,nextPage:q.nextPage,total:q.endPage-q.startPage+1,done:q.nextPage-q.startPage,pending:q.endPage-q.nextPage+1,computed:q.computed,reused:q.reused}:null;};
 function create(b,identity,origin="manual"){
  if(!exact(b,"confirmed,historyRefs,localOnlyConfirmed,model,page,pageCount")||b.confirmed!==true||b.localOnlyConfirmed!==true||!Number.isSafeInteger(b.page)||b.page<1||b.page>1000||!Number.isSafeInteger(b.pageCount)||b.pageCount<1||b.pageCount>32||typeof identity!=="string"||!/^[a-f0-9]{64}$/.test(identity))fail(400,"Confirme a fila local de até 32 páginas");
  if(read())fail(409,"Já existe fila salva; descarte-a explicitamente antes de criar outra");
  const previews=resolveSemanticHistories(store,b.historyRefs);
  const maxPage=Math.min(1000,Math.max(...previews.map(p=>Math.ceil(historyCount(store.get("conversationArchives",p.id).text.length)/historyPageSize))));
  if(b.page>maxPage)fail(400,"Página inicial além das fontes selecionadas");
  write({id:randomUUID(),revision:0,model:b.model,identity,origin,createdAt:new Date().toISOString(),refs:previews.map(({id,digest})=>({id,digest})),startPage:b.page,endPage:Math.min(maxPage,b.page+b.pageCount-1),nextPage:b.page,computed:0,reused:0});
  return summary();
 }
 function requireQueue(b){
  const q=read();if(!q||q.id!==b?.id||q.revision!==b?.revision)fail(409,"Fila mudou; atualize o painel");
  return q;
 }
 function prepare(b){
  if(!exact(b,"confirmed,id,localOnlyConfirmed,revision")||b.confirmed!==true||b.localOnlyConfirmed!==true)fail(400,"Confirme a execução local");
  const q=requireQueue(b);if(q.nextPage>q.endPage)fail(409,"Fila concluída");
  resolveSemanticHistories(store,q.refs);
  return {queue:q,request:{model:q.model,historyRefs:q.refs,page:q.nextPage,pageCount:Math.min(2,q.endPage-q.nextPage+1),confirmed:true,localOnlyConfirmed:true}};
 }
 function finish(q,result){
  const current=requireQueue(q);resolveSemanticHistories(store,current.refs);
  if(result.page!==current.nextPage||result.pageEnd<current.nextPage||result.pageEnd>current.endPage)fail(409,"Resultado de indexação incompatível");
  current.nextPage=result.pageEnd+1;current.computed+=result.computed;current.reused+=result.reused;current.revision++;write(current);return summary();
 }
 function clear(b){
  if(!exact(b,"confirmed,id,revision")||b.confirmed!==true)fail(400,"Confirme o descarte da fila");
  requireQueue(b);write(null);return null;
 }
 function resumeContinuous(model,identity){
  const q=read();if(!q)return null;
  if(q.origin!=="continuous"||q.model!==model||q.identity!==identity||q.nextPage>q.endPage)fail(409,"A fila salva não pertence a este modelo contínuo; revise-a manualmente");
  resolveSemanticHistories(store,q.refs);
  return summary();
 }
 return {summary,create,prepare,finish,clear,resumeContinuous};
}

// Compare bounded archive samples locally; no writes, no automatic selection, no profile.
export async function discoverSemanticHistories(store,body,embed,signal){
 if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["model","historyRefs","page","confirmed","localOnlyConfirmed"].includes(k))||body.confirmed!==true||body.localOnlyConfirmed!==true)fail(400,"Confirme a comparação local de consultas arquivadas");
 const page=body.page??1,limit=30;
 if(!Number.isSafeInteger(page)||page<1||page>1000)fail(400,"Página inválida");
 const selected=resolveSemanticHistories(store,body.historyRefs);
 const ids=selected.map(v=>v.id),where="kind='conversationArchives' AND "+historicalWhere+" AND id NOT IN ("+ids.map(()=>"?").join(",")+")";
 const scope=()=>{
  const total=store.db.prepare("SELECT count(*) AS n FROM records WHERE "+where).get(semanticArchiveSource,hubArchiveSource,...ids).n;
  const rows=store.db.prepare("SELECT id FROM records WHERE "+where+" ORDER BY id DESC LIMIT ? OFFSET ?").all(semanticArchiveSource,hubArchiveSource,...ids,limit,(page-1)*limit);
  return {total,rows:rows.map(r=>semanticHistoryPreview(store,r.id))};
 };
 const snapshot=scope(),coverage={page,total:snapshot.total,scanned:snapshot.rows.length,hasMore:page<1000&&page*limit<snapshot.total};
 if(!snapshot.rows.length)return {...coverage,items:[]};
 const sample=v=>{
  // Title plus two small, surrogate-safe samples from the reviewed preview.
  const chars=Array.from(v.text);
  return [v.title,chars.slice(0,300).join(""),chars.length>300?chars.slice(Math.max(300,chars.length-300)).join(""):""].filter(Boolean).join("\n");
 };
 const inputs=[...selected,...snapshot.rows].map(sample),vectors=[];
 for(let i=0;i<inputs.length;i+=6){
  if(signal?.aborted)throw signal.reason;
  const batch=inputs.slice(i,i+6),out=await embed(body.model,batch,signal);
  if(!Array.isArray(out)||out.length!==batch.length)fail(503,"Quantidade incorreta de vetores");
  for(const v of out){
   if(!Array.isArray(v)||v.length<2||v.length>4096||v.some(x=>typeof x!=="number"||!Number.isFinite(x)))fail(503,"Vetor inválido do modelo local");
   const mag=Math.hypot(...v);if(!Number.isFinite(mag)||mag<=1e-12||vectors.length&&vectors[0].length!==v.length)fail(503,"Modelo retornou vetor inconsistente");
   vectors.push(v.map(x=>x/mag));
  }
 }
 if(signal?.aborted)throw signal.reason;
 resolveSemanticHistories(store,body.historyRefs);
 const fresh=scope();
 if(fresh.total!==snapshot.total||JSON.stringify(fresh.rows.map(r=>[r.id,r.digest]))!==JSON.stringify(snapshot.rows.map(r=>[r.id,r.digest])))fail(409,"Histórico alterado durante a comparação; tente novamente");
 const seeds=vectors.slice(0,selected.length);
 const items=snapshot.rows.map((r,i)=>{
  const vector=vectors[selected.length+i];
  const scores=seeds.map(v=>Math.max(-1,Math.min(1,v.reduce((sum,x,k)=>sum+x*vector[k],0))));
  const score=Math.max(...scores),match=scores.indexOf(score);
  return {id:r.id,title:r.title,digest:r.digest,score,relatedTo:selected[match].id};
 }).sort((a,b)=>b.score-a.score||b.id-a.id).slice(0,10);
 return {...coverage,items};
}

// Only completed server-generated answers may be archived; unsaved answers stay in bounded volatile memory.
export function createSemanticArchive(store,evidence,{clock=Date.now,ttlMs=600000,maxTickets=16,resolvePath}={}){
 const pending=new Map();
 const prune=()=>{for(const [id,r] of pending)if(r.expires<=clock())pending.delete(id);};
 return {
  prune,
  issue({ticket,selected=[],prompt,answer,historyRef,historyRefs,historyPath,historyPassages}){
   prune();
   if(typeof answer.text!=="string"||Buffer.byteLength(answer.text,"utf8")>128*1024)return null;
   while(pending.size>=maxTickets)pending.delete(pending.keys().next().value);
   const id=randomUUID();
   pending.set(id,{ticket,selected:[...selected],labeled:!!historyRefs||!!historyPath||!!historyPassages,historyPassages:historyPassages?structuredClone(historyPassages):null,historyPath:historyPath?structuredClone(historyPath):null,historyRefs:historyRefs?historyRefs.map(ref=>({...ref})):historyRef?[{...historyRef}]:null,prompt,model:answer.model,text:answer.text,truncated:!!answer.truncated,expires:clock()+ttlMs});
   return id;
  },
  save(body){
   prune();
   if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["ticket","confirmed"].includes(k))||body.confirmed!==true||typeof body.ticket!=="string")fail(400,"Confirme o arquivamento da resposta e dos trechos");
   const r=pending.get(body.ticket);if(!r)fail(409,"Resposta expirada ou já arquivada; consulte o histórico ou refaça a pergunta");
   const result=store.transaction(()=>{
    const refs=r.historyRefs||r.historyPath||r.historyPassages?[]:evidence.resolve(r.ticket,r.selected);
    const path=r.historyPath?resolvePath(r.historyPath):null;
    const previous=r.historyPassages?resolveHistoryPassages(store,r.historyPassages):path?path.previews:r.historyRefs?resolveSemanticHistories(store,r.historyRefs):[];
    const text=["Registro histórico de uma consulta à IA local; não constitui confirmação de fatos. Os trechos são cópias da fonte no momento do arquivamento.",
      "Modelo: "+r.model+(r.truncated?" (resposta truncada)":""),
      "Você:\n"+r.prompt,"Núcleo:\n"+r.text,
      ...previous.flatMap((v,i)=>[(r.labeled?"[H"+(i+1)+"] ":"")+"Continuação do arquivo #"+v.id+" · "+v.title+" (histórico não verificado"+(v.truncated?", prévia parcial":"")+")","Digest da consulta anterior: "+v.digest,...(r.historyPassages?["Trecho histórico: posições UTF-16 "+v.start+"–"+v.end+" de "+v.sourceLength+" (não duplicado)"]:[])]),
      ...(path?["Caminho de memória registrado no arquivamento (não comprova fatos): "+path.linkIds.map((id,i)=>"[H"+(i+1)+"] — vínculo #"+id+" — [H"+(i+2)+"]").join("; ")]:[]),
      ...(refs.length?["Fontes selecionadas (contexto, não validação das conclusões):"]:[]),
      ...refs.map(v=>"["+v.id+"] "+v.title+"\n"+v.source+"\n"+v.excerpt)].join("\n\n");
    const title="Núcleo local — "+Array.from(r.prompt.trim().replace(/\s+/g," ")).slice(0,85).join("");
    return store.importConversation({title,source:semanticArchiveSource,text});
   });
   pending.delete(body.ticket);
   return result;
  }
 };
}
