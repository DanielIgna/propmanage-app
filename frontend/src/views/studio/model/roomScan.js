// Poza camerei → mobilier așezat în camera din plan (funcții pure, testabile).
// Cadrul pozei: privești spre peretele „din față” (back); u = stânga→dreapta, v = lângă cameră→la peretele din față.
import { roomFaces, wallFrame } from "./geometry";
import { applyMaterial } from "./customMaterial";

const GAP = 2; // cm între obiect și perete
const DOOR_CLEAR = 80; // zona de deschidere a ușii, în cameră

/** Fața opusă ușii: de acolo se fac de obicei pozele (stai în ușă și privești camera). */
export function defaultFacing(faces) {
  if (!faces.length) return 0;
  return faces.length >= 4 ? 2 : faces.length - 1;
}

/** Cadrul camerei privit spre fața `faceIdx`: origine, axa dreapta, axa adâncime, limitele camerei în cadru. */
export function viewFrame(model, room, faceIdx) {
  const faces = roomFaces(model, room);
  const f = faces[faceIdx] || faces[0];
  if (!f) return null;
  const ex = f.p2[0] - f.p1[0], ey = f.p2[1] - f.p1[1];
  const len = Math.hypot(ex, ey) || 1;
  const inx = -ey / len, iny = ex / len; // normala spre interior
  const fwd = [-inx, -iny]; // privirea, spre peretele din față
  const right = [-fwd[1], fwd[0]];
  const o = f.p1;
  const toS = (p) => (p[0] - o[0]) * right[0] + (p[1] - o[1]) * right[1];
  const toT = (p) => (p[0] - o[0]) * fwd[0] + (p[1] - o[1]) * fwd[1];
  const pts = room.points.map((p) => [+p[0], +p[1]]);
  const ss = pts.map(toS), ts = pts.map(toT);
  // punctele camerei sunt pe axa pereților: fața interioară e la jumătate de grosime spre interior
  const wallIds = new Set(faces.map((x) => x.wall).filter(Boolean));
  const th = (model.walls || []).filter((w) => wallIds.has(w.id)).map((w) => +w.thickness || 20);
  const ins = th.length ? Math.max(...th) / 2 : 0;
  return {
    faces, face: f, o, right, fwd, toS, toT,
    smin: Math.min(...ss) + ins, smax: Math.max(...ss) - ins, tmin: Math.min(...ts) + ins, tmax: Math.max(...ts) - ins,
    toWorld: (s, t) => [o[0] + s * right[0] + t * fwd[0], o[1] + s * right[1] + t * fwd[1]],
  };
}

/** Rotația (grade) pentru un obiect cu spatele spre direcția b (spatele e latura -y locală). */
export const rotForBack = (b) => Math.round((Math.atan2(b[0], -b[1]) * 180) / Math.PI);

const overlap = (a, b) => a.s0 < b.s1 && b.s0 < a.s1 && a.t0 < b.t1 && b.t0 < a.t1;
const rectAt = (s, t, ws, wt) => ({ s0: s - ws / 2, s1: s + ws / 2, t0: t - wt / 2, t1: t + wt / 2 });
const clamp = (x, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, x)));

/** Obstacole în cadru: ușile camerei (cu zona de deschidere) și mobilierul care rămâne. */
function obstacles(model, fr, keepItems) {
  const out = [];
  for (const o of model.openings || []) {
    if (o.kind !== "door") continue;
    const w = (model.walls || []).find((x) => x.id === o.wall);
    if (!w) continue;
    const f = wallFrame(w);
    const c = [w.x1 + f.ux * o.offset, w.y1 + f.uy * o.offset];
    const s = fr.toS(c), t = fr.toT(c);
    if (s < fr.smin - 30 || s > fr.smax + 30 || t < fr.tmin - 30 || t > fr.tmax + 30) continue;
    const along = Math.abs(f.ux * fr.right[0] + f.uy * fr.right[1]) > 0.7; // ușa pe un perete paralel cu axa s
    const ww = (+o.width || 90) + 20;
    out.push(along ? rectAt(s, t, ww, DOOR_CLEAR * 2) : rectAt(s, t, DOOR_CLEAR * 2, ww));
  }
  for (const it of keepItems) {
    if (it.kind === "rug") continue;
    const s = fr.toS([it.x, it.y]), t = fr.toT([it.x, it.y]);
    const r = Math.max(it.w, it.d) * 0.5;
    out.push(rectAt(s, t, r * 1.6, r * 1.6));
  }
  return out;
}

/** Caută cea mai apropiată poziție liberă pe axa dată (alunecă de-a lungul peretelui). */
function slide(base, lo, hi, free) {
  if (free(base)) return base;
  for (let d = 10; d <= hi - lo + 10; d += 10) {
    for (const sg of [1, -1]) {
      const v = base + sg * d;
      if (v >= lo && v <= hi && free(v)) return v;
    }
  }
  return null;
}

/**
 * Așază obiectele recunoscute în cameră.
 * objs: [{kind, label, against, u, v, w, d, h, color}]; keepItems: mobilierul care rămâne (pentru coliziuni).
 * Întoarce {items, skipped}: items noi (fără id), skipped = obiectele care nu au încăput.
 */
export function placeScan(model, room, faceIdx, objs, { keepItems = [] } = {}) {
  const fr = viewFrame(model, room, faceIdx);
  if (!fr) return { items: [], skipped: objs.slice() };
  const { smin, smax, tmin, tmax } = fr;
  const blocked = obstacles(model, fr, keepItems);
  const items = [], skipped = [];
  // întâi cele lipite de pereți și cele mari, apoi restul; covoarele la final, fără coliziuni
  const order = objs.map((o, i) => ({ o, i })).sort((a, b) =>
    (a.o.kind === "rug") - (b.o.kind === "rug") || (a.o.against === "none") - (b.o.against === "none") || b.o.w * b.o.d - a.o.w * a.o.d);
  for (const { o } of order) {
    const w = Math.max(10, +o.w || 60), d = Math.max(1, +o.d || 60);
    const u = clamp(+o.u, 0, 1), v = clamp(+o.v, 0, 1);
    let s, t, ws, wt, back;
    if (o.against === "back") {
      ws = w; wt = d; back = fr.fwd; t = tmax - GAP - d / 2; s = smin + u * (smax - smin);
    } else if (o.against === "left") {
      ws = d; wt = w; back = fr.right.map((x) => -x); s = smin + GAP + d / 2; t = tmin + v * (tmax - tmin);
    } else if (o.against === "right") {
      ws = d; wt = w; back = fr.right; s = smax - GAP - d / 2; t = tmin + v * (tmax - tmin);
    } else {
      ws = w; wt = d; back = fr.fwd; s = smin + u * (smax - smin); t = tmin + v * (tmax - tmin);
    }
    const sLo = smin + ws / 2 + GAP, sHi = smax - ws / 2 - GAP, tLo = tmin + wt / 2 + GAP, tHi = tmax - wt / 2 - GAP;
    s = clamp(s, sLo, sHi); t = clamp(t, tLo, tHi);
    if (o.kind !== "rug") {
      const freeAt = (ss, tt) => !blocked.some((b) => overlap(rectAt(ss, tt, ws, wt), b));
      // pe peretele din față / liber alunecă pe s; pe pereții laterali pe t
      const alongT = o.against === "left" || o.against === "right";
      let hit = alongT ? slide(t, tLo, tHi, (x) => freeAt(s, x)) : slide(s, sLo, sHi, (x) => freeAt(x, t));
      if (hit == null) { skipped.push(o); continue; }
      if (alongT) t = hit; else s = hit;
      blocked.push(rectAt(s, t, ws, wt));
    }
    const [x, y] = fr.toWorld(s, t);
    items.push({
      kind: o.kind, label: o.label || null, x: Math.round(x), y: Math.round(y), z: 0, rot: rotForBack(back),
      w: Math.round(w), d: Math.round(d), h: Math.round(+o.h || 80), color: o.color || null,
    });
  }
  return { items, skipped };
}

/** Punct în poligon (ray casting). */
export function inPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Mobilierul din cameră (centrul în poligon). */
export const itemsInRoom = (model, room) => (model.items || []).filter((it) => inPolygon(+it.x, +it.y, room.points || []));

/** Unește rezultatele din mai multe poze: același tip la mai puțin de 60 cm = același obiect. */
export function mergeItems(lists) {
  const out = [];
  for (const it of lists.flat()) {
    if (out.some((x) => x.kind === it.kind && Math.hypot(x.x - it.x, x.y - it.y) < 60)) continue;
    out.push(it);
  }
  return out;
}

/**
 * Pune rezultatul în model: opțional scoate mobilierul vechi din cameră, adaugă obiectele noi (cu id),
 * aplică pardoseala pe cameră și finisajul pe fețele pereților camerei.
 */
export function applyScan(model, room, { items, replace = false, floor = null, wall = null, newId }) {
  const old = new Set(replace ? itemsInRoom(model, room).filter((it) => !it.locked).map((it) => it.id) : []);
  const next = { ...model, items: [...(model.items || []).filter((it) => !old.has(it.id)), ...items.map((it) => ({ ...it, id: newId() }))] };
  let out = next;
  if (floor) out = applyMaterial(out, { key: floor, target: "floor", scope: "room", room });
  if (wall) out = applyMaterial(out, { key: wall, target: "wall", scope: "room", room });
  return out;
}
