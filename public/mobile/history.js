const PREFIX="pb-mobile-history-v1:";
export const MAX_TURNS=30,MAX_CONTEXT=3,MAX_EXCERPT=1000;
const key=instance=>{if(typeof instance!=="string"||!instance||instance.length>160)throw Error("Instalação inválida");return PREFIX+instance;};
const valid=t=>t&&typeof t.question==="string"&&t.question.length<=4000&&typeof t.text==="string"&&t.text.length<=20000&&typeof t.model==="string"&&t.model.length<=160&&typeof t.at==="string"&&Array.isArray(t.sources)&&t.sources.length<=5&&t.sources.every(s=>typeof s==="string"&&s.length<=3000);
export function readHistory(storage,instance){
 const raw=storage.getItem(key(instance));if(!raw)return {enabled:false,turns:[],syncEnabled:false,receipts:[]};
 const v=JSON.parse(raw);if(typeof v.enabled!=="boolean"||!Array.isArray(v.turns)||v.turns.length>MAX_TURNS||!v.turns.every(valid))throw Error("Histórico ilegível; exporte ou limpe o armazenamento.");
 if(v.syncEnabled!==undefined&&typeof v.syncEnabled!=="boolean"||v.receipts!==undefined&&(!Array.isArray(v.receipts)||v.receipts.length>MAX_TURNS||!v.receipts.every(x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x))))throw Error("Confirmações inválidas");
 return {...v,syncEnabled:v.syncEnabled??false,receipts:v.receipts??[]};
}
function write(storage,instance,v){storage.setItem(key(instance),JSON.stringify(v));return v;}
export function setHistoryEnabled(storage,instance,enabled){return write(storage,instance,{...readHistory(storage,instance),enabled:!!enabled});}
export function saveTurn(storage,instance,turn){
 const v=readHistory(storage,instance);if(!v.enabled)return v;
 if(!valid(turn))throw Error("Resposta excede os limites do histórico.");
 // Do not silently discard earlier turns.
 if(v.turns.length>=MAX_TURNS)throw Error("Histórico cheio. Confirme e limpe os diálogos enviados ou exporte antes de continuar.");
 return write(storage,instance,{...v,enabled:true,turns:[...v.turns,turn]});
}
export function clearHistory(storage,instance){storage.removeItem(key(instance));}
export function clearAllHistories(storage){
 for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(k?.startsWith(PREFIX))storage.removeItem(k);}
}
export function historyContext(turns,model){
 return turns.filter(t=>t.model===model).slice(-MAX_CONTEXT).map(t=>({question:t.question.slice(0,MAX_EXCERPT),answer:t.text.slice(0,MAX_EXCERPT)}));
}
export function turnText(t){return "Pergunta: "+t.question+"\n\nResposta da IA local: "+t.text+(t.sources?.length?"\n\nFontes selecionadas:\n"+t.sources.join("\n"):"");}

// Archive format is deterministic, also used by the PC to calculate its receipt.
export function archiveText(t){return JSON.stringify({data:t.at,modelo:t.model,pergunta:t.question,resposta:t.text,fontes:t.sources},null,2);}
export async function turnDigest(t,subtle=globalThis.crypto.subtle){
 const bytes=await subtle.digest("SHA-256",new TextEncoder().encode(archiveText(t)));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
}
export function setHistorySync(storage,instance,enabled){return write(storage,instance,{...readHistory(storage,instance),syncEnabled:!!enabled});}
export async function pendingHistory(storage,instance){
 const v=readHistory(storage,instance),rows=await Promise.all(v.turns.map(async turn=>({turn,digest:await turnDigest(turn)})));
 return {enabled:v.syncEnabled,snapshot:v,rows,pending:rows.filter(r=>!v.receipts.includes(r.digest))};
}
export async function syncHistory({storage,session,send}){
 let sent=0;
 for(let i=0;i<6;i++){
  const state=await pendingHistory(storage,session.instance);if(!state.enabled||!state.pending.length)break;
  if(JSON.stringify(readHistory(storage,session.instance))!==JSON.stringify(state.snapshot))throw Error("Histórico mudou antes do envio; tente novamente.");
  const batch=[...new Map(state.pending.map(r=>[r.digest,r])).values()].slice(0,5);
  const response=await send({instance:session.instance,turns:batch.map(r=>r.turn)},session.token);
  if(response?.instance!==session.instance||!Array.isArray(response.receipts)||response.receipts.length!==batch.length||response.receipts.some((r,j)=>r?.digest!==batch[j].digest||!Number.isSafeInteger(r.id)||r.id<1))throw Error("Confirmação de diálogos inválida; mantidos no aparelho.");
  // Re-read after request: never recreate data cleared concurrently or overwrite a newer turn.
  const latest=readHistory(storage,session.instance),live=await Promise.all(latest.turns.map(t=>turnDigest(t)));
  const current=readHistory(storage,session.instance);
  // A concurrent tab may have changed the history. Fail safely; a retry is idempotent.
  if(JSON.stringify(current)!==JSON.stringify(latest))throw Error("Histórico mudou durante envio. Tente novamente.");
  const receipts=[...new Set([...current.receipts,...batch.map(r=>r.digest)])].filter(d=>live.includes(d));
  if(current.turns.length)write(storage,session.instance,{...current,receipts});
  sent+=batch.length;
 }
 return sent;
}
export async function removeConfirmed(storage,instance){
 const v=readHistory(storage,instance),digests=await Promise.all(v.turns.map(t=>turnDigest(t)));
 if(JSON.stringify(readHistory(storage,instance))!==JSON.stringify(v))throw Error("Histórico mudou; tente novamente.");
 const turns=v.turns.filter((_,i)=>!v.receipts.includes(digests[i]));
 return write(storage,instance,{...v,turns,receipts:[]});
}

export async function textDigest(text,subtle=globalThis.crypto.subtle){
 const bytes=await subtle.digest("SHA-256",new TextEncoder().encode(text));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
}
export function decodeArchivedTurn(record){
 if(record?.source!=="Plan-B celular (histórico informado)"||typeof record.text!=="string")return null;
 try{const a=JSON.parse(record.text),turn={at:a.data,model:a.modelo,question:a.pergunta,text:a.resposta,sources:a.fontes};
 if(!valid(turn)||!turn.model.trim()||!turn.question.trim()||!turn.text.trim()||!Number.isFinite(Date.parse(turn.at))||archiveText(turn)!==record.text)return null;return turn;
 }catch{return null;}
}
export async function restoreArchivedTurn(storage,instance,record){
 const turn=decodeArchivedTurn(record);
 if(!turn||record.instance!==instance||await turnDigest(turn)!==record.digest)throw Error("Diálogo não corresponde ao arquivo confirmado.");
 const v=readHistory(storage,instance);if(!v.enabled)throw Error("Ative primeiro o histórico local.");
 const digests=await Promise.all(v.turns.map(t=>turnDigest(t)));
 if(JSON.stringify(readHistory(storage,instance))!==JSON.stringify(v))throw Error("Histórico mudou; tente novamente.");
 const duplicate=digests.includes(record.digest);
 if(!duplicate&&v.turns.length>=MAX_TURNS)throw Error("Histórico cheio; libere espaço antes de recuperar.");
 const turns=duplicate?v.turns:[...v.turns,turn];
 // Restoring a confirmed copy does not queue another upload.
 const receipts=[...new Set([...v.receipts,record.digest])].filter(x=>x===record.digest||digests.includes(x));
 return write(storage,instance,{...v,turns,receipts});
}
