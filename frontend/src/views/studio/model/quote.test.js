/** Teste „Cere ofertă”. Rulare: node --test --require sucrase/register src/views/studio/model/quote.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { emptyModel, makeFixture, makeRun } from "./schema";
import { addEval, addReading, healthZones } from "./health";
import { quoteCategory, quoteQuantities, quoteDraft, quoteLocation, addQuote, quoteOf } from "./quote";

const sq = (x, y, s = 400) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const base = () => ({
  ...emptyModel(),
  level: { id: "L0", name: "Parter", elev: 0 },
  rooms: [{ id: "r1", name: "Baie", points: sq(0, 0) }],
  walls: [{ id: "w1", x1: 0, y1: 0, x2: 400, y2: 0, height: 250 }],
});

test("categorie după disciplină, măsurătoare și mobilier", () => {
  const m = base();
  const cab = makeRun("cablu", [[0, 0, 240], [300, 0, 240], [300, 400, 240]]);
  const pipe = makeRun("teava_gaz", [[0, 0, 60], [100, 0, 60]]);
  const cal = makeFixture("calorifer", 100, 10);
  m.runs = [cab, pipe]; m.fixtures = [cal]; m.items = [{ id: "i1", name: "Dulap", x: 50, y: 50 }];
  assert.equal(quoteCategory(m, { ref: { type: "run", id: cab.id } }), "electric");
  assert.equal(quoteCategory(m, { ref: { type: "run", id: pipe.id } }), "plumbing");
  assert.equal(quoteCategory(m, { ref: { type: "fixture", id: cal.id } }), "hvac");
  assert.equal(quoteCategory(m, { ref: { type: "item", id: "i1" } }), "handyman");
  assert.equal(quoteCategory(m, { ref: null }), "handyman");

  let mm = m;
  const e = addEval(mm, { date: "2026-12-01" }, "ana"); mm = e.model;
  mm = addReading(mm, { eval: e.ev.id, kind: "rh", value: 75, at: [100, 100, 120] }, "ana").model;
  mm = addReading(mm, { eval: e.ev.id, kind: "radon", value: 400, at: [200, 200, 50] }, "ana").model;
  mm = addReading(mm, { eval: e.ev.id, kind: "socket", value: "no_earth", at: [10, 10, 30] }, "ana").model;
  const cats = healthZones(mm).map((z) => quoteCategory(mm, z)).sort();
  assert.deepEqual(cats, ["eficienta_energetica", "electric", "hvac"]);
});

test("cantități: traseu, perete, cameră, bucăți", () => {
  const m = base();
  const cab = makeRun("cablu", [[0, 0, 240], [300, 0, 240], [300, 400, 240]]);
  const f = makeFixture("priza", 10, 0);
  m.runs = [cab]; m.fixtures = [f];
  const r = quoteQuantities(m, { ref: { type: "run", id: cab.id } });
  assert.equal(r[0].value, "7,00 m");
  assert.ok(r.some((l) => l.label === "Secțiune cablu"));
  const w = quoteQuantities(m, { ref: { type: "wall", id: "w1" } });
  assert.deepEqual(w.map((l) => l.value), ["4,00 m", "2,50 m", "10,00 m²"]);
  const room = quoteQuantities(m, { ref: { type: "room", id: "r1" } });
  assert.equal(room[0].value, "16,00 m²");
  assert.equal(room[1].value, "16,00 m");
  assert.deepEqual(quoteQuantities(m, { ref: { type: "fixture", id: f.id } }), [{ label: "Bucăți", value: "1" }]);
  assert.deepEqual(quoteQuantities(m, { ref: { type: "fixture", id: "nu" } }), []);
});

test("ciornă: titlu, descriere cu loc și cantități, prioritate", () => {
  const m = base();
  const f = makeFixture("priza", 120, 0);
  m.fixtures = [f];
  const zone = { id: "c:x", level: "fix", msg: "Priză la 20 cm de apă.", at: [120, 5, 30], ref: { type: "fixture", id: f.id } };
  const d = quoteDraft(m, zone);
  assert.equal(d.category, "electric");
  assert.equal(d.priority, "high");
  assert.equal(d.title, "Remediere: Priză – Baie");
  assert.match(d.description, /Problemă: Priză la 20 cm de apă\./);
  assert.match(d.description, /Bucăți: 1/);
  assert.match(d.description, /Etaj: Parter/);
  assert.match(d.description, /x 1,20 m, y 0,05 m, la 0,30 m/);
  assert.equal(quoteDraft(m, { ...zone, level: "limit" }).priority, "normal");
  assert.deepEqual(quoteLocation(m, { at: [900, 900, 0] }), ["Etaj: Parter", "Poziție în plan: x 9,00 m, y 9,00 m, la 0,00 m de pardoseală"]);
});

test("evidența cererilor pe zonă", () => {
  let m = base();
  assert.equal(quoteOf(m, "z1"), null);
  m = addQuote(m, { zone: "z1", request_id: "rq1", title: "A" }, "ana", "2026-12-01T10:00:00Z").model;
  m = addQuote(m, { zone: "z1", request_id: "rq2", title: "B" }, "ana", "2026-12-05T10:00:00Z").model;
  m = addQuote(m, { zone: "z2", request_id: "rq3" }, "ana", "2026-12-06T10:00:00Z").model;
  assert.equal(quoteOf(m, "z1").request_id, "rq2");
  assert.equal(quoteOf(m, "z2").by, "ana");
  assert.equal(m.quotes.length, 3);
});
