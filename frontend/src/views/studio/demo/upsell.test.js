import { test } from "node:test";
import assert from "node:assert/strict";
import { minPack, stepAccess, demoHook } from "./upsell.js";

test("pachetul minim al unui pas", () => {
  assert.equal(minPack({ packs: ["basic", "pro"] }), "basic");
  assert.equal(minPack({ packs: ["premium"] }), "premium");
  assert.equal(minPack({}), "free");
});

test("acces: public fără lacăt, free blocat, basic inclus", () => {
  const xray = { packs: ["basic"] };
  assert.equal(stepAccess(xray, null), null);
  assert.deepEqual(stepAccess(xray, "free"), { included: false, unlock: "basic" });
  assert.deepEqual(stepAccess(xray, "basic"), { included: true });
  assert.deepEqual(stepAccess({ packs: ["pro"] }, "basic"), { included: false, unlock: "pro" });
  assert.deepEqual(stepAccess({ packs: ["free"] }, "free"), { included: true });
});

test("mesaj din datele clientului", () => {
  assert.equal(demoHook(null), null);
  assert.equal(demoHook({ items: [] }), null);
  const c = (done) => ({ items: [
    { id: "garantii_manuale", done: done.includes("g") },
    { id: "assets", done: done.includes("a") },
    { id: "plan_tehnic", done: done.includes("p") },
    { id: "maintenance", done: done.includes("m") },
  ] });
  assert.equal(demoHook(c("")).step, "care");
  assert.equal(demoHook(c("g")).step, "xray");
  assert.equal(demoHook(c("ga")).step, "plan");
  assert.equal(demoHook(c("gap")).step, "health");
  assert.equal(demoHook(c("gapm")), null);
});
