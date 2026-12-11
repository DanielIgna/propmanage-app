/** Teste pentru modelul studioului. Rulare: node --test --require sucrase/register src/views/studio/model/schema.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import {
  MODEL_VERSION, ELEMENT_TYPES, FIXTURE_TYPES, RUN_TYPES, emptyModel, makeFixture, makeRun, migrateModel,
  findElement, updateElement, removeElement, visible, planCounts,
} from "./schema";
import { polygonArea, projectOnWall, quantities } from "../studioLib";

const v1 = () => ({
  version: 1,
  walls: [{ id: "w1", x1: 0, y1: 0, x2: 400, y2: 0, thickness: 20, height: 260 }],
  openings: [
    { id: "o1", wall: "w1", kind: "door", offset: 100, width: 80 },
    { id: "o2", wall: "w1", kind: "window", offset: 300, width: 120 },
    { id: "o3", wall: "w1", kind: "opening", offset: 200, width: 90 },
  ],
  rooms: [{ id: "r1", name: "Living", type: "living", points: [[0, 0], [400, 0], [400, 300], [0, 300]], floor: "parchet_stejar" }],
  items: [{ id: "i1", kind: "sofa", x: 100, y: 100 }],
  settings: { wall_height: 280 },
});

test("migrateModel: v1 → v2 fără pierderi și idempotent", () => {
  const m = migrateModel(v1());
  assert.equal(m.version, MODEL_VERSION);
  assert.equal(m.walls.length, 1);
  assert.equal(m.items.length, 1);
  assert.deepEqual([m.items[0].w, m.items[0].d, m.items[0].h], [220, 95, 85]);
  assert.deepEqual(m.fixtures, []);
  assert.deepEqual(m.runs, []);
  assert.equal(m.settings.wall_height, 280);
  assert.ok(Object.values(m.layers).every(Boolean));
  assert.equal(m.openings[0].style, "plina");
  assert.equal(m.openings[1].style, "c2");
  assert.equal(m.openings[2].style, undefined);
  assert.deepEqual([m.openings[0].height, m.openings[1].height, m.openings[1].sill], [210, 140, 90]);
  assert.deepEqual(migrateModel(m), m);
});

test("migrateModel: tolerează gunoi și filtrează tipuri necunoscute", () => {
  assert.deepEqual(migrateModel(null).walls, []);
  const m = migrateModel({
    fixtures: [{ id: "a", type: "priza" }, { id: "b", type: "rachete" }, null],
    runs: [{ id: "r", type: "cablu", points: [[0, 0], [1, 1]] }, { id: "s", type: "cablu", points: [[0, 0]] }],
    layers: { electric: false },
  });
  assert.deepEqual(m.fixtures.map((f) => f.id), ["a"]);
  assert.deepEqual(m.runs.map((r) => r.id), ["r"]);
  assert.equal(m.layers.electric, false);
  assert.equal(m.layers.apa, true);
});

test("registrul: fiecare tip are colecție și disciplină", () => {
  for (const [k, t] of Object.entries(ELEMENT_TYPES)) {
    assert.ok(t.collection && t.discipline && t.label, k);
  }
  assert.ok(FIXTURE_TYPES.includes("priza") && RUN_TYPES.includes("cablu"));
  assert.throws(() => makeFixture("cablu", 0, 0));
  assert.throws(() => makeRun("priza", []));
  const f = makeFixture("priza", 5, 6);
  assert.equal(f.z, 30);
  assert.equal(makeRun("cablu", [[0, 0], [1, 1]]).section, 2.5);
  assert.equal(makeFixture("ac_interior", 0, 0).z, 220);
  assert.equal(makeRun("tubulatura", [[0, 0], [1, 1]]).diameter, 12.5);
  assert.equal(migrateModel({}).layers.hvac, true);
});

test("update / remove: imutabile, cu ștergere în cascadă", () => {
  const base = migrateModel(v1());
  const f = makeFixture("priza", 0, 0);
  const m = { ...base, fixtures: [f], runs: [makeRun("cablu", [[0, 0], [5, 5]], { from: f.id })] };

  const u = updateElement(m, "wall", "w1", { height: 300 });
  assert.equal(findElement(u, "wall", "w1").height, 300);
  assert.equal(findElement(m, "wall", "w1").height, 260);

  const noWall = removeElement(m, "wall", "w1");
  assert.equal(noWall.walls.length, 0);
  assert.equal(noWall.openings.length, 0);
  assert.equal(m.openings.length, 3);

  const noFix = removeElement(m, "fixture", f.id);
  assert.equal(noFix.fixtures.length, 0);
  assert.equal(noFix.runs.length, 0);

  assert.equal(removeElement(m, "necunoscut", "x"), m);
  assert.equal(findElement(m, "item", "lipsa"), null);
});

test("visible: straturile ascund disciplina", () => {
  const m = { ...emptyModel(), fixtures: [makeFixture("priza", 0, 0), makeFixture("scurgere", 0, 0)] };
  assert.equal(visible(m, "fixtures").length, 2);
  const off = { ...m, layers: { ...m.layers, electric: false } };
  assert.deepEqual(visible(off, "fixtures").map((f) => f.type), ["scurgere"]);
});

test("geometrie: arie, proiecție pe perete, cantități", () => {
  assert.equal(polygonArea([[0, 0], [400, 0], [400, 300], [0, 300]]), 120000);
  const p = projectOnWall(100, 50, { x1: 0, y1: 0, x2: 400, y2: 0 });
  assert.equal(p.offset, 100);
  assert.equal(p.dist, 50);
  const q = quantities(migrateModel(v1()));
  assert.ok(Math.abs(q.floors.parchet_stejar - 12) < 1e-6);
});

test("planuri: filtrul păstrează doar instalațiile planului ales, iar fără plan nu schimbă nimic", () => {
  const m = {
    ...emptyModel(),
    fixtures: [{ id: "p", type: "priza" }, { id: "l", type: "lampa" }, { id: "d", type: "doza" }, { id: "c", type: "calorifer" }],
    runs: [{ id: "k", type: "cablu", points: [] }, { id: "t", type: "teava_tur", points: [] }],
    items: [{ id: "i" }],
  };
  assert.equal(visible(m, "fixtures").length, 4);
  assert.deepEqual(visible(m, "fixtures", "iluminat").map((f) => f.id), ["l", "d"]);
  assert.deepEqual(visible(m, "fixtures", "electric").map((f) => f.id), ["p", "d"]);
  assert.deepEqual(visible(m, "runs", "incalzire").map((r) => r.id), ["t"]);
  assert.equal(visible(m, "items", "apa").length, 1); // mobilierul nu e filtrat de plan
  assert.equal(visible(m, "fixtures", "inexistent").length, 4);
  // straturile ascunse rămân ascunse și în plan
  assert.equal(visible({ ...m, layers: { ...m.layers, electric: false } }, "fixtures", "iluminat").length, 0);
  const n = planCounts(m);
  assert.equal(n.iluminat, 3);
  assert.equal(n.incalzire, 2);
  assert.equal(n.gaz, 0);
});
