/** Rulare: node --test --require sucrase/register src/views/studio/model/geometry.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { makeFixture, migrateModel, removeElement, inPlan, PLANS, ELEMENT_TYPES } from "./schema";
import { snapToWall, placeOnWall, syncAttached, roomFaces, faceContents, faceToWorld, installZones, inZone, faceU, fixtureBox, runSegments } from "./geometry";

// cameră 400 × 300 cu pereți pe contur (axa pereților pe contur, grosime 20), ușa pe peretele de jos
const room = () => migrateModel({
  walls: [
    { id: "N", x1: 0, y1: 0, x2: 400, y2: 0, thickness: 20, height: 260 },
    { id: "E", x1: 400, y1: 0, x2: 400, y2: 300, thickness: 20, height: 260 },
    { id: "S", x1: 400, y1: 300, x2: 0, y2: 300, thickness: 20, height: 260 },
    { id: "W", x1: 0, y1: 300, x2: 0, y2: 0, thickness: 20, height: 260 },
  ],
  openings: [{ id: "d", wall: "S", kind: "door", offset: 300, width: 90 }],
  rooms: [{ id: "r", name: "Baie", points: [[0, 0], [400, 0], [400, 300], [0, 300]] }],
});

test("schema: încălzire, gaz, montaj și planuri", () => {
  assert.equal(ELEMENT_TYPES.calorifer.discipline, "incalzire");
  assert.equal(ELEMENT_TYPES.teava_gaz.discipline, "gaz");
  assert.equal(ELEMENT_TYPES.priza.recessed, true);
  assert.equal(ELEMENT_TYPES.lampa.mount, "ceiling");
  for (const k of Object.keys(ELEMENT_TYPES)) {
    const t = ELEMENT_TYPES[k];
    if (t.collection === "fixtures") assert.ok(t.mount && t.sym, k);
  }
  assert.ok(inPlan("iluminat", { type: "lampa" }) && !inPlan("iluminat", { type: "priza" }));
  assert.ok(inPlan("gaz", { type: "robinet_gaz" }) && Object.keys(PLANS).length === 7);
  assert.equal(migrateModel({}).layers.gaz, true);
});

test("snap + poziție pe perete: priza intră în grosime, caloriferul iese în cameră", () => {
  const m = room();
  const s = snapToWall(m.walls, 100, 25);
  assert.deepEqual(s, { wall: "N", offset: 100, side: 1 });
  const p = placeOnWall(makeFixture("priza", 0, 0, s), m.walls[0]);
  assert.deepEqual([p.x, p.y, p.rot], [100, 8, 0]); // fața la y=10, doza 4 cm adâncime → centrul la 8
  const c = placeOnWall(makeFixture("calorifer", 0, 0, s), m.walls[0]);
  assert.equal(c.y, 15); // aplicat: 10 + 10/2
  assert.equal(snapToWall(m.walls, 200, 150), null);
});

test("fețele camerei: A = peretele ușii, apoi în sens orar", () => {
  const m = room();
  const f = roomFaces(m, m.rooms[0]);
  assert.deepEqual(f.map((x) => x.label + x.wall), ["AS", "BW", "CN", "DE"]);
  assert.ok(f.every((x) => x.side === 1)); // pereții sunt desenați în sens orar → camera e pe normala stângă
  const fixtures = [{ ...makeFixture("priza", 0, 0, { wall: "N", offset: 100, side: 1 }) }];
  const c = faceContents({ ...m, fixtures }, f[2]);
  assert.equal(c.fixtures.length, 1);
  assert.equal(c.fixtures[0].u, 100);
  const door = faceContents(m, f[0]).openings[0];
  assert.equal(door.u, faceU(f[0], 300));
  assert.deepEqual(faceToWorld(m, f[2], 100, 230), [100, 7, 230]);
});

test("zone de instalare și sincronizare la mutarea peretelui", () => {
  const m = room();
  const f = roomFaces(m, m.rooms[0]);
  const z = installZones(f[0], 260, faceContents(m, f[0]));
  assert.ok(inZone(z, 200, 230) && inZone(z, 20, 120) && !inZone(z, 200, 120));
  const fx = placeOnWall(makeFixture("priza", 0, 0, { wall: "N", offset: 100, side: 1 }), m.walls[0]);
  const moved = { ...m, fixtures: [fx], walls: m.walls.map((w) => (w.id === "N" ? { ...w, y1: 50, y2: 50 } : w)) };
  assert.equal(syncAttached(moved).fixtures[0].y, 58);
  const s1 = syncAttached(moved);
  assert.equal(syncAttached(s1), s1);
  assert.equal(removeElement({ ...m, fixtures: [fx] }, "wall", "N").fixtures[0].wall, null);
});

test("3D: cutia fixture-ului stă la cota z și se rotește cu peretele", () => {
  const b = fixtureBox({ x: 100, y: 50, z: 30, w: 8, d: 4, h: 8, rot: 90 });
  assert.deepEqual(b.pos, [100, 34, 50]);
  assert.deepEqual(b.size, [8, 8, 4]);
  assert.ok(Math.abs(b.rotY + Math.PI / 2) < 1e-9);
  assert.equal(fixtureBox({ x: 0, y: 0 }).pos[1], 3); // fără z/h: implicit la pardoseală
});

test("3D: segmentele traseului urcă pe verticală și sar peste punctele dublate", () => {
  const s = runSegments([[0, 0, 30], [0, 0, 30], [100, 0, 30], [100, 0, 240]]);
  assert.equal(s.length, 2);
  assert.equal(s[0].len, 100);
  assert.deepEqual(s[1].a, [100, 30, 0]);
  assert.deepEqual(s[1].b, [100, 240, 0]);
  assert.equal(s[1].len, 210);
});
