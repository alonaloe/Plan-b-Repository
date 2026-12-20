// Inert local capture: save text and optional audio together in one transaction.
import {createHash} from "node:crypto";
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
