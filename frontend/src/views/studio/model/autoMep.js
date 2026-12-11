/**
 * Generatoare de instalații „cap-coadă” (funcții pure, fără React):
 *  - încălzire în pardoseală: serpentine dese (pas 15 cm) pe fiecare cameră, din distribuitor,
 *    împărțite în circuite de max. ~90 m (cum se proiectează în practică);
 *  - ventilație cu recuperare: guri de refulare în camerele „uscate”, de absorbție în cele umede,
 *    tubulatură radială prin tavanul fals din recuperator + priza de aer proaspăt și evacuarea afară;
 *  - electric: împărțire pe circuite + cabluri prin tavan cu coborâri la fiecare punct (circuits.js).
 * Elementele generate poartă `gen`, ca o nouă generare să le înlocuiască fără să atingă ce e desenat de mână.
 */
import { makeFixture, makeRun } from "./schema";
import { autoAssign, routeAll } from "./circuits";

const arr = (v) => (Array.isArray(v) ? v : []);
const r1 = (v) => Math.round(v * 10) / 10;
/** Cota țevilor de pardoseală: în șapă, sub finisaj (vizibile doar în Raze X). */
export const SCREED_Z = -2.5;
export const LOOP_MAX_CM = 9000;

const WET = /baie|bucat|wc|toalet|dus|spalat|spălăt|bucăt/i;
const NO_VENT = /hol|holl|debara|cămar|camar|scar|scăr|hall|antreu|depozit/i;
const roomText = (r) => `${r.type || ""} ${r.name || ""}`;
export const isWet = (r) => WET.test(roomText(r));
export const needsVent = (r) => !NO_VENT.test(roomText(r));

function bbox(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
function centroidOf(pts) {
  const b = bbox(pts);
  return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
}

/** Intervalul cel mai lung al dreptei y=c în poligon (x-uri), sau null. */
function scan(pts, c) {
  const xs = [];
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    if ((y1 <= c && y2 > c) || (y2 <= c && y1 > c)) xs.push(x1 + ((c - y1) / (y2 - y1)) * (x2 - x1));
  }
  xs.sort((a, b) => a - b);
  let best = null;
  for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best[1] - best[0]) best = [xs[i], xs[i + 1]];
  return best;
}

/**
 * Liniile serpentinei într-o cameră: paralele cu latura lungă, la `spacing` cm, retrase `edge` cm de la pereți.
 * Întoarce [{a:[x,y], b:[x,y]}] în ordine, deja alternate (dus-întors).
 */
export function serpentineLines(points, spacing = 15, edge = 10) {
  const b = bbox(points);
  const horiz = b.maxX - b.minX >= b.maxY - b.minY; // linii pe X când camera e lată
  const P = horiz ? points : points.map(([x, y]) => [y, x]);
  const lo = horiz ? b.minY : b.minX, hi = horiz ? b.maxY : b.maxX;
  const out = [];
  for (let c = lo + edge; c <= hi - edge + 0.01; c += spacing) {
    const iv = scan(P, c);
    if (!iv || iv[1] - iv[0] < 2 * edge + 5) continue;
    let [x1, x2] = [iv[0] + edge, iv[1] - edge];
    if (out.length % 2) [x1, x2] = [x2, x1];
    const A = horiz ? [x1, c] : [c, x1], B = horiz ? [x2, c] : [c, x2];
    out.push({ a: A.map(r1), b: B.map(r1) });
  }
  return out;
}

const segLen = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

/** Traseu ortogonal la cota z între două puncte (X apoi Y). */
const ortho = (a, b, z) => [[a[0], a[1], z], [b[0], a[1], z], [b[0], b[1], z]];

function dedupe(pts) {
  const out = [];
  for (const p of pts.map((q) => q.map(r1))) {
    const l = out[out.length - 1];
    if (!l || l[0] !== p[0] || l[1] !== p[1] || l[2] !== p[2]) out.push(p);
  }
  return out;
}

/**
 * Încălzire în pardoseală pe toate camerele. Are nevoie de un distribuitor pe plan.
 * Întoarce { model, error, loops }.
 */
export function floorHeating(model, { spacing = 15, edge = 10 } = {}) {
  const dist = arr(model.fixtures).find((f) => f.type === "distribuitor");
  if (!dist) return { model, error: "Pune întâi distribuitorul pentru încălzirea în pardoseală.", loops: 0 };
  const runs = [];
  let n = 0;
  for (const room of arr(model.rooms)) {
    if (arr(room.points).length < 3) continue;
    const lines = serpentineLines(room.points, spacing, edge);
    if (!lines.length) continue;
    // începe din capătul cel mai apropiat de distribuitor
    const d0 = segLen(lines[0].a, [dist.x, dist.y]), d1 = segLen(lines[lines.length - 1].a, [dist.x, dist.y]);
    if (d1 < d0) lines.reverse();
    // împarte în circuite de max. LOOP_MAX_CM (inclusiv racordurile)
    const groups = [];
    let cur = [], len = 0;
    for (const l of lines) {
      const add = segLen(l.a, l.b) + spacing;
      if (cur.length && len + add > LOOP_MAX_CM * 0.8) { groups.push(cur); cur = []; len = 0; }
      cur.push(l); len += add;
    }
    if (cur.length) groups.push(cur);
    groups.forEach((g, gi) => {
      n += 1;
      const off = (n - 1) * 3; // racordurile intră în distribuitor una lângă alta
      const port = [dist.x + off - 15, dist.y];
      const first = g[0].a, lastL = g[g.length - 1], last = lastL.b;
      const z = SCREED_Z;
      // returul iese pe lângă capetele serpentinei (la edge/2 de perete), nu peste ea
      const horiz = lastL.a[1] === lastL.b[1];
      const v = horiz ? Math.sign(lastL.b[0] - lastL.a[0]) : Math.sign(lastL.b[1] - lastL.a[1]);
      const e = horiz ? [last[0] + v * edge / 2, last[1]] : [last[0], last[1] + v * edge / 2];
      const back = [port[0] + 1.5, port[1]];
      const ret = horiz ? [[e[0], e[1], z], [e[0], back[1], z], [back[0], back[1], z]] : [[e[0], e[1], z], [back[0], e[1], z], [back[0], back[1], z]];
      const pts = dedupe([
        [port[0], port[1], dist.z ?? 30], [port[0], port[1], z],
        ...ortho(port, first, z),
        ...g.flatMap((l) => [[l.a[0], l.a[1], z], [l.b[0], l.b[1], z]]),
        // returul merge pe lângă perete, înapoi la distribuitor
        ...ret, [back[0], back[1], dist.z ?? 30],
      ]);
      const total = g.reduce((s, l) => s + segLen(l.a, l.b), 0);
      runs.push(makeRun("incalzire_pardoseala", pts, {
        gen: "ip", auto: true, from: dist.id, room: room.id, circuit: `IP${n}`,
        label: `${room.name || "Cameră"}${groups.length > 1 ? ` ${gi + 1}` : ""} · pas ${spacing} cm · ~${Math.round(total / 100)} m`,
      }));
    });
  }
  const kept = arr(model.runs).filter((r) => r.gen !== "ip");
  return { model: { ...model, runs: [...kept, ...runs] }, error: null, loops: runs.length };
}

/** Cel mai apropiat punct de pe pereții cu ferestre (fațadă); altfel de pe conturul planului. */
function facadePoint(model, p) {
  const winWalls = new Set(arr(model.openings).filter((o) => o.kind === "window").map((o) => o.wall));
  let walls = arr(model.walls).filter((w) => winWalls.has(w.id));
  if (!walls.length) walls = arr(model.walls);
  let best = null;
  for (const w of walls) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0.1, Math.min(0.9, ((p[0] - w.x1) * dx + (p[1] - w.y1) * dy) / L2));
    const q = [w.x1 + t * dx, w.y1 + t * dy];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!best || d < best.d) best = { d, q };
  }
  return best?.q || p;
}

/**
 * Ventilație mecanică cu recuperare de căldură. Are nevoie de un recuperator pe plan.
 * Gurile existente se păstrează; lipsă → se pun automat (refulare în camere, absorbție în baie/bucătărie).
 * Întoarce { model, error, ducts }.
 */
export function ventilation(model) {
  const rec = arr(model.fixtures).find((f) => f.type === "recuperator");
  if (!rec) return { model, error: "Pune întâi recuperatorul de căldură (în tavanul fals).", ducts: 0 };
  const h = +model.settings?.wall_height || 260;
  const zone = h - 15;
  const fixtures = arr(model.fixtures).filter((f) => f.gen !== "vmc");
  const lamps = fixtures.filter((f) => f.type === "lampa");
  const grilles = fixtures.filter((f) => f.type === "gura_refulare" || f.type === "gura_absorbtie");
  const added = [];
  for (const room of arr(model.rooms)) {
    if (arr(room.points).length < 3 || !needsVent(room)) continue;
    const b = bbox(room.points);
    const inRoom = (f) => f.x > b.minX && f.x < b.maxX && f.y > b.minY && f.y < b.maxY;
    if (grilles.some(inRoom)) continue;
    let [x, y] = centroidOf(room.points);
    // nu sub corpul de iluminat: se mută spre fereastră / latura lungă
    if (lamps.some((l) => Math.hypot(l.x - x, l.y - y) < 45)) {
      if (b.maxX - b.minX >= b.maxY - b.minY) x += Math.min(80, (b.maxX - b.minX) / 4); else y += Math.min(80, (b.maxY - b.minY) / 4);
    }
    added.push(makeFixture(isWet(room) ? "gura_absorbtie" : "gura_refulare", r1(x), r1(y), { gen: "vmc", room: room.id }));
  }
  const all = [...grilles, ...added];
  const runs = [];
  all.forEach((g, i) => {
    const off = (i - (all.length - 1) / 2) * 9; // tuburi radiale Ø75, unul lângă altul la ieșirea din plenum
    const z = zone - (i % 2) * 9;
    const s = [rec.x + off, rec.y];
    runs.push(makeRun("tubulatura", dedupe([
      [s[0], s[1], (rec.z ?? 230) + 15], [s[0], s[1], z], [s[0], g.y, z], [g.x, g.y, z], [g.x, g.y, g.z ?? 250],
    ]), { gen: "vmc", auto: true, diameter: 7.5, from: rec.id, to: g.id, label: g.type === "gura_absorbtie" ? "Aer viciat Ø75" : "Aer proaspăt Ø75" }));
  });
  // priza de aer proaspăt și evacuarea: două tuburi Ø160 spre fațadă, la 40 cm unul de altul
  const out = facadePoint(model, [rec.x, rec.y]);
  [-20, 20].forEach((dy, k) => {
    const vert = Math.abs(out[0] - rec.x) < Math.abs(out[1] - rec.y);
    const a = vert ? [rec.x + dy, rec.y] : [rec.x, rec.y + dy];
    const b = vert ? [rec.x + dy, out[1]] : [out[0], rec.y + dy];
    runs.push(makeRun("tubulatura", dedupe([[a[0], a[1], (rec.z ?? 230) + 15], [b[0], b[1], (rec.z ?? 230) + 15]]),
      { gen: "vmc", auto: true, diameter: 16, from: rec.id, label: k ? "Evacuare aer Ø160" : "Priză aer proaspăt Ø160" }));
  });
  const keptRuns = arr(model.runs).filter((r) => r.gen !== "vmc");
  return { model: { ...model, fixtures: [...fixtures, ...added], runs: [...keptRuns, ...runs] }, error: null, ducts: runs.length };
}

/** Electric cap-coadă: puncte pe circuite + cabluri prin tavan din tablou, cu coborâri la fiecare punct. */
export function electric(model) {
  const manual = arr(model.runs).filter((r) => r.type === "cablu" && !r.auto && !r.circuit);
  // cablurile desenate de mână fără circuit (schițe) se înlocuiesc cu traseul complet
  const m0 = { ...model, runs: arr(model.runs).filter((r) => !manual.includes(r)) };
  return routeAll(autoAssign(m0));
}

/** Toate trei, în ordine; prima eroare oprește. Întoarce { model, errors }. */
export function autoMep(model, which = ["electric", "incalzire", "hvac"]) {
  const fns = { electric, incalzire: floorHeating, hvac: ventilation };
  let m = model;
  const errors = [];
  for (const k of which) {
    const r = fns[k](m);
    if (r.error) errors.push(r.error); else m = r.model;
  }
  return { model: m, errors };
}
