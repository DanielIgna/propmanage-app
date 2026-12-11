/**
 * Modelul studioului, versiunea 2 — sursa unică de adevăr pentru tipuri, discipline și migrare.
 *
 * Colecții (toate în cm, origine stânga-sus, y în jos):
 *   walls     – pereți (arhitectură)
 *   openings  – uși, ferestre, goluri, legate de un perete
 *   rooms     – camere (poligon + pardoseală)
 *   items     – mobilier și obiecte 3D
 *   fixtures  – puncte de instalații (apă, canalizare, electric, HVAC, încălzire, gaz): obiect punctual cu `type`.
 *               Cele prinse de perete au { wall, offset, side }: offset = cm de la capătul (x1,y1) al peretelui,
 *               side = fața peretelui (+1 = normala stângă (-dy,dx), -1 = cealaltă); x,y se recalculează din ele.
 *   runs      – trasee (țevi, cabluri, tubulatură): polilinie [[x,y,z]...] cu `type`, legată opțional de fixtures
 *               și de un perete (`wall`) când traseul e îngropat în el
 *   layers    – vizibilitate pe discipline { arhitectura: true, ... }
 *
 * Orice tip nou se adaugă în ELEMENT_TYPES; editorul, planul 2D, vederea 3D și cantitățile îl citesc de aici.
 */
import { uid, FURNITURE, OPENING_STYLES } from "../studioLib";
import { cleanViews } from "./tour";
import { cleanLevels, LEVEL_KEYS } from "./levels";

export const MODEL_VERSION = 2;

export const DISCIPLINES = {
  arhitectura: { label: "Arhitectură", color: "#334155" },
  mobilier: { label: "Mobilier", color: "#a16207" },
  apa: { label: "Apă", color: "#2563eb" },
  canalizare: { label: "Canalizare", color: "#78716c" },
  electric: { label: "Electric", color: "#dc2626" },
  hvac: { label: "Ventilație / HVAC", color: "#0d9488" },
  incalzire: { label: "Încălzire", color: "#ea580c" },
  gaz: { label: "Gaz", color: "#ca8a04" },
};

/**
 * Registrul tipurilor de elemente. `collection` spune unde stă elementul în model.
 * `defaults` = proprietăți la creare; `z` și `h` în cm de la pardoseală.
 * `mount` = unde se montează (wall | floor | ceiling); `recessed` = îngropat în perete (doză, priză), altfel aplicat pe față.
 * `sym` = simbolul scurt din plan și din desfășurată.
 */
export const ELEMENT_TYPES = {
  // --- arhitectură (colecții existente)
  wall: { collection: "walls", discipline: "arhitectura", label: "Perete" },
  door: { collection: "openings", discipline: "arhitectura", label: "Ușă" },
  window: { collection: "openings", discipline: "arhitectura", label: "Fereastră" },
  opening: { collection: "openings", discipline: "arhitectura", label: "Gol" },
  room: { collection: "rooms", discipline: "arhitectura", label: "Cameră" },
  item: { collection: "items", discipline: "mobilier", label: "Obiect" },

  // --- apă (puncte de consum)
  apa_rece: { collection: "fixtures", discipline: "apa", label: "Racord apă rece", defaults: { z: 50, w: 6, d: 6, h: 6 } },
  apa_calda: { collection: "fixtures", discipline: "apa", label: "Racord apă caldă", defaults: { z: 50, w: 6, d: 6, h: 6 } },
  robinet_trecere: { collection: "fixtures", discipline: "apa", label: "Robinet de trecere", defaults: { z: 40, w: 8, d: 8, h: 8 } },
  contor_apa: { collection: "fixtures", discipline: "apa", label: "Contor apă", defaults: { z: 60, w: 20, d: 12, h: 15 } },
  centrala: { collection: "fixtures", discipline: "incalzire", label: "Centrală termică / boiler", defaults: { z: 140, w: 45, d: 35, h: 75 } },

  // --- canalizare
  scurgere: { collection: "fixtures", discipline: "canalizare", label: "Scurgere", defaults: { z: 0, w: 10, d: 10, h: 5 } },
  sifon_pardoseala: { collection: "fixtures", discipline: "canalizare", label: "Sifon de pardoseală", defaults: { z: 0, w: 15, d: 15, h: 3 } },
  coloana: { collection: "fixtures", discipline: "canalizare", label: "Coloană", defaults: { z: 0, w: 11, d: 11, h: 260 } },

  // --- electric
  priza: { collection: "fixtures", discipline: "electric", label: "Priză", defaults: { z: 30, w: 8, d: 4, h: 8, circuit: null } },
  priza_dubla: { collection: "fixtures", discipline: "electric", label: "Priză dublă", defaults: { z: 30, w: 15, d: 4, h: 8, circuit: null } },
  intrerupator: { collection: "fixtures", discipline: "electric", label: "Întrerupător", defaults: { z: 110, w: 8, d: 4, h: 8, circuit: null } },
  lampa: { collection: "fixtures", discipline: "electric", label: "Corp de iluminat", defaults: { z: 255, w: 30, d: 30, h: 5, circuit: null } },
  tablou: { collection: "fixtures", discipline: "electric", label: "Tablou electric", defaults: { z: 150, w: 30, d: 10, h: 40 } },
  doza: { collection: "fixtures", discipline: "electric", label: "Doză de derivație", defaults: { z: 230, w: 8, d: 4, h: 8 } },

  // --- ventilație / HVAC
  gura_refulare: { collection: "fixtures", discipline: "hvac", label: "Gură de refulare (aer proaspăt)", defaults: { z: 250, w: 20, d: 20, h: 5 } },
  gura_absorbtie: { collection: "fixtures", discipline: "hvac", label: "Gură de absorbție (aer viciat)", defaults: { z: 250, w: 20, d: 20, h: 5 } },
  ventilator: { collection: "fixtures", discipline: "hvac", label: "Ventilator baie / bucătărie", defaults: { z: 220, w: 15, d: 10, h: 15 } },
  hota: { collection: "fixtures", discipline: "hvac", label: "Hotă", defaults: { z: 160, w: 60, d: 50, h: 40 } },
  ac_interior: { collection: "fixtures", discipline: "hvac", label: "Aer condiționat – unitate interioară", defaults: { z: 220, w: 90, d: 25, h: 30 } },
  ac_exterior: { collection: "fixtures", discipline: "hvac", label: "Aer condiționat – unitate exterioară", defaults: { z: 0, w: 80, d: 30, h: 55 } },
  recuperator: { collection: "fixtures", discipline: "hvac", label: "Recuperator de căldură", defaults: { z: 230, w: 60, d: 60, h: 30 } },
  termostat: { collection: "fixtures", discipline: "hvac", label: "Termostat", defaults: { z: 150, w: 9, d: 3, h: 9 } },

  // --- încălzire
  calorifer: { collection: "fixtures", discipline: "incalzire", label: "Calorifer", defaults: { z: 15, w: 80, d: 10, h: 60 } },
  distribuitor: { collection: "fixtures", discipline: "incalzire", label: "Distribuitor (încălzire în pardoseală)", defaults: { z: 30, w: 50, d: 11, h: 55 } },
  robinet_calorifer: { collection: "fixtures", discipline: "incalzire", label: "Racord calorifer (tur/retur)", defaults: { z: 10, w: 8, d: 6, h: 6 } },

  // --- gaz
  contor_gaz: { collection: "fixtures", discipline: "gaz", label: "Contor gaz", defaults: { z: 150, w: 30, d: 20, h: 25 } },
  robinet_gaz: { collection: "fixtures", discipline: "gaz", label: "Robinet gaz", defaults: { z: 50, w: 8, d: 8, h: 8 } },
  racord_aragaz: { collection: "fixtures", discipline: "gaz", label: "Racord aragaz", defaults: { z: 60, w: 8, d: 8, h: 8 } },

  // --- trasee
  teava_rece: { collection: "runs", discipline: "apa", label: "Țeavă apă rece", defaults: { diameter: 2 } },
  teava_calda: { collection: "runs", discipline: "apa", label: "Țeavă apă caldă", defaults: { diameter: 2 } },
  teava_canal: { collection: "runs", discipline: "canalizare", label: "Țeavă canalizare", defaults: { diameter: 5 } },
  cablu: { collection: "runs", discipline: "electric", label: "Cablu", defaults: { diameter: 1, section: 2.5 } },
  tubulatura: { collection: "runs", discipline: "hvac", label: "Tubulatură ventilație", defaults: { diameter: 12.5 } },
  traseu_freon: { collection: "runs", discipline: "hvac", label: "Traseu freon (AC)", defaults: { diameter: 1.6 } },
  condens: { collection: "runs", discipline: "hvac", label: "Scurgere condens (AC)", defaults: { diameter: 2 } },
  teava_tur: { collection: "runs", discipline: "incalzire", label: "Țeavă tur", defaults: { diameter: 1.6 } },
  teava_retur: { collection: "runs", discipline: "incalzire", label: "Țeavă retur", defaults: { diameter: 1.6 } },
  incalzire_pardoseala: { collection: "runs", discipline: "incalzire", label: "Circuit încălzire în pardoseală", defaults: { diameter: 1.6 } },
  teava_gaz: { collection: "runs", discipline: "gaz", label: "Țeavă gaz", defaults: { diameter: 2 } },
};

/** Montaj, îngropare și simbol pe tip (nu se salvează în model; se citesc din registru). */
const META = {
  apa_rece: ["wall", true, "AR"], apa_calda: ["wall", true, "AC"], robinet_trecere: ["wall", true, "RT"],
  contor_apa: ["wall", false, "CA"], centrala: ["wall", false, "CT"],
  scurgere: ["wall", true, "SC"], sifon_pardoseala: ["floor", true, "SP"], coloana: ["floor", false, "CL"],
  priza: ["wall", true, "P"], priza_dubla: ["wall", true, "P2"], intrerupator: ["wall", true, "I"],
  lampa: ["ceiling", false, "L"], tablou: ["wall", true, "TE"], doza: ["wall", true, "D"],
  gura_refulare: ["ceiling", true, "GR"], gura_absorbtie: ["ceiling", true, "GA"], ventilator: ["wall", true, "V"],
  hota: ["wall", false, "H"], ac_interior: ["wall", false, "AC"], ac_exterior: ["floor", false, "UE"],
  recuperator: ["ceiling", false, "RC"], termostat: ["wall", false, "T"],
  calorifer: ["wall", false, "CR"], distribuitor: ["wall", true, "DS"], robinet_calorifer: ["wall", false, "RC"],
  contor_gaz: ["wall", false, "CG"], robinet_gaz: ["wall", false, "RG"], racord_aragaz: ["wall", false, "RA"],
};
for (const [k, [mount, recessed, sym]] of Object.entries(META)) Object.assign(ELEMENT_TYPES[k], { mount, recessed, sym });

/** Înălțimea implicită (cm) a unui traseu nou, după zonele de instalare uzuale. */
export const RUN_Z = {
  teava_rece: 30, teava_calda: 30, teava_canal: 10, cablu: 240, tubulatura: 250, traseu_freon: 235, condens: 225,
  teava_tur: 15, teava_retur: 15, incalzire_pardoseala: 0, teava_gaz: 60,
};

/**
 * Planurile pe care le poate evidenția clientul (butonul „Planuri”). Un plan = set de tipuri;
 * electricul se împarte în prize/forță și iluminat, ca în proiectele de execuție.
 */
export const PLANS = {
  electric: { label: "Electric – prize și forță", color: "#dc2626", types: ["priza", "priza_dubla", "tablou", "doza", "cablu"] },
  iluminat: { label: "Iluminat", color: "#f59e0b", types: ["lampa", "intrerupator", "doza", "cablu", "tablou"] },
  apa: { label: "Apă", color: "#2563eb", discipline: "apa" },
  canalizare: { label: "Canalizare", color: "#78716c", discipline: "canalizare" },
  incalzire: { label: "Încălzire", color: "#ea580c", discipline: "incalzire" },
  hvac: { label: "Ventilație / climatizare", color: "#0d9488", discipline: "hvac" },
  gaz: { label: "Gaz", color: "#ca8a04", discipline: "gaz" },
};

/** Aparține elementul (fixture/run) planului? */
export function inPlan(planId, el) {
  const p = PLANS[planId];
  if (!p || !el) return false;
  return p.types ? p.types.includes(el.type) : ELEMENT_TYPES[el.type]?.discipline === p.discipline;
}

export const typesOf = (collection) => Object.keys(ELEMENT_TYPES).filter((k) => ELEMENT_TYPES[k].collection === collection);
export const FIXTURE_TYPES = typesOf("fixtures");
export const RUN_TYPES = typesOf("runs");

/** Disciplina unui element dintr-o colecție dată. */
export function disciplineOf(collection, el) {
  if (collection === "items") return "mobilier";
  if (collection === "fixtures" || collection === "runs") return ELEMENT_TYPES[el?.type]?.discipline || "arhitectura";
  return "arhitectura";
}

export const defaultLayers = () => Object.fromEntries(Object.keys(DISCIPLINES).map((k) => [k, true]));

export const emptyModel = () => ({
  version: MODEL_VERSION, walls: [], openings: [], rooms: [], items: [], fixtures: [], runs: [],
  layers: defaultLayers(), underlay: null, settings: { wall_height: 260 }, views: [],
});

/** Creează un fixture nou din registru. */
export function makeFixture(type, x, y, extra = {}) {
  const t = ELEMENT_TYPES[type];
  if (!t || t.collection !== "fixtures") throw new Error(`tip necunoscut: ${type}`);
  return { id: uid(), type, x, y, rot: 0, room: null, ...(t.defaults || {}), ...extra };
}

/** Creează un traseu nou din registru. `points` = [[x,y,z], ...] */
export function makeRun(type, points, extra = {}) {
  const t = ELEMENT_TYPES[type];
  if (!t || t.collection !== "runs") throw new Error(`tip necunoscut: ${type}`);
  return { id: uid(), type, points, from: null, to: null, ...(t.defaults || {}), ...extra };
}

const arr = (v) => (Array.isArray(v) ? v : []);

/**
 * Aduce orice model salvat (v1 sau lipsă) la v2, fără să piardă date.
 * Idempotentă: migrateModel(migrateModel(m)) == migrateModel(m).
 */
export function migrateModel(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  const base = emptyModel();
  const wallIds = new Set(arr(m.walls).map((w) => w && w.id));
  const out = {
    ...m,
    version: MODEL_VERSION,
    walls: arr(m.walls),
    openings: arr(m.openings),
    rooms: arr(m.rooms),
    items: arr(m.items).filter((i) => i && Number.isFinite(+i.x) && Number.isFinite(+i.y)).map((i) => {
      // obiectele fără dimensiuni valide primesc pe cele din catalog (altfel 2D/3D primesc NaN)
      const d = FURNITURE[i.kind] || { w: 60, d: 60, h: 80 };
      const num = (v, f) => (Number.isFinite(+v) && +v > 0 ? +v : f);
      return { ...i, w: num(i.w, d.w), d: num(i.d, d.d), h: num(i.h, d.h) };
    }),
    fixtures: arr(m.fixtures).filter((f) => f && ELEMENT_TYPES[f.type]?.collection === "fixtures")
      .map((f) => (f.wall && !wallIds.has(f.wall) ? { ...f, wall: null } : f)),
    runs: arr(m.runs).filter((r) => r && ELEMENT_TYPES[r.type]?.collection === "runs" && arr(r.points).length >= 2),
    layers: { ...base.layers, ...(m.layers && typeof m.layers === "object" ? m.layers : {}) },
    underlay: m.underlay || null,
    views: cleanViews(m.views),
    settings: { ...base.settings, ...(m.settings || {}) },
  };
  // v1: ușile/ferestrele vechi nu aveau model — primesc cel implicit ca să arate la fel peste tot
  // dimensiunile lipsă se iau din modelul ușii/ferestrei (altfel 2D/3D primesc NaN)
  const ok = (v) => Number.isFinite(+v) && +v >= 0;
  out.openings = out.openings.filter((o) => o && o.wall).map((o) => {
    const style = o.kind !== "opening" && !o.style ? (o.kind === "window" ? "c2" : "plina") : o.style;
    const d = OPENING_STYLES[o.kind]?.[style] || { width: 90, height: 210 };
    const r = { ...o, ...(style ? { style } : {}) };
    if (!(ok(r.width) && +r.width > 0)) r.width = d.width;
    if (!(ok(r.height) && +r.height > 0)) r.height = d.height;
    if (!ok(r.offset)) r.offset = r.width / 2;
    if (o.kind === "window" && !ok(r.sill)) r.sill = d.sill ?? 90;
    return r;
  });
  // etaje: meta pentru nivelul activ + celelalte niveluri curățate cu aceleași reguli
  const { level, levels } = cleanLevels(m);
  out.level = level;
  out.levels = m.__nested ? [] : levels.map((l) => {
    const sub = migrateModel({ ...l, levels: [], __nested: true, settings: out.settings });
    const r = { id: l.id, name: l.name, elev: l.elev };
    for (const k of LEVEL_KEYS) r[k] = sub[k];
    return r;
  });
  delete out.__nested;
  return out;
}

/** Tipul selecției (din editor) → colecția din model. */
export const SELECTION_COLLECTION = {
  wall: "walls", opening: "openings", room: "rooms", item: "items", fixture: "fixtures", run: "runs",
};

export function findElement(model, type, id) {
  if (!model) return null;
  if (type === "underlay") return model.underlay || null;
  const col = SELECTION_COLLECTION[type];
  return col ? arr(model[col]).find((x) => x.id === id) || null : null;
}

/** Modifică un element (imutabil). */
/** Element blocat: nu se mută, nu se șterge și nu se editează până nu e deblocat. */
export const isLocked = (model, sel) => !!(sel && model && findElement(model, sel.type, sel.id)?.locked);

export function updateElement(model, type, id, patch) {
  const col = SELECTION_COLLECTION[type];
  if (!col) return model;
  return { ...model, [col]: arr(model[col]).map((x) => (x.id === id ? { ...x, ...patch } : x)) };
}

/** Șterge un element și tot ce depinde de el (golurile peretelui, traseele punctului). */
export function removeElement(model, type, id) {
  if (type === "underlay") return { ...model, underlay: null };
  const col = SELECTION_COLLECTION[type];
  if (!col) return model;
  const out = { ...model, [col]: arr(model[col]).filter((x) => x.id !== id) };
  if (type === "wall") out.openings = arr(model.openings).filter((o) => o.wall !== id);
  // instalațiile de pe peretele șters rămân pe loc, dar libere
  if (type === "wall") {
    out.fixtures = arr(model.fixtures).map((f) => (f.wall === id ? { ...f, wall: null } : f));
    out.runs = arr(model.runs).map((r) => (r.wall === id ? { ...r, wall: null } : r));
  }
  if (type === "fixture") out.runs = arr(model.runs).filter((r) => r.from !== id && r.to !== id);
  return out;
}

/**
 * Elementele vizibile ale unei colecții, după straturile active.
 * `plan` (opțional, cheie din PLANS): la instalații rămân doar cele din planul ales.
 */
export function visible(model, collection, plan = null) {
  const layers = model.layers || {};
  const onlyPlan = plan && PLANS[plan] && (collection === "fixtures" || collection === "runs");
  return arr(model[collection]).filter((el) => layers[disciplineOf(collection, el)] !== false && (!onlyPlan || inPlan(plan, el)));
}

/** Câte elemente (fixtures + trasee) are fiecare plan pe nivelul activ. */
export function planCounts(model) {
  const els = [...arr(model.fixtures), ...arr(model.runs)];
  return Object.fromEntries(Object.keys(PLANS).map((k) => [k, els.filter((el) => inPlan(k, el)).length]));
}
