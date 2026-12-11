import { test } from "node:test";
import assert from "node:assert/strict";
import { guideSteps } from "./startGuide";

test("model gol: niciun pas, următorul = pereții", () => {
  const g = guideSteps(null);
  assert.equal(g.done, 0);
  assert.equal(g.total, 5);
  assert.equal(g.next, "walls");
});

test("pașii se bifează din model", () => {
  const m = {
    walls: [{}, {}, {}], rooms: [{ name: "Living", points: [] }], openings: [{ kind: "door" }],
    fixtures: [{ type: "lampa" }], runs: [{ type: "cablu" }], items: [],
  };
  const g = guideSteps(m);
  assert.equal(g.done, 4);
  assert.equal(g.next, "furniture");
  assert.deepEqual(g.steps.find((s) => s.id === "install").action, { auto: true });
  assert.equal(guideSteps({ ...m, items: [{}] }).next, null);
  assert.equal(guideSteps({ ...m, runs: [] }).next, "install");
});
