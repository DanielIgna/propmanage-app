import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readingLevel, readingText, addEval, addReading, removeEval, latestEval, previousEval,
  roomHealth, healthScore, healthZones, roomPoint,
} from "./health.js";
import { remediation } from "./care.js";

const sq = (x, y, s = 400) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const base = () => ({
  walls: [], openings: [], items: [], fixtures: [], runs: [], level: { id: "L0", name: "Parter", elev: 0 },
  rooms: [{ id: "r1", name: "Dormitor", points: sq(0, 0) }, { id: "r2", name: "Baie", points: sq(500, 0) }],
});

test("pragurile dau nivelul corect", () => {
  assert.equal(readingLevel({ kind: "rh", value: 50 }), "ok");
  assert.equal(readingLevel({ kind: "rh", value: 63 }), "limit");
  assert.equal(readingLevel({ kind: "rh", value: 72 }), "fix");
  assert.equal(readingLevel({ kind: "rh", value: 25 }), "fix");
  assert.equal(readingLevel({ kind: "co2", value: 999 }), "ok");
  assert.equal(readingLevel({ kind: "co2", value: 1000 }), "limit");
  assert.equal(readingLevel({ kind: "co2", value: 1500 }), "fix");
  assert.equal(readingLevel({ kind: "surface", value: 16 }), "ok");
  assert.equal(readingLevel({ kind: "surface", value: 14 }), "limit");
  assert.equal(readingLevel({ kind: "surface", value: 11 }), "fix");
  assert.equal(readingLevel({ kind: "socket", value: "ok" }), "ok");
  assert.equal(readingLevel({ kind: "socket", value: "no_earth" }), "fix");
  assert.equal(readingLevel({ kind: "socket", value: "xx" }), null);
  assert.equal(readingLevel({ kind: "rh", value: "" }), null);
  assert.equal(readingLevel({ kind: "nope", value: 1 }), null);
  assert.equal(readingText({ kind: "surface", value: 12.4 }), "12,4 °C");
  assert.equal(readingText({ kind: "socket", value: "polarity" }), "Polaritate inversată");
});

test("măsurătorile cer evaluare validă și se șterg cu ea", () => {
  let m = base();
  assert.equal(addReading(m, { eval: "x", kind: "rh", value: 50, at: [1, 1, 1] }).reading, null);
  const { model: m1, ev } = addEval(m, { date: "2026-01-10", title: "Iarnă" }, "ana");
  const { model: m2, reading } = addReading(m1, { eval: ev.id, kind: "rh", value: "70.4", at: [100.4, 100, 120] }, "ana");
  assert.equal(reading.value, 70.4);
  assert.deepEqual(reading.at, [100, 100, 120]);
  assert.equal(reading.lvl, "L0");
  const m3 = removeEval(m2, ev.id);
  assert.equal(m3.evals.length, 0);
  assert.equal(m3.readings.length, 0);
});

test("starea camerelor, scor și comparație cu evaluarea anterioară", () => {
  let m = base();
  const a = addEval(m, { date: "2026-01-10" }, "ana"); m = a.model;
  const b = addEval(m, { date: "2026-04-10" }, "ana"); m = b.model;
  assert.equal(latestEval(m).id, b.ev.id);
  assert.equal(previousEval(m, b.ev.id).id, a.ev.id);
  const add = (ev, kind, value, at) => { m = addReading(m, { eval: ev, kind, value, at }, "ana").model; };
  // iarna: dormitorul are umiditate mare și perete rece
  add(a.ev.id, "rh", 72, [100, 100, 120]);
  add(a.ev.id, "surface", 11, [10, 200, 30]);
  // primăvara: umiditate la limită, perete OK; baia bună
  add(b.ev.id, "rh", 63, [100, 100, 120]);
  add(b.ev.id, "surface", 16, [10, 200, 30]);
  add(b.ev.id, "co2", 800, roomPoint(m.rooms[1]));

  const list = roomHealth(m, b.ev.id);
  const bed = list.find((x) => x.room.id === "r1"), bath = list.find((x) => x.room.id === "r2");
  assert.equal(bed.level, "limit");
  assert.equal(bed.score, 80);
  assert.equal(bed.prevScore, 20);
  assert.equal(bed.delta, 60);
  assert.equal(bed.worst.length, 1);
  assert.equal(bath.level, "ok");
  assert.equal(bath.delta, null);
  assert.equal(healthScore(list), 90);

  const old = roomHealth(m, a.ev.id);
  assert.equal(old.find((x) => x.room.id === "r1").level, "fix");
  assert.equal(old.find((x) => x.room.id === "r2").level, "none");
});

test("doar ultima evaluare intră în zonele de remediat", () => {
  let m = base();
  const a = addEval(m, { date: "2026-01-10" }, "ana"); m = a.model;
  m = addReading(m, { eval: a.ev.id, kind: "wall", value: 7, at: [10, 10, 40] }, "ana").model;
  assert.equal(healthZones(m).length, 1);
  assert.equal(healthZones(m)[0].level, "fix");
  assert.match(healthZones(m)[0].msg, /Dormitor/);
  assert.ok(remediation(m, "2026-05-01").some((z) => z.source === "evaluare"));
  const b = addEval(m, { date: "2026-05-01" }, "ana"); m = b.model;
  m = addReading(m, { eval: b.ev.id, kind: "wall", value: 2, at: [10, 10, 40] }, "ana").model;
  assert.equal(healthZones(m).length, 0);
});
