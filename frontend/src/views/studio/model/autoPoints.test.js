import { test } from "node:test";
import assert from "node:assert/strict";
import { electricPoints, autoPipeline } from "./autoPoints";
import { makeFixture } from "./schema";

const room = (id, name, type, x1, y1, x2, y2) => ({ id, name, type, points: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] });
const W = (id, x1, y1, x2, y2) => ({ id, x1, y1, x2, y2, thickness: 20 });
// living 400x400 + baie 200x200 + hol 200x200; pereți pe contur și între camere
const base = () => ({
  walls: [W("n", 0, 0, 600, 0), W("e", 600, 0, 600, 400), W("s", 600, 400, 0, 400), W("w", 0, 400, 0, 0),
    W("m", 400, 0, 400, 400), W("h", 400, 200, 600, 200)],
  openings: [{ id: "d1", wall: "m", kind: "door", offset: 300, width: 90 }, { id: "d2", wall: "h", kind: "door", offset: 100, width: 80 }],
  rooms: [room("a", "Living", "living", 0, 0, 400, 400), room("b", "Baie", "baie", 400, 0, 600, 200), room("c", "Hol", "hol", 400, 200, 600, 400)],
  fixtures: [], runs: [], settings: { wall_height: 260 },
});

const of = (m, type, roomId) => m.fixtures.filter((f) => f.type === type && (!roomId || f.room === roomId));

test("puncte standard: lampă, întrerupător la ușă, prize pe pereți", () => {
  const { model: m, added } = electricPoints(base());
  assert.ok(added > 6);
  assert.equal(of(m, "lampa").length, 3);
  assert.deepEqual(of(m, "lampa", "a").map((f) => [f.x, f.y]), [[200, 200]]);
  assert.ok(of(m, "intrerupator", "a").length >= 1);
  const sw = of(m, "intrerupator", "a")[0];
  assert.equal(sw.wall, "m");
  assert.ok(Math.abs(sw.offset - 300) > 45, "nu stă în ușă");
  assert.ok(sw.x < 400, "pe partea livingului");
  assert.ok(of(m, "priza_dubla", "a").length >= 3);
  assert.equal(of(m, "priza_dubla", "b").length, 1, "baia are max. o priză");
  // prizele nu cad în goluri
  for (const p of of(m, "priza_dubla")) {
    for (const o of m.openings.filter((o) => o.wall === p.wall)) assert.ok(Math.abs(p.offset - o.offset) > o.width / 2);
  }
});

test("echipamente doar dacă lipsesc, în hol", () => {
  const { model: m } = electricPoints(base());
  assert.equal(of(m, "tablou").length, 1);
  assert.equal(of(m, "tablou")[0].room, "c");
  assert.equal(of(m, "distribuitor").length, 1);
  assert.equal(of(m, "recuperator").length, 1);
  const own = { ...base(), fixtures: [makeFixture("tablou", 10, 10, { id: "t" })] };
  const r = electricPoints(own).model;
  assert.equal(of(r, "tablou").length, 1);
  assert.equal(of(r, "tablou")[0].id, "t");
});

test("camerele cu puncte puse de mână rămân neatinse; regenerarea nu dublează", () => {
  const m0 = { ...base(), fixtures: [makeFixture("priza", 100, 10, { id: "p" })] };
  const m = electricPoints(m0).model;
  assert.equal(of(m, "lampa", "a").length, 0);
  assert.ok(m.fixtures.some((f) => f.id === "p"));
  const again = electricPoints(m).model;
  assert.equal(again.fixtures.length, m.fixtures.length);
});

test("pipeline: puncte + cabluri, încălzire, ventilație fără erori", () => {
  const r = autoPipeline(base());
  assert.deepEqual(r.errors, []);
  const types = new Set(r.model.runs.map((x) => x.type));
  assert.ok(types.has("cablu"));
  assert.ok(types.has("incalzire_pardoseala"));
  assert.ok(types.has("tubulatura"));
  assert.ok(r.model.fixtures.filter((f) => f.type !== "tablou" && ["priza_dubla", "lampa", "intrerupator"].includes(f.type)).every((f) => f.circuit));
});
