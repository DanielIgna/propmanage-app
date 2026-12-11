import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzePixels, classifyMaterial, kindFromName, sizeFromName, makeCustomMaterial, suggestTarget, repeatCm,
  registerCustom, customKey, makeSeamless, roomWallFaces, applyMaterial, applyCount, removeCustomMaterial,
  targetOpenings,
} from "./customMaterial";

/** Imagine RGBA sintetică: fn(x, y) → [r, g, b]. */
function img(w, h, fn) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fn(x, y), i = (y * w + x) * 4;
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  return d;
}
const noise = (x, y) => ((x * 73856093) ^ (y * 19349663)) % 7;

test("gresie: rosturi pe ambele axe → plăci, 2×2 în poză", () => {
  const d = img(128, 128, (x, y) => (x % 64 < 2 || y % 64 < 2 ? [90, 90, 90] : [235 - noise(x, y), 233, 228]));
  const st = analyzePixels(d, 128, 128);
  assert.ok(st.linesX >= 1 && st.linesY >= 1, JSON.stringify(st));
  const c = classifyMaterial(st);
  assert.equal(c.kind, "gresie");
  assert.deepEqual([st.nx, st.ny], [2, 2]);
});

test("plăci mici → faianță", () => {
  const d = img(128, 128, (x, y) => (x % 32 < 2 || y % 16 < 2 ? [200, 200, 200] : [95, 140, 117]));
  const c = classifyMaterial(analyzePixels(d, 128, 128));
  assert.equal(c.kind, "faianta");
});

test("lemn: fibră pe o axă, nuanță caldă → parchet", () => {
  const d = img(128, 128, (x) => { const v = Math.sin(x / 3) * 18; return [170 + v, 120 + v, 75 + v * 0.6]; });
  const st = analyzePixels(d, 128, 128);
  assert.ok(st.grain > 0.5);
  assert.ok(["parchet", "lambriu"].includes(classifyMaterial(st).kind));
});

test("suprafață uniformă → vopsea; numele fișierului are prioritate", () => {
  const d = img(64, 64, (x, y) => [200 + (noise(x, y) % 3), 190, 180]);
  const st = analyzePixels(d, 64, 64);
  assert.equal(classifyMaterial(st).kind, "vopsea");
  assert.equal(classifyMaterial(st, "Tapet-floral.jpg").kind, "tapet");
  assert.equal(kindFromName("faianta_baie.png"), "faianta");
  assert.equal(kindFromName("IMG_2034.jpg"), null);
  assert.deepEqual(sizeFromName("gresie 60x120 mat.jpg"), { tw: 60, th: 120 });
  assert.equal(sizeFromName("IMG_2034.jpg"), null);
});

test("material nou: mărimi din nume, etichetă curată, repetare în cm", () => {
  const d = img(128, 128, (x, y) => (x % 64 < 2 || y % 64 < 2 ? [90, 90, 90] : [235, 233, 228]));
  const cm = makeCustomMaterial({ id: "x1", name: "gresie-alba-30x30.jpg", stats: analyzePixels(d, 128, 128), src: "data:" });
  assert.equal(cm.kind, "gresie");
  assert.equal(cm.label, "gresie alba 30x30");
  assert.deepEqual([cm.tw, cm.th, cm.nx, cm.ny], [30, 30, 2, 2]);
  assert.deepEqual(repeatCm(cm), { w: 60, h: 60 });
  const p = makeCustomMaterial({ id: "x2", name: "IMG_1.jpg", stats: analyzePixels(d, 128, 128), kind: "parchet" });
  assert.equal(p.label, "Parchet din poză");
  assert.equal(p.nx, 1, "materialele fără cusături nu se împart în plăci");
});

test("sugestia de suprafață ține cont de selecție", () => {
  assert.equal(suggestTarget("gresie"), "floor");
  assert.equal(suggestTarget("gresie", { type: "wall" }), "wall");
  assert.equal(suggestTarget("lambriu"), "ceiling");
  assert.equal(suggestTarget("tapet", { type: "room" }), "wall");
  assert.equal(suggestTarget("faianta", { type: "room" }, { type: "baie" }), "wall");
  assert.equal(suggestTarget("parchet", { type: "wall" }), "wall");
});

test("catalog: adaugă și scoate materialele proprii", () => {
  const cat = { vopsea_alb: { label: "Vopsea" } };
  registerCustom(cat, [{ id: "a", src: "data:x", label: "A", tw: 60, th: 60, nx: 2, ny: 1, targets: ["floor"] }, { id: "b" }]);
  assert.equal(cat[customKey("a")].pattern, "photo");
  assert.equal(cat[customKey("a")].tile, 120);
  assert.equal(cat[customKey("a")].tileH, 60);
  assert.equal(cat[customKey("a")].group, "floor");
  assert.ok(!cat[customKey("b")], "fără poză nu intră");
  registerCustom(cat, []);
  assert.deepEqual(Object.keys(cat), ["vopsea_alb"]);
});

test("fără cusături: marginile opuse devin apropiate", () => {
  const w = 40, h = 40;
  const d = img(w, h, (x) => [x * 6, 0, 0]);
  const before = Math.abs(d[0] - d[(w - 1) * 4]);
  const s = makeSeamless(d, w, h);
  const after = Math.abs(s[0] - s[(w - 1) * 4]);
  assert.ok(after < before * 0.1, `${before} → ${after}`);
  assert.equal(s[(20 * w + 20) * 4], d[(20 * w + 20) * 4], "centrul rămâne neatins");
});

// două camere lipite: A (0..300) și B (300..600), cu perete despărțitor la x=300
const model = {
  walls: [
    { id: "top", x1: 0, y1: 0, x2: 600, y2: 0, thickness: 20 },
    { id: "mid", x1: 300, y1: 0, x2: 300, y2: 300, thickness: 10 },
    { id: "left", x1: 0, y1: 300, x2: 0, y2: 0, thickness: 20 },
  ],
  rooms: [
    { id: "A", type: "baie", points: [[0, 0], [300, 0], [300, 300], [0, 300]] },
    { id: "B", type: "living", points: [[300, 0], [600, 0], [600, 300], [300, 300]] },
    { id: "C", type: "baie", points: [[0, 400], [100, 400], [100, 500], [0, 500]] },
  ],
};

test("fețele de perete spre cameră", () => {
  const fa = roomWallFaces(model, model.rooms[0]);
  const by = Object.fromEntries(fa.map((f) => [f.wall, f.side]));
  // „a” = stânga sensului: top merge spre +x, stânga lui e +y (în cameră)
  assert.equal(by.top, "a");
  assert.equal(by.mid, "a"); // mid merge spre +y, stânga lui e -x, unde e camera A
  assert.equal(by.left, "a");
  const fb = Object.fromEntries(roomWallFaces(model, model.rooms[1]).map((f) => [f.wall, f.side]));
  assert.equal(fb.mid, by.mid === "a" ? "b" : "a", "camera vecină primește cealaltă față");
  assert.ok(!("left" in fb));
});

test("aplicare: pardoseală pe tipul de cameră, tavan, pereți, perete selectat", () => {
  const k = customKey("g");
  const m1 = applyMaterial(model, { key: k, target: "floor", scope: "type", room: model.rooms[0] });
  assert.deepEqual(m1.rooms.map((r) => r.floor || null), [k, null, k]);
  const m2 = applyMaterial(model, { key: k, target: "ceiling", scope: "all" });
  assert.ok(m2.rooms.every((r) => r.ceiling === k));
  const m3 = applyMaterial(model, { key: k, target: "wall", scope: "room", room: model.rooms[1] });
  assert.equal(m3.walls.find((w) => w.id === "left").finish, undefined);
  assert.ok(Object.values(m3.walls.find((w) => w.id === "mid").finish).filter(Boolean).length === 1);
  const m4 = applyMaterial(model, { key: k, target: "wall", scope: "wall", wall: "top", side: "b" });
  assert.deepEqual(m4.walls[0].finish, { b: k });
  assert.equal(applyCount(model, { target: "wall", scope: "room", room: model.rooms[0] }), 3);
  assert.equal(applyCount(model, { target: "floor", scope: "type", room: model.rooms[0] }), 2);
  assert.equal(model.rooms[0].floor, undefined, "modelul inițial nu se modifică");
});

test("ștergere: materialul dispare și din camere și pereți", () => {
  const k = customKey("g");
  const m = { ...applyMaterial(applyMaterial(model, { key: k, target: "floor", scope: "all" }), { key: k, target: "wall", scope: "wall", wall: "top" }), materials: [{ id: "g" }, { id: "h" }] };
  const r = removeCustomMaterial(m, "g");
  assert.deepEqual(r.materials, [{ id: "h" }]);
  assert.ok(r.rooms.every((x) => !x.floor));
  assert.deepEqual(r.walls[0].finish, { a: null, b: null });
});

test("tâmplărie: toc pe una, pe toate ferestrele, foaie doar pe uși; ștergerea curăță", () => {
  const model = { openings: [
    { id: "f1", kind: "window" }, { id: "f2", kind: "window" }, { id: "u1", kind: "door" }, { id: "g", kind: "opening" },
  ] };
  const k = customKey("x");
  assert.equal(applyCount(model, { target: "frame", scope: "one", opening: "f1" }), 1);
  assert.equal(applyCount(model, { target: "frame", scope: "kind", opening: "f1" }), 2);
  assert.equal(applyCount(model, { target: "frame", scope: "all" }), 3);
  assert.equal(applyCount(model, { target: "leaf", scope: "all" }), 1);
  assert.deepEqual(targetOpenings(model, { target: "leaf", scope: "one", opening: "f1" }), []);
  const m = applyMaterial(model, { key: k, target: "frame", scope: "kind", opening: "f2" });
  assert.deepEqual(m.openings.map((o) => o.frame || null), [k, k, null, null]);
  const m2 = applyMaterial({ ...m, materials: [{ id: "x" }] }, { key: k, target: "leaf", scope: "all" });
  assert.equal(m2.openings[2].leaf, k);
  const r = removeCustomMaterial(m2, "x");
  assert.ok(r.openings.every((o) => !o.frame && !o.leaf));
});
