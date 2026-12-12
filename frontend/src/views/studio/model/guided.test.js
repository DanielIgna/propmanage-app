import { test } from "node:test";
import assert from "node:assert/strict";
import { migrateModel } from "./schema";
import { STYLE_PALETTES, roomType, roomAreas, pickProduct, proposeRoom, proposeDesign, applyDesign, levelForBudget, styleColor } from "./guided";
import { STYLES, MATERIALS } from "../studioLib";
import { overlaps } from "./replace";

const walls = (x0, y0, x1, y1, p) => [
  { id: `${p}N`, x1: x0, y1: y0, x2: x1, y2: y0, thickness: 20, height: 260 },
  { id: `${p}E`, x1: x1, y1: y0, x2: x1, y2: y1, thickness: 20, height: 260 },
  { id: `${p}S`, x1: x1, y1: y1, x2: x0, y2: y1, thickness: 20, height: 260 },
  { id: `${p}W`, x1: x0, y1: y1, x2: x0, y2: y0, thickness: 20, height: 260 },
];
const house = (items = []) => migrateModel({
  walls: [...walls(0, 0, 500, 400, "L"), ...walls(600, 0, 850, 250, "B")],
  openings: [{ id: "d", wall: "LS", kind: "door", offset: 400, width: 90 }],
  rooms: [
    { id: "L", name: "Living", type: "living", points: [[0, 0], [500, 0], [500, 400], [0, 400]] },
    { id: "B", name: "Baie mare", points: [[600, 0], [850, 0], [850, 250], [600, 250]] },
  ],
  items,
});
const products = [
  { id: "p1", name: "Canapea Oslo", kind: "sofa", w: 210, d: 95, h: 82, price_min: 3200, partner_name: "Mobila X" },
  { id: "p2", name: "Canapea Lux", kind: "sofa", w: 230, d: 100, h: 85, price_min: 9000, partner_name: "Mobila Y" },
  { id: "p3", name: "Canapea Simplă", kind: "sofa", w: 200, d: 90, h: 80, price_min: 1800, partner_name: "Mobila Z" },
];

test("fiecare stil din listă are paletă cu materiale existente", () => {
  for (const k of Object.keys(STYLES)) {
    const p = STYLE_PALETTES[k];
    assert.ok(p, k);
    for (const f of ["wall", "floor", "wet", "tiles"]) assert.ok(MATERIALS[p[f]], `${k}.${f}`);
  }
});

test("roomType: din câmp, altfel din nume", () => {
  assert.equal(roomType({ type: "dormitor" }), "dormitor");
  assert.equal(roomType({ name: "Baie mare" }), "baie");
  assert.equal(roomType({ name: "Bucătărie" }), "bucatarie");
  assert.equal(roomType({ name: "Cameră 4" }), "alta");
});

test("roomAreas: pardoseala și pereții în m²", () => {
  const m = house();
  const a = roomAreas(m, m.rooms[0]);
  assert.equal(a.floor, 20);
  assert.ok(a.wall > 40 && a.wall < 50); // perimetru interior ~17.2 m × 2.6
});

test("pickProduct: ieftin / median / scump, doar cu preț", () => {
  assert.equal(pickProduct("sofa", products, "economic").id, "p3");
  assert.equal(pickProduct("sofa", products, "mediu").id, "p1");
  assert.equal(pickProduct("sofa", products, "premium").id, "p2");
  assert.equal(pickProduct("bed", products), null);
});

test("proposeRoom: living gol primește esențialele, fără suprapuneri, cu produs de partener", () => {
  const m = house();
  const p = proposeRoom(m, m.rooms[0], { style: "scandinav", level: "mediu", products });
  assert.equal(p.floor, "parchet_alb");
  assert.equal(p.wall, "vopsea_alb");
  const kinds = p.add.map((i) => i.kind);
  assert.ok(kinds.includes("sofa") && kinds.includes("tv") && kinds.includes("table"));
  const sofa = p.add.find((i) => i.kind === "sofa");
  assert.equal(sofa.product_id, "p1");
  assert.equal(sofa.w, 210);
  const solid = p.add.filter((i) => i.kind !== "rug");
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) assert.ok(!overlaps(solid[i], solid[j], 0), `${solid[i].kind}/${solid[j].kind}`);
  assert.ok(p.cost.furniture >= 3200);
  assert.equal(p.cost.total, p.cost.finishes + p.cost.furniture);
});

test("proposeRoom: baia ia gresie și faianță; ce există nu se dublează, se recolorează", () => {
  const items = [{ id: "s", kind: "sofa_l", x: 250, y: 100, z: 0, rot: 0, w: 280, d: 180, h: 85, color: "#000000" }];
  const m = house(items);
  const b = proposeRoom(m, m.rooms[1], { style: "modern" });
  assert.equal(b.floor, "gresie_gri");
  assert.equal(b.wall, "faianta_alba");
  assert.ok(b.add.some((i) => i.kind === "toilet"));
  const l = proposeRoom(m, m.rooms[0], { style: "modern" });
  assert.ok(!l.add.some((i) => i.kind === "sofa"));
  assert.deepEqual(l.recolor, [{ id: "s", color: STYLE_PALETTES.modern.soft }]);
});

test("styleColor: sanitarele rămân albe", () => {
  assert.equal(styleColor("toilet", STYLE_PALETTES.boho), null);
  assert.equal(styleColor("bed", STYLE_PALETTES.boho), STYLE_PALETTES.boho.soft);
});

test("nivelul schimbă costul; bugetul depășit e semnalat", () => {
  const m = house();
  const eco = proposeDesign(m, { style: "modern", level: "economic" });
  const pre = proposeDesign(m, { style: "modern", level: "premium", budget: 1000 });
  assert.ok(pre.total > eco.total);
  assert.equal(pre.over, pre.total - 1000);
  assert.equal(eco.over, 0);
  assert.equal(levelForBudget(m, 20000), "economic");
  assert.equal(levelForBudget(m, 200000), "premium");
});

test("applyDesign: doar camerele acceptate, un singur model nou", () => {
  const items = [{ id: "s", kind: "sofa", x: 250, y: 60, z: 0, rot: 0, w: 220, d: 95, h: 85, color: "#000000" }];
  const m = house(items);
  const d = proposeDesign(m, { style: "industrial" });
  let n = 0;
  const out = applyDesign(m, d.rooms, new Set(["L"]), () => `n${++n}`);
  assert.equal(out.rooms.find((r) => r.id === "L").floor, "beton_aparent");
  assert.notEqual(out.rooms.find((r) => r.id === "B").floor, STYLE_PALETTES.industrial.wet);
  assert.equal(out.items.find((i) => i.id === "s").color, STYLE_PALETTES.industrial.soft);
  assert.equal(out.items.length, 1 + d.rooms[0].add.length);
  assert.ok(out.items.every((i) => i.id));
  assert.equal(m.items.length, 1); // originalul neatins
});
