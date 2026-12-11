import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProduct, normalizeSpec, partMaterials, productLabel, PRODUCT_TYPES } from "./productBuilder.js";

const inside = (parts, w, d, h) => parts.every((p) => {
  const [x, y, z] = p.pos;
  const [sw, sh, sd] = p.shape === "box" ? p.size : [p.size[0] * 2, p.size[1], p.size[0] * 2];
  return Math.abs(x) + sw / 2 <= w / 2 + 3 && y - sh / 2 >= -0.01 && y + sh / 2 <= h + 0.01 && Math.abs(z) + sd / 2 <= d / 2 + 3;
});

test("fiecare tip produce piese în interiorul dimensiunilor", () => {
  for (const [t, def] of Object.entries(PRODUCT_TYPES)) {
    const { w, d, h } = def.dims;
    const parts = buildProduct({ type: t }, w, d, h);
    assert.ok(parts.length > 3, t);
    assert.ok(inside(parts, w, d, h), t);
    for (const p of parts) assert.ok(p.pos.every(Number.isFinite) && p.size.every((v) => v > 0), t);
  }
});

test("numărul de uși și sertare se reflectă în fronturi", () => {
  const fronts = (spec) => buildProduct(spec, 200, 60, 220).filter((p) => p.mat === "front").length;
  assert.equal(fronts({ type: "dulap", params: { doors: 4, drawers: 0 } }), 4);
  assert.equal(fronts({ type: "dulap", params: { doors: 2, drawers: 3 } }), 5);
});

test("parametrii sunt limitați și completați", () => {
  const s = normalizeSpec({ type: "dulap", params: { doors: 99 }, finish: "nimic" });
  assert.equal(s.params.doors, 6);
  assert.equal(s.params.plinth, 8);
  assert.equal(s.finish, "stejar");
  assert.equal(normalizeSpec({ type: "xx" }).type, "dulap");
});

test("materiale și etichetă", () => {
  const m = partMaterials({ type: "masa", finish: "nuc", metal: "alama" });
  assert.equal(m.leg.metalness, 1);
  assert.ok(m.top.wood);
  assert.equal(productLabel({ type: "canapea", params: { seats: 2 } }, 180, 90, 80), "Canapea 2 locuri · 180×90×80");
});
