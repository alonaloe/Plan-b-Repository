import { test } from "node:test";
import assert from "node:assert/strict";

// Minimal asynchronous IndexedDB fixture. Tests production queue logic without a
// database or credentials. Transaction durability still needs a real browser.
function fixture() {
  const stores = new Map([["cache", new Map()], ["outbox", new Map()]]);
  let next = 1;
  const clone = value => structuredClone(value);
  const db = {
    transaction(name) {
      const data = stores.get(name);
      const t = {};
      const req = fn => {
        const r = {};
        queueMicrotask(() => {
          r.result = fn();
          r.onsuccess?.();
          t.oncomplete?.();
        });
        return r;
      };
      const s = {
        get: key => req(() => clone(data.get(key))),
        put: (v, key) => req(() => { data.set(key ?? v.id, clone(v)); return key ?? v.id; }),
        add: v => req(() => { const id = next++; data.set(id, clone({ ...v, id })); return id; }),
        delete: key => req(() => data.delete(key)),
        count: () => req(() => data.size),
        getAllKeys: () => req(() => [...data.keys()]),
        getAll: () => req(() => [...data.values()].map(clone)),
        openCursor() {
          const r = {};
          const keys = [...data.keys()];
          let i = 0;
          const advance = () => queueMicrotask(() => {
            if (i >= keys.length) { r.result = null; r.onsuccess?.(); t.oncomplete?.(); return; }
            const key = keys[i++];
            r.result = { value: clone(data.get(key)), delete: () => data.delete(key), update: v => data.set(key, clone(v)), continue: advance };
            r.onsuccess?.();
          });
          advance();
          return r;
        },
      };
      t.objectStore = () => s;
      return t;
    },
  };
  return { stores, open() { const r = { result: db }; queueMicrotask(() => r.onsuccess?.()); return r; } };
}

test("criações locais respeitam filtros e ficam editáveis antes da internet", async () => {
  globalThis.indexedDB = fixture();
  const m = await import("../src/offline.ts?filters");
  await m.cachePut("/api/cards?type=tarefa", []);
  await m.cachePut("/api/cards?type=contato", []);
  await m.cachePut("/api/cards?space=1", []);
  await m.cachePut("/api/cards?space=2", []);
  const c = await m.enqueue("POST", "/api/cards", { title: "TESTE", type: "tarefa", spaceId: 1 });
  assert.equal((await m.cacheGet("/api/cards?type=tarefa")).length, 1);
  assert.equal((await m.cacheGet("/api/cards?type=contato")).length, 0);
  assert.equal((await m.cacheGet("/api/cards?space=2")).length, 0);
  assert.equal((await m.cacheGet("/api/cards/" + c.id)).title, "TESTE");
  await m.enqueue("PATCH", "/api/cards/" + c.id, { title: "EDITADO" });
  assert.equal((await m.cacheGet("/api/cards/" + c.id)).title, "EDITADO");
  assert.equal((await m.cacheGet("/api/cards?space=1"))[0].title, "EDITADO");
  await m.enqueue("DELETE", "/api/cards/" + c.id);
  assert.equal(await m.cacheGet("/api/cards/" + c.id), undefined);
  assert.equal((await m.cacheGet("/api/cards?type=tarefa")).length, 0);
  assert.equal(await m.outboxSize(), 3);
});

test("fila preserva falhas e IDs sobrevivem a uma interrupção entre criação e edição", async () => {
  const db = fixture();
  globalThis.indexedDB = db;
  const m = await import("../src/offline.ts?queue");
  const c = await m.enqueue("POST", "/api/cards", { title: "TESTE", type: "tarefa" });
  await m.enqueue("PATCH", "/api/cards/" + c.id, { title: "EDITADO", data: { amount: c.id } });
  globalThis.fetch = async () => Response.json({ error: "login" }, { status: 401 });
  assert.equal(await m.syncOutbox(), 0);
  assert.equal(await m.outboxSize(), 2);
  globalThis.fetch = async path => {
    if (path === "/api/cards") return Response.json({ id: 42 });
    throw new Error("rede interrompida");
  };
  assert.equal(await m.syncOutbox(), 1);
  assert.equal(await m.outboxSize(), 1);
  const remaining = [...db.stores.get("outbox").values()][0];
  assert.equal(remaining.path, "/api/cards/42");
  assert.equal(remaining.body.data.amount, c.id);
  const reopened = await import("../src/offline.ts?reopened");
  globalThis.fetch = async path => { assert.equal(path, "/api/cards/42"); return Response.json({ id: 42 }); };
  assert.equal(await reopened.syncOutbox(), 1);
  assert.equal(await reopened.outboxSize(), 0);
});
