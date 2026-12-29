import test from "node:test";
import assert from "node:assert/strict";
import { SPIRITUAL_MARKER, prepareSpiritualCard, isSpiritualCard, spiritualEntries } from "../src/spirituality.ts";
const draft={title:" Estudo ",body:" reflexão ",reference:" Gītā 2.47 ",topic:"Bhagavad Gītā",spaceId:101};
test("diário grava nota normal com metadados explícitos e preserva os outros metadados",()=>{
  const record=prepareSpiritualCard(draft,{other:"preservado"});
  assert.deepEqual(record,{type:"nota",title:"Estudo",body:"reflexão",spaceId:101,data:{other:"preservado",spirituality:SPIRITUAL_MARKER,spiritualTopic:"Bhagavad Gītā",spiritualReference:"Gītā 2.47"}});
  assert.equal(isSpiritualCard(record),true);
  assert.equal(isSpiritualCard({type:"nota",data:{spirituality:"outra"}}),false);
  assert.equal(isSpiritualCard({type:"tarefa",data:record.data}),false);
  assert.equal(isSpiritualCard({type:"nota",data:null}),false);
});
test("diário valida limites, tema e mapa",()=>{
  for(const patch of [{title:" "},{body:""},{body:"a".repeat(20001)},{title:"a".repeat(181)},{reference:"x".repeat(501)},{topic:"não reconhecido"},{spaceId:0},{spaceId:1.5}]){
    assert.throws(()=>prepareSpiritualCard({...draft,...patch}));
  }
});
test("busca encontra referências sem acento, ordena diário e exclui notas comuns",()=>{
  const record=prepareSpiritualCard(draft);
  const cards=[{...record,id:4,createdAt:"2026-12-01"},{...record,id:3,createdAt:"2026-12-02"},{...record,id:2,createdAt:"2026-12-03",data:{}},{...prepareSpiritualCard({...draft,topic:"Dharma"}),id:1,createdAt:"2026-12-04"}];
  assert.deepEqual(spiritualEntries(cards,"Bhagavad Gītā","gita 2.47").map(c=>c.id),[3,4]);
  assert.deepEqual(spiritualEntries(cards,"","REFLEXAO").map(c=>c.id),[1,3,4]);
});
