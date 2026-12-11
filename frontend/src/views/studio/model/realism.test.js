import { test } from "node:test";
import assert from "node:assert/strict";
import { roomLights, realismOf, REALISM } from "./realism";

const room = (id, name, type, x1, y1, x2, y2) => ({ id, name, type, points: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] });

test("presetări: realist mai bogat decât standard, necunoscut = standard", () => {
  assert.equal(realismOf("xyz"), REALISM.standard);
  const r = realismOf("realist");
  assert.ok(r.envRes > REALISM.standard.envRes);
  assert.ok(r.contact && r.roomLights);
  assert.ok(!REALISM.standard.roomLights);
});

test("o lumină caldă pe cameră, în centru, sub tavan; camerele mari primele", () => {
  const m = { rooms: [room("b", "Baie", "baie", 400, 0, 600, 200), room("a", "Living", "living", 0, 0, 400, 400), room("x", "", "", 0, 0, 0, 0)] };
  m.rooms[2].points = [[0, 0], [1, 1]]; // invalidă
  const ls = roomLights(m, 260);
  assert.equal(ls.length, 2);
  assert.equal(ls[0].id, "a");
  assert.deepEqual([ls[0].x, ls[0].y, ls[0].z], [200, 200, 235]);
  assert.ok(ls[0].intensity > ls[1].intensity);
  assert.notEqual(ls[0].color, ls[1].color, "baia e mai neutră");
  assert.deepEqual(roomLights(null), []);
});

test("limită de lumini pentru performanță", () => {
  const rooms = Array.from({ length: 20 }, (_, i) => room(`r${i}`, "Cameră", "", i * 100, 0, i * 100 + 100, 100));
  assert.equal(roomLights({ rooms }).length, 12);
});
