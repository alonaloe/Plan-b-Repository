const PREFIX="pb-mobile-history-v1:";
export const MAX_TURNS=30,MAX_CONTEXT=3,MAX_EXCERPT=1000;
const key=instance=>{if(typeof instance!=="string"||!instance||instance.length>160)throw Error("Instalação inválida");return PREFIX+instance;};
const valid=t=>t&&typeof t.question==="string"&&t.question.length<=4000&&typeof t.text==="string"&&t.text.length<=20000&&typeof t.model==="string"&&t.model.length<=160&&typeof t.at==="string"&&Array.isArray(t.sources)&&t.sources.length<=5&&t.sources.every(s=>typeof s==="string"&&s.length<=3000);
export function readHistory(storage,instance){
 const raw=storage.getItem(key(instance));if(!raw)return {enabled:false,turns:[]};
 const v=JSON.parse(raw);if(typeof v.enabled!=="boolean"||!Array.isArray(v.turns)||v.turns.length>MAX_TURNS||!v.turns.every(valid))throw Error("Histórico ilegível; exporte ou limpe o armazenamento.");
 return v;
}
function write(storage,instance,v){storage.setItem(key(instance),JSON.stringify(v));return v;}
export function setHistoryEnabled(storage,instance,enabled){return write(storage,instance,{...readHistory(storage,instance),enabled:!!enabled});}
export function saveTurn(storage,instance,turn){
 const v=readHistory(storage,instance);if(!v.enabled)return v;
 if(!valid(turn))throw Error("Resposta excede os limites do histórico.");
 // Do not silently discard earlier turns.
 if(v.turns.length>=MAX_TURNS)throw Error("Histórico cheio. Exporte e limpe para continuar salvando.");
 return write(storage,instance,{enabled:true,turns:[...v.turns,turn]});
}
export function clearHistory(storage,instance){storage.removeItem(key(instance));}
export function clearAllHistories(storage){
 for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(k?.startsWith(PREFIX))storage.removeItem(k);}
}
export function historyContext(turns,model){
 return turns.filter(t=>t.model===model).slice(-MAX_CONTEXT).map(t=>({question:t.question.slice(0,MAX_EXCERPT),answer:t.text.slice(0,MAX_EXCERPT)}));
}
export function turnText(t){return "Pergunta: "+t.question+"\n\nResposta da IA local: "+t.text+(t.sources?.length?"\n\nFontes selecionadas:\n"+t.sources.join("\n"):"");}
