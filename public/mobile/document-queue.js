// Separate outbox, so upgrades cannot change or strand existing capture records.
export const MAX_DOCUMENTS=8,MAX_DOCUMENT_BYTES=30*1024*1024;
export function openDocumentQueue(indexedDB=globalThis.indexedDB){
 return new Promise((resolve,reject)=>{const r=indexedDB.open("planb-mobile-documents",1);r.onupgradeneeded=()=>r.result.createObjectStore("documents",{keyPath:"id"});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
export function listDocuments(db){
 return new Promise((resolve,reject)=>{const t=db.transaction("documents","readonly"),r=t.objectStore("documents").getAll();t.oncomplete=()=>resolve(r.result.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));t.onabort=t.onerror=()=>reject(t.error??Error("Fila indisponível"));});
}
export function enqueueDocument(db,row){
 return new Promise((resolve,reject)=>{const t=db.transaction("documents","readwrite"),s=t.objectStore("documents"),r=s.getAll();let error;
  r.onsuccess=()=>{if(r.result.length>=MAX_DOCUMENTS||r.result.reduce((n,x)=>n+x.document.base64.length,0)+row.document.base64.length>MAX_DOCUMENT_BYTES){error=Error("Fila de documentos cheia. Envie ou remova pendências antes de guardar outras.");t.abort();return;}s.add(row);};
  t.oncomplete=resolve;t.onabort=t.onerror=()=>reject(error??t.error??Error("Não foi possível guardar o documento"));
 });
}
export function removeDocument(db,id){
 return new Promise((resolve,reject)=>{const t=db.transaction("documents","readwrite");t.objectStore("documents").delete(id);t.oncomplete=resolve;t.onabort=t.onerror=()=>reject(t.error??Error("Não foi possível remover a pendência"));});
}
// A pending document is never redirected to another installation automatically.
export async function deliverDocuments({rows,session,send,remove,isCurrent=()=>true}){
 let sent=0,blocked=0;
 for(const row of rows){
  if(row.target!==session.instance){blocked++;continue;}
  if(!isCurrent())throw Error("Vínculo mudou. Pendências preservadas.");
  const r=await send({instance:session.instance,requestId:row.id,document:row.document},session.token);
  if(!isCurrent()||r?.saved!==true||r.instance!==session.instance||r.requestId!==row.id)throw Error("Confirmação inválida do PC. Documento mantido na fila.");
  await remove(row.id);sent++;
 }
 return {sent,blocked};
}
