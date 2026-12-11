/** Teste planșe tehnice. Rulare: node --test --require sucrase/register src/views/studio/model/techplan.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { emptyModel, makeFixture, makeRun } from "./schema";
import { extent, pickScale, sheetList, sheetSvg, technicalSheets, SCALES } from "./techplan";

const flat = () => {
  const m = emptyModel();
  const wall = (id, x1, y1, x2, y2) => ({ id, x1, y1, x2, y2, thickness: 20, height: 260 });
  m.walls = [wall("w1", 0, 0, 500, 0), wall("w2", 500, 0, 500, 400), wall("w3", 500, 400, 0, 400), wall("w4", 0, 400, 0, 0)];
  m.openings = [{ id: "d1", wall: "w1", kind: "door", offset: 100, width: 80, height: 210 }, { id: "f1", wall: "w3", kind: "window", offset: 250, width: 120, height: 140, sill: 90 }];
  m.rooms = [{ id: "r1", name: "Living & <bucătărie>", type: "living", points: [[0, 0], [500, 0], [500, 400], [0, 400]] }];
  m.fixtures = [makeFixture("tablou", 20, 10, { circuit: null }), makeFixture("priza", 200, 10, { circuit: "C1" }), makeFixture("lampa", 250, 200, { circuit: "C2" }), makeFixture("apa_rece", 480, 300)];
  m.runs = [makeRun("cablu", [[20, 10, 240], [200, 10, 240]], { circuit: "C1" })];
  return m;
};

test("scara: cea mai mare care încape", () => {
  const m = flat();
  const e = extent(m);
  assert.deepEqual(e, { minX: 0, minY: 0, maxX: 500, maxY: 400 });
  assert.equal(pickScale(e), 25); // 500 cm la 1:25 = 200 mm, încape în zona de desen
  assert.equal(pickScale({ minX: 0, minY: 0, maxX: 3000, maxY: 1200 }), 150);
  assert.equal(pickScale({ minX: 0, minY: 0, maxX: 1e7, maxY: 1 }), SCALES.at(-1));
  assert.equal(extent(emptyModel()), null);
});

test("planșe: general + doar planurile cu elemente", () => {
  const ids = sheetList(flat()).map((s) => s.id);
  assert.deepEqual(ids, ["arhitectura", "electric", "iluminat", "apa"]);
  const sheets = technicalSheets(flat(), { project: "Ap. 12" });
  assert.equal(sheets.length, 4);
  assert.ok(sheets.every((s, i) => s.svg.includes(`>${i + 1}/4<`) && s.svg.includes("1:25")));
  assert.deepEqual(technicalSheets(flat(), {}, ["apa"]).map((s) => s.id), ["apa"]);
});

test("conținut: pereți tăiați, cote, legendă, circuite, text escapat", () => {
  const m = flat();
  const arch = sheetSvg(m, "arhitectura", { project: "Ap. 12" });
  assert.equal((arch.match(/class="wall" points/g) || []).length, 4 + 2 + 1); // 4 pereți, ușa și fereastra taie câte un perete
  assert.match(arch, /Living &amp; &lt;bucătărie&gt;/);
  assert.match(arch, /20\.00 m²/);
  assert.match(arch, />500</);
  assert.ok(!/class="fx"><circle/.test(arch)); // pe planul general nu sunt instalații
  const el = sheetSvg(m, "electric", {});
  assert.match(el, />TE</);
  assert.match(el, />C1</);
  assert.match(el, /Circuite/);
  assert.ok(!/>AR</.test(el)); // apa nu apare pe planul electric
  assert.match(el, /Priză × 1/);
  const apa = sheetSvg(m, "apa", {});
  assert.ok(!/Circuite/.test(apa) && />AR</.test(apa));
});
