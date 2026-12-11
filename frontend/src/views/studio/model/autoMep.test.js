import { test } from "node:test";
import assert from "node:assert/strict";
import { serpentineLines, floorHeating, ventilation, electric, autoMep, SCREED_Z, isWet, needsVent } from "./autoMep";
import { makeFixture, makeRun } from "./schema";

const room = (id, name, type, x1, y1, x2, y2) => ({ id, name, type, points: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] });
const base = () => ({
  walls: [{ id: "n", x1: 0, y1: 0, x2: 600, y2: 0 }, { id: "s", x1: 600, y1: 400, x2: 0, y2: 400 }],
  openings: [{ id: "o", wall: "n", kind: "window", offset: 100, width: 100 }],
  rooms: [room("a", "Living", "living", 0, 0, 400, 400), room("b", "Baie", "baie", 400, 0, 600, 200), room("c", "Hol", "hol", 400, 200, 600, 400)],
  fixtures: [], runs: [], settings: { wall_height: 260 },
});

test("serpentina: pas 15 cm, retrasă de la pereți, alternată", () => {
  const L = serpentineLines([[0, 0], [400, 0], [400, 300], [0, 300]], 15, 10);
  assert.equal(L.length, 19); // (300-20)/15 + 1
  assert.deepEqual(L[0], { a: [10, 10], b: [390, 10] });
  assert.deepEqual(L[1], { a: [390, 25], b: [10, 25] });
  // cameră înaltă → linii pe verticală
  const V = serpentineLines([[0, 0], [100, 0], [100, 300], [0, 300]], 15, 10);
  assert.equal(V[0].a[0], 10); assert.equal(V[0].a[1], 10); assert.equal(V[0].b[1], 290);
});

test("pardoseală: cere distribuitor; circuite pe camere, în șapă, max ~90 m", () => {
  assert.ok(floorHeating(base()).error);
  const m = { ...base(), fixtures: [makeFixture("distribuitor", 500, 390, { id: "d" })] };
  const r = floorHeating(m);
  assert.equal(r.error, null);
  const ip = r.model.runs.filter((x) => x.type === "incalzire_pardoseala");
  assert.ok(ip.length >= 3);
  assert.ok(ip.every((x) => x.gen === "ip" && x.from === "d"));
  // living 16 m² la 15 cm ≈ 107 m de țeavă → se împarte în 2 circuite
  assert.equal(ip.filter((x) => x.room === "a").length, 2);
  for (const x of ip) {
    const floor = x.points.filter((p) => p[2] === SCREED_Z);
    assert.ok(floor.length > 4);
    assert.equal(x.points[0][2], 30); // pleacă din distribuitor
    assert.equal(x.points.at(-1)[2], 30); // și se întoarce
  }
  // regenerarea nu dublează
  assert.equal(floorHeating(r.model).model.runs.length, r.model.runs.length);
});

test("ventilație: guri în camere uscate/umede, nimic în hol, tuburi spre fațadă", () => {
  assert.ok(ventilation(base()).error);
  const m = { ...base(), fixtures: [makeFixture("recuperator", 500, 300, { id: "rc" })] };
  const r = ventilation(m);
  const fx = r.model.fixtures;
  assert.equal(fx.filter((f) => f.type === "gura_refulare").length, 1);
  assert.equal(fx.filter((f) => f.type === "gura_absorbtie").length, 1);
  const ducts = r.model.runs.filter((x) => x.type === "tubulatura");
  assert.equal(ducts.length, 4);
  const outside = ducts.filter((d) => d.diameter === 16);
  assert.equal(outside.length, 2);
  assert.ok(outside.every((d) => d.points.at(-1)[1] === 0)); // pe peretele cu fereastră
  const again = ventilation(r.model);
  assert.equal(again.model.runs.length, r.model.runs.length);
  assert.equal(again.model.fixtures.length, r.model.fixtures.length);
  assert.ok(isWet({ name: "Bucătărie" }) && !isWet({ type: "dormitor" }) && !needsVent({ type: "hol" }));
});

test("electric: din tablou prin tavan până la fiecare punct; schițele vechi dispar", () => {
  const m = {
    ...base(),
    fixtures: [makeFixture("tablou", 590, 390, { id: "t" }), makeFixture("lampa", 200, 200, { id: "l" }), makeFixture("priza", 10, 100, { id: "p", z: 30 })],
    runs: [makeRun("cablu", [[0, 0, 240], [10, 0, 240]], { id: "old" })],
  };
  const r = electric(m);
  assert.equal(r.error, null);
  assert.ok(!r.model.runs.some((x) => x.id === "old"));
  const cables = r.model.runs.filter((x) => x.type === "cablu");
  assert.equal(cables.length, 2);
  assert.ok(cables.every((c) => c.points.some((p) => p[2] === 240)));
  assert.ok(cables.some((c) => c.points.at(-1)[2] === 30)); // coboară la priză
  const all = autoMep({ ...m, fixtures: [...m.fixtures, makeFixture("distribuitor", 500, 390), makeFixture("recuperator", 500, 300)] });
  assert.deepEqual(all.errors, []);
});
