/**
 * Verificarea conflictelor dintre instalații: trasee care se ating sau sunt prea aproape,
 * puncte electrice lângă apă sau gaz, trasee și puncte în golul ușilor și ferestrelor.
 * Distanțele sunt valori orientative uzuale; nu înlocuiesc verificarea unui proiectant.
 */
import { ELEMENT_TYPES, RUN_Z } from "./schema";
import { wallLen, projectOnWall } from "../studioLib";

const arr = (v) => (Array.isArray(v) ? v : []);
const disc = (t) => ELEMENT_TYPES[t]?.discipline;
const label = (t) => ELEMENT_TYPES[t]?.label || t;

const HOT = new Set(["teava_calda", "teava_tur", "teava_retur", "incalzire_pardoseala"]);
const ELECTRIC_POINTS = new Set(["priza", "priza_dubla", "intrerupator", "doza", "tablou"]);
const WATER_POINTS = new Set(["apa_rece", "apa_calda", "scurgere", "sifon_pardoseala"]);
const GAS_POINTS = new Set(["contor_gaz", "robinet_gaz", "racord_aragaz"]);

/** Distanța liberă minimă (cm) între două trasee; 0 = doar să nu se atingă. */
export function runClearance(a, b) {
  const pair = (x, y) => (a === x && b === y) || (a === y && b === x);
  const other = a === "cablu" ? b : b === "cablu" ? a : null;
  if (a === "teava_gaz" || b === "teava_gaz") return other ? 10 : 5;
  if (other) return HOT.has(other) ? 10 : disc(other) === "apa" || disc(other) === "canalizare" || other === "condens" ? 5 : 0;
  if (pair("teava_rece", "teava_calda")) return 2;
  return 0;
}

/** Distanța minimă între două segmente 3D și punctul de mijloc al celei mai apropiate perechi. */
export function segDist(p1, q1, p2, q2) {
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  let s, t;
  if (a < 1e-9 && e < 1e-9) { s = 0; t = 0; }
  else if (a < 1e-9) { s = 0; t = clamp(f / e); }
  else {
    const c = dot(d1, r);
    if (e < 1e-9) { t = 0; s = clamp(-c / a); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-9 ? clamp((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
    }
  }
  const c1 = p1.map((v, i) => v + d1[i] * s), c2 = p2.map((v, i) => v + d2[i] * t);
  return { d: Math.hypot(...sub(c1, c2)), at: c1.map((v, i) => (v + c2[i]) / 2) };
}

/** Punctele 3D ale unui traseu (z implicit după tip). */
export const pts3 = (r) => arr(r.points).map((p) => [p[0], p[1], p[2] ?? RUN_Z[r.type] ?? 0]);

/** Golurile (uși, ferestre) ca dreptunghiuri verticale pe perete. */
function openingBoxes(model) {
  const H = +model.settings?.wall_height || 260;
  return arr(model.openings).map((o) => {
    const w = arr(model.walls).find((x) => x.id === o.wall);
    if (!w || !(wallLen(w) > 0)) return null;
    const sill = o.kind === "window" ? +o.sill || 0 : 0;
    return { o, w, a: o.offset - o.width / 2, b: o.offset + o.width / 2, z0: sill, z1: Math.min(w.height || H, sill + (+o.height || 210)), half: (w.thickness || 20) / 2 };
  }).filter(Boolean);
}

const inBox = (box, x, y, z, reach) => {
  const p = projectOnWall(x, y, box.w);
  return p.t >= 0 && p.t <= 1 && p.dist <= box.half + reach && p.offset > box.a + 1 && p.offset < box.b - 1 && z > box.z0 + 1 && z < box.z1 - 1;
};
const openingName = (o) => (o.kind === "window" ? "fereastra" : o.kind === "door" ? "ușa" : "golul");

/**
 * Toate conflictele modelului: [{ id, level: "error"|"warn", msg, a, b?, at: [x,y,z] }],
 * unde a/b sunt { type, id } pentru selecție. Doar elementele de pe nivelul curent.
 */
export function findClashes(model) {
  const out = [];
  const add = (level, msg, a, b, at) => out.push({ id: `${a.id}|${b?.id || ""}|${out.length}`, level, msg, a, b, at: at.map((v) => Math.round(v)) });
  const runs = arr(model.runs).filter((r) => arr(r.points).length >= 2);
  const fixtures = arr(model.fixtures);

  // 1. traseu – traseu (discipline diferite; cablu – cablu nu)
  const segs = runs.map((r) => { const p = pts3(r); return p.slice(1).map((q, i) => [p[i], q]); });
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const A = runs[i], B = runs[j];
    if (A.type === B.type) continue; // aceeași rețea: ramificații, nu conflicte
    const need = runClearance(A.type, B.type);
    const rr = ((+A.diameter || 0) + (+B.diameter || 0)) / 2;
    let best = null;
    for (const [p1, q1] of segs[i]) for (const [p2, q2] of segs[j]) {
      const s = segDist(p1, q1, p2, q2);
      if (!best || s.d < best.d) best = s;
    }
    if (!best) continue;
    const gap = best.d - rr;
    const ra = { type: "run", id: A.id }, rb = { type: "run", id: B.id };
    if (gap < 0.5) add("error", `${label(A.type)} se atinge de ${label(B.type).toLowerCase()}.`, ra, rb, best.at);
    else if (gap < need) add("warn", `${label(A.type)} la ${gap.toFixed(0)} cm de ${label(B.type).toLowerCase()} (minim ${need} cm).`, ra, rb, best.at);
  }

  // 2. puncte electrice lângă apă sau gaz (distanță pe orizontală)
  for (const e of fixtures.filter((f) => ELECTRIC_POINTS.has(f.type))) {
    for (const w of fixtures.filter((f) => WATER_POINTS.has(f.type) || GAS_POINTS.has(f.type))) {
      const need = GAS_POINTS.has(w.type) ? (e.type === "tablou" ? 100 : 50) : 60;
      const d = Math.hypot(e.x - w.x, e.y - w.y);
      if (d < need) add(GAS_POINTS.has(w.type) ? "error" : "warn", `${label(e.type)} la ${d.toFixed(0)} cm de ${label(w.type).toLowerCase()} (minim ${need} cm).`,
        { type: "fixture", id: e.id }, { type: "fixture", id: w.id }, [(e.x + w.x) / 2, (e.y + w.y) / 2, e.z ?? 0]);
    }
  }

  // 3. puncte suprapuse (aceeași poziție, tipuri diferite)
  for (let i = 0; i < fixtures.length; i++) for (let j = i + 1; j < fixtures.length; j++) {
    const A = fixtures[i], B = fixtures[j];
    const ov = (k, dim) => Math.abs((A[k] ?? 0) - (B[k] ?? 0)) < ((+A[dim] || 0) + (+B[dim] || 0)) / 2;
    if (ov("x", "w") && ov("y", "d") && Math.abs(((A.z ?? 0) + (A.h || 0) / 2) - ((B.z ?? 0) + (B.h || 0) / 2)) < ((A.h || 0) + (B.h || 0)) / 2) {
      add("error", `${label(A.type)} se suprapune cu ${label(B.type).toLowerCase()}.`, { type: "fixture", id: A.id }, { type: "fixture", id: B.id }, [A.x, A.y, A.z ?? 0]);
    }
  }

  // 4. trasee și puncte în golul ușilor / ferestrelor
  const boxes = openingBoxes(model);
  if (boxes.length) {
    for (const r of runs) {
      const p = pts3(r);
      let hit = null;
      for (let i = 1; i < p.length && !hit; i++) {
        const n = Math.max(1, Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]) / 5));
        for (let k = 0; k <= n && !hit; k++) {
          const q = p[i - 1].map((v, c) => v + ((p[i][c] - v) * k) / n);
          const b = boxes.find((bx) => inBox(bx, q[0], q[1], q[2], (+r.diameter || 0) / 2 + 5));
          if (b) hit = { b, q };
        }
      }
      if (hit) add("error", `${label(r.type)} trece prin ${openingName(hit.b.o)}.`, { type: "run", id: r.id }, { type: "opening", id: hit.b.o.id }, hit.q);
    }
    for (const f of fixtures.filter((x) => ELEMENT_TYPES[x.type]?.mount === "wall")) {
      const zc = (f.z ?? 0) + (f.h || 0) / 2;
      const b = boxes.find((bx) => inBox(bx, f.x, f.y, zc, 10));
      if (b) add("error", `${label(f.type)} e în ${openingName(b.o)}.`, { type: "fixture", id: f.id }, { type: "opening", id: b.o.id }, [f.x, f.y, zc]);
    }
  }
  return out.sort((x, y) => (x.level === y.level ? 0 : x.level === "error" ? -1 : 1));
}
