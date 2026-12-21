// IndexedDB outbox: a successful transaction, not a network response, marks local storage.
export const MAX_PENDING=50,MAX_BYTES=40*1024*1024;
const size=r=>(r.payload?.text?.length??0)*2+(r.payload?.audio?.base64?.length??0);
export function openQueue(indexedDB=globalThis.indexedDB){
 return new Promise((resolve,reject)=>{const req=indexedDB.open("planb-mobile-capture",1);req.onupgradeneeded=()=>req.result.createObjectStore("captures",{keyPath:"id"});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
}
export function queueList(db){
 return new Promise((resolve,reject)=>{const tx=db.transaction("captures","readonly"),r=tx.objectStore("captures").getAll();tx.oncomplete=()=>resolve(r.result.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));tx.onabort=tx.onerror=()=>reject(tx.error??Error("Fila indisponível"));});
}
export function enqueue(db,row){
 return new Promise((resolve,reject)=>{const tx=db.transaction("captures","readwrite"),store=tx.objectStore("captures"),r=store.getAll();let error;
  r.onsuccess=()=>{const rows=r.result.filter(x=>x.state==="pending");if(r.result.some(x=>x.id===row.id)){error=Error("Captura já está na fila");tx.abort();return;}if(rows.length>=MAX_PENDING||rows.reduce((n,x)=>n+size(x),0)+size(row)>MAX_BYTES){error=Error("Fila cheia. Envie ou exporte as capturas antes de guardar outras.");tx.abort();return;}store.add(row);};
  tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(error??tx.error??Error("Não foi possível guardar no aparelho"));
 });
}
export function updateQueue(db,row){
 return new Promise((resolve,reject)=>{const tx=db.transaction("captures","readwrite"),s=tx.objectStore("captures");s.put(row);const r=s.getAll();r.onsuccess=()=>{const receipts=r.result.filter(x=>x.state==="sent").sort((a,b)=>b.createdAt.localeCompare(a.createdAt));for(const old of receipts.slice(50))s.delete(old.id);};tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error??Error("Não foi possível atualizar a fila"));});
}
// Never remove pending data without an exact positive receipt from its paired installation.
export async function deliverPending({rows,session,send,update}){
 let sent=0,blocked=0;
 for(const original of rows.filter(x=>x.state==="pending").reverse()){
  if(original.target&&original.target!==session.instance){blocked++;continue;}
  const row={...original,target:session.instance};if(!original.target)await update(row);
  const r=await send(row.payload,session.token);
  if(r?.saved!==true||r.captureId!==row.id||r.instance!==session.instance)throw Error("Confirmação inválida do servidor; captura mantida.");
  await update({id:row.id,createdAt:row.createdAt,category:row.category,state:"sent",target:row.target,sentAt:new Date().toISOString()});sent++;
 }
 return {sent,blocked};
}

// Bounded retry delay while the page is visible. Authentication rejection requires a new pairing.
export function retryDelay(failures){
 return [5000,15000,30000,60000][Math.min(3,Math.max(0,failures-1))];
}
export async function verifyConnection(session,send){
 const response=await send({},session.token);
 if(response?.connected!==true||response.instance!==session.instance)throw Error("Computador diferente ou confirmação inválida. Fila preservada.");
 return true;
}
