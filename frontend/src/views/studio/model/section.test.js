import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionRange, sectionPos, sectionPlane, keeps, SECTION_OFF } from "./section.js";

const B = { minX: 0, maxX: 1000, minY: 0, maxY: 800 };

test("oprit: fără plan", () => {
  assert.equal(sectionPlane(SECTION_OFF, B, 260), null);
  assert.equal(sectionRange("off", B, 260), null);
});

test("orizontal: implicit la 120 cm, păstrează ce e dedesubt", () => {
  const pl = sectionPlane({ mode: "h" }, B, 260);
  assert.ok(keeps(pl, [5, 1.0, 5]));
  assert.ok(!keeps(pl, [5, 1.5, 5]));
  const up = sectionPlane({ mode: "h", flip: true }, B, 260);
  assert.ok(!keeps(up, [5, 1.0, 5]));
  assert.ok(keeps(up, [5, 1.5, 5]));
});

test("vertical X: taie după x, poziția se limitează la casă", () => {
  const pl = sectionPlane({ mode: "x", pos: 300 }, B, 260);
  assert.ok(keeps(pl, [2.9, 1, 4]));
  assert.ok(!keeps(pl, [3.1, 1, 4]));
  assert.equal(sectionPos({ mode: "x", pos: 5000 }, B, 260), 1000);
  assert.equal(sectionPos({ mode: "x", pos: null }, B, 260), 500);
});

test("vertical Y: y din plan devine z în scenă", () => {
  const pl = sectionPlane({ mode: "y", pos: 400, flip: true }, B, 260);
  assert.ok(keeps(pl, [9, 1, 4.1]));
  assert.ok(!keeps(pl, [9, 1, 3.9]));
});

test("pereți joși: intervalul orizontal rămâne valid", () => {
  const r = sectionRange("h", B, 20);
  assert.ok(r.min < r.max && r.def <= r.max);
});
