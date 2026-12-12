const test = require("node:test");
const assert = require("node:assert");
const { clientSearchFor, sectionForTab } = require("./clientUrl");

test("acasă = fără parametri", () => {
  assert.strictEqual(clientSearchFor("home", null, "?tab=house&sec=carte"), "");
});
test("tab + secțiune", () => {
  assert.strictEqual(clientSearchFor("house", "carte", ""), "?tab=house&sec=carte");
  assert.strictEqual(clientSearchFor("more", "beneficii", ""), "?tab=more&sec=beneficii");
});
test("secțiunea implicită nu apare în URL", () => {
  assert.strictEqual(clientSearchFor("house", "rezumat", ""), "?tab=house");
  assert.strictEqual(clientSearchFor("jobs", "all", ""), "?tab=jobs");
});
test("păstrează alți parametri", () => {
  assert.strictEqual(clientSearchFor("jobs", "active", "?payment=success&session_id=x"), "?payment=success&session_id=x&tab=jobs&sec=active");
});
test("sectionForTab", () => {
  const s = { houseSection: "carte", jobsFilter: "done", moreSection: null };
  assert.strictEqual(sectionForTab("house", s), "carte");
  assert.strictEqual(sectionForTab("jobs", s), "done");
  assert.strictEqual(sectionForTab("more", s), null);
  assert.strictEqual(sectionForTab("home", s), null);
});
