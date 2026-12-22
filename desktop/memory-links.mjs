// Local, evidence-based suggestions. No automatic writes. Semantic hypotheses are separately confirmed.
import {createHash,randomUUID} from "node:crypto";
import {resolvePersonalContext,searchPersonalMemory,resolveSemanticHistories,resolveSemanticHistory,semanticHistoryPreview,isHistoricalArchiveSource} from "./personal-recall.mjs";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const stop=new Set("sobre entre para quando porque como esta este isso essa esse aqui agora ainda depois antes muito mais menos minha meu meus minhas suas seus neste nesta nosso nossa nossos nossas tenho tendo fazer feito lugar alguma algum outra outro outras outros todos todas pode posso precisa preciso quero queria resposta anterior arquivo conversa pergunta usuario assistente transcricao automatica revisada texto nao verificada".split(" "));
const tokens=v=>new Set(String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().match(/\p{L}{4,}/gu)?.filter(t=>!stop.has(t))??[]);
const key=r=>r.archiveId!=null?"a:"+r.archiveId:"c:"+r.cardId+(r.fileId!=null?":v:"+r.fileId:"");
const linkLimit=2000,pageSize=100;
const validKey=k=>typeof k==="string"&&/^(?:a:[1-9]\d{0,15}|c:[1-9]\d{0,15}(?::v:[1-9]\d{0,15})?)$/.test(k);
function source(store,k){
 if(!validKey(k))return null;
 const [type,id,,file]=k.split(":"),n=Number(id);
 if(!Number.isSafeInteger(n))return null;
 if(type==="a"){
  const r=store.get("conversationArchives",n);if(!r)return null;
  return {key:k,archiveId:n,cardId:null,fileId:null,spaceId:null,title:String(r.title??"").slice(0,200),digest:hash([r.title,r.source,r.text])};
 }
 const r=store.get("cards",n);if(!r)return null;
 let content=r.body;
 if(file){
  const f=Number(file);if(!Number.isSafeInteger(f))return null;
  const v=store.db.prepare("SELECT raw_text,edited_text FROM voice_jobs WHERE file_id=? AND card_id=? AND status='done'").get(f,n);
  if(!v||!store.db.prepare("SELECT id FROM files WHERE id=? AND card_id=?").get(f,n))return null;
  content=v.edited_text??v.raw_text;
 }
 return {key:k,cardId:n,fileId:file?Number(file):null,spaceId:r.spaceId,title:String(r.title??"").slice(0,200),digest:hash([r.title,content])};
}
export function createMemoryLinks(store){
 const db=store.db;
 db.exec("CREATE TABLE IF NOT EXISTS memory_links (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT NOT NULL, b TEXT NOT NULL, digest_a TEXT NOT NULL, digest_b TEXT NOT NULL, terms TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(a,b))");
 // Additive migration preserves Alpha 32 rows. No mutation of original records.
 if(!db.prepare("PRAGMA table_info(memory_links)").all().some(c=>c.name==="semantic"))db.exec("ALTER TABLE memory_links ADD COLUMN semantic TEXT");
 db.exec("CREATE INDEX IF NOT EXISTS memory_links_b ON memory_links(b)");
 const tickets=new Map(),hubTickets=new Map(),historyTickets=new Map(),ttl=10*60*1000;
 const prune=()=>{for(const map of [tickets,hubTickets,historyTickets])for(const [id,t] of map)if(t.expires<=Date.now())map.delete(id);};
 const read=(a,b)=>db.prepare("SELECT id FROM memory_links WHERE a=? AND b=?").get(a,b);
 function resolve(body){
  if(!body||typeof body!=="object"||Array.isArray(body)||!Array.isArray(body.refs)||body.refs.length<2||body.refs.length>5)fail(400,"Selecione de 2 a 5 fontes");
  return resolvePersonalContext(store,body.filters,body.refs);
 }
 function preview(body){
  const refs=resolve(body);
  const sources=refs.map(r=>({r,k:key(r),s:source(store,key(r)),terms:tokens(r.title+" "+r.excerpt)}));
  const pairs=[];
  for(let i=0;i<sources.length;i++)for(let j=i+1;j<sources.length;j++){
   let a=sources[i],b=sources[j];if(a.k>b.k)[a,b]=[b,a];
   if(a.r.cardId!=null&&a.r.cardId===b.r.cardId||!a.s||!b.s)continue;
   const terms=[...a.terms].filter(t=>b.terms.has(t)).sort().slice(0,12);
   if(terms.length<2)continue;
   const digest=hash([a.k,b.k,a.s.digest,b.s.digest,terms]);
   pairs.push({a:a.s,b:b.s,terms,digest,existingId:read(a.k,b.k)?.id??null});
  }
  return {suggestions:pairs.sort((a,b)=>b.terms.length-a.terms.length||a.digest.localeCompare(b.digest))};
 }
 // Only model-proposed source IDs from the selected context and exact quotes are accepted.
 function semanticPreview(body,refs,answer){
  if(answer.truncated)fail(503,"Análise semântica incompleta; tente menos fontes");
  let raw;
  try{raw=JSON.parse(answer.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,""));}catch{fail(503,"O modelo não entregou sugestões estruturadas; tente novamente");}
  if(!Array.isArray(raw)||raw.length>10)fail(503,"Resposta semântica inválida");
  const current=resolve(body);
  if(JSON.stringify(current)!==JSON.stringify(refs))fail(409,"Fontes alteradas durante a análise");
  prune();
  const suggestions=[],seen=new Set();
  const quote=(v,r)=>typeof v==="string"&&v.trim()===v&&v.length>=4&&v.length<=180&&(r.excerpt.includes(v)||r.title.includes(v));
  for(const row of raw){
   if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).sort().join(",")!=="a,b,quoteA,quoteB,reason")continue;
   let a=current.find(r=>r.id===row.a),b=current.find(r=>r.id===row.b),qa=row.quoteA,qb=row.quoteB;
   if(!a||!b||a===b||a.cardId!=null&&a.cardId===b.cardId||!quote(qa,a)||!quote(qb,b)||typeof row.reason!=="string"||!row.reason.trim()||row.reason.length>500)continue;
   if(key(a)>key(b)){[a,b]=[b,a];[qa,qb]=[qb,qa];}
   const sa=source(store,key(a)),sb=source(store,key(b));if(!sa||!sb)continue;
   const pair=sa.key+"|"+sb.key;if(seen.has(pair))continue;seen.add(pair);
   const semantic={model:body.model,reason:row.reason.trim(),quoteA:qa,quoteB:qb};
   const ticket=randomUUID(),p={a:sa,b:sb,terms:[],semantic,digest:ticket,existingId:read(sa.key,sb.key)?.id??null};
   while(tickets.size>=50)tickets.delete(tickets.keys().next().value);
   tickets.set(ticket,{p,body:{filters:body.filters,refs:body.refs},context:refs,expires:Date.now()+ttl});
   suggestions.push(p);
  }
  return {suggestions,discarded:raw.length-suggestions.length};
 }
 function acceptedPair(p){
   const prior=read(p.a.key,p.b.key);
   if(prior)return {id:prior.id,duplicate:true};
   if(db.prepare("SELECT COUNT(*) AS n FROM memory_links").get().n>=linkLimit)fail(409,"Limite de vínculos atingido");
   const row=db.prepare("INSERT INTO memory_links(a,b,digest_a,digest_b,terms,created_at,semantic) VALUES(?,?,?,?,?,?,?)").run(p.a.key,p.b.key,p.a.digest,p.b.digest,JSON.stringify(p.terms),new Date().toISOString(),p.semantic?JSON.stringify(p.semantic):null);
   return {id:Number(row.lastInsertRowid),duplicate:false};
 }
 function accept(b){
  if(!b||b.confirmed!==true||typeof b.digest!=="string")fail(400,"Confirme o vínculo escolhido");
  return store.transaction(()=>{
   if(b.semantic===true){
    prune();const t=tickets.get(b.digest);if(!t)fail(409,"Sugestão semântica expirou; analise novamente");
    const fresh=resolve(t.body);
    if(JSON.stringify(fresh)!==JSON.stringify(t.context))fail(409,"Fontes alteradas; analise novamente");
    const a=source(store,t.p.a.key),c=source(store,t.p.b.key);
    if(!a||!c||a.digest!==t.p.a.digest||c.digest!==t.p.b.digest)fail(409,"Fontes alteradas; analise novamente");
    return acceptedPair(t.p);
   }
   const p=preview(b).suggestions.find(p=>p.digest===b.digest);
   if(!p)fail(409,"A sugestão mudou; pesquise novamente");
   return acceptedPair(p);
  });
 }
 // Only authentic, server-ranked Hub results can become a confirmed embedding link.
 function hubPreview(target,query,filters,result){
  prune();const root=source(store,"c:"+target.id);if(!root)fail(409,"Captura indisponível");
  return result.items.map(r=>{
   const other=source(store,key(r));if(!other||other.cardId===root.cardId)return {...r,linkTicket:null,existingLinkId:null};
   let a=root,b=other,qa=query,qb=r.excerpt;
   if(a.key>b.key){[a,b]=[b,a];[qa,qb]=[qb,qa];}
   const existingLinkId=read(a.key,b.key)?.id??null;
   const ticket=randomUUID(),p={a,b,terms:[],semantic:{model:target.model,method:"embedding",score:r.score,reason:"Relação por similaridade de embeddings, confirmada pelo usuário; não é verificação factual.",quoteA:qa.slice(0,180).replace(/[\uD800-\uDBFF]$/,""),quoteB:qb.slice(0,180).replace(/[\uD800-\uDBFF]$/,"")}};
   while(hubTickets.size>=100)hubTickets.delete(hubTickets.keys().next().value);
   hubTickets.set(ticket,{p,target:{...target},filters:{...filters},page:result.page,otherDigest:r.digest,otherKey:other.key,expires:Date.now()+ttl});
   return {...r,linkTicket:ticket,existingLinkId};
  });
 }
 function acceptHub(b,validateCapture){
  if(!b||Object.keys(b).sort().join(",")!=="confirmed,ticket"||b.confirmed!==true||typeof b.ticket!=="string")fail(400,"Confirme o vínculo encontrado");
  prune();const t=hubTickets.get(b.ticket);if(!t)fail(409,"Sugestão expirada; pesquise novamente");
  return store.transaction(()=>{
   validateCapture(t.target);
   const current=searchPersonalMemory(store,t.filters,new Date(),60,60*(t.page-1),false,t.target.id);
   if(!current.items.some(r=>key(r)===t.otherKey&&r.digest===t.otherDigest))fail(409,"Memória alterada ou fora do escopo; pesquise novamente");
   const a=source(store,t.p.a.key),c=source(store,t.p.b.key);
   if(!a||!c||a.digest!==t.p.a.digest||c.digest!==t.p.b.digest)fail(409,"Fontes alteradas; pesquise novamente");
   return acceptedPair(t.p);
  });
 }
 // Only server-ranked history pairs are eligible; review and confirmation precede writes.
 function historyPreview(body,result){
  prune();
  const roots=resolveSemanticHistories(store,body.historyRefs);
  return {...result,items:result.items.map(r=>{
   const anchor=roots.find(v=>v.id===r.relatedTo);
   if(!anchor||anchor.id===r.id)return {...r,linkTicket:null,existingLinkId:null};
   const other=semanticHistoryPreview(store,r.id);
   let a=source(store,"a:"+anchor.id),b=source(store,"a:"+other.id);
   if(!a||!b||anchor.digest!==a.digest||other.digest!==r.digest||other.digest!==b.digest)fail(409,"Consulta alterada; pesquise novamente");
   if(a.key>b.key)[a,b]=[b,a];
   const existingLinkId=read(a.key,b.key)?.id??null,ticket=randomUUID();
   const p={a,b,terms:[],semantic:{model:body.model,method:"embedding",score:r.score,reason:"Similaridade entre amostras de consultas arquivadas, confirmada pelo usuário; não é verificação factual.",quoteA:a.title.slice(0,180).replace(/[\uD800-\uDBFF]$/,""),quoteB:b.title.slice(0,180).replace(/[\uD800-\uDBFF]$/,"")}};
   while(historyTickets.size>=100)historyTickets.delete(historyTickets.keys().next().value);
   historyTickets.set(ticket,{p,refs:[{id:anchor.id,digest:anchor.digest},{id:other.id,digest:other.digest}],expires:Date.now()+ttl});
   return {...r,linkTicket:ticket,existingLinkId};
  })};
 }
 function acceptHistory(b){
  if(!b||Object.keys(b).sort().join(",")!=="confirmed,ticket"||b.confirmed!==true||typeof b.ticket!=="string")fail(400,"Confirme o vínculo entre consultas");
  prune();const t=historyTickets.get(b.ticket);if(!t)fail(409,"Sugestão expirada; compare novamente");
  return store.transaction(()=>{
   resolveSemanticHistories(store,t.refs);
   const a=source(store,t.p.a.key),c=source(store,t.p.b.key);
   if(!a||!c||a.digest!==t.p.a.digest||c.digest!==t.p.b.digest)fail(409,"Consultas alteradas; compare novamente");
   return acceptedPair(t.p);
  });
 }
 function historyLinks(body){
  if(!body||Object.keys(body).sort().join(",")!=="historyRefs")fail(400,"Selecione as consultas para recuperar vínculos");
  const roots=resolveSemanticHistories(store,body.historyRefs),items=[],seen=new Set(),unavailable=new Set();
  const query=db.prepare("SELECT * FROM memory_links WHERE a=? OR b=? ORDER BY id DESC");
  let truncated=false;
  for(const root of roots){
   const k="a:"+root.id;
   for(const row of query.all(k,k)){
    const other=row.a===k?row.b:row.a;
    if(!other.startsWith("a:")||seen.has(row.id))continue;
    const a=source(store,row.a),b=source(store,row.b);
    if(!a||!b||a.digest!==row.digest_a||b.digest!==row.digest_b){unavailable.add(row.id);continue;}
    const n=other===a.key?a:b;
    // Other archive origins remain available in the general memory graph, not this history panel.
    if(!isHistoricalArchiveSource(store.get("conversationArchives",n.archiveId)?.source))continue;
    if(items.length>=30){truncated=true;continue;}
    seen.add(row.id);items.push({linkId:row.id,relatedTo:root.id,id:n.archiveId,title:n.title,digest:n.digest});
   }
  }
  return {items,unavailable:unavailable.size,truncated};
 }
 // Multi-source breadth-first traversal. Report the shortest recorded path, not a new relation.
 function historyPaths(body){
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).sort().join(",")!=="depth,historyRefs"||![1,2,3].includes(body.depth))fail(400,"Selecione consultas e profundidade de 1 a 3");
  const roots=resolveSemanticHistories(store,body.historyRefs),limit=30;
  const nodes=new Map(),queue=[],items=[],unavailable=new Set(),cache=new Map(),excluded=new Set();
  const adjacent=db.prepare("SELECT * FROM memory_links WHERE a=? OR b=? ORDER BY id DESC");
  const get=k=>{
   if(!cache.has(k)){
    const n=source(store,k);
    if(n&&!isHistoricalArchiveSource(store.get("conversationArchives",n.archiveId)?.source))excluded.add(k);
    cache.set(k,excluded.has(k)?null:n);
   }
   return cache.get(k);
  };
  for(const root of roots){
   const k="a:"+root.id,n=get(k);
   if(!n||n.digest!==root.digest)fail(409,"Consulta alterada; revise novamente");
   nodes.set(k,{relatedTo:root.id,path:[{id:n.archiveId,title:n.title,digest:n.digest}],linkIds:[]});queue.push(k);
  }
  let truncated=false;
  for(let pos=0;pos<queue.length;pos++){
   const k=queue[pos],current=nodes.get(k);
   if(current.linkIds.length>=body.depth)continue;
   for(const row of adjacent.all(k,k)){
    const other=row.a===k?row.b:row.a;
    if(!other.startsWith("a:"))continue;
    const a=get(row.a),b=get(row.b);
    if(!a||!b||a.digest!==row.digest_a||b.digest!==row.digest_b){
     // Do not count a known external origin as a broken semantic-history link.
     if(excluded.has(row.a)||excluded.has(row.b))continue;
     unavailable.add(row.id);continue;
    }
    if(nodes.has(other))continue;
    if(items.length>=limit){truncated=true;continue;}
    const n=other===a.key?a:b,linkIds=[...current.linkIds,row.id],path=[...current.path,{id:n.archiveId,title:n.title,digest:n.digest}];
    const item={id:n.archiveId,title:n.title,digest:n.digest,relatedTo:current.relatedTo,distance:linkIds.length,path,linkIds};
    nodes.set(other,item);queue.push(other);items.push(item);
   }
  }
  return {depth:body.depth,items,unavailable:unavailable.size,truncated};
 }
 // Revalidate an explicitly selected chain, independently of any search results.
 function resolveHistoryPath(spec){
  if(!spec||typeof spec!=="object"||Array.isArray(spec)||Object.keys(spec).sort().join(",")!=="linkIds,refs"||!Array.isArray(spec.refs)||spec.refs.length<2||spec.refs.length>4||!Array.isArray(spec.linkIds)||spec.linkIds.length!==spec.refs.length-1||spec.linkIds.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(spec.linkIds).size!==spec.linkIds.length)fail(400,"Selecione um caminho de dois a quatro arquivos");
  const nodes=spec.refs.map(r=>resolveSemanticHistory(store,r));
  if(new Set(nodes.map(n=>n.id)).size!==nodes.length)fail(400,"Caminho com consultas repetidas");
  for(let i=0;i<spec.linkIds.length;i++){
   const row=db.prepare("SELECT a,b,digest_a,digest_b FROM memory_links WHERE id=?").get(spec.linkIds[i]);
   const a=nodes[i],b=nodes[i+1],ka="a:"+a.id,kb="a:"+b.id;
   if(!row||!(row.a===ka&&row.b===kb&&row.digest_a===a.digest&&row.digest_b===b.digest||row.a===kb&&row.b===ka&&row.digest_a===b.digest&&row.digest_b===a.digest))fail(409,"Vínculo do caminho não está mais atual; explore novamente");
  }
  return {linkIds:[...spec.linkIds],previews:nodes.map(v=>{
   let end=Math.min(v.text.length,4000);
   if(end<v.text.length&&/[\uDC00-\uDFFF]/.test(v.text[end]))end--;
   return {...v,text:v.text.slice(0,end),truncated:v.truncated||end<v.text.length};
  })};
 }
 function list(page=1){
  if(!Number.isSafeInteger(page)||page<1||page>Math.ceil(linkLimit/pageSize))fail(400,"Página de vínculos inválida");
  const total=db.prepare("SELECT COUNT(*) AS n FROM memory_links").get().n;
  const rows=db.prepare("SELECT * FROM memory_links ORDER BY id DESC LIMIT ? OFFSET ?").all(pageSize,(page-1)*pageSize);
  return {total,page,pageSize,capacity:linkLimit,lastImport:store.meta?.("memoryLinksLastImport")??null,items:rows.map(r=>{
   const a=source(store,r.a),b=source(store,r.b);
   const status=!a||!b?"missing":a.digest!==r.digest_a||b.digest!==r.digest_b?"changed":"current";
   return {id:r.id,a,b,status,terms:status==="current"?JSON.parse(r.terms):[],semantic:status==="current"&&r.semantic?JSON.parse(r.semantic):null,createdAt:r.created_at};
  })};
 }
 // Traverse only confirmed links whose original sources still match their digests.
 // No inference or transitive fact claims: a second-hop node only has a recorded path.
 function neighborhood(body){
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["filters","ref","depth","includeArchives"].includes(k))||![1,2].includes(body.depth)||typeof body.includeArchives!=="boolean")fail(400,"Filtros de vínculos inválidos");
  const ctx=resolvePersonalContext(store,body.filters,[body.ref])[0],root=source(store,key(ctx));
  if(!root)fail(409,"Fonte indisponível");
  const permitted=k=>body.includeArchives||!k.startsWith("a:");
  if(!permitted(root.key))fail(400,"Inclua arquivos para explorar esta fonte");
  const adjacent=db.prepare("SELECT * FROM memory_links WHERE a=? OR b=? ORDER BY id DESC");
  const nodes=new Map([[root.key,{...root,depth:0}]]),queue=[root.key],edges=new Map(),unavailable=new Set();let truncated=false;
  const cache=new Map([[root.key,root]]);
  const get=k=>{if(!cache.has(k))cache.set(k,source(store,k));return cache.get(k);};
  for(let pos=0;pos<queue.length;pos++){
   const k=queue[pos],depth=nodes.get(k).depth;
   if(depth>=body.depth)continue;
   for(const r of adjacent.all(k,k)){
    if(!permitted(r.a)||!permitted(r.b))continue;
    const a=get(r.a),b=get(r.b);
    if(!a||!b||a.digest!==r.digest_a||b.digest!==r.digest_b){unavailable.add(r.id);continue;}
    if(!edges.has(r.id)&&edges.size>=50){truncated=true;continue;}
    const other=r.a===k?b:a;
    if(!nodes.has(other.key)){
     if(nodes.size>=25){truncated=true;continue;}
     nodes.set(other.key,{...other,depth:depth+1});queue.push(other.key);
    }
    if(!edges.has(r.id)){
     edges.set(r.id,{id:r.id,a:r.a,b:r.b,terms:JSON.parse(r.terms),semantic:r.semantic?JSON.parse(r.semantic):null});
    }
   }
  }
  return {root:root.key,nodes:[...nodes.values()],edges:[...edges.values()],unavailable:unavailable.size,truncated};
 }
 // Portable JSON uses old record keys; never resolve them against unrelated destination IDs.
 function exportPortable(){
  return {version:1,items:db.prepare("SELECT a,b,digest_a,digest_b,terms,created_at,semantic FROM memory_links ORDER BY id").all().map(r=>({a:r.a,b:r.b,digestA:r.digest_a,digestB:r.digest_b,terms:JSON.parse(r.terms),createdAt:r.created_at,semantic:r.semantic?JSON.parse(r.semantic):null}))};
 }
 function importPortable(data,maps){
  const result={imported:0,duplicates:0,skippedVoice:0,skippedMissing:0,skippedChanged:0};
  if(data===undefined)return result;
  if(!data||Object.keys(data).sort().join(",")!=="items,version"||data.version!==1||!Array.isArray(data.items)||data.items.length>linkLimit)fail(400,"Backup de vínculos inválido");
  const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
  const str=(v,max)=>typeof v==="string"&&v.length<=max;
  const validSemantic=v=>v===null||v&&typeof v==="object"&&!Array.isArray(v)&&["model,quoteA,quoteB,reason","method,model,quoteA,quoteB,reason,score"].includes(Object.keys(v).sort().join(","))&&str(v.model,128)&&str(v.reason,500)&&str(v.quoteA,180)&&str(v.quoteB,180)&&(v.method===undefined||v.method==="embedding"&&Number.isFinite(v.score)&&v.score>=-1&&v.score<=1);
  const remap=k=>{const [type,n]=k.split(":");const id=maps[type==="a"?"conversationArchives":"cards"].get(Number(n));return id?type+":"+id:null;};
  const seen=new Set();
  for(const r of data.items){
   if(!r||Object.keys(r).sort().join(",")!=="a,b,createdAt,digestA,digestB,semantic,terms"||!validKey(r.a)||!validKey(r.b)||r.a>=r.b||!digest(r.digestA)||!digest(r.digestB)||!Array.isArray(r.terms)||r.terms.length>12||r.terms.some(t=>!str(t,8000))||!validSemantic(r.semantic)||!str(r.createdAt,40)||!Number.isFinite(Date.parse(r.createdAt)))fail(400,"Registro de vínculo inválido no backup");
   const oldPair=r.a+"|"+r.b;if(seen.has(oldPair))fail(400,"Vínculo repetido no backup");seen.add(oldPair);
   if(r.a.includes(":v:")||r.b.includes(":v:")){result.skippedVoice++;continue;}
   let a=remap(r.a),b=remap(r.b),da=r.digestA,dbb=r.digestB,semantic=r.semantic;
   if(!a||!b||a===b){result.skippedMissing++;continue;}
   if(a>b){[a,b]=[b,a];[da,dbb]=[dbb,da];if(semantic)semantic={...semantic,quoteA:semantic.quoteB,quoteB:semantic.quoteA};}
   const sa=source(store,a),sb=source(store,b);
   if(!sa||!sb){result.skippedMissing++;continue;}
   if(sa.digest!==da||sb.digest!==dbb){result.skippedChanged++;continue;}
   if(read(a,b)){result.duplicates++;continue;}
   if(db.prepare("SELECT COUNT(*) AS n FROM memory_links").get().n>=linkLimit)fail(409,"Capacidade de vínculos excedida; importação não realizada");
   db.prepare("INSERT INTO memory_links(a,b,digest_a,digest_b,terms,created_at,semantic) VALUES(?,?,?,?,?,?,?)").run(a,b,da,dbb,JSON.stringify(r.terms),r.createdAt,semantic?JSON.stringify(semantic):null);
   result.imported++;
  }
  return result;
 }
 function remove(b){
  if(!b||b.confirmed!==true||!Number.isSafeInteger(b.id)||b.id<1)fail(400,"Confirme a remoção do vínculo");
  if(!db.prepare("DELETE FROM memory_links WHERE id=?").run(b.id).changes)fail(404,"Vínculo não encontrado");
  return {ok:true};
 }
 return {preview,resolve,semanticPreview,accept,hubPreview,acceptHub,historyPreview,acceptHistory,historyLinks,historyPaths,resolveHistoryPath,list,remove,neighborhood,exportPortable,importPortable};
}
