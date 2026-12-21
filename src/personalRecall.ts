export type RecallKind="all"|"capture"|"task"|"event"|"idea"|"note"|"voice"|"conversation";
export type RecallPeriod="all"|"today"|"week"|"last7"|"dueToday";
export type RecallCategory="all"|"Ideia"|"Trabalho"|"Família"|"Projeto"|"Pessoal"|"Outro";
export type RecallFilters={query:string;kind:RecallKind;period:RecallPeriod;category:RecallCategory;openOnly:boolean;includeArchives?:boolean};
export type RecallItem={digest:string;archiveId?:number;cardId:number|null;spaceId:number|null;sourceCardId:number|null;fileId:number|null;kind:string;source:string;title:string;excerpt:string;category:string|null;space:string;createdAt:string;dueAt:string|null;status:string;overdue:boolean};
export type RecallResult={total:number;limit:number;unscheduled:number;today:string;from:string|null;period:RecallPeriod;items:RecallItem[]};
export const initialRecall:RecallFilters={query:"",kind:"all",period:"all",category:"all",openOnly:false,includeArchives:true};
const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
export function parseRecall(text:string):RecallFilters|null{
 const raw=text.trim(),t=normalize(raw).replace(/[?!.]+$/,"").trim();
 const explicit=raw.match(/^(?:buscar|pesquisar) mem[oó]ria\s*:\s*(.+)$/i);
 const conversations=raw.match(/^(?:buscar|pesquisar) conversas\s*:\s*(.+)$/i);
 if(conversations)return {...initialRecall,kind:"conversation",query:conversations[1].trim()};
 if(explicit)return {...initialRecall,query:explicit[1].trim()};
 if(/^(?:o que (?:eu )?(?:preciso|tenho que) resolver hoje|tarefas (?:pendentes )?(?:de )?hoje|o que tenho para hoje)$/.test(t))return {...initialRecall,kind:"task",period:"dueToday",openOnly:true};
 if(/^(?:quais ideias tive (?:nesta|essa|esta) semana|ideias (?:desta|da|nesta) semana)$/.test(t))return {...initialRecall,kind:"idea",period:"week"};
 if(/^(?:o que ficou pendente no trabalho|tarefas pendentes (?:no|do|de) trabalho|pendencias (?:do|de) trabalho)$/.test(t))return {...initialRecall,kind:"task",category:"Trabalho",openOnly:true};
 if(/^(?:o que (?:eu )?preciso lembrar sobre (?:minha |a )?familia|memoria (?:da|de) familia|capturas (?:da|de) familia)$/.test(t))return {...initialRecall,category:"Família"};
 if(/^(?:minhas ideias|ideias recentes)$/.test(t))return {...initialRecall,kind:"idea",period:t==="ideias recentes"?"last7":"all"};
 if(/^(?:capturas de hoje|minhas capturas de hoje)$/.test(t))return {...initialRecall,kind:"capture",period:"today"};
 if(/^(?:tarefas pendentes|minhas tarefas pendentes)$/.test(t))return {...initialRecall,kind:"task",openOnly:true};
 return null;
}
// Render snippets as inert quoted text even in the chat's Markdown renderer.
const inert=(s:string)=>s.replace(/[\u0000-\u001f\u007f]/g," ").replace(/[<>&`*_[\]{}()#!|~\\]/g,c=>"\\"+c).replace(/https?:\/\//gi,"https·//");
export function formatRecall(r:RecallResult){
 const lines=[r.period==="dueToday"?"Tarefas com prazo até hoje (inclui vencidas).":r.from?"Registros de "+r.from+" a "+r.today+".":"Pesquisa na memória local.",r.total?(`${r.total} resultados; exibindo ${Math.min(10,r.items.length)}.`):"Nenhum registro encontrado nesses filtros."];
 if(r.unscheduled)lines.push(`${r.unscheduled} tarefas sem prazo ficaram fora desta lista; consulte "tarefas pendentes".`);
 for(const i of r.items.slice(0,10)){
  const when=i.dueAt?(" · prazo "+new Date(i.dueAt).toLocaleString("pt-BR")+(i.overdue?" (vencido)":"")):"";
  lines.push(`- ${i.archiveId!=null?"Arquivo #"+i.archiveId:"Cartão #"+i.cardId+(i.fileId?" / áudio #"+i.fileId:"")} · ${inert(i.source)} · ${inert(i.title)}${when}${i.excerpt?" — "+inert(i.excerpt):""}`);
 }
 lines.push("Abra Captura rápida > Memória pessoal para consultar as fontes e outros filtros. Transcrições automáticas podem conter erros.");
 return lines.join("\n");
}
