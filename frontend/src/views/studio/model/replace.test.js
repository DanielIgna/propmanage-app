import { test } from "node:test";
import assert from "node:assert/strict";
import { kindRank, suggestReplacements, replaceItem, fitCheck, overlaps, candidates } from "./replace";
import { rotForBack } from "./roomScan";

const sofa = { id: "s1", kind: "sofa", x: 200, y: 100, z: 0, rot: 0, w: 200, d: 90, h: 80, label: "Canapea", color: "#888" };
const products = [
  { id: "p1", name: "Canapea Oslo", kind: "sofa", w: 210, d: 95, h: 82, partner_name: "Mobila X", price_min: 3200 },
  { id: "p2", name: "Colțar Bergen", kind: "sofa_l", w: 260, d: 160, h: 85, partner_name: "Mobila X" },
  { id: "p3", name: "Canapea mare", kind: "sofa", w: 300, d: 100, h: 85, partner_name: "Y" },
  { id: "p4", name: "Pat", kind: "bed", w: 160, d: 200, h: 50, partner_name: "Y" },
];
const library = [{ url: "/studio-models/sofa.glb", label: "Canapea liberă", kind: "sofa", w: 190, d: 85, h: 80 }];

test("kindRank: același tip, înrudit, deloc; generic acceptă orice", () => {
  assert.equal(kindRank("sofa", "sofa"), 0);
  assert.equal(kindRank("sofa", "sofa_l"), 1);
  assert.equal(kindRank("sofa", "bed"), null);
  assert.equal(kindRank("box", "bed"), 1);
});

test("suggestReplacements: tipul și gabaritul ordonează; fără tipuri străine", () => {
  const g = suggestReplacements(sofa, { products, library, items: [] });
  assert.deepEqual(g.partner.map((c) => c.product_id), ["p1", "p3", "p2"]);
  assert.equal(g.library.length, 1);
  assert.equal(g.mine.length, 0);
});

test("suggestReplacements: produsul curent nu se propune pe sine", () => {
  const g = suggestReplacements({ ...sofa, product_id: "p1" }, { products, library, items: [] });
  assert.ok(!g.partner.some((c) => c.product_id === "p1"));
});

test("candidates: produsele mele din proiect (spec sau model propriu), fără dubluri, fără bibliotecă/parteneri", () => {
  const items = [
    { id: "a", kind: "custom", spec: { type: "sofa" }, w: 200, d: 90, h: 80, label: "Canapea mea" },
    { id: "b", kind: "custom", spec: { type: "sofa" }, w: 200, d: 90, h: 80, label: "Canapea mea" },
    { id: "c", kind: "sofa", model: "/api/studio/models/" + "a".repeat(24) + "/" + "b".repeat(16) + ".glb", w: 200, d: 90, h: 80 },
    { id: "d", kind: "sofa", model: "/studio-models/sofa.glb", w: 190, d: 85, h: 80 },
    { id: "e", kind: "sofa", product_id: "p1", w: 210, d: 95, h: 82 },
  ];
  const mine = candidates({ items }).filter((c) => c.source === "mine");
  assert.equal(mine.length, 2);
});

test("replaceItem: păstrează id, rotație, blocare; spatele rămâne lipit de perete", () => {
  // spatele spre +y (perete jos): rot pentru back (0,1)
  const it = { ...sofa, rot: rotForBack([0, 1]), y: 255, locked: true };
  const n = replaceItem(it, { kind: "sofa", w: 220, d: 110, h: 85, label: "Nouă", product_id: "p9" });
  assert.equal(n.id, "s1");
  assert.equal(n.locked, true);
  assert.equal(n.rot, it.rot);
  // spatele era la y = 255 + 45 = 300; acum centrul e la 300 - 55
  assert.equal(n.y, 245);
  assert.equal(n.x, 200);
  assert.equal(n.product_id, "p9");
  assert.equal(n.model, null);
});

test("replaceItem: spec doar dacă înlocuirea are spec", () => {
  const n = replaceItem({ ...sofa, spec: { type: "x" } }, { kind: "sofa", w: 200, d: 90, h: 80 });
  assert.equal("spec" in n, false);
  assert.deepEqual(replaceItem(sofa, { kind: "custom", spec: { a: 1 }, w: 1, d: 1, h: 1 }).spec, { a: 1 });
});

test("overlaps și fitCheck: semnalează mobilierul lovit, ignoră covorul și obiectele de deasupra", () => {
  assert.equal(overlaps({ x: 0, y: 0, w: 100, d: 100, rot: 0 }, { x: 101, y: 0, w: 100, d: 100, rot: 45 }), true);
  assert.equal(overlaps({ x: 0, y: 0, w: 100, d: 100, rot: 0 }, { x: 150, y: 0, w: 90, d: 90, rot: 0 }), false);
  const model = { items: [sofa,
    { id: "t", kind: "table", x: 340, y: 100, w: 60, d: 60, h: 45, label: "Măsuță" },
    { id: "r", kind: "rug", x: 200, y: 100, w: 300, d: 200, h: 1 },
    { id: "sh", kind: "shelf", x: 200, y: 100, z: 150, w: 100, d: 30, h: 40, label: "Raft" }] };
  assert.deepEqual(fitCheck(model, sofa, products[0]).clash, []);
  const big = fitCheck(model, sofa, products[2]);
  assert.deepEqual(big.clash, ["Măsuță"]);
  assert.equal(big.dw, 100);
});
