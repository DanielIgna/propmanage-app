/** Teste fișă de întreținere și zone de remediat. Rulare: node --test --require sucrase/register src/views/studio/model/care.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { emptyModel, makeFixture, makeRun, migrateModel } from "./schema";
import {
  addMonths, nextService, careStatus, updateCare, logService, careLibrary, elementPoint,
  addFlag, removeFlag, levelFlags, remediation, remediationSummary,
} from "./care";

const TODAY = "2026-12-11";

test("date: luni adăugate și revizia următoare", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2025-06-15", 12), "2026-06-15");
  assert.equal(addMonths("nu", 1), null);
  assert.equal(nextService({ installed: "2026-01-10", service_months: 12 }), "2027-01-10");
  assert.equal(nextService({ installed: "2025-01-10", last_service: "2026-03-01", service_months: 6 }), "2026-09-01");
  assert.equal(nextService({ installed: "2026-01-10" }), null);
});

test("stare: expirat, la limită, în regulă", () => {
  assert.equal(careStatus({}, TODAY).level, "ok");
  const exp = careStatus({ warranty_until: "2026-12-01" }, TODAY);
  assert.equal(exp.level, "fix");
  assert.match(exp.issues[0].msg, /expirat/);
  const soon = careStatus({ warranty_until: "2026-12-30", installed: "2026-01-01", service_months: 12 }, TODAY);
  assert.equal(soon.level, "limit");
  assert.equal(soon.issues.length, 2); // garanție în 19 zile, revizie în 21 de zile
  const late = careStatus({ installed: "2025-01-01", service_months: 6 }, TODAY);
  assert.equal(late.level, "fix");
  assert.match(late.issues[0].msg, /depășită/);
  assert.equal(careStatus({ replace_by: "2027-02-01" }, TODAY).level, "limit");
  assert.equal(careStatus({ replace_by: "2028-01-01", warranty_until: "2028-01-01" }, TODAY).level, "ok");
});

test("istoric: cine, ce și când; fără schimbări nu se scrie nimic", () => {
  const m0 = emptyModel();
  const ref = { type: "fixture", id: "f1" };
  const m1 = updateCare(m0, ref, { installed: "2026-01-10", installer: { name: "Ion Pop", verified: true } }, "Ana", "2026-01-10T10:00:00Z");
  const h = m1.care["fixture:f1"].history;
  assert.equal(h.length, 1);
  assert.equal(h[0].by, "Ana");
  assert.match(h[0].text, /Montat la: — → 2026-01-10/);
  assert.match(h[0].text, /Ion Pop \(verificat PropManage\)/);
  assert.equal(updateCare(m1, ref, { installed: "2026-01-10" }, "Ana"), m1);
  const m2 = logService(m1, ref, "Curățat filtrul", "Ion Pop", "2026-06-01T08:00:00Z");
  assert.equal(m2.care["fixture:f1"].last_service, "2026-06-01");
  assert.equal(m2.care["fixture:f1"].history[0].text, "Curățat filtrul");
  assert.equal(m2.care["fixture:f1"].history.length, 2);
  // fișele trec prin migrare (se salvează cu proiectul)
  assert.deepEqual(migrateModel(m2).care, m2.care);
});

test("bibliotecă: sortată după gravitate, elementele lipsă la final", () => {
  let m = emptyModel();
  const a = makeFixture("calorifer", 100, 50), b = makeFixture("priza", 200, 10);
  m.fixtures = [a, b];
  m = updateCare(m, { type: "fixture", id: a.id }, { warranty_until: "2030-01-01" }, "x");
  m = updateCare(m, { type: "fixture", id: b.id }, { warranty_until: "2026-01-01" }, "x");
  m = updateCare(m, { type: "fixture", id: "dispărut" }, { notes: "vechi" }, "x");
  const lib = careLibrary(m, TODAY);
  assert.deepEqual(lib.map((x) => x.ref.id), [b.id, a.id, "dispărut"]);
  assert.equal(lib[0].status.level, "fix");
  assert.ok(lib[2].missing);
  assert.equal(elementPoint(m, { type: "fixture", id: a.id })[0], 100);
});

test("marcaje pe etaj", () => {
  const m0 = { ...emptyModel(), level: { id: "L0", name: "Parter", elev: 0 } };
  const { model: m1, flag } = addFlag(m0, { kind: "fix", text: "Fisură", at: [10.4, 20, 30] }, "Ana");
  assert.deepEqual(flag.at, [10, 20, 30]);
  assert.equal(levelFlags(m1).length, 1);
  assert.equal(levelFlags({ ...m1, level: { id: "L1" } }).length, 0);
  assert.equal(removeFlag(m1, flag.id).flags.length, 0);
});

test("zone de remediat: conflicte, la limită, fișe, marcaje", () => {
  let m = { ...emptyModel(), level: { id: "L0" } };
  // cablu și țeavă de apă la 7 cm: minim 5, deci la limită (sub 5 + 2.5)
  m.runs = [
    makeRun("cablu", [[0, 0, 240], [300, 0, 240]], { diameter: 0 }),
    makeRun("teava_rece", [[0, 7, 240], [300, 7, 240]], { diameter: 0 }),
    makeRun("teava_gaz", [[0, 100, 240], [300, 100, 240]], { diameter: 0 }),
    makeRun("cablu", [[0, 100, 241], [300, 100, 241]], { diameter: 0, id: "c2" }),
  ];
  const f = makeFixture("calorifer", 50, 50);
  m.fixtures = [f];
  m = updateCare(m, { type: "fixture", id: f.id }, { installed: "2024-01-01", service_months: 12 }, "x");
  m = addFlag(m, { kind: "limit", text: "Umezeală", at: [5, 5, 0] }, "x").model;
  m = addFlag(m, { kind: "note", text: "doar o notiță", at: [5, 5, 0] }, "x").model;
  const z = remediation(m, TODAY);
  const src = (s, l) => z.filter((x) => x.source === s && x.level === l).length;
  assert.ok(src("conflict", "fix") >= 1); // cablul atinge gazul
  assert.equal(src("conflict", "limit"), 1); // cablu – apă la 7 cm
  assert.equal(src("fisa", "fix"), 1); // revizie depășită
  assert.equal(src("marcaj", "limit"), 1); // notița simplă nu e zonă
  assert.equal(z[0].level, "fix");
  const s = remediationSummary(z);
  assert.equal(s.fix + s.limit, z.length);
});
