/**
 * Fișa de întreținere a elementelor (cartea tehnică) și zonele de remediat.
 *
 * Datele stau în model, deci se salvează și se versionează odată cu proiectul:
 *  - `model.care[cheie]` = fișa unui element (cheie = „tip:id”, ex. „fixture:abc”):
 *    { installed, installer: { name, specialist_id, verified }, warranty_until, service_months,
 *      last_service, replace_by, docs: [{ name, url }], notes, history: [{ at, by, text }] }
 *  - `model.flags` = notițe și marcaje puse direct în 3D:
 *    { id, kind: "note" | "fix" | "limit", text, at: [x, y, z], ref?, lvl, by, created }
 *
 * Datele sunt șiruri „AAAA-LL-ZZ”; `today` se dă din afară ca testele să fie deterministe.
 */
import { findElement, ELEMENT_TYPES } from "./schema";
import { findClashes, pts3, runClearance, segDist } from "./clashes";
import { circuitsOf } from "./circuits";
import { centroid } from "../studioLib";
import { healthZones } from "./health";

const arr = (v) => (Array.isArray(v) ? v : []);

export const careKey = (ref) => `${ref.type}:${ref.id}`;
export const parseKey = (k) => { const i = k.indexOf(":"); return { type: k.slice(0, i), id: k.slice(i + 1) }; };

/** Câmpurile fișei, în ordinea din formular (și pentru istoric). */
export const CARE_FIELDS = {
  installed: "Montat la",
  installer: "Montat de",
  warranty_until: "Garanție până la",
  service_months: "Revizie la (luni)",
  last_service: "Ultima revizie",
  replace_by: "Înlocuire recomandată",
  notes: "Observații",
  docs: "Documente",
};

/** Câte zile înainte de termen elementul trece „la limită”. */
export const SOON_DAYS = { warranty: 30, service: 30, replace: 90 };

const DAY = 86400000;
const toDate = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
export const isoDay = (d) => d.toISOString().slice(0, 10);
const days = (from, to) => Math.round((to - from) / DAY);

/** Adaugă luni unei date „AAAA-LL-ZZ” (ziua se oprește la sfârșitul lunii). */
export function addMonths(s, n) {
  const d = toDate(s);
  if (!d || !Number.isFinite(+n)) return null;
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + +n, day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(y, m, Math.min(day, last))));
}

/** Următoarea revizie: ultima revizie (sau montajul) + intervalul. */
export function nextService(entry) {
  const months = +entry?.service_months;
  if (!(months > 0)) return null;
  return addMonths(entry.last_service || entry.installed, months);
}

/**
 * Starea fișei: lista de probleme [{ kind, level: "fix" | "limit", msg, date }] și nivelul cel mai grav.
 * fix = garanție expirată, revizie depășită, termen de înlocuire depășit; limit = se apropie termenul.
 */
export function careStatus(entry, today) {
  const now = toDate(today);
  const issues = [];
  if (!entry || !now) return { level: "ok", issues };
  const check = (kind, date, soon, late, near) => {
    const d = toDate(date);
    if (!d) return;
    const left = days(now, d);
    if (left < 0) issues.push({ kind, level: "fix", msg: late(-left), date });
    else if (left <= soon) issues.push({ kind, level: "limit", msg: near(left), date });
  };
  check("warranty", entry.warranty_until, SOON_DAYS.warranty,
    () => `Garanția a expirat (${entry.warranty_until}).`, (n) => `Garanția expiră în ${n} zile.`);
  check("service", nextService(entry), SOON_DAYS.service,
    (n) => `Revizia e depășită cu ${n} zile.`, (n) => (n === 0 ? "Revizia e azi." : `Revizia e în ${n} zile.`));
  check("replace", entry.replace_by, SOON_DAYS.replace,
    () => `Trebuia înlocuit până la ${entry.replace_by}.`, (n) => `De înlocuit în ${n} zile.`);
  issues.sort((a, b) => (a.level === "fix" ? 0 : 1) - (b.level === "fix" ? 0 : 1));
  const level = issues.some((i) => i.level === "fix") ? "fix" : issues.length ? "limit" : "ok";
  return { level, issues };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const show = (k, v) => {
  if (v === null || v === undefined || v === "") return "—";
  if (k === "installer") return `${v.name || "—"}${v.verified ? " (verificat PropManage)" : ""}`;
  if (k === "docs") return `${arr(v).length} document(e)`;
  if (k === "notes") return String(v).length > 40 ? `${String(v).slice(0, 40)}…` : String(v);
  return String(v);
};

/**
 * Modifică fișa unui element și trece în istoric cine, ce și când a schimbat.
 * `by` = numele utilizatorului; `now` = momentul (ISO). Fără schimbări reale întoarce același model.
 */
export function updateCare(model, ref, patch, by, now = new Date().toISOString()) {
  const key = careKey(ref);
  const care = model.care && typeof model.care === "object" ? model.care : {};
  const cur = care[key] || {};
  const changed = Object.keys(patch).filter((k) => k !== "history" && !same(cur[k], patch[k]));
  if (!changed.length) return model;
  const lines = changed.map((k) => `${CARE_FIELDS[k] || k}: ${show(k, cur[k])} → ${show(k, patch[k])}`);
  const entry = { ...cur, ...patch, history: [{ at: now, by: by || "—", text: lines.join("; ") }, ...arr(cur.history)].slice(0, 200) };
  return { ...model, care: { ...care, [key]: entry } };
}

/** Trece în istoric o intervenție (revizie, reparație) fără să schimbe alte câmpuri. */
export function logService(model, ref, text, by, now = new Date().toISOString(), { serviced = true } = {}) {
  const key = careKey(ref);
  const care = model.care || {};
  const cur = care[key] || {};
  const entry = {
    ...cur,
    ...(serviced ? { last_service: now.slice(0, 10) } : {}),
    history: [{ at: now, by: by || "—", text: text || "Revizie efectuată" }, ...arr(cur.history)].slice(0, 200),
  };
  return { ...model, care: { ...care, [key]: entry } };
}

export function removeCare(model, ref) {
  const care = { ...(model.care || {}) };
  delete care[careKey(ref)];
  return { ...model, care };
}

/** Poziția unui element în coordonatele modelului [x, y, z] (cm), unde se pune pioneza. */
export function elementPoint(model, ref) {
  const el = findElement(model, ref.type, ref.id);
  if (!el) return null;
  if (ref.type === "fixture") return [+el.x || 0, +el.y || 0, (+el.z || 0) + (+el.h || 6)];
  if (ref.type === "run") {
    const p = pts3(el);
    const mid = Math.floor(p.length / 2);
    return p.length % 2 ? p[mid] : p[mid - 1].map((v, i) => (v + p[mid][i]) / 2);
  }
  if (ref.type === "item") return [+el.x || 0, +el.y || 0, (+el.z || 0) + (+el.h || 80)];
  if (ref.type === "wall") return [(el.x1 + el.x2) / 2, (el.y1 + el.y2) / 2, (+el.height || model.settings?.wall_height || 260) * 0.6];
  if (ref.type === "room" && arr(el.points).length) return [...centroid(el.points), 0];
  return null;
}

/** Numele afișat al unui element. */
export function elementName(model, ref) {
  const el = findElement(model, ref.type, ref.id);
  if (!el) return null;
  if (ref.type === "fixture" || ref.type === "run") return ELEMENT_TYPES[el.type]?.label || el.type;
  if (ref.type === "item") return el.name || el.label || el.kind || "Obiect";
  if (ref.type === "room") return el.name || "Cameră";
  if (ref.type === "wall") return "Perete";
  if (ref.type === "opening") return el.kind === "window" ? "Fereastră" : "Ușă";
  return ref.type;
}

/**
 * Biblioteca: toate fișele de pe etajul curent, cu stare, sortate întâi cele de remediat.
 * Fișele ale căror elemente sunt pe alt etaj (sau au fost șterse) primesc `missing: true`.
 */
export function careLibrary(model, today) {
  const rank = { fix: 0, limit: 1, ok: 2 };
  return Object.entries(model.care || {}).map(([key, entry]) => {
    const ref = parseKey(key);
    const name = elementName(model, ref);
    const status = careStatus(entry, today);
    return { key, ref, entry, name: name || "Element pe alt etaj", missing: !name, status, next: nextService(entry), at: name ? elementPoint(model, ref) : null };
  }).sort((a, b) => (a.missing - b.missing) || rank[a.status.level] - rank[b.status.level] || a.name.localeCompare(b.name, "ro"));
}

// ------------------------------------------------------------------ marcaje (notițe și remedieri manuale)

export const FLAG_KINDS = {
  note: { label: "Notiță", color: "#0284c7" },
  fix: { label: "De remediat", color: "#dc2626" },
  limit: { label: "La limită", color: "#d97706" },
};

let seq = 0;
export function addFlag(model, { kind = "note", text = "", at, ref = null }, by, now = new Date().toISOString()) {
  const id = `fl${Date.now().toString(36)}${(seq++).toString(36)}`;
  const flag = { id, kind: FLAG_KINDS[kind] ? kind : "note", text: String(text).slice(0, 500), at: at.map((v) => Math.round(v)), ref, lvl: model.level?.id || null, by: by || "—", created: now };
  return { model: { ...model, flags: [...arr(model.flags), flag] }, flag };
}
export const updateFlag = (model, id, patch) => ({ ...model, flags: arr(model.flags).map((f) => (f.id === id ? { ...f, ...patch } : f)) });
export const removeFlag = (model, id) => ({ ...model, flags: arr(model.flags).filter((f) => f.id !== id) });
/** Marcajele etajului curent. */
export const levelFlags = (model) => arr(model.flags).filter((f) => (f.lvl || null) === (model.level?.id || null) && arr(f.at).length === 3);

// ------------------------------------------------------------------ zone de remediat

/** Cât de aproape de limită (fracție) e „la limită”: cădere de tensiune ≥ 80% din admis, distanță < minim + 50%. */
export const LIMIT_RATIO = 0.8;
export const MARGIN = 0.5;

/** Trasee care respectă distanța minimă, dar la mustață (sub minim + 50%, cel puțin +2 cm). */
function nearLimit(model) {
  const out = [];
  const runs = arr(model.runs).filter((r) => arr(r.points).length >= 2);
  const segs = runs.map((r) => { const p = pts3(r); return p.slice(1).map((q, i) => [p[i], q]); });
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const A = runs[i], B = runs[j];
    if (A.type === B.type) continue;
    const need = runClearance(A.type, B.type);
    if (!need) continue;
    let best = null;
    for (const [p1, q1] of segs[i]) for (const [p2, q2] of segs[j]) {
      const s = segDist(p1, q1, p2, q2);
      if (!best || s.d < best.d) best = s;
    }
    if (!best) continue;
    const gap = best.d - ((+A.diameter || 0) + (+B.diameter || 0)) / 2;
    if (gap >= need && gap < need + Math.max(2, need * MARGIN)) {
      const la = ELEMENT_TYPES[A.type]?.label || A.type, lb = (ELEMENT_TYPES[B.type]?.label || B.type).toLowerCase();
      out.push({ msg: `${la} la ${gap.toFixed(0)} cm de ${lb}: minimul (${need} cm) e respectat la limită.`, ref: { type: "run", id: A.id }, at: best.at.map((v) => Math.round(v)) });
    }
  }
  return out;
}

/**
 * Toate zonele de remediat ale etajului curent, pentru 3D și pentru client:
 * [{ id, level: "fix" | "limit", source: "conflict" | "circuit" | "fisa" | "marcaj", msg, at: [x,y,z], ref }]
 */
export function remediation(model, today) {
  const out = [];
  const push = (z) => { if (z.at && z.at.every(Number.isFinite)) out.push(z); };

  for (const c of findClashes(model)) {
    push({ id: `c:${c.id}`, level: "fix", source: "conflict", msg: c.msg, at: c.at, ref: c.a });
  }
  for (const n of nearLimit(model)) push({ id: `n:${n.ref.id}:${n.at.join(",")}`, level: "limit", source: "conflict", ...n });

  for (const c of circuitsOf(model).list) {
    const pts = c.points.map((f) => [+f.x || 0, +f.y || 0, (+f.z || 0) + (+f.h || 6)]);
    if (!pts.length) continue;
    // punctul cel mai îndepărtat de primul: acolo „se simte” căderea de tensiune
    const far = pts.reduce((b, p) => (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > Math.hypot(b[0] - pts[0][0], b[1] - pts[0][1]) ? p : b), pts[0]);
    const ref = { type: "fixture", id: c.points[pts.indexOf(far)].id };
    if (c.drop > c.spec.drop) push({ id: `v:${c.id}`, level: "fix", source: "circuit", msg: `Circuitul ${c.id}: cădere de tensiune ${c.drop.toFixed(1)}% (max ${c.spec.drop}%).`, at: far, ref });
    else if (c.drop >= c.spec.drop * LIMIT_RATIO) push({ id: `v:${c.id}`, level: "limit", source: "circuit", msg: `Circuitul ${c.id}: cădere de tensiune ${c.drop.toFixed(1)}%, aproape de maximul de ${c.spec.drop}%.`, at: far, ref });
    c.warnings.filter((w) => !w.startsWith("Cădere")).forEach((w, i) => push({ id: `w:${c.id}:${i}`, level: "limit", source: "circuit", msg: `Circuitul ${c.id}: ${w}`, at: far, ref }));
  }

  for (const item of careLibrary(model, today)) {
    if (item.missing || !item.at) continue;
    for (const iss of item.status.issues) push({ id: `f:${item.key}:${iss.kind}`, level: iss.level, source: "fisa", msg: `${item.name}: ${iss.msg}`, at: item.at, ref: item.ref });
  }

  for (const h of healthZones(model)) push(h);

  for (const f of levelFlags(model)) {
    if (f.kind === "note") continue;
    push({ id: `m:${f.id}`, level: f.kind, source: "marcaj", msg: f.text || FLAG_KINDS[f.kind].label, at: f.at, ref: f.ref, flag: f.id });
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "fix" ? -1 : 1));
}

/** Rezumat pentru client: câte zone de fiecare fel. */
export function remediationSummary(list) {
  return { fix: list.filter((z) => z.level === "fix").length, limit: list.filter((z) => z.level === "limit").length };
}
