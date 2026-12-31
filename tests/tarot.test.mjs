import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { ARCANA, visibleArcana, readTheme, saveTheme, THEME_KEY } from "../src/tarot.ts";
test("cartas abrem módulos únicos e respeitam contexto e preferências", () => {
  assert.equal(new Set(ARCANA.map(c => c.module)).size, ARCANA.length);
  assert.equal(visibleArcana(true, []).length, 17);
  assert.equal(visibleArcana(false, []).some(c => c.local), false);
  assert.equal(visibleArcana(true, ["mapas", "nucleo", "sistema"]).some(c => c.module === "mapas"), false);
  assert.ok(visibleArcana(true, ["nucleo", "sistema"]).some(c => c.module === "nucleo"));
  assert.ok(visibleArcana(true, ["nucleo", "sistema"]).some(c => c.module === "sistema"));
});
test("preferência de tema só grava uma chave local e não exige armazenamento disponível", () => {
  const map = new Map();
  const storage = { getItem: k => map.get(k), setItem: (k,v) => map.set(k,v) };
  assert.equal(readTheme(storage), "tarot");
  assert.equal(saveTheme(storage, "classic"), true);
  assert.equal(readTheme(storage), "classic");
  assert.deepEqual([...map], [[THEME_KEY,"classic"]]);
  assert.equal(readTheme({getItem(){throw Error("blocked")}}), "tarot");
  assert.equal(saveTheme({setItem(){throw Error("blocked")}}, "classic"), false);
});

test("18 identidades visuais únicas, gravuras locais quadradas, sem substituição repetida", async () => {
  const { ARCANA_ART, arcanaArt } = await import("../src/tarot.ts");
  const keys = [...ARCANA.map(c => c.module), "chatgpt"];
  assert.equal(Object.keys(ARCANA_ART).length, keys.length);
  assert.equal(new Set(Object.values(ARCANA_ART)).size, keys.length);
  const files = new URL("../src/assets/tarot/", import.meta.url);
  assert.deepEqual(readdirSync(files).sort(), keys.map(k => k+".webp").sort());
  const hashes = new Set();
  for (const module of keys) {
    assert.ok(Object.hasOwn(ARCANA_ART, module));
    assert.equal(arcanaArt(module), module);
    const art = readFileSync(new URL(arcanaArt(module)+".webp", files));
    assert.equal(art.subarray(0,4).toString(),"RIFF");
    assert.equal(art.subarray(8,12).toString(),"WEBP");
    assert.ok(art.length < 90_000);
    hashes.add(createHash("sha256").update(art).digest("hex"));
  }
  assert.equal(hashes.size,keys.length);
});
