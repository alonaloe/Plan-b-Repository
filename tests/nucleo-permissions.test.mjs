import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {canUseTool,parsePermission,DEFAULT_PERMISSION,TOOL_GROUPS} from "../src/nucleoPermissions.ts";
import {blockedToolEvent,consumeToolEvents} from "../src/nucleoEvents.ts";
test("consulta permite leituras mas não mutações; administrador não pode apagar",()=>{
 assert.equal(DEFAULT_PERMISSION,"consulta");
 assert.ok(canUseTool("consulta","buscar"));
 for(const t of [...TOOL_GROUPS.organizar,...TOOL_GROUPS.administrar])assert.equal(canUseTool("consulta",t),false,t);
 for(const t of TOOL_GROUPS.organizar)assert.ok(canUseTool("organizar",t),t);
 for(const t of TOOL_GROUPS.administrar){assert.equal(canUseTool("organizar",t),false,t);assert.ok(canUseTool("administrar",t));}
 for(const m of ["consulta","organizar","administrar","__proto__",null,42]){assert.equal(canUseTool(m,"apagar_cartao"),false);assert.equal(canUseTool(m,"unknown"),false);}
 assert.equal(parsePermission("ADMINISTRAR"),null);assert.equal(parsePermission({permission:"administrar"}),null);
 assert.equal(canUseTool("invalid","buscar"),false);
});
test("cada ferramenta atual está explicitamente classificada ou bloqueada",()=>{
 const src=readFileSync(new URL("../server/nucleo.ts",import.meta.url),"utf8");
 const names=[...src.slice(src.indexOf("export const tools:"),src.indexOf("async function findSpace")).matchAll(/\bname: "([a-z_]+)"/g)].map(m=>m[1]);
 const classified=[...Object.values(TOOL_GROUPS).flat(),"apagar_cartao"];
 assert.equal(new Set(classified).size,classified.length);
 assert.deepEqual([...names].sort(),[...classified].sort());
});
test("um evento bloqueado não gera atualização nem navegação mesmo se adulterado",()=>{
 const e=blockedToolEvent(1,"criar_app","Criar app");
 const r=consumeToolEvents([{...e,refresh:true,settingsChanged:true,navigate:{module:"apps",appId:1}}],0);
 assert.equal(r.events[0].status,"blocked");assert.equal(r.events[0].refresh,false);assert.equal(r.events[0].settingsChanged,false);assert.equal(r.events[0].navigate,undefined);
});
