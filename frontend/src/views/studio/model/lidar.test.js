import { test } from "node:test";
import assert from "node:assert/strict";
import { migrateModel } from "./schema";
import { listLevels } from "./levels";
import { parseRoomPlan, scanToStudio, applyLidar, kindFor, dominantAngle, hull } from "./lidar";

// transformare RoomPlan (coloană-major): axa locală x = (cos a, 0, sin a), centru (x, y, z) în metri
const tf = (x, y, z, aDeg = 0) => {
  const a = (aDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, x, y, z, 1];
};
const el = (cat, [w, h, d], [x, y, z], a = 0) => ({ category: { [cat]: {} }, dimensions: [w, h, d], transform: tf(x, y, z, a), identifier: `${cat}-${x}-${z}` });
const wall = (x, z, w, a, h = 2.6) => el("wall", [w, h, 0], [x, h / 2, z], a);

// cameră 4 × 3 m: ușă pe peretele de sud, fereastră pe nord, canapea și pat
const room = (dx = 0) => ({
  walls: [wall(dx + 2, 0, 4, 0), wall(dx + 2, 3, 4, 0), wall(dx, 1.5, 3, 90), wall(dx + 4, 1.5, 3, 90)],
  doors: [el("door", [0.9, 2.1, 0], [dx + 1, 1.05, 3])],
  windows: [el("window", [1.2, 1.4, 0], [dx + 3, 1.6, 0])],
  openings: [],
  objects: [el("sofa", [2.1, 0.8, 0.9], [dx + 2, 0.4, 2.5], 180), el("bed", [1.6, 0.5, 2], [dx + 1, 0.25, 1.2], 90)],
});
const rotate = (r, deg) => {
  const a = (deg * Math.PI) / 180;
  const map = (e) => {
    const t = e.transform, x = t[12], z = t[14];
    const ang = Math.atan2(t[2], t[0]) * 180 / Math.PI + deg;
    return { ...e, transform: tf(x * Math.cos(a) - z * Math.sin(a), t[13], x * Math.sin(a) + z * Math.cos(a), ang) };
  };
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.map(map) : v]));
};
const ids = () => { let n = 0; return () => `id${++n}`; };

test("parseRoomPlan: CapturedRoom, text și CapturedStructure", () => {
  const p = parseRoomPlan(room());
  assert.equal(p.rooms.length, 1);
  const w = p.rooms[0].walls[0];
  assert.deepEqual([w.w, w.h, w.x, w.y, w.mid], [400, 260, 200, 0, 130]);
  assert.equal(p.rooms[0].objects[0].category, "sofa");
  assert.equal(parseRoomPlan(JSON.stringify({ rooms: [room(), room(5)] })).rooms.length, 2);
  assert.throws(() => parseRoomPlan({ walls: [] }), /pereți/);
});

test("scanToStudio: pereți în cm, colțuri închise, goluri pe perete", () => {
  const s = scanToStudio(parseRoomPlan(room()), { newId: ids() });
  assert.equal(s.walls.length, 4);
  assert.equal(s.wallHeight, 260);
  for (const w of s.walls) assert.ok(w.x1 === w.x2 || w.y1 === w.y2, "pe axă");
  // fața interioară e la 400 × 300, deci axa peretelui (gros 20) la 420 × 320
  const L = s.walls.map((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1)).sort((a, b) => a - b);
  assert.deepEqual(L, [320, 320, 420, 420]);
  // fiecare capăt se întâlnește cu alt perete
  const ends = s.walls.flatMap((w) => [`${w.x1},${w.y1}`, `${w.x2},${w.y2}`]);
  for (const e of ends) assert.equal(ends.filter((x) => x === e).length, 2, e);
  const door = s.openings.find((o) => o.kind === "door"), win = s.openings.find((o) => o.kind === "window");
  assert.equal(door.width, 90);
  assert.equal(door.style, "plina");
  assert.equal(win.sill, 90);
  assert.equal(win.style, "c2");
  const dw = s.walls.find((w) => w.id === door.wall);
  assert.equal(dw.y1, dw.y2);
  assert.ok(dw.y1 > s.walls.find((w) => w.id === win.wall).y1, "ușa pe sud, fereastra pe nord");
});

test("scanToStudio: mobilier recunoscut și camera numită după el", () => {
  const s = scanToStudio(parseRoomPlan(room()), { newId: ids() });
  const sofa = s.items.find((i) => i.kind === "sofa"), bed = s.items.find((i) => i.kind === "bed");
  assert.ok(sofa && bed);
  assert.deepEqual([sofa.w, sofa.d, sofa.h, sofa.z], [210, 90, 80, 0]);
  assert.equal(sofa.rot, 180);
  assert.equal(bed.rot, 90);
  assert.equal(s.rooms.length, 1);
  assert.equal(s.rooms[0].type, "dormitor");
  assert.equal(s.rooms[0].points.length, 4);
});

test("curățare: scanarea rotită iese pe axe, cu aceleași dimensiuni", () => {
  const s = scanToStudio(parseRoomPlan(rotate(room(), 23)), { newId: ids() });
  assert.equal(s.stats.angle, 23);
  for (const w of s.walls) assert.ok(w.x1 === w.x2 || w.y1 === w.y2);
  const L = s.walls.map((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1)).sort((a, b) => a - b);
  assert.deepEqual(L, [320, 320, 420, 420]);
  assert.equal(s.items.find((i) => i.kind === "sofa").rot % 90, 0);
});

test("curățare: pereții aproape drepți se îndreaptă", () => {
  const r = room();
  r.walls[3] = wall(4.02, 1.5, 3, 93); // 3° abatere
  const s = scanToStudio(parseRoomPlan(r), { newId: ids() });
  for (const w of s.walls) assert.ok(w.x1 === w.x2 || w.y1 === w.y2);
});

test("curățare: peretele dintre două camere scanat din ambele părți devine unul, cu grosimea reală", () => {
  const s = scanToStudio(parseRoomPlan({ rooms: [room(0), room(4.2)] }), { newId: ids() });
  const shared = s.walls.filter((w) => w.x1 === w.x2 && Math.abs(w.thickness - 20) < 1 && w.y2 !== w.y1);
  const mid = s.walls.filter((w) => w.x1 === w.x2).map((w) => w.x1).sort((a, b) => a - b);
  assert.equal(mid.length, 3, "vest, comun, est");
  assert.ok(shared.length >= 1);
  assert.equal(s.walls.length, 7);
  assert.equal(s.rooms.length, 2);
  assert.ok(s.rooms.every((r) => r.points.length >= 4));
});

test("kindFor: categorii RoomPlan → catalog", () => {
  assert.equal(kindFor("storage", 100, 60, 200), "wardrobe");
  assert.equal(kindFor("storage", 100, 40, 90), "shelf");
  assert.equal(kindFor("bed", 90, 200, 50), "bed_single");
  assert.equal(kindFor("table", 160, 90, 75), "dining");
  assert.equal(kindFor("refrigerator", 60, 60, 180), "fridge");
  assert.equal(kindFor("fireplace", 100, 40, 100), "box");
});

test("dominantAngle și hull", () => {
  const a = dominantAngle([{ a: [0, 0], b: [100, 0] }, { a: [0, 0], b: [0, 50] }]);
  assert.ok(Math.abs(a) < 1e-9);
  assert.equal(hull([[0, 0], [10, 0], [5, 5], [10, 10], [0, 10]]).length, 4);
});

test("applyLidar: nivel nou, înlocuire, alături", () => {
  const scan = scanToStudio(parseRoomPlan(room()), { newId: ids() });
  const base = migrateModel({ walls: [{ id: "w", x1: 0, y1: 0, x2: 300, y2: 0, thickness: 20, height: 260 }], items: [{ id: "i", kind: "box", x: 50, y: 50, w: 40, d: 40, h: 40 }] });
  const newId = ids();

  const lv = applyLidar(base, scan, { mode: "level", newId });
  assert.equal(lv.walls.length, 4);
  assert.equal(listLevels(lv).length, 2);
  assert.equal(lv.level.name, "Scanare");
  assert.ok(lv.items.every((i) => i.id) && lv.rooms.every((r) => r.id));

  const rp = applyLidar(base, scan, { mode: "replace", newId });
  assert.equal(rp.walls.length, 4);
  assert.ok(!rp.items.some((i) => i.id === "i"));
  assert.equal(rp.settings.wall_height, 260);

  const bs = applyLidar(base, scan, { mode: "beside", newId });
  assert.equal(bs.walls.length, 5);
  const minX = Math.min(...bs.walls.filter((w) => w.id !== "w").flatMap((w) => [w.x1, w.x2]));
  assert.ok(minX >= 500, `alături: ${minX}`);
  assert.equal(base.walls.length, 1); // originalul neatins
});
