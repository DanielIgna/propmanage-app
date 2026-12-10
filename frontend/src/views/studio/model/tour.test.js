/** Rulare: node --test --require sucrase/register src/views/studio/model/tour.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { migrateModel } from "./schema";
import { blockers, collides, step, lerpPose, makeView, cleanViews } from "./tour";

const m = migrateModel({
  walls: [
    { id: "N", x1: 0, y1: 0, x2: 400, y2: 0, thickness: 20 },
    { id: "M", x1: 200, y1: 0, x2: 200, y2: 300, thickness: 10 },
    { id: "S", x1: 400, y1: 300, x2: 0, y2: 300, thickness: 20 },
  ],
  openings: [{ id: "d", wall: "M", kind: "door", offset: 150, width: 90 }, { id: "f", wall: "N", kind: "window", offset: 100, width: 100 }],
  items: [{ id: "c", kind: "dulap", x: 100, y: 250, w: 100, d: 40, h: 200 }, { id: "r", kind: "covor", x: 300, y: 150, w: 100, d: 100, h: 1 }],
});

test("tur: ușa se traversează, peretele și fereastra nu, mobilierul înalt blochează", () => {
  const bl = blockers(m);
  assert.ok(collides(100, 15, bl)); // fereastră în peretele de nord
  assert.ok(!collides(300, 150, bl)); // pe covor se poate sta
  assert.ok(collides(100, 250, bl)); // dulapul
  // prin ușă (y≈150) trecem dintr-o cameră în alta
  const [x1] = step(150, 150, 100, 0, bl);
  assert.ok(x1 > 240, `a trecut prin ușă: ${x1}`);
  // pe lângă ușă (y=50) ne oprim la perete
  const [x2, y2] = step(150, 50, 100, 0, bl);
  assert.ok(x2 < 200 - 5 - 20 && y2 === 50, `oprit la perete: ${x2}`);
});

test("tur: interpolare pe unghiul cel mai scurt și curățarea vederilor", () => {
  const p = lerpPose({ x: 0, y: 0, z: 160, yaw: 3, pitch: 0 }, { x: 100, y: 0, z: 160, yaw: -3, pitch: 0 }, 0.5);
  assert.ok(Math.abs(p.yaw - Math.PI) < 0.01 && p.x === 50);
  const v = makeView({ x: 10.4, y: 20, yaw: 1, pitch: 5 }, "Living 1");
  assert.equal(v.pitch, 1.4); assert.equal(v.z, 160); assert.equal(v.x, 10);
  assert.equal(cleanViews([v, null, { x: "a" }]).length, 1);
  assert.deepEqual(migrateModel({}).views, []);
});

test("tur: pornire într-un obstacol → loc liber aproape și se poate ieși", async () => {
  const { freeSpot } = await import("./tour");
  const bl = blockers(m);
  const [fx, fy] = freeSpot(100, 250, bl);
  assert.ok(!collides(fx, fy, bl) && Math.hypot(fx - 100, fy - 250) < 120);
  const [x] = step(100, 250, 30, 0, bl);
  assert.equal(x, 130);
});

test("roomStart: departe de pereți, privire spre spațiul liber", async () => {
  const { roomStart, openYaw, freeRun, clearance, blockers: bk } = await import("./tour.js");
  const W = (x1, y1, x2, y2) => ({ id: Math.random().toString(36), x1, y1, x2, y2, thickness: 20 });
  const model = { walls: [W(0, 0, 600, 0), W(600, 0, 600, 400), W(600, 400, 0, 400), W(0, 400, 0, 0)], openings: [],
    items: [{ id: "t", kind: "table", x: 300, y: 200, w: 160, d: 90, h: 75 }] };
  const bl = bk(model);
  const s = roomStart([[0, 0], [600, 0], [600, 400], [0, 400]], bl);
  assert.ok(clearance(s.x, s.y, bl) > 60, "start departe de obstacole");
  assert.ok(freeRun(s.x, s.y, s.yaw, bl) >= 150, "nu privește într-un perete");
  // din colț, direcția deschisă e spre interior (diagonala)
  const y = openYaw(60, 60, bl);
  assert.ok(Math.cos(y) > 0 && Math.sin(y) >= 0);
});
