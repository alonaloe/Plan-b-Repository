import test from "node:test";
import assert from "node:assert/strict";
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

test("cada carta mantém sua identidade e recebe uma das seis gravuras locais", async () => {
  const { ARCANA_ART, arcanaArt } = await import("../src/tarot.ts");
  assert.equal(Object.keys(ARCANA_ART).length, ARCANA.length);
  assert.equal(new Set(Object.values(ARCANA_ART)).size, 6);
  for (const card of ARCANA) {
    assert.ok(Object.hasOwn(ARCANA_ART, card.module));
    assert.ok(Number.isInteger(arcanaArt(card.module)) && arcanaArt(card.module) >= 0 && arcanaArt(card.module) < 6);
  }
  assert.equal(arcanaArt("chatgpt"), 1);
});
