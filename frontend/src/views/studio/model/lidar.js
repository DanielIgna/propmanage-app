/**
 * Scanare LiDAR (Apple RoomPlan) → pereți, uși, ferestre, camere și mobilier în studio.
 *
 * Intrare: CapturedRoom sau CapturedStructure (JSON exportat de aplicațiile cu RoomPlan) ori aceleași
 * liste extrase din USDZ ({ walls, doors, windows, openings, objects }, fiecare { category, dimensions, transform }).
 * RoomPlan: metri, Y în sus, `transform` = 16 numere coloană-major, `dimensions` = [lățime, înălțime, adâncime].
 * Studio: cm, x = X, y = Z (privit de sus), rot în grade (fața obiectului spre +y local).
 *
 * Curățare: rotire pe axa dominantă, pereți îndreptați la 90°, fețele duble ale peretelui dintre două camere
 * contopite într-un perete cu grosimea reală, pereții în prelungire uniți, colțurile închise.
 */
import { addLevel } from "./levels";

const STRAIGHT = 8; // grade: sub atât peretele se îndreaptă pe axă
const JOIN = 40; // cm: capete mai apropiate de atât se unesc
const DOUBLE = 45; // cm: două fețe paralele mai apropiate de atât = același perete
const WALL_T = 20;

const deg = (r) => (r * 180) / Math.PI;
const rad = (d) => (d * Math.PI) / 180;
const r1 = (v) => Math.round(v);
const catOf = (c) => (typeof c === "string" ? c : c && typeof c === "object" ? Object.keys(c)[0] : null);
const vec3 = (d) => (Array.isArray(d) ? d.flat().map(Number) : d && typeof d === "object" ? [d.x, d.y, d.z].map(Number) : null);
const mat = (t) => {
  const a = Array.isArray(t) ? t.flat(2).map(Number) : null;
  return a && a.length === 16 && a.every(Number.isFinite) ? a : null;
};

/** Un element RoomPlan → cutie în plan (cm). null dacă lipsesc dimensiunile sau transformarea. */
export function toBox(el, type) {
  const t = mat(el?.transform), dim = vec3(el?.dimensions);
  if (!t || !dim || dim.length < 3 || !dim.every(Number.isFinite)) return null;
  const n = Math.hypot(t[0], t[2]) || 1;
  return {
    type, category: catOf(el.category), id: el.identifier ?? null, parent: el.parentIdentifier ?? null,
    w: dim[0] * 100, h: dim[1] * 100, d: dim[2] * 100,
    x: t[12] * 100, y: t[14] * 100, mid: t[13] * 100, ux: t[0] / n, uy: t[2] / n,
  };
}

const LISTS = [["walls", "wall"], ["doors", "door"], ["windows", "window"], ["openings", "opening"], ["objects", "object"]];
const SECTION = { livingRoom: "living", bedroom: "dormitor", bathroom: "baie", kitchen: "bucatarie", diningRoom: "sufragerie" };

function roomBoxes(r) {
  const out = {};
  for (const [k, type] of LISTS) out[k] = (Array.isArray(r?.[k]) ? r[k] : []).map((e) => toBox(e, type)).filter(Boolean);
  out.sections = (Array.isArray(r?.sections) ? r.sections : []).map((s) => {
    const c = vec3(s.center);
    return c ? { label: catOf(s.label), x: c[0] * 100, y: c[2] * 100 } : null;
  }).filter(Boolean);
  return out;
}

/** JSON (obiect sau text) → { rooms: [{ walls, doors, windows, openings, objects, sections }] }. Aruncă la format necunoscut. */
export function parseRoomPlan(input) {
  const data = typeof input === "string" ? JSON.parse(input) : input;
  const list = Array.isArray(data) ? data : Array.isArray(data?.rooms) && data.rooms.length ? data.rooms : [data];
  const rooms = list.map(roomBoxes).filter((r) => r.walls.length);
  if (!rooms.length) throw new Error("Fișierul nu conține pereți scanați (RoomPlan).");
  return { rooms };
}

/* ---------- geometrie de bază ---------- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const len = (a) => Math.hypot(a[0], a[1]);
const rot = (p, a) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
const dirOf = (s) => { const v = sub(s.b, s.a), l = len(v) || 1; return [v[0] / l, v[1] / l]; };

/** Unghiul dominant (mod 90°), ponderat cu lungimea pereților. */
export function dominantAngle(segs) {
  let sx = 0, sy = 0;
  for (const s of segs) {
    const v = sub(s.b, s.a), a = Math.atan2(v[1], v[0]) * 4, l = len(v);
    sx += Math.cos(a) * l; sy += Math.sin(a) * l;
  }
  return Math.atan2(sy, sx) / 4;
}

/** Îndreaptă pe axă pereții aproape orizontali/verticali (capetele primesc aceeași coordonată). */
function straighten(s) {
  const v = sub(s.b, s.a), a = ((deg(Math.atan2(v[1], v[0])) % 180) + 180) % 180;
  if (Math.min(a, 180 - a) < STRAIGHT) { const y = (s.a[1] + s.b[1]) / 2; s.a = [s.a[0], y]; s.b = [s.b[0], y]; }
  else if (Math.abs(a - 90) < STRAIGHT) { const x = (s.a[0] + s.b[0]) / 2; s.a = [x, s.a[1]]; s.b = [x, s.b[1]]; }
  return s;
}

/** Pentru doi pereți paraleli: distanța perpendiculară și suprapunerea în lungul primului. */
function relation(s, o) {
  const d = dirOf(s), d2 = dirOf(o);
  if (Math.abs(dot(d, d2)) < Math.cos(rad(5))) return null;
  const n = [-d[1], d[0]];
  const dist = Math.abs(dot(sub(o.a, s.a), n));
  const L = len(sub(s.b, s.a));
  const ta = dot(sub(o.a, s.a), d), tb = dot(sub(o.b, s.a), d);
  const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(L, Math.max(ta, tb));
  return { dist, overlap: hi - lo, gap: Math.max(Math.min(ta, tb) - L, -Math.max(ta, tb)), ta, tb, d, n, L };
}

/** Fețele duble (perete între două camere) → un perete la mijloc, cu grosimea dintre fețe. Pereții în prelungire se unesc. */
export function mergeWalls(segs) {
  const out = segs.map((s) => ({ ...s, rooms: new Set(s.rooms) }));
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const s = out[i], o = out[j], r = relation(s, o);
      if (!r) continue;
      const shared = [...o.rooms].some((x) => s.rooms.has(x));
      const collinear = r.dist < 6 && r.gap < 15;
      const double = !shared && r.dist >= 6 && r.dist < DOUBLE && r.overlap > Math.min(r.L, len(sub(o.b, o.a))) * 0.5;
      if (!collinear && !double) continue;
      // lungul: reuniunea proiecțiilor; poziția: media ponderată (la fețe duble exact la mijloc)
      const t0 = Math.min(0, r.ta, r.tb), t1 = Math.max(r.L, r.ta, r.tb);
      const off = double ? r.dist / 2 : 0;
      const side = Math.sign(dot(sub(o.a, s.a), r.n)) || 1;
      const base = [s.a[0] + r.n[0] * off * side, s.a[1] + r.n[1] * off * side];
      const a = [base[0] + r.d[0] * t0, base[1] + r.d[1] * t0], b = [base[0] + r.d[0] * t1, base[1] + r.d[1] * t1];
      const t = double ? Math.min(40, Math.max(10, r.dist)) : Math.max(s.t, o.t);
      out[i] = { a, b, h: Math.max(s.h, o.h), t, inner: s.inner && o.inner ? s.inner : null, rooms: new Set([...s.rooms, ...o.rooms]), fixed: s.fixed || o.fixed || double };
      out.splice(j, 1);
      changed = true;
      break outer;
    }
  }
  return out;
}

/** Intersecția dreptelor celor doi pereți (null dacă sunt paraleli). */
function cross(s, o) {
  const d1 = sub(s.b, s.a), d2 = sub(o.b, o.a), den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-6) return null;
  const t = ((o.a[0] - s.a[0]) * d2[1] - (o.a[1] - s.a[1]) * d2[0]) / den;
  return [s.a[0] + d1[0] * t, s.a[1] + d1[1] * t];
}

/** Închide colțurile și joncțiunile în T: capetele aflate la mai puțin de JOIN cm de dreapta altui perete se mută pe ea. */
export function joinCorners(segs) {
  const out = segs.map((s) => ({ ...s, a: [...s.a], b: [...s.b] }));
  for (let i = 0; i < out.length; i++) for (const end of ["a", "b"]) {
    const s = out[i], p = s[end];
    let best = null;
    for (let j = 0; j < out.length; j++) {
      if (j === i) continue;
      const o = out[j], P = cross(s, o);
      if (!P || len(sub(P, p)) > JOIN) continue;
      // P trebuie să fie pe celălalt perete (sau aproape de un capăt al lui)
      const L = len(sub(o.b, o.a)), t = dot(sub(P, o.a), dirOf(o));
      if (t < -JOIN || t > L + JOIN) continue;
      const dd = len(sub(P, p));
      if (!best || dd < best.dd) best = { P, dd, j, t, L };
    }
    if (!best) continue;
    s[end] = best.P;
    // colț în L: și celălalt perete ajunge exact în P
    const o = out[best.j];
    if (best.t < JOIN) o.a = [...best.P]; else if (best.t > best.L - JOIN) o.b = [...best.P];
  }
  return out;
}

/** Contur închis din pereții unei camere (lanț de capete); null dacă nu se închide. */
export function chainLoop(segs) {
  if (segs.length < 3) return null;
  const left = segs.slice(1).map((s) => [s.a, s.b]);
  const pts = [segs[0].a, segs[0].b];
  while (left.length) {
    const end = pts[pts.length - 1];
    let k = -1, flip = false, bd = 30;
    left.forEach(([a, b], i) => {
      const da = len(sub(a, end)), db = len(sub(b, end));
      if (da < bd) { bd = da; k = i; flip = false; }
      if (db < bd) { bd = db; k = i; flip = true; }
    });
    if (k < 0) break;
    const [a, b] = left.splice(k, 1)[0];
    pts.push(flip ? a : b);
  }
  if (left.length || len(sub(pts[pts.length - 1], pts[0])) > 30) return null;
  pts.pop();
  return pts;
}

/** Înfășurătoarea convexă (rezervă când pereții nu formează un contur închis). */
export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && c(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && c(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ---------- mobilier ---------- */
const LABELS = { storage: "Dulap / corp", stairs: "Scară", fireplace: "Șemineu", oven: "Cuptor", stove: "Aragaz", dishwasher: "Mașină de vase" };

/** Categoria RoomPlan + dimensiunile → tipul din catalog. */
export function kindFor(category, w, d, h) {
  switch (category) {
    case "sofa": return w >= 240 && d >= 140 ? "sofa_l" : "sofa";
    case "bed": return w < 130 ? "bed_single" : "bed";
    case "table": return h < 60 ? "table" : "dining";
    case "chair": return "chair";
    case "storage": return h >= 150 ? "wardrobe" : "shelf";
    case "refrigerator": return "fridge";
    case "stove": case "oven": case "dishwasher": return "kitchen";
    case "sink": return "sink";
    case "toilet": return "toilet";
    case "bathtub": return "bathtub";
    case "washerDryer": return "washer";
    case "television": return "tv";
    default: return "box";
  }
}

function guessType(kinds, label) {
  if (label && SECTION[label]) return SECTION[label];
  if (kinds.some((k) => ["toilet", "bathtub", "shower"].includes(k))) return "baie";
  if (kinds.some((k) => ["kitchen", "fridge"].includes(k))) return "bucatarie";
  if (kinds.some((k) => k === "bed" || k === "bed_single")) return "dormitor";
  if (kinds.some((k) => k === "sofa" || k === "sofa_l")) return "living";
  return "alta";
}

const ROOM_NAMES = { living: "Living", sufragerie: "Sufragerie", dormitor: "Dormitor", bucatarie: "Bucătărie", baie: "Baie", alta: "Cameră" };

function windowStyle(w, h, sill) {
  if (sill < 20 && h > 180) return "balcon";
  return w < 90 ? "c1" : w < 150 ? "c2" : "c3";
}

/**
 * Scanarea → elemente de studio (fără id-uri pe camere/obiecte, cu id-uri pe pereți ca să se lege golurile).
 * Întoarce { walls, openings, rooms, items, wallHeight, stats }.
 */
export function scanToStudio(parsed, { newId, margin = 100 } = {}) {
  const all = parsed.rooms;
  // podeaua: cea mai joasă bază de perete
  const floor = Math.min(...all.flatMap((r) => r.walls.map((w) => w.mid - w.h / 2)));
  // segmentele pereților (fața interioară), cu camera de care țin
  let segs = all.flatMap((r, ri) => r.walls.map((w) => {
    const hl = w.w / 2;
    return { a: [w.x - w.ux * hl, w.y - w.uy * hl], b: [w.x + w.ux * hl, w.y + w.uy * hl], h: w.h, t: WALL_T, rooms: [ri], inner: true };
  }));
  const angle = dominantAngle(segs);
  const R = (p) => rot(p, -angle);
  segs = segs.map((s) => straighten({ ...s, a: R(s.a), b: R(s.b) }));

  // centrul fiecărei camere (pentru a împinge fața interioară spre exterior cu jumătate din grosime)
  const centers = all.map((_, ri) => {
    const ps = segs.filter((s) => s.rooms.includes(ri)).flatMap((s) => [s.a, s.b]);
    return [ps.reduce((a, p) => a + p[0], 0) / ps.length, ps.reduce((a, p) => a + p[1], 0) / ps.length];
  });
  let merged = mergeWalls(segs);
  merged = merged.map((s) => {
    if (s.fixed) return s;
    const c = centers[[...s.rooms][0]], d = dirOf(s), n = [-d[1], d[0]];
    const side = Math.sign(dot(sub(s.a, c), n)) || 1;
    const k = (s.t / 2) * side;
    return { ...s, a: [s.a[0] + n[0] * k, s.a[1] + n[1] * k], b: [s.b[0] + n[0] * k, s.b[1] + n[1] * k] };
  });
  merged = joinCorners(merged).filter((s) => len(sub(s.b, s.a)) >= 10);

  // origine: colțul stânga-sus + margine
  const xs = merged.flatMap((s) => [s.a[0], s.b[0]]), ys = merged.flatMap((s) => [s.a[1], s.b[1]]);
  const ox = Math.min(...xs) - margin, oy = Math.min(...ys) - margin;
  const P = (p) => [r1(p[0] - ox), r1(p[1] - oy)];
  const T = (x, y) => P(R([x, y]));

  const walls = merged.map((s) => {
    const [x1, y1] = P(s.a), [x2, y2] = P(s.b);
    return { id: newId(), x1, y1, x2, y2, thickness: r1(s.t), height: r1(s.h), rooms: [...s.rooms] };
  });

  // goluri: proiectate pe cel mai apropiat perete paralel
  const openings = [];
  let lost = 0;
  for (const r of all) for (const o of [...r.doors, ...r.windows, ...r.openings]) {
    const [cx, cy] = T(o.x, o.y), u = rot([o.ux, o.uy], -angle);
    let best = null;
    for (const w of walls) {
      const d = [w.x2 - w.x1, w.y2 - w.y1], L = len(d), dd = [d[0] / L, d[1] / L];
      if (Math.abs(dot(dd, u)) < 0.8) continue;
      const off = dot([cx - w.x1, cy - w.y1], dd), dist = Math.abs(dot([cx - w.x1, cy - w.y1], [-dd[1], dd[0]]));
      if (off < -20 || off > L + 20 || dist > 60) continue;
      if (!best || dist < best.dist) best = { w, off, dist, L };
    }
    if (!best) { lost++; continue; }
    const width = r1(Math.min(o.w, best.L - 10)), height = r1(o.h), bottom = o.mid - o.h / 2 - floor;
    const offset = r1(Math.min(Math.max(best.off, width / 2 + 5), best.L - width / 2 - 5));
    const base = { id: newId(), wall: best.w.id, kind: o.type, offset, width, height };
    if (o.type === "door") openings.push({ ...base, style: width >= 130 ? "dubla" : "plina" });
    else if (o.type === "window") { const sill = Math.max(0, r1(bottom)); openings.push({ ...base, style: windowStyle(width, height, sill), sill }); }
    else openings.push(base);
  }

  // mobilier
  const items = all.map((r, ri) => r.objects.map((o) => {
    const [x, y] = T(o.x, o.y), u = rot([o.ux, o.uy], -angle);
    let a = ((deg(Math.atan2(u[1], u[0])) % 360) + 360) % 360;
    const near = Math.round(a / 90) * 90;
    if (Math.abs(a - near) < 10) a = near % 360;
    const kind = kindFor(o.category, o.w, o.d, o.h);
    const z = Math.max(0, r1(o.mid - o.h / 2 - floor));
    return { ri, kind, label: kind === "box" ? LABELS[o.category] || null : null, x, y, z: z < 5 ? 0 : z, rot: r1(a), w: r1(o.w), d: r1(o.d), h: r1(o.h), color: null };
  })).flat();

  // camere: conturul pereților fiecărei camere (sau înfășurătoarea, dacă nu se închide)
  const rooms = all.map((r, ri) => {
    const own = walls.filter((w) => w.rooms.includes(ri)).map((w) => ({ a: [w.x1, w.y1], b: [w.x2, w.y2] }));
    const pts = chainLoop(own) || hull(own.flatMap((s) => [s.a, s.b]));
    const sec = r.sections.map((s) => ({ ...s, p: T(s.x, s.y) })).find((s) => inPoly(s.p[0], s.p[1], pts)) || r.sections[0];
    const type = guessType(items.filter((it) => it.ri === ri).map((it) => it.kind), sec?.label);
    return { type, points: pts.map(([x, y]) => [r1(x), r1(y)]) };
  }).filter((r) => r.points.length >= 3);
  const count = {};
  for (const r of rooms) {
    count[r.type] = (count[r.type] || 0) + 1;
    const n = rooms.filter((x) => x.type === r.type).length;
    r.name = `${ROOM_NAMES[r.type] || "Cameră"}${n > 1 ? ` ${count[r.type]}` : ""}`;
  }

  const hs = walls.map((w) => w.height).sort((a, b) => a - b);
  return {
    walls: walls.map(({ rooms: _r, ...w }) => w),
    openings,
    rooms,
    items: items.map(({ ri: _ri, ...it }) => it),
    wallHeight: hs[Math.floor(hs.length / 2)] || 260,
    stats: { rooms: rooms.length, walls: walls.length, openings: openings.length, items: items.length, lost, angle: r1(deg(angle)) },
  };
}

/**
 * Pune scanarea în proiect.
 *   mode "level"   – nivel nou (Scanare), proiectul existent rămâne neatins
 *   mode "replace" – înlocuiește pereții, golurile, camerele, mobilierul și instalațiile nivelului activ
 *   mode "beside"  – adaugă lângă planul existent, la dreapta
 */
export function applyLidar(model, scan, { mode = "level", newId }) {
  const withIds = (s, dx = 0) => ({
    walls: s.walls.map((w) => ({ ...w, x1: w.x1 + dx, x2: w.x2 + dx })),
    openings: s.openings,
    rooms: s.rooms.map((r) => ({ ...r, id: newId(), points: r.points.map(([x, y]) => [x + dx, y]) })),
    items: s.items.map((it) => ({ ...it, id: newId(), x: it.x + dx })),
  });
  const settings = { ...(model.settings || {}) };
  if (mode === "replace") {
    const p = withIds(scan);
    return { ...model, ...p, fixtures: [], runs: [], underlay: null, settings: { ...settings, wall_height: scan.wallHeight } };
  }
  if (mode === "beside") {
    const xs = (model.walls || []).flatMap((w) => [+w.x1, +w.x2]).concat((model.items || []).map((i) => +i.x + (+i.w || 0) / 2));
    const minX = Math.min(...scan.walls.flatMap((w) => [w.x1, w.x2]));
    const dx = xs.length ? Math.max(...xs) + 200 - minX : 0;
    const p = withIds(scan, dx);
    const cat = (k) => [...(model[k] || []), ...p[k]];
    return { ...model, walls: cat("walls"), openings: cat("openings"), rooms: cat("rooms"), items: cat("items") };
  }
  const m = addLevel(model, 1, { copyWalls: false, name: "Scanare" });
  if (m === model) throw new Error("Proiectul are deja numărul maxim de niveluri.");
  return { ...m, ...withIds(scan) };
}
