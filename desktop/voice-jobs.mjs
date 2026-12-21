// Persistent, single-worker transcription queue. Audio and raw transcript are immutable by this feature.
import {createHash,randomUUID} from "node:crypto";
import {voiceFormats,languages} from "./local-voice.mjs";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const sha=b=>createHash("sha256").update(b).digest("hex");
const strip=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const idOk=n=>Number.isSafeInteger(n)&&n>0;
export function createVoiceJobs({store,engine,clock=Date.now,pressure=()=>[],localBusy=()=>false}){
 const db=store.db,now=()=>new Date(clock()).toISOString();
 db.exec(`CREATE TABLE IF NOT EXISTS voice_jobs (
  file_id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL, source_sha TEXT NOT NULL,
  language TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  error TEXT, raw_text TEXT, edited_text TEXT, reviewed_at TEXT, seconds REAL, engine TEXT, model TEXT
 );
 CREATE TRIGGER IF NOT EXISTS voice_remove_file AFTER DELETE ON files BEGIN DELETE FROM voice_jobs WHERE file_id=OLD.id; END;
 CREATE TRIGGER IF NOT EXISTS voice_remove_card AFTER DELETE ON records WHEN OLD.kind='cards' BEGIN DELETE FROM voice_jobs WHERE card_id=OLD.id; END;`);
 db.prepare("UPDATE voice_jobs SET status='queued',error=NULL,updated_at=? WHERE status='running'").run(now());
 let config=store.meta("voiceConfig")??{};config={paused:config.paused===true,automatic:config.automatic===true,since:typeof config.since==="string"?config.since:null,language:languages.includes(config.language)?config.language:"auto"};
 let active=null,controller=null,activeId=null,closing=false,deferred=null;
 const query=id=>db.prepare("SELECT * FROM voice_jobs WHERE file_id=?").get(id);
 const revision=r=>r.status==="done"&&r.reviewed_at&&typeof r.edited_text==="string"?sha(JSON.stringify([r.file_id,r.source_sha,r.edited_text,r.reviewed_at])):null;
 function publicJob(r){return {revision:revision(r),fileId:r.file_id,cardId:r.card_id,status:r.status,language:r.language,createdAt:r.created_at,updatedAt:r.updated_at,error:r.error,rawText:r.raw_text,editedText:r.edited_text,reviewedAt:r.reviewed_at,seconds:r.seconds,engine:r.engine,model:r.model};}
 function audio(id){
  if(!idOk(id))fail(400,"Arquivo inválido");
  const f=db.prepare("SELECT * FROM files WHERE id=?").get(id),c=f&&store.get("cards",f.card_id);
  if(!f||!c?.data?.quickCapture||!Object.hasOwn(voiceFormats,f.mime)||f.content.length<12||f.content.length>5*1024*1024)fail(404,"Áudio da captura não encontrado");
  return {...f,bytes:Buffer.from(f.content)};
 }
 const pending=()=>db.prepare("SELECT count(*) AS n FROM voice_jobs WHERE status IN ('queued','running')").get().n;
 function enqueue(fileId,language=config.language){
  if(!languages.includes(language))fail(400,"Idioma inválido");
  const f=audio(fileId),digest=sha(f.bytes),previous=query(fileId);
  if(previous&&previous.source_sha!==digest)fail(409,"O áudio original foi alterado");
  if(previous&&["queued","running","done"].includes(previous.status))return publicJob(previous);
  if(pending()>=100)fail(409,"Fila de voz cheia");
  if(previous)db.prepare("UPDATE voice_jobs SET status='queued',language=?,error=NULL,updated_at=? WHERE file_id=?").run(language,now(),fileId);
  else db.prepare("INSERT INTO voice_jobs(file_id,card_id,source_sha,language,status,created_at,updated_at) VALUES(?,?,?,?,'queued',?,?)").run(fileId,f.card_id,digest,language,now(),now());
  return publicJob(query(fileId));
 }
 function summary(){
  const counts={queued:0,running:0,done:0,failed:0,cancelled:0};
  for(const row of db.prepare("SELECT status,count(*) AS n FROM voice_jobs GROUP BY status").all())if(Object.hasOwn(counts,row.status))counts[row.status]=row.n;
  const reviewed=db.prepare("SELECT count(*) AS n FROM voice_jobs WHERE status='done' AND reviewed_at IS NOT NULL").get().n;
  return {ready:engine.status().ready===true,paused:config.paused,automatic:config.automatic,language:config.language,active:activeId!==null,counts,reviewed,unreviewed:counts.done-reviewed,deferred};
 }
 function status(){
  const rows=db.prepare("SELECT * FROM voice_jobs ORDER BY updated_at DESC,file_id DESC LIMIT 200").all();
  const counts=Object.fromEntries(db.prepare("SELECT status,count(*) AS n FROM voice_jobs GROUP BY status").all().map(r=>[r.status,r.n]));
  return {engine:engine.status(),config,counts,jobs:rows.map(r=>{const j=publicJob(r);const {rawText,editedText,...summary}=j;return {...summary,preview:(editedText??rawText??"").slice(0,180)};}),activeId,deferred};
 }
 function configure(b){
  if(typeof b?.paused!=="boolean"||typeof b.automatic!=="boolean"||!languages.includes(b.language))fail(400,"Configuração de voz inválida");
  const next={paused:b.paused,automatic:b.automatic,language:b.language,since:b.automatic?(config.automatic&&config.since?config.since:now()):null};
  store.setMeta("voiceConfig",next);config=next;deferred=null;return status();
 }
 // Targeted updates preserve settings changed elsewhere. Compare only fields being changed.
 function configurePatch(b){
  const plain=v=>v&&typeof v==="object"&&!Array.isArray(v);
  if(!plain(b)||Object.keys(b).sort().join(",")!=="confirmed,expected,patch"||b.confirmed!==true||!plain(b.patch)||!plain(b.expected))fail(400,"Confirme a configuração de voz");
  const keys=Object.keys(b.patch).sort();
  if(!keys.length||keys.some(k=>!["paused","automatic","language"].includes(k))||keys.join(",")!==Object.keys(b.expected).sort().join(","))fail(400,"Campos de voz inválidos");
  for(const k of keys){
   const good=v=>k==="language"?languages.includes(v):typeof v==="boolean";
   if(!good(b.patch[k])||!good(b.expected[k]))fail(400,"Configuração de voz inválida");
   if(config[k]!==b.expected[k])fail(409,"Configuração de voz mudou; atualize o painel");
  }
  const updated={...config,...b.patch};
  const next={paused:updated.paused,automatic:updated.automatic,language:updated.language,since:updated.automatic?(config.automatic&&config.since?config.since:now()):null};
  store.setMeta("voiceConfig",next);config=next;deferred=null;
 }
 function cancel(id){
  const j=idOk(id)&&query(id);if(!j||!["queued","running"].includes(j.status))fail(409,"Transcrição não está em andamento ou na fila");
  db.prepare("UPDATE voice_jobs SET status='cancelled',updated_at=?,error=NULL WHERE file_id=?").run(now(),id);
  if(activeId===id)controller?.abort();return publicJob(query(id));
 }
 function review(id,text){
  const j=idOk(id)&&query(id);if(!j||j.status!=="done"||typeof text!=="string"||!text.trim()||text.length>40000)fail(400,"Revise uma transcrição concluída");
  db.prepare("UPDATE voice_jobs SET edited_text=?,reviewed_at=?,updated_at=? WHERE file_id=?").run(text.trim(),now(),now(),id);return publicJob(query(id));
 }
 // Explicit snapshot of a saved review. A repeat is idempotent, a new text creates a new linked note.
 function sendToHub(b){
  if(!b||Object.keys(b).sort().join(",")!=="confirmed,fileId,revision"||b.confirmed!==true||!idOk(b.fileId)||typeof b.revision!=="string"||!/^[a-f0-9]{64}$/.test(b.revision))fail(400,"Confirme uma revisão salva");
  return store.transaction(()=>{
   const j=query(b.fileId);
   if(!j||j.status!=="done"||!j.reviewed_at||typeof j.edited_text!=="string"||!j.edited_text.trim()||j.edited_text.length>40000||!j.edited_text.isWellFormed())fail(409,"Salve a revisão antes de enviar ao Hub");
   if(revision(j)!==b.revision)fail(409,"A revisão mudou; reabra a transcrição");
   const f=audio(b.fileId),source=store.requireRecord("cards",j.card_id);
   if(f.card_id!==j.card_id||sha(f.bytes)!==j.source_sha)fail(409,"Áudio original alterado");
   const category=source.data.quickCapture.category,text=j.edited_text;
   const sourceCaptureId=source.data.quickCapture.id;
   const key=sha(JSON.stringify([sourceCaptureId,j.source_sha,text]));
   const existing=store.list("cards").find(c=>c.data?.quickCapture&&c.data?.captureVoice?.key===key);
   if(existing)return {id:existing.id,duplicate:true};
   const card=store.add("cards",{spaceId:source.spaceId,type:"nota",title:Array.from("Transcrição — "+text.replace(/\s+/g," ")).slice(0,100).join(""),body:text,status:"aberta",data:{quickCapture:{id:randomUUID(),digest:sha(JSON.stringify([category,text,null])),category,hasAudio:false},captureVoice:{key,sourceCaptureId,sourceAudioSha:j.source_sha,reviewedAt:j.reviewed_at}}});
   store.add("links",{fromId:source.id,toId:card.id,label:"Transcrição revisada da captura"});
   return {id:card.id,duplicate:false};
  });
 }
 function get(id){const j=idOk(id)&&query(id);if(!j)fail(404,"Transcrição não encontrada");return publicJob(j);}
 function search(q){
  if(typeof q!=="string"||!q.trim()||q.length>200)fail(400,"Informe texto de pesquisa");
  const term=strip(q.trim()),rows=db.prepare("SELECT v.*,r.data AS card_data FROM voice_jobs v JOIN records r ON r.id=v.card_id AND r.kind='cards' WHERE v.status='done' ORDER BY v.updated_at DESC").iterate();
  const results=[];
  for(const r of rows){const c=JSON.parse(r.card_data),text=r.edited_text??r.raw_text??"",hay=strip([c.title,c.body,text].join(" "));if(!hay.includes(term))continue;const at=Math.max(0,strip(text).indexOf(term)-80);results.push({fileId:r.file_id,cardId:r.card_id,title:c.title,preview:text.slice(at,at+250),reviewed:!!r.reviewed_at});if(results.length>=30)break;}
  return results;
 }
 function autoEnqueue(){
  if(!config.automatic||!config.since||pending()>=100)return;
  const rows=db.prepare(`SELECT f.id FROM files f JOIN records r ON r.id=f.card_id AND r.kind='cards' LEFT JOIN voice_jobs j ON j.file_id=f.id
  WHERE j.file_id IS NULL AND f.created_at>=? AND json_extract(r.data,'$.data.quickCapture.id') IS NOT NULL AND f.mime IN ('audio/webm','audio/ogg','audio/mp4','audio/wav') ORDER BY f.id LIMIT 10`).all(config.since);
  for(const row of rows){if(pending()>=100)break;try{enqueue(row.id);}catch{}}
 }
 async function work(id){
  controller=new AbortController();activeId=id;const signal=controller.signal;
  const job=query(id);
  if(!job||job.status!=="queued"){activeId=null;controller=null;return;}
  db.prepare("UPDATE voice_jobs SET status='running',updated_at=? WHERE file_id=?").run(now(),id);
  try{
   const f=audio(id);if(sha(f.bytes)!==job.source_sha)fail(409,"Áudio original alterado");
   const out=await engine.transcribe({bytes:f.bytes,mime:f.mime,language:job.language,signal});
   signal.throwIfAborted();if(typeof out?.text!=="string"||!out.text.trim()||out.text.length>40000||!Number.isFinite(out.seconds)||out.seconds<=0||out.seconds>180||out.engine!=="whisper.cpp"||out.model!=="ggml-base.bin")fail(503,"Resultado de voz inválido");
   // Source is revalidated before writing, and cancellation/deletion cannot restore a removed job.
   const current=audio(id);if(sha(current.bytes)!==job.source_sha)fail(409,"Áudio original alterado");
   db.prepare("UPDATE voice_jobs SET status='done',raw_text=?,seconds=?,engine=?,model=?,updated_at=?,error=NULL WHERE file_id=? AND status='running'").run(out.text.trim(),out.seconds,out.engine,out.model,now(),id);
  }catch(e){
   const reason=closing?"queued":"failed";
   db.prepare("UPDATE voice_jobs SET status=?,error=?,updated_at=? WHERE file_id=? AND status='running'").run(reason,closing?null:(e.status?e.message:"Transcrição local interrompida"),now(),id);
  }finally{controller=null;activeId=null;}
 }
 function tick(){
  if(closing||active||config.paused)return;
  try{
   if(!engine.status().ready){deferred="Motor local não instalado";return;}
   autoEnqueue();const next=db.prepare("SELECT file_id FROM voice_jobs WHERE status='queued' ORDER BY created_at,file_id LIMIT 1").get();
   if(!next){deferred=null;return;}
   if(localBusy()){deferred="A IA local está em uso";return;}
   if(pressure().length){deferred="Aguardando recursos do computador";return;}
   deferred=null;active=work(next.file_id).catch(()=>{}).finally(()=>{active=null;activeId=null;controller=null;});
  }catch{deferred="Fila local indisponível";}
 }
 async function close(){closing=true;controller?.abort();await active;}
 return {status,summary,configure,configurePatch,enqueue,cancel,review,sendToHub,get,search,tick,close,isRunning:()=>activeId!==null};
}
