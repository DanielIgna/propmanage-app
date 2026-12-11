/** Teste circuite electrice. Rulare: node --test --require sucrase/register src/views/studio/model/circuits.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { emptyModel, makeFixture, makeRun } from "./schema";
import { circuitsOf, autoAssign, routeCircuit, routeAll, clearAutoRuns, voltageDrop, runLength } from "./circuits";

const base = () => ({
  ...emptyModel(),
  rooms: [
    { id: "r1", name: "Living", type: "living", points: [[0, 0], [500, 0], [500, 400], [0, 400]] },
    { id: "r2", name: "Baie", type: "baie", points: [[500, 0], [700, 0], [700, 400], [500, 400]] },
  ],
});

test("autoAssign: iluminat separat de prize, baia pe circuit propriu, max puncte respectat", () => {
  const m = base();
  m.fixtures = [
    ...Array.from({ length: 10 }, (_, i) => makeFixture("priza", 20 + i * 40, 10)),
    makeFixture("priza", 600, 50),
    makeFixture("lampa", 250, 200), makeFixture("intrerupator", 10, 300),
    makeFixture("priza", 30, 390, { circuit: "C7" }),
  ];
  const out = autoAssign(m);
  const { list, unassigned } = circuitsOf(out);
  assert.equal(unassigned.length, 0);
  assert.equal(out.fixtures.at(-1).circuit, "C7"); // cele existente nu se mută
  assert.ok(list.every((c) => c.points.length <= c.spec.max));
  const bath = out.fixtures[10].circuit;
  assert.ok(out.fixtures.slice(0, 10).every((f) => f.circuit !== bath));
  const light = out.fixtures[11].circuit;
  assert.equal(out.fixtures[12].circuit, light);
  assert.ok(out.fixtures.slice(0, 11).every((f) => f.circuit !== light));
  assert.ok(list.every((c) => !c.warnings.some((w) => w.startsWith("Amestecă"))));
  assert.ok(list.every((c) => c.id === "C7" || +c.id.slice(1) >= 8)); // numerotarea continuă după C7
  assert.equal(autoAssign(out), out); // idempotent
});

test("routeCircuit: cere tablou, leagă toate punctele, înlocuiește doar traseele automate", () => {
  const m = base();
  m.fixtures = [makeFixture("lampa", 100, 100, { circuit: "C1" }), makeFixture("lampa", 300, 100, { circuit: "C1" })];
  assert.ok(routeCircuit(m, "C1").error);
  m.fixtures.push(makeFixture("tablou", 0, 300));
  m.runs = [makeRun("cablu", [[0, 0, 240], [10, 0, 240]], { circuit: "C1" })]; // desenat de mână
  const { model, error } = routeCircuit(m, "C1");
  assert.equal(error, null);
  const auto = model.runs.filter((r) => r.auto);
  assert.equal(auto.length, 2);
  assert.equal(auto[0].from, m.fixtures[2].id);
  assert.equal(auto[1].to, m.fixtures[1].id);
  assert.equal(auto[0].section, 1.5);
  // traseu ortogonal: fiecare segment se schimbă pe o singură axă
  for (const r of auto) for (let i = 1; i < r.points.length; i++) {
    assert.equal(r.points[i].filter((v, k) => v !== r.points[i - 1][k]).length, 1);
  }
  const again = routeCircuit(model, "C1").model;
  assert.equal(again.runs.length, 3); // fără dubluri
  assert.equal(clearAutoRuns(again).runs.length, 1);
  const c = circuitsOf(model).list[0];
  assert.ok(Math.abs(c.length - model.runs.reduce((s, r) => s + runLength(r), 0)) < 1e-9);
});

test("verificări: cădere de tensiune și circuit amestecat", () => {
  assert.ok(Math.abs(voltageDrop(30, 10, 1.5) - 3.043) < 0.01);
  const m = base();
  m.fixtures = [makeFixture("tablou", 0, 0), makeFixture("lampa", 4000, 4000, { circuit: "C1" }), makeFixture("priza", 4000, 0, { circuit: "C1" })];
  const r = routeAll(m);
  const c = circuitsOf(r.model).list[0];
  assert.equal(c.kind, "prize");
  assert.ok(c.warnings.some((w) => w.startsWith("Amestecă")));
  assert.ok(c.warnings.some((w) => w.startsWith("Cădere")));
});
