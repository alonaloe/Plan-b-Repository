import { test } from "node:test";
import assert from "node:assert/strict";
import { createToolEvent, consumeToolEvents, validatedNav } from "../src/nucleoEvents.ts";

test("confirmed mutation produces navigation and refresh, without re-running the tool", () => {
  const e = createToolEvent(1,"registrar_transacao","Registrando",[{summary:"Registro salvo"}],true,undefined,{id:12},{});
  assert.deepEqual(e.navigate,{module:"financas"});
  assert.equal(e.refresh,true);
  const first=consumeToolEvents([e],0);
  assert.equal(first.cursor,1);
  assert.equal(first.events[0].summary,"Registro salvo");
  assert.deepEqual(consumeToolEvents([e],first.cursor),{events:[],cursor:1});
});

test("tool failure and read-only operation cannot cause automatic refresh or navigation", () => {
  const failed=createToolEvent(1,"criar_mapa","Mapa",[{summary:"não confirmado"}],false,{module:"mapas",spaceId:1},{id:1},{});
  assert.equal(failed.status,"failed");assert.equal(failed.refresh,false);assert.equal(failed.navigate,undefined);
  const read=createToolEvent(2,"listar_tarefas","Lendo",[],true,undefined,[],{});
  assert.equal(read.refresh,false);assert.equal(read.navigate,undefined);
  const injection=consumeToolEvents([{...failed,refresh:true,settingsChanged:true,navigate:{module:"mapas",spaceId:2}},read],0);
  assert.equal(injection.events[0].refresh,false);assert.equal(injection.events[0].settingsChanged,false);assert.equal(injection.events[0].navigate,undefined);
});

test("validated destinations reject unknown modules, hashes, invalid IDs and external URLs", () => {
  for(const v of [{module:"https://example.com"},{module:"mapas",spaceId:-10},{module:"mapas",spaceId:"12"},{module:"apps",appId:Infinity},null])assert.equal(validatedNav(v),undefined);
  assert.deepEqual(validatedNav({module:"paineis",panelId:4,url:"https://example.com"}),{module:"paineis",panelId:4});
  assert.deepEqual(createToolEvent(1,"criar_mapa","Mapa",[{summary:"Mapa criado"}],true,undefined,{id:14},{}).navigate,{module:"mapas",spaceId:14});
  assert.deepEqual(createToolEvent(2,"criar_cartao","Cartão",[{summary:"Tarefa"}],true,undefined,{id:15},{tipo:"tarefa"}).navigate,{module:"obrigacoes"});
});

test("snapshot handles repeated, stale, missing, and malformed events in order", () => {
  const e1=createToolEvent(1,"abrir","Abrindo",[{summary:"Abrindo"}],true,{module:"mapas",spaceId:3},{},{});
  const e2=createToolEvent(2,"registrar_horas","Horas",[{summary:"OK"}],true,undefined,{id:4},{});
  const e3=createToolEvent(3,"alterar_configuracao","Config",[{summary:"OK"}],true,undefined,{},{});
  assert.equal(consumeToolEvents([e1,e3],0).cursor,1);
  const result=consumeToolEvents([e1,e2,e3],1);
  assert.deepEqual(result.events.map(e=>e.seq),[2,3]);
  assert.equal(result.events[1].settingsChanged,true);
  assert.deepEqual(consumeToolEvents([e1],3),{events:[],cursor:3});
  assert.equal(consumeToolEvents([e1,{...e2,summary:null},e3],0).cursor,1);
});
