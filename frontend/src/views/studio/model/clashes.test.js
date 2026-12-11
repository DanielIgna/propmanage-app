/** Teste conflicte. Rulare: node --test --require sucrase/register src/views/studio/model/clashes.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { emptyModel, makeFixture, makeRun } from "./schema";
import { findClashes, segDist, runClearance } from "./clashes";

const room = () => ({
  ...emptyModel(),
  walls: [{ id: "w1", x1: 0, y1: 0, x2: 400, y2: 0, thickness: 20, height: 260 }],
  openings: [
    { id: "d1", wall: "w1", kind: "door", offset: 100, width: 80, height: 210 },
    { id: "f1", wall: "w1", kind: "window", offset: 300, width: 100, height: 140, sill: 90 },
  ],
});

test("segDist: paralele, încrucișate, capete", () => {
  assert.equal(segDist([0, 0, 0], [100, 0, 0], [0, 10, 0], [100, 10, 0]).d, 10);
  const x = segDist([0, 0, 0], [100, 0, 0], [50, -50, 3], [50, 50, 3]);
  assert.equal(x.d, 3);
  assert.deepEqual(x.at, [50, 0, 1.5]);
  assert.equal(segDist([0, 0, 0], [10, 0, 0], [20, 0, 0], [30, 0, 0]).d, 10);
  assert.equal(runClearance("cablu", "teava_gaz"), 10);
  assert.equal(runClearance("teava_calda", "cablu"), 10);
  assert.equal(runClearance("cablu", "tubulatura"), 0);
});

test("trasee: atingere = eroare, prea aproape = avertisment, aceeași rețea ignorată", () => {
  const m = emptyModel();
  m.runs = [
    makeRun("cablu", [[0, 50, 30], [300, 50, 30]]),
    makeRun("teava_rece", [[100, 0, 30], [100, 100, 30]]), // traversează cablul
    makeRun("teava_calda", [[0, 56, 240], [300, 56, 240]]), // departe pe verticală
    makeRun("cablu", [[0, 50, 240], [300, 50, 240]]), // cablu – cablu: nu e conflict
    makeRun("teava_gaz", [[0, 58, 240], [300, 58, 240]]), // 8 cm de cablu (minim 10)
  ];
  const c = findClashes(m);
  const err = c.filter((x) => x.level === "error");
  assert.ok(err.some((x) => x.a.id === m.runs[0].id && x.b.id === m.runs[1].id));
  const gas = c.find((x) => x.b?.id === m.runs[4].id && x.a.id === m.runs[3].id);
  assert.equal(gas.level, "warn");
  assert.match(gas.msg, /minim 10 cm/);
  assert.ok(!c.some((x) => x.a.id === m.runs[0].id && x.b.id === m.runs[3].id));
  assert.ok(c.every((x, i) => i === 0 || x.level === "warn" || c[i - 1].level === "error")); // erorile întâi
});

test("puncte: priză lângă apă și gaz, puncte suprapuse", () => {
  const m = emptyModel();
  m.fixtures = [makeFixture("priza", 0, 0), makeFixture("apa_rece", 40, 0, { z: 30 }), makeFixture("tablou", 500, 0), makeFixture("contor_gaz", 560, 0)];
  const c = findClashes(m);
  assert.ok(c.some((x) => x.level === "warn" && /Priză la 40 cm/.test(x.msg)));
  assert.ok(c.some((x) => x.level === "error" && /Tablou electric la 60 cm .*minim 100/.test(x.msg)));
  assert.ok(!c.some((x) => /se suprapune/.test(x.msg)));
  m.fixtures.push(makeFixture("intrerupator", 2, 0, { z: 30 }));
  assert.ok(findClashes(m).some((x) => x.level === "error" && /se suprapune/.test(x.msg)));
});

test("goluri: țeavă prin ușă, priză sub fereastră e ok, priză în fereastră nu", () => {
  const m = room();
  m.runs = [makeRun("teava_rece", [[0, 5, 30], [400, 5, 30]]), makeRun("cablu", [[0, 5, 240], [400, 5, 240]])];
  m.fixtures = [makeFixture("priza", 300, 0), makeFixture("intrerupator", 290, 0)];
  const c = findClashes(m);
  assert.ok(c.some((x) => x.a.id === m.runs[0].id && /trece prin ușa/.test(x.msg)));
  assert.ok(!c.some((x) => x.a.id === m.runs[1].id && /trece prin/.test(x.msg))); // cablul trece pe deasupra
  assert.ok(!c.some((x) => x.a.id === m.fixtures[0].id && /fereastra/.test(x.msg)));
  assert.ok(c.some((x) => x.a.id === m.fixtures[1].id && /e în fereastra/.test(x.msg)));
});
