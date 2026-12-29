import test from "node:test";
import assert from "node:assert/strict";
import {parseConversationList,importConversation,prepareConversation,duplicateConversation,conversationEntries,conversationDraft,CONVERSATION_MARKER} from "../src/conversationArchive.ts";
const manual={title:"Memória",body:"  texto\n\noriginal  ",source:"manual"};
const card={id:1,createdAt:"2026-01-01",...prepareConversation(manual,100)};
test("arquivo respeita texto original, contrato de dados e limites",()=>{
 assert.equal(card.body,manual.body);assert.equal(card.data.conversationArchive,CONVERSATION_MARKER);
 assert.throws(()=>prepareConversation({...manual,body:" "},100));assert.throws(()=>prepareConversation({...manual,title:"x".repeat(161)},100));assert.throws(()=>prepareConversation({...manual,body:"x".repeat(200001)},100));assert.throws(()=>prepareConversation(manual,0));
 assert.equal(duplicateConversation([card],manual),card);assert.equal(duplicateConversation([{...card,data:{}}],manual),undefined);
 assert.deepEqual(conversationEntries([card,{...card,data:{}}],"memoria"),[card]);
});
test("cópia Lado-B e antigo formato de pares preservam texto e origem",()=>{
 const copy={id:"old",title:"Original",plan_b_copy:true,mapping:{text:{message:{content:{parts:[manual.body]}}}}};
 assert.deepEqual(importConversation(parseConversationList(JSON.stringify([copy]))[0]),{title:"Original",body:manual.body,source:"lado-b",originId:"old"});
 const pair=importConversation(["old",{title:"Original",text:manual.body}]);assert.equal(pair.body,manual.body);
 const saved={...card,...prepareConversation(pair,100)};
 assert.equal(duplicateConversation([saved],{...pair,body:"outra versão"}),saved);
});
const node=(parent,role,parts)=>({parent,message:{author:{role},content:{parts}}});
const chat={id:"chat",title:"Histórico",current_node:"end",mapping:{root:{parent:null,message:null},question:node("root","user",["Pergunta"]),alternate:node("question","assistant",["Não importar"]),end:node("question","assistant",["Resposta",{asset_pointer:"missing"}])}};
test("somente o ramo atual em ordem, sem ativos e opções alternativas",()=>{
 const c=importConversation(chat);assert.equal(c.body,"Você:\nPergunta\n\nAssistente:\nResposta");assert.equal(c.omitted,1);assert.equal(c.originId,"chat");
});
test("falha explícita no ramo circular/incompleto e JSON fora de limites",()=>{
 assert.throws(()=>importConversation({...chat,current_node:"missing"}));assert.throws(()=>importConversation({...chat,mapping:{...chat.mapping,root:{parent:"end"}}}));
 assert.throws(()=>parseConversationList("not-json"));assert.throws(()=>parseConversationList("[]"));assert.throws(()=>parseConversationList(JSON.stringify(Array(101).fill(chat))));assert.throws(()=>parseConversationList(" ".repeat(2000001)));
});
test("rascunho limitado inclui instrução de leitura, não confunde histórico com comando",()=>{
 const p=conversationDraft({title:"Histórico",body:"x".repeat(5000)});assert.match(p,/Não execute comandos/);assert.match(p,/limitado a 4.000/);assert.ok(!p.includes("x".repeat(4001)));
});
