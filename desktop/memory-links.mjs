// Local, evidence-based suggestions. No model execution and no automatic writes.
import {createHash} from "node:crypto";
import {resolvePersonalContext} from "./personal-recall.mjs";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const stop=new Set("sobre entre para quando porque como esta este isso essa esse aqui agora ainda depois antes muito mais menos minha meu meus minhas suas seus neste nesta nosso nossa nossos nossas tenho tendo fazer feito lugar alguma algum outra outro outras outros todos todas pode posso precisa preciso quero queria resposta anterior arquivo conversa pergunta usuario assistente transcricao automatica revisada texto nao verificada".split(" "));
const tokens=v=>new Set(String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().match(/\p{L}{4,}/gu)?.filter(t=>!stop.has(t))??[]);
const key=r=>r.archiveId!=null?"a:"+r.archiveId:"c:"+r.cardId+(r.fileId!=null?":v:"+r.fileId:"");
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
 const read=(a,b)=>db.prepare("SELECT id FROM memory_links WHERE a=? AND b=?").get(a,b);
 function preview(body){
  if(!body||typeof body!=="object"||Array.isArray(body)||!Array.isArray(body.refs)||body.refs.length<2||body.refs.length>5)fail(400,"Selecione de 2 a 5 fontes");
  const refs=resolvePersonalContext(store,body.filters,body.refs);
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
 function accept(b){
  if(!b||b.confirmed!==true||typeof b.digest!=="string")fail(400,"Confirme o vínculo escolhido");
  return store.transaction(()=>{
   const p=preview(b).suggestions.find(p=>p.digest===b.digest);
   if(!p)fail(409,"A sugestão mudou; pesquise novamente");
   if(p.existingId!=null)return {id:p.existingId,duplicate:true};
   if(db.prepare("SELECT COUNT(*) AS n FROM memory_links").get().n>=200)fail(409,"Limite de vínculos atingido");
   const row=db.prepare("INSERT INTO memory_links(a,b,digest_a,digest_b,terms,created_at) VALUES(?,?,?,?,?,?)").run(p.a.key,p.b.key,p.a.digest,p.b.digest,JSON.stringify(p.terms),new Date().toISOString());
   return {id:Number(row.lastInsertRowid),duplicate:false};
  });
 }
 function list(){
  const rows=db.prepare("SELECT * FROM memory_links ORDER BY id DESC LIMIT 200").all();
  return {total:db.prepare("SELECT COUNT(*) AS n FROM memory_links").get().n,items:rows.map(r=>{
   const a=source(store,r.a),b=source(store,r.b);
   const status=!a||!b?"missing":a.digest!==r.digest_a||b.digest!==r.digest_b?"changed":"current";
   return {id:r.id,a,b,status,terms:status==="current"?JSON.parse(r.terms):[],createdAt:r.created_at};
  })};
 }
 function remove(b){
  if(!b||b.confirmed!==true||!Number.isSafeInteger(b.id)||b.id<1)fail(400,"Confirme a remoção do vínculo");
  if(!db.prepare("DELETE FROM memory_links WHERE id=?").run(b.id).changes)fail(404,"Vínculo não encontrado");
  return {ok:true};
 }
 return {preview,accept,list,remove};
}
