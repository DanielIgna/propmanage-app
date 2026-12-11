/**
 * Circuite electrice: împărțirea punctelor (prize, lămpi, întrerupătoare) pe circuite,
 * traseul automat al cablurilor din tablou și verificările de bază (puncte pe circuit,
 * cădere de tensiune). Circuitul unui punct e câmpul `circuit` (ex. „C3”); traseele generate
 * sunt cabluri cu `auto: true` și același `circuit`, ca să poată fi refăcute oricând.
 */
import { makeRun, RUN_Z } from "./schema";
import { pointInPolygon } from "../studioLib";

/** Ce fel de circuit cere fiecare tip de punct. */
export const CIRCUIT_KIND = { lampa: "iluminat", intrerupator: "iluminat", priza: "prize", priza_dubla: "prize" };

/** Valori uzuale pentru locuințe: siguranță (A), secțiune (mm²), puncte maxime, cădere de tensiune admisă (%). */
export const CIRCUIT_SPEC = {
  iluminat: { label: "Iluminat", breaker: 10, section: 1.5, max: 12, drop: 3 },
  prize: { label: "Prize", breaker: 16, section: 2.5, max: 8, drop: 5 },
};

const RHO_CU = 0.0175; // Ω·mm²/m
const WET = /baie|bucat|kitchen|bath/i; // prizele de aici primesc circuit separat

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (s) => +(/\d+/.exec(s || "")?.[0] || 0);
const byLabel = (a, b) => num(a) - num(b) || String(a).localeCompare(String(b));

/** Camera în care stă punctul (după poziție), sau null. */
export function roomOf(model, f) {
  return arr(model.rooms).find((r) => arr(r.points).length >= 3 && pointInPolygon(f.x, f.y, r.points)) || null;
}

/** Cădere de tensiune (%) pe un circuit monofazat 230 V: 2·L·I·ρ / (S·U). */
export const voltageDrop = (lengthM, amps, section) => (section > 0 ? ((2 * lengthM * amps * RHO_CU) / section / 230) * 100 : 0);

/** Lungimea (m) a unui traseu, din punctele lui [x, y, z] în cm. */
export function runLength(r) {
  const p = arr(r.points);
  let s = 0;
  for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], (p[i][2] || 0) - (p[i - 1][2] || 0));
  return s / 100;
}

/** Circuitele existente, cu punctele, cablurile, lungimea și avertismentele lor. */
export function circuitsOf(model) {
  const fx = arr(model.fixtures).filter((f) => CIRCUIT_KIND[f.type]);
  const labels = [...new Set(fx.map((f) => f.circuit).filter(Boolean))].sort(byLabel);
  const list = labels.map((id) => {
    const points = fx.filter((f) => f.circuit === id);
    const kinds = [...new Set(points.map((f) => CIRCUIT_KIND[f.type]))];
    const kind = kinds.includes("prize") ? "prize" : "iluminat";
    const spec = CIRCUIT_SPEC[kind];
    const runs = arr(model.runs).filter((r) => r.type === "cablu" && r.circuit === id);
    const length = runs.reduce((s, r) => s + runLength(r), 0);
    const drop = voltageDrop(length, spec.breaker, spec.section);
    const warnings = [];
    if (kinds.length > 1) warnings.push("Amestecă iluminat cu prize – fă circuite separate.");
    if (points.length > spec.max) warnings.push(`${points.length} puncte; recomandat cel mult ${spec.max}.`);
    if (drop > spec.drop) warnings.push(`Cădere de tensiune ${drop.toFixed(1)}% (max ${spec.drop}%): scurtează traseul sau mărește secțiunea.`);
    return { id, kind, spec, points, runs, length, drop, warnings };
  });
  return { list, unassigned: fx.filter((f) => !f.circuit) };
}

/**
 * Pune pe circuite punctele fără circuit: iluminatul separat de prize, prizele din baie și
 * bucătărie pe circuite proprii, cel mult `spec.max` puncte pe circuit. Punctele care au deja
 * circuit nu se mută. Întoarce modelul nou.
 */
export function autoAssign(model) {
  const { list, unassigned } = circuitsOf(model);
  if (!unassigned.length) return model;
  let next = Math.max(0, ...list.map((c) => num(c.id))) + 1;
  const assign = {};
  const groups = new Map(); // cheie: tip circuit + zonă
  for (const f of unassigned) {
    const kind = CIRCUIT_KIND[f.type];
    const room = roomOf(model, f);
    const wet = kind === "prize" && room && WET.test(`${room.type || ""} ${room.name || ""}`);
    const key = `${kind}|${wet ? room.id : "*"}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ f, room: room?.name || "" });
  }
  for (const [key, items] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const max = CIRCUIT_SPEC[key.split("|")[0]].max;
    items.sort((a, b) => a.room.localeCompare(b.room) || a.f.x - b.f.x || a.f.y - b.f.y);
    items.forEach(({ f }, i) => {
      if (i % max === 0) next += i ? 1 : 0;
      assign[f.id] = `C${next}`;
    });
    next += 1;
  }
  return { ...model, fixtures: arr(model.fixtures).map((f) => (assign[f.id] ? { ...f, circuit: assign[f.id] } : f)) };
}

/** Traseu ortogonal între două puncte: urcă în zona de cabluri, merge pe X, apoi pe Y, coboară. */
function path(a, b, zone) {
  const pts = [[a.x, a.y, a.z ?? zone], [a.x, a.y, zone], [b.x, a.y, zone], [b.x, b.y, zone], [b.x, b.y, b.z ?? zone]];
  const out = [];
  for (const p of pts.map((q) => q.map((v) => Math.round(v * 10) / 10))) {
    const l = out[out.length - 1];
    if (!l || l[0] !== p[0] || l[1] !== p[1] || l[2] !== p[2]) out.push(p);
  }
  return out.length >= 2 ? out : null;
}

/**
 * Trasează cablurile unui circuit: din tablou la cel mai apropiat punct, apoi din punct în
 * punct (cel mai apropiat următor). Traseele automate vechi ale circuitului se înlocuiesc;
 * cele desenate de mână rămân. Întoarce { model, error }.
 */
export function routeCircuit(model, id) {
  const panel = arr(model.fixtures).find((f) => f.type === "tablou");
  if (!panel) return { model, error: "Pune întâi tabloul electric pe plan." };
  const c = circuitsOf(model).list.find((x) => x.id === id);
  if (!c) return { model, error: `Circuitul ${id} nu are puncte.` };
  const zone = Math.min(RUN_Z.cablu, (+model.settings?.wall_height || 260) - 20);
  const left = [...c.points];
  const runs = [];
  let at = panel;
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((f, i) => { const d = Math.abs(f.x - at.x) + Math.abs(f.y - at.y); if (d < bd) { bd = d; bi = i; } });
    const to = left.splice(bi, 1)[0];
    const pts = path(at, to, zone);
    if (pts) runs.push(makeRun("cablu", pts, { circuit: id, auto: true, section: c.spec.section, from: at.id, to: to.id }));
    at = to;
  }
  const kept = arr(model.runs).filter((r) => !(r.auto && r.circuit === id));
  return { model: { ...model, runs: [...kept, ...runs] }, error: null };
}

/** Trasează toate circuitele; întoarce { model, error }. */
export function routeAll(model) {
  let m = model;
  for (const c of circuitsOf(model).list) {
    const r = routeCircuit(m, c.id);
    if (r.error) return r;
    m = r.model;
  }
  return { model: m, error: null };
}

/** Șterge cablurile trasate automat (cele desenate de mână rămân). */
export const clearAutoRuns = (model) => ({ ...model, runs: arr(model.runs).filter((r) => !r.auto) });
