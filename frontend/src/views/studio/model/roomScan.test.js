import { test } from "node:test";
import assert from "node:assert/strict";
import { migrateModel } from "./schema";
import { roomFaces } from "./geometry";
import { defaultFacing, viewFrame, rotForBack, placeScan, mergeItems, itemsInRoom, applyScan } from "./roomScan";

// cameră 400 × 300 (axe pereți, grosime 20), ușa pe peretele de jos (S) la offset 300 → x = 100
const room = () => migrateModel({
  walls: [
    { id: "N", x1: 0, y1: 0, x2: 400, y2: 0, thickness: 20, height: 260 },
    { id: "E", x1: 400, y1: 0, x2: 400, y2: 300, thickness: 20, height: 260 },
    { id: "S", x1: 400, y1: 300, x2: 0, y2: 300, thickness: 20, height: 260 },
    { id: "W", x1: 0, y1: 300, x2: 0, y2: 0, thickness: 20, height: 260 },
  ],
  openings: [{ id: "d", wall: "S", kind: "door", offset: 300, width: 90 }],
  rooms: [{ id: "r", name: "Living", points: [[0, 0], [400, 0], [400, 300], [0, 300]] }],
});
const obj = (o) => ({ kind: "sofa", w: 200, d: 90, h: 85, u: 0.5, v: 0.5, against: "back", color: "#777777", ...o });

test("fața implicită e opusă ușii; cadrul privește spre ea", () => {
  const m = room(), r = m.rooms[0];
  const faces = roomFaces(m, r);
  const i = defaultFacing(faces);
  assert.equal(faces[i].wall, "N");
  const fr = viewFrame(m, r, i);
  assert.deepEqual(fr.fwd.map(Math.round), [0, -1]);
  assert.deepEqual(fr.right.map(Math.round), [1, 0]);
  assert.equal(fr.smax - fr.smin, 380); // interior, fără grosimea pereților
});

test("rotația: spatele spre direcția dată", () => {
  assert.equal(rotForBack([0, -1]), 0);
  assert.equal(rotForBack([1, 0]), 90);
  assert.equal(Math.abs(rotForBack([0, 1])), 180);
  assert.equal(rotForBack([-1, 0]), -90);
});

test("canapea la peretele din față, centrată, cu spatele la perete", () => {
  const m = room(), r = m.rooms[0], i = defaultFacing(roomFaces(m, r));
  const { items, skipped } = placeScan(m, r, i, [obj()]);
  assert.equal(skipped.length, 0);
  const s = items[0];
  assert.equal(s.x, 200);
  assert.equal(s.y, 10 + 2 + 45); // fața peretelui N + spațiu + jumătate de adâncime
  assert.equal(s.rot, 0);
  assert.equal(s.color, "#777777");
});

test("pereții laterali: stânga = W, dreapta = E, spatele la perete", () => {
  const m = room(), r = m.rooms[0], i = defaultFacing(roomFaces(m, r));
  const { items } = placeScan(m, r, i, [obj({ kind: "shelf", against: "left", w: 100, d: 40, v: 0.6 }), obj({ kind: "tv", against: "right", w: 120, d: 10, v: 0.4 })]);
  const shelf = items.find((x) => x.kind === "shelf"), tv = items.find((x) => x.kind === "tv");
  assert.equal(shelf.x, 10 + 2 + 20);
  assert.equal(shelf.rot, -90);
  assert.equal(tv.x, 390 - 2 - 5);
  assert.equal(tv.rot, 90);
});

test("fără suprapuneri: al doilea obiect alunecă de-a lungul peretelui", () => {
  const m = room(), r = m.rooms[0], i = defaultFacing(roomFaces(m, r));
  const { items } = placeScan(m, r, i, [obj({ w: 200 }), obj({ kind: "plant", w: 50, d: 50, u: 0.5 })]);
  const [a, b] = [items.find((x) => x.kind === "sofa"), items.find((x) => x.kind === "plant")];
  assert.ok(Math.abs(a.x - b.x) >= (200 + 50) / 2, JSON.stringify(items));
});

test("ușa e obstacol; covorul ignoră coliziunile și stă unde e pus", () => {
  const m = room(), r = m.rooms[0], i = defaultFacing(roomFaces(m, r));
  // dulap pe peretele din spate (S, unde e ușa) – liber, v mic, în dreptul ușii
  const { items } = placeScan(m, r, i, [obj({ kind: "box", against: "none", w: 60, d: 60, u: 0.24, v: 0 }), obj({ kind: "rug", against: "none", w: 200, d: 140, u: 0.5, v: 0.5 })]);
  const box = items.find((x) => x.kind === "box"), rug = items.find((x) => x.kind === "rug");
  assert.ok(Math.abs(box.x - 100) >= (90 + 20) / 2 + 30, JSON.stringify(box));
  assert.deepEqual([rug.x, rug.y], [200, 150]);
});

test("obiectele care nu încap sunt raportate", () => {
  const m = room(), r = m.rooms[0], i = defaultFacing(roomFaces(m, r));
  const { items, skipped } = placeScan(m, r, i, [obj({ w: 300 }), obj({ kind: "wardrobe", w: 300 })]);
  assert.equal(items.length, 1);
  assert.equal(skipped.length, 1);
});

test("unire din mai multe poze și aplicare cu înlocuire + finisaje", () => {
  const a = [{ kind: "sofa", x: 200, y: 57 }], b = [{ kind: "sofa", x: 230, y: 60 }, { kind: "tv", x: 380, y: 150 }];
  assert.equal(mergeItems([a, b]).length, 2);
  const m = { ...room(), items: [{ id: "old", kind: "chair", x: 100, y: 100, w: 50, d: 50 }, { id: "out", kind: "chair", x: 900, y: 100, w: 50, d: 50 }, { id: "lk", kind: "bed", x: 200, y: 200, w: 50, d: 50, locked: true }] };
  const r = m.rooms[0];
  assert.equal(itemsInRoom(m, r).length, 2);
  let n = 0;
  const next = applyScan(m, r, { items: mergeItems([a, b]), replace: true, floor: "parchet_stejar", wall: "alb", newId: () => `n${++n}` });
  assert.deepEqual(next.items.map((x) => x.id).sort(), ["lk", "n1", "n2", "out"]);
  assert.equal(next.rooms[0].floor, "parchet_stejar");
  assert.ok(next.walls.every((w) => Object.values(w.finish).includes("alb")), JSON.stringify(next.walls.map((w) => w.finish)));
});
