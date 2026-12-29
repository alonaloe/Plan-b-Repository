/** Explicit, bounded lexical recall. No calls to AI engines and no interpretation of stored prose. */
export type MemoryKind="all"|"conversation"|"spirituality"|"note"|"task"|"idea"|"document"|"event";
export type MemoryQuery={kind:MemoryKind;query:string};
export type MemorySource={cardId:number;spaceId:number;title:string;kind:Exclude<MemoryKind,"all">};
export type MemoryHit=MemorySource&{excerpt:string};
export type MemoryResult={total:number;partial:boolean;scanned:number;items:MemoryHit[]};
const labels:Record<MemoryKind,string>={all:"Memória",conversation:"Conversa",spirituality:"Espiritualidade",note:"Nota",task:"Tarefa",idea:"Ideia",document:"Documento",event:"Evento"};
const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const commands:Record<string,MemoryKind>={memoria:"all",conversa:"conversation",conversas:"conversation",espiritualidade:"spirituality",nota:"note",notas:"note",tarefa:"task",tarefas:"task",ideia:"idea",ideias:"idea",documento:"document",documentos:"document",evento:"event",eventos:"event"};
export function parseAndroidMemory(text:string):MemoryQuery|null{
 const raw=text.trim();
 const m=raw.match(/^(?:buscar|busque|pesquisar|pesquise|procure)\s+(?:na\s+|nas\s+|no\s+|nos\s+|minha\s+|minhas\s+)?(mem[oó]ria|conversas?|espiritualidade|notas?|tarefas?|ideias?|documentos?|eventos?)(?=\s|:|$)\s*(?::|sobre\b|por\b)?\s*(.*)$/i);
 if(m)return {kind:commands[normalize(m[1])],query:m[2].trim()};
 const conversational=raw.match(/^o que\s+(?:n[oó]s\s+)?(conversamos|falamos|guardei|salvei|anotei|escrevi)\s+sobre\s+(.+?)\s*[?!.]*$/i);
 return conversational?{kind:/conversamos|falamos/i.test(conversational[1])?"conversation":"all",query:conversational[2].trim()}:null;
}
export function memoryQueryPath(q:MemoryQuery){
 if(!Object.hasOwn(labels,q.kind)||q.query.length>160||!q.query.trim())throw Error("Informe um assunto de até 160 caracteres. Ex.: buscar memória energia solar.");
 return "/api/nucleo-memory?kind="+encodeURIComponent(q.kind)+"&q="+encodeURIComponent(q.query);
}
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
export function validMemorySources(raw:unknown):MemorySource[]{
 if(!Array.isArray(raw))return [];
 return raw.slice(0,5).flatMap(v=>obj(v)&&positive(v.cardId)&&positive(v.spaceId)&&typeof v.title==="string"&&v.title.length<=160&&typeof v.kind==="string"&&v.kind!=="all"&&Object.hasOwn(labels,v.kind)
 ?[{cardId:v.cardId,spaceId:v.spaceId,title:v.title,kind:v.kind as MemorySource["kind"]}]:[]);
}
export function formatAndroidMemory(raw:unknown):{text:string;sources:MemorySource[]}{
 if(!obj(raw)||typeof raw.partial!=="boolean"||typeof raw.total!=="number"||!Number.isSafeInteger(raw.total)||raw.total<0||!Array.isArray(raw.items)||raw.items.length>5||raw.total<raw.items.length)throw Error("Resposta de memória inválida.");
 const sources=validMemorySources(raw.items);if(sources.length!==raw.items.length)throw Error("Fontes de memória inválidas.");
 const lines=[raw.total?("Encontrei "+raw.total+" registro(s) na memória do telefone. Exibindo "+sources.length+"."):"Nenhum registro corresponde à busca no trecho consultado."];
 if(raw.partial)lines.push("Busca parcial: o limite de leitura foi atingido. Pode haver outros registros.");
 for(let i=0;i<sources.length;i++){
   const item=raw.items[i];if(!obj(item)||typeof item.excerpt!=="string"||item.excerpt.length>240)throw Error("Trecho de memória inválido.");
   const source=sources[i];lines.push(labels[source.kind]+" — "+(source.title||"Sem título")+(item.excerpt?"\nTrecho: "+item.excerpt:""));
 }
 if(sources.length)lines.push("Use Abrir fonte para conferir o registro original. São trechos guardados, não uma conclusão da IA.");
 return {text:lines.join("\n\n"),sources};
}
