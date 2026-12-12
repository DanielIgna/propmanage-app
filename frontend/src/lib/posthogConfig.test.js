const test = require("node:test");
const assert = require("node:assert");
const { posthogConfig } = require("./posthogConfig");

test("fără cheie → nimic", () => {
  assert.strictEqual(posthogConfig({}), null);
  assert.strictEqual(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: "" }), null);
});
test("cheie invalidă → nimic", () => {
  assert.strictEqual(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: "undefined" }), null);
  assert.strictEqual(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: "phc_<cheie>" }), null);
});
test("cheie validă + host", () => {
  const k = "phc_" + "a".repeat(30);
  assert.deepStrictEqual(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: k }), { key: k, host: "https://us.i.posthog.com" });
  assert.strictEqual(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: k, NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com/" }).host, "https://eu.i.posthog.com");
  assert.strictEqual(posthogConfig({ NEXT_PUBLIC_POSTHOG_KEY: k, NEXT_PUBLIC_POSTHOG_HOST: "https://evil.example" }).host, "https://us.i.posthog.com");
});
