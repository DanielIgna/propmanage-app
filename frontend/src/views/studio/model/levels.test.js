/** Rulare: node --test --require sucrase/register src/views/studio/model/levels.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { migrateModel } from "./schema";
import { addLevel, switchLevel, deleteLevel, renameLevel, listLevels, levelBelow, levelData } from "./levels";
import { makeView } from "./tour";

const base = () => migrateModel({
  walls: [{ id: "a", x1: 0, y1: 0, x2: 400, y2: 0, thickness: 20 }],
  openings: [{ id: "d", wall: "a", kind: "door", offset: 100 }],
  rooms: [{ id: "r", name: "Living", points: [[0, 0], [400, 0], [400, 300], [0, 300]] }],
});

test("model vechi primește Parter și nicio altă etajare", () => {
  const m = base();
  assert.deepEqual(m.level, { id: "L0", name: "Parter", elev: 0 });
  assert.deepEqual(m.levels, []);
  assert.deepEqual(migrateModel(m).level, m.level);
});

test("etaj deasupra: copie pereți fără uși, comutare și revenire fără pierderi", () => {
  const m0 = base();
  const m1 = addLevel(m0, 1);
  assert.equal(m1.level.name, "Etaj 1");
  assert.equal(m1.level.elev, 280);
  assert.equal(m1.walls.length, 1);
  assert.notEqual(m1.walls[0].id, "a");
  assert.equal(m1.openings.length, 0);
  assert.equal(m1.rooms.length, 0);
  const back = switchLevel(m1, "L0");
  assert.equal(back.level.id, "L0");
  assert.equal(back.openings.length, 1);
  assert.equal(back.rooms[0].name, "Living");
  assert.equal(back.levels.length, 1);
  assert.equal(levelBelow(m1).id, "L0");
  assert.equal(levelBelow(back), null);
});

test("subsol, ordine, redenumire, ștergere", () => {
  let m = addLevel(base(), -1, { copyWalls: false });
  assert.equal(m.level.name, "Subsol");
  assert.equal(m.level.elev, -280);
  assert.equal(m.walls.length, 0);
  const sub = m.level.id;
  m = renameLevel(m, sub, "Pivniță");
  assert.equal(m.level.name, "Pivniță");
  assert.deepEqual(listLevels(m).map((l) => l.name), ["Pivniță", "Parter"]);
  m = { ...m, views: [makeView({ x: 1, y: 1, level: sub }, "v1"), makeView({ x: 2, y: 2, level: "L0" }, "v2")] };
  m = deleteLevel(m, sub);
  assert.equal(m.level.id, "L0");
  assert.equal(m.levels.length, 0);
  assert.deepEqual(m.views.map((v) => v.name), ["v2"]);
  assert.equal(deleteLevel(m, "L0"), m); // ultimul nivel rămâne
});

test("migrare: nivelurile inactive sunt curățate, vederile păstrează nivelul", () => {
  const m1 = addLevel(base(), 1);
  const raw = { ...switchLevel(m1, "L0"), views: [{ x: 1, y: 2, name: "x", level: m1.level.id }] };
  raw.levels[0].items = [{ id: "i", kind: "sofa", x: 10, y: 10 }]; // fără dimensiuni
  const m = migrateModel(raw);
  assert.ok(m.levels[0].items[0].w > 0);
  assert.equal(m.views[0].level, m1.level.id);
  assert.equal(levelData(m, m1.level.id).walls.length, 1);
  assert.equal(m.levels[0].levels, undefined);
});

test("maxim 6 niveluri", () => {
  let m = base();
  for (let i = 0; i < 8; i += 1) m = addLevel(m, 1, { copyWalls: false });
  assert.equal(listLevels(m).length, 6);
});
