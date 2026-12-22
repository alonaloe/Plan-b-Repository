// Inert local capture: save text and optional audio together in one transaction.
import {createHash,randomUUID} from "node:crypto";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const categories=["Ideia","Trabalho","Família","Projeto","Pessoal","Outro"];
const formats={"audio/webm":"webm","audio/ogg":"ogg","audio/mp4":"m4a","audio/wav":"wav"};
const signature=(mime,b)=>mime==="audio/webm"?b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])):mime==="audio/ogg"?b.toString("ascii",0,4)==="OggS":mime==="audio/mp4"?b.toString("ascii",4,8)==="ftyp":b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WAVE";
export function normalizeCapture(b){
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["captureId","category","text","audio"].includes(k))||typeof b.captureId!=="string"||!/^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(b.captureId)||!categories.includes(b.category)||typeof b.text!=="string"||b.text.length>8000)fail(400,"Captura inválida");
 const text=b.text.trim();let audio=null;
 if(b.audio!=null){
  const a=b.audio;if(!a||typeof a!=="object"||Array.isArray(a)||!Object.hasOwn(formats,a.mime)||typeof a.base64!=="string"||a.base64.length>Math.ceil(5*1024*1024/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(a.base64)||a.base64.length%4)fail(400,"Áudio inválido ou maior que 5 MiB");
  const bytes=Buffer.from(a.base64,"base64");if(bytes.length<12||bytes.length>5*1024*1024||bytes.toString("base64")!==a.base64||!signature(a.mime,bytes))fail(400,"Formato de áudio não reconhecido");
  audio={mime:a.mime,filename:"captura."+formats[a.mime],bytes};
 }
 if(!text&&!audio)fail(400,"Escreva ou grave uma ideia antes de salvar");
 const digest=createHash("sha256").update(JSON.stringify([b.category,text,audio?.mime??null])).update(audio?.bytes??Buffer.alloc(0)).digest("hex");
 return {captureId:b.captureId.toLowerCase(),category:b.category,text,audio,digest};
}
export function saveCapture(store,b){
 const c=normalizeCapture(b);
 return store.transaction(()=>{
  const existing=store.list("cards").find(r=>r.data?.quickCapture?.id===c.captureId);
  if(existing){if(existing.data.quickCapture.digest!==c.digest)fail(409,"Esta captura já foi salva com outro conteúdo");return {card:existing,attachments:store.files(existing.id),duplicate:true};}
  const card=store.add("cards",{type:"nota",title:c.text?c.text.replace(/\s+/g," ").slice(0,100):"Áudio — "+c.category,body:c.text,status:"aberta",data:{quickCapture:{id:c.captureId,digest:c.digest,category:c.category,hasAudio:!!c.audio}}});
  if(c.audio)store.db.prepare("INSERT INTO files(card_id,name,mime,content,created_at) VALUES(?,?,?,?,?)").run(card.id,c.audio.filename,c.audio.mime,c.audio.bytes,new Date().toISOString());
  return {card,attachments:store.files(card.id),duplicate:false};
 });
}

// Bulk import only user-provided text; never opens links or reads other apps.
const batchHash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
function parseBatch(b,commit=false){
 const allowed=["origin","format","raw",...(commit?["digest","selected","confirmed"]:[])];
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!allowed.includes(k))||typeof b.origin!=="string"||!b.origin.trim()||b.origin.length>120||!["lines","blocks","json"].includes(b.format)||typeof b.raw!=="string"||Buffer.byteLength(b.raw,"utf8")>512*1024)fail(400,"Lote inválido: origem, formato e texto de até 512 KiB");
 const raw=b.raw.replace(/^\uFEFF/,"");let entries;
 if(b.format==="json"){
  try{entries=JSON.parse(raw);}catch{fail(400,"JSON inválido; use uma lista de textos");}
  if(!Array.isArray(entries)||entries.some(v=>typeof v!=="string"))fail(400,"JSON deve ser uma lista de textos");
 }else entries=raw.split(b.format==="lines"?/\r?\n/:/\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/);
 entries=entries.map(v=>v.trim()).filter(Boolean);
 if(!entries.length||entries.length>100||entries.some(v=>v.length>8000||!v.isWellFormed()))fail(400,"Use de 1 a 100 textos não vazios, até 8.000 caracteres cada, sem truncamento");
 const seen=new Set(),items=[];
 for(const text of entries){if(seen.has(text))continue;seen.add(text);items.push({key:batchHash(text),text});}
 return {origin:b.origin.trim(),format:b.format,items,duplicatesInBatch:entries.length-items.length,digest:batchHash([b.origin.trim(),b.format,entries])};
}
function existingCaptures(store){
 const index=new Map();
 for(const c of store.list("cards"))if(c.data?.quickCapture&&typeof c.body==="string"&&c.body.trim()&&!index.has(c.body.trim()))index.set(c.body.trim(),c.id);
 return index;
}
export function previewCaptureBatch(store,b){
 const p=parseBatch(b),index=existingCaptures(store);
 return {...p,items:p.items.map(i=>({...i,existingId:index.get(i.text)??null}))};
}
export function importCaptureBatch(store,b){
 const p=parseBatch(b,true);
 if(b.confirmed!==true||b.digest!==p.digest||!Array.isArray(b.selected)||!b.selected.length||b.selected.length>100||b.selected.some(k=>typeof k!=="string"||!/^[a-f0-9]{64}$/.test(k))||new Set(b.selected).size!==b.selected.length||!b.selected.every(k=>p.items.some(i=>i.key===k)))fail(400,"Confirme a prévia exata e selecione textos válidos");
 const selected=new Set(b.selected);
 return store.transaction(()=>{
  const index=existingCaptures(store),receipts=[];
  for(const i of p.items)if(selected.has(i.key)){
   const existing=index.get(i.text);
   if(existing){receipts.push({key:i.key,id:existing,duplicate:true});continue;}
   const c=normalizeCapture({captureId:randomUUID(),category:"Outro",text:i.text});
   const card=store.add("cards",{type:"nota",title:Array.from(c.text.replace(/\s+/g," ")).slice(0,100).join(""),body:c.text,status:"aberta",data:{quickCapture:{id:c.captureId,digest:c.digest,category:c.category,hasAudio:false},captureImport:{origin:p.origin,format:p.format,batchDigest:p.digest,importedAt:new Date().toISOString()}}});
   index.set(i.text,card.id);receipts.push({key:i.key,id:card.id,duplicate:false});
  }
  return {imported:receipts.filter(r=>!r.duplicate).length,duplicates:receipts.filter(r=>r.duplicate).length,receipts};
 });
}

// Documents are stored as inert originals. Only valid UTF-8 text is extracted;
// PDF and image signatures identify file types, not safety or complete validity.
const documentFormats={pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",txt:"text/plain",md:"text/markdown"};
export function saveDocumentCapture(store,b){
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).sort().join(",")!=="base64,category,confirmed,name,note"||b.confirmed!==true||!categories.includes(b.category)||typeof b.name!=="string"||!b.name.trim()||b.name.length>200||/[\\/\x00-\x1f\x7f]/.test(b.name)||typeof b.note!=="string"||b.note.length>1800||!b.note.isWellFormed()||typeof b.base64!=="string"||b.base64.length>Math.ceil(5*1024*1024/3)*4)fail(400,"Documento inválido; confirme e selecione um arquivo de até 5 MiB");
 const extension=b.name.toLowerCase().split(".").at(-1),mime=Object.hasOwn(documentFormats,extension)?documentFormats[extension]:null;
 if(!mime)fail(400,"Use PDF, PNG, JPG, TXT ou MD");
 const bytes=Buffer.from(b.base64,"base64");
 if(!bytes.length||bytes.length>5*1024*1024||bytes.toString("base64")!==b.base64)fail(400,"Arquivo vazio, inválido ou maior que 5 MiB");
 let extracted="",truncated=false;
 if(extension==="pdf"){if(bytes.length<8||!bytes.subarray(0,5).equals(Buffer.from("%PDF-")))fail(400,"Assinatura PDF inválida");}
 else if(extension==="png"){if(bytes.length<8||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))fail(400,"Assinatura PNG inválida");}
 else if(mime==="image/jpeg"){if(bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)fail(400,"Assinatura JPEG inválida");}
 else{
  try{extracted=new TextDecoder("utf-8",{fatal:true}).decode(bytes).trim();}catch{fail(400,"Texto deve estar em UTF-8");}
  if(extracted.includes("\0"))fail(400,"Texto contém dados binários");
  if(extracted.length>6000){extracted=extracted.slice(0,6000).replace(/[\uD800-\uDBFF]$/,"");truncated=true;}
 }
 const fileDigest=createHash("sha256").update(bytes).digest("hex");
 const body=[b.note.trim(),extracted?(truncated?"Trecho inicial do documento (original completo anexado):\n":"Texto do documento:\n")+extracted:""].filter(Boolean).join("\n\n");
 return store.transaction(()=>{
  for(const card of store.list("cards")){
   if(card.data?.captureDocument?.fileDigest!==fileDigest)continue;
   // Do not claim a duplicate if the original attachment was removed or changed.
   const rows=store.db.prepare("SELECT content FROM files WHERE card_id=? AND length(content)=?").all(card.id,bytes.length);
   if(rows.some(f=>createHash("sha256").update(f.content).digest("hex")===fileDigest))return {card,attachments:store.files(card.id),duplicate:true};
  }
  const c=normalizeCapture({captureId:randomUUID(),category:b.category,text:body||b.name});
  const card=store.add("cards",{type:"nota",title:b.name.trim().slice(0,100),body,status:"aberta",data:{quickCapture:{id:c.captureId,digest:c.digest,category:c.category,hasAudio:false},captureImport:{origin:"Documento local",format:"document"},captureDocument:{fileDigest,name:b.name.trim(),mime,extraction:extracted?"utf8":null,truncated}}});
  store.db.prepare("INSERT INTO files(card_id,name,mime,content,created_at) VALUES(?,?,?,?,?)").run(card.id,b.name.trim(),mime,bytes,new Date().toISOString());
  return {card,attachments:store.files(card.id),duplicate:false};
 });
}
