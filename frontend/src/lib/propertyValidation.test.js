const test = require("node:test");
const assert = require("node:assert");
const { propertyFormProblems, propertyFormHint, propertyDisplayName } = require("./propertyValidation");

test("formular gol: lipsesc numele și adresa", () => {
  const p = propertyFormProblems({ name: " ", address: "", type: "apartment", surface: 50, rooms: 2 });
  assert.deepStrictEqual(p, ["numele proprietății", "adresa (cel puțin orașul)"]);
  assert.match(propertyFormHint({ name: "", address: "", type: "house", surface: 50, rooms: 2 }), /^Completează: /);
});

test("formular complet: fără probleme", () => {
  assert.deepStrictEqual(propertyFormProblems({ name: "Ap Cluj", address: "Cluj", type: "apartment", surface: 50, rooms: 2 }), []);
});

test("suprafață NaN sau zero e respinsă", () => {
  assert.ok(propertyFormProblems({ name: "Ap", address: "Cluj", type: "apartment", surface: NaN, rooms: 2 }).includes("suprafața în m²"));
});

test("nume afișat cu fallback", () => {
  assert.strictEqual(propertyDisplayName({ name: "" }), "locuința ta");
  assert.strictEqual(propertyDisplayName(null), "locuința ta");
  assert.strictEqual(propertyDisplayName({ name: " Casa " }), "Casa");
});
