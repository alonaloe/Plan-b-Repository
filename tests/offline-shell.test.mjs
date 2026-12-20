import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const template = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const generator = resolve("scripts/prepare-offline.mjs");

test("manifesto contém todos os arquivos do build e muda se o conteúdo mudar", async () => {
  const dir = await mkdtemp(join(tmpdir(), "planb-offline-"));
  try {
    const dist = join(dir, "dist");
    await mkdir(join(dist, "assets"), { recursive: true });
    await writeFile(join(dist, "index.html"), '<script src="/assets/main.js"></script>');
    await writeFile(join(dist, "assets/main.js"), "console.log(1)");
    await writeFile(join(dist, "assets/lazy.js"), "export default 1");
    await writeFile(join(dist, "sw.js"), template);
    execFileSync(process.execPath, [generator], { cwd: dir });
    const first = await readFile(join(dist, "sw.js"), "utf8");
    assert.match(first, /"\/assets\/lazy\.js"/);
    assert.doesNotMatch(first, /__PLANB_BUILD_ID__/);
    await writeFile(join(dist, "assets/lazy.js"), "export default 2");
    await writeFile(join(dist, "sw.js"), template);
    execFileSync(process.execPath, [generator], { cwd: dir });
    assert.notEqual(first.match(/const BUILD = "([^"]+)/)[1], (await readFile(join(dist, "sw.js"), "utf8")).match(/const BUILD = "([^"]+)/)[1]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

function worker({ failPath } = {}) {
  const handlers = new Map(), stores = new Map();
  let online = true;
  const caches = {
    async open(key) {
      if (!stores.has(key)) stores.set(key, new Map());
      const store = stores.get(key);
      return { async put(p, r) { store.set(p, r); }, async match(p) { return store.get(p); } };
    },
    async keys() { return [...stores.keys()]; },
    async delete(key) { return stores.delete(key); },
  };
  const source = template.replace("__PLANB_BUILD_ID__", "test").replace("/* __PLANB_FILES__ */ []", JSON.stringify(["/", "/assets/main.js", "/assets/lazy.js"]));
  vm.runInNewContext(source, {
    self: { location: { origin: "https://planb.test" }, clients: { async claim() {} }, addEventListener: (name, cb) => handlers.set(name, cb) },
    caches, URL, Set, Error,
    fetch: async path => {
      if (!online) throw new Error("offline");
      if (path === failPath) return new Response("missing", { status: 404 });
      return new Response(path === "/" ? '<script src="/assets/main.js"></script>' : "asset", { headers: { "content-type": path === "/" ? "text/html" : "text/javascript" } });
    },
  });
  const event = (type) => { let promise; handlers.get(type)({ waitUntil: p => { promise = p; } }); return promise; };
  const request = (path, mode = "cors") => { let promise; handlers.get("fetch")({ request: { method: "GET", url: "https://planb.test" + path, mode }, respondWith: p => { promise = p; } }); return promise; };
  return { event, request, caches, stores, offline: () => { online = false; } };
}

test("reabertura offline usa HTML e todos os assets da mesma versão", async () => {
  const w = worker();
  await w.event("install");
  await w.caches.open("unrelated-cache");
  await w.caches.open("planb-shell-old");
  await w.event("activate");
  assert.ok(w.stores.has("unrelated-cache"));
  assert.ok(!w.stores.has("planb-shell-old"));
  w.offline();
  assert.match(await (await w.request("/", "navigate")).text(), /main.js/);
  assert.equal(await (await w.request("/assets/lazy.js")).text(), "asset");
  assert.equal(w.request("/api/status"), undefined);
  assert.equal(w.request("/.netlify/functions/chat"), undefined);
});

test("instalação incompleta falha e preserva a versão anterior", async () => {
  const w = worker({ failPath: "/assets/lazy.js" });
  await w.caches.open("planb-shell-old");
  await assert.rejects(w.event("install"), /indisponível/);
  assert.ok(w.stores.has("planb-shell-old"));
  assert.ok(!w.stores.has("planb-shell-test"));
});
