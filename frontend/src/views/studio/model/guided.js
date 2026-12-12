// Design ghidat: stil + buget → propuneri cameră cu cameră (finisaje, mobilier lipsă, produse, cost estimat).
// Funcții pure, testabile. Prețurile sunt estimări orientative (RON), nu oferte.
import { FURNITURE, MATERIALS, polygonArea } from "../studioLib";
import { roomFaces } from "./geometry";
import { defaultFacing, placeScan, itemsInRoom } from "./roomScan";
import { applyMaterial } from "./customMaterial";
import { kindRank } from "./replace";

/** Paleta fiecărui stil: perete, pardoseală uscată / umedă, faianță, culorile mobilierului (textile, lemn). */
export const STYLE_PALETTES = {
  modern: { wall: "vopsea_gri", floor: "parchet_stejar", wet: "gresie_gri", tiles: "faianta_alba", soft: "#6b7280", wood: "#8b6a4e", hint: "Linii curate, gri și lemn natur" },
  scandinav: { wall: "vopsea_alb", floor: "parchet_alb", wet: "gresie_alba", tiles: "faianta_alba", soft: "#cbd5e1", wood: "#d6b98c", hint: "Luminos, alb, lemn deschis" },
  industrial: { wall: "caramida_rosie", floor: "beton_aparent", wet: "gresie_gri", tiles: "beton_aparent", soft: "#57534e", wood: "#5b4636", hint: "Cărămidă, beton, metal închis" },
  clasic: { wall: "vopsea_bej", floor: "parchet_herringbone", wet: "gresie_alba", tiles: "marmura_alba", soft: "#9a7b5f", wood: "#6b4a32", hint: "Parchet în spic, bej, lemn închis" },
  minimalist: { wall: "vopsea_alb", floor: "gresie_alba", wet: "gresie_alba", tiles: "faianta_alba", soft: "#e5e7eb", wood: "#c8b9a6", hint: "Puține obiecte, alb, suprafețe netede" },
  japandi: { wall: "vopsea_bej", floor: "parchet_stejar", wet: "gresie_lemn", tiles: "faianta_alba", soft: "#a8a29e", wood: "#b08d64", hint: "Lemn cald, bej, liniște" },
  boho: { wall: "vopsea_terracotta", floor: "parchet_stejar", wet: "gresie_lemn", tiles: "faianta_verde", soft: "#c08457", wood: "#a0703f", hint: "Terracotta, textile calde, plante" },
  luxury: { wall: "vopsea_antracit", floor: "marmura_alba", wet: "marmura_alba", tiles: "marmura_alba", soft: "#1f2937", wood: "#4a3426", hint: "Marmură, antracit, contrast" },
  rustic: { wall: "lambriu_lemn", floor: "parchet_nuc", wet: "gresie_lemn", tiles: "piatra_naturala", soft: "#8b6b4a", wood: "#7a5438", hint: "Lemn masiv, piatră, tonuri calde" },
  mediteranean: { wall: "vopsea_alb", floor: "gresie_lemn", wet: "gresie_alba", tiles: "faianta_verde", soft: "#3e6672", wood: "#b98a5e", hint: "Alb, albastru petrol, lumină" },
};

/** Nivelurile de buget: multiplicator pe prețurile de bază și cum se aleg produsele partenerilor. */
export const LEVELS = {
  economic: { label: "Economic", k: 0.65, pick: "low" },
  mediu: { label: "Mediu", k: 1, pick: "mid" },
  premium: { label: "Premium", k: 1.9, pick: "high" },
};

/** Preț de bază (nivel mediu) pe obiect, RON. */
export const BASE_PRICE = {
  sofa: 3500, sofa_l: 5500, armchair: 1300, table: 600, tv: 1800, shelf: 1100, rug: 700, plant: 200, lamp: 400,
  bed: 3000, bed_single: 1400, nightstand: 450, wardrobe: 3200, desk: 1100, chair: 450, dining: 2500,
  kitchen: 9000, island: 6000, fridge: 3000, toilet: 1100, sink: 1500, bathtub: 2200, shower: 2600, washer: 2000, box: 300,
};
/** Finisaje, RON/m² cu manoperă (nivel mediu). */
export const FINISH_PRICE = { paint: 45, wallpaper: 90, tiles: 160, stone: 260, wood: 200, floor_wood: 190, floor_tiles: 170, floor_other: 120, marble: 420 };

const WET = new Set(["baie", "bucatarie"]);
const TILE_WALLS = new Set(["baie"]);

/** Mobilierul esențial pe tip de cameră (ordinea = prioritatea). against/u/v ca la poza camerei. */
export const ESSENTIALS = {
  living: [{ kind: "sofa", against: "back", u: 0.5 }, { kind: "tv", against: "none", u: 0.5, v: 0.08 }, { kind: "table", against: "none", u: 0.5, v: 0.55 }, { kind: "rug", against: "none", u: 0.5, v: 0.6 }, { kind: "armchair", against: "left", v: 0.5 }, { kind: "lamp", against: "right", v: 0.85 }, { kind: "plant", against: "right", v: 0.2 }],
  sufragerie: [{ kind: "dining", against: "none", u: 0.5, v: 0.5 }, { kind: "shelf", against: "back", u: 0.5 }, { kind: "plant", against: "left", v: 0.85 }],
  dormitor: [{ kind: "bed", against: "back", u: 0.5 }, { kind: "nightstand", against: "back", u: 0.22 }, { kind: "nightstand", against: "back", u: 0.78 }, { kind: "wardrobe", against: "left", v: 0.4 }, { kind: "rug", against: "none", u: 0.5, v: 0.4 }],
  camera_copii: [{ kind: "bed_single", against: "left", v: 0.7 }, { kind: "desk", against: "back", u: 0.65 }, { kind: "chair", against: "none", u: 0.65, v: 0.75 }, { kind: "wardrobe", against: "right", v: 0.4 }, { kind: "rug", against: "none", u: 0.5, v: 0.4 }],
  bucatarie: [{ kind: "kitchen", against: "back", u: 0.45 }, { kind: "fridge", against: "back", u: 0.95 }, { kind: "dining", against: "none", u: 0.5, v: 0.35, w: 120, d: 80 }],
  baie: [{ kind: "toilet", against: "back", u: 0.25 }, { kind: "sink", against: "back", u: 0.55 }, { kind: "shower", against: "right", v: 0.8 }, { kind: "washer", against: "left", v: 0.2 }],
  hol: [{ kind: "wardrobe", against: "left", v: 0.5, d: 40, w: 120 }, { kind: "plant", against: "right", v: 0.8 }],
  birou: [{ kind: "desk", against: "back", u: 0.5 }, { kind: "chair", against: "none", u: 0.5, v: 0.72 }, { kind: "shelf", against: "left", v: 0.5 }, { kind: "lamp", against: "right", v: 0.85 }],
  dressing: [{ kind: "wardrobe", against: "back", u: 0.5 }, { kind: "wardrobe", against: "left", v: 0.5 }],
  balcon: [{ kind: "chair", against: "none", u: 0.35, v: 0.5 }, { kind: "plant", against: "back", u: 0.85 }],
  debara: [{ kind: "shelf", against: "back", u: 0.5 }],
  alta: [],
};

const SOFT = new Set(["sofa", "sofa_l", "armchair", "bed", "bed_single", "rug"]);
const KEEP_COLOR = new Set(["toilet", "sink", "bathtub", "shower", "washer", "fridge", "plant", "tv", "kitchen", "island"]);

/** Culoarea pe care o ia un obiect în stilul dat (sanitarele, electrocasnicele și plantele rămân cum sunt). */
export function styleColor(kind, pal) {
  if (KEEP_COLOR.has(kind)) return null;
  return SOFT.has(kind) ? pal.soft : pal.wood;
}

const roundTo = (x, s = 50) => Math.round(x / s) * s;

/** Prețul pe m² pentru un material (după desenul lui) și suprafață. */
export function finishPrice(key, target) {
  const m = MATERIALS[key];
  if (!m) return 0;
  const p = m.pattern;
  if (p === "marble") return FINISH_PRICE.marble;
  if (target === "floor") return p === "wood" || p === "herringbone" ? FINISH_PRICE.floor_wood : p === "tiles" ? FINISH_PRICE.floor_tiles : FINISH_PRICE.floor_other;
  if (p === "paint") return FINISH_PRICE.paint;
  if (p === "stripes" || p === "floral" || p === "geo") return FINISH_PRICE.wallpaper;
  if (p === "tiles") return FINISH_PRICE.tiles;
  if (p === "brick" || p === "stone" || p === "concrete") return FINISH_PRICE.stone;
  return FINISH_PRICE.wood;
}

/** Suprafețele camerei, în m²: pardoseala și pereții (perimetru interior × înălțime, fără goluri). */
export function roomAreas(model, room) {
  const floor = polygonArea((room.points || []).map((p) => [+p[0], +p[1]])) / 1e4;
  const faces = roomFaces(model, room);
  const per = faces.reduce((s, f) => s + Math.hypot(f.p2[0] - f.p1[0], f.p2[1] - f.p1[1]), 0) / 100;
  const h = (+model.settings?.wall_height || 260) / 100;
  return { floor: +floor.toFixed(1), wall: +(per * h).toFixed(1) };
}

/** Produsul partenerului pentru un tip, după nivel (cel mai ieftin / median / cel mai scump), dacă există. */
export function pickProduct(kind, products = [], level = "mediu") {
  const list = products.filter((p) => p.kind === kind && +p.price_min > 0).sort((a, b) => a.price_min - b.price_min);
  if (!list.length) return null;
  const pick = LEVELS[level]?.pick || "mid";
  return pick === "low" ? list[0] : pick === "high" ? list[list.length - 1] : list[Math.floor((list.length - 1) / 2)];
}

/** Ce tip de cameră e (câmpul `type`, altfel după nume). */
export function roomType(room) {
  if (room.type && ESSENTIALS[room.type]) return room.type;
  const n = (room.name || "").toLowerCase();
  const rules = [["baie", /baie|wc|grup sanitar/], ["bucatarie", /buc[aă]t/], ["dormitor", /dormitor|matrimonial/], ["camera_copii", /copi/],
    ["living", /living|zi\b|salon/], ["sufragerie", /sufrager|dining/], ["hol", /hol|antreu|coridor/], ["birou", /birou/],
    ["dressing", /dressing/], ["balcon", /balcon|teras|logie/], ["debara", /debara|c[aă]mar/]];
  return rules.find(([, re]) => re.test(n))?.[0] || "alta";
}

/**
 * Propunerea pentru o cameră.
 * Întoarce {room, type, floor, wall, add:[items fără id], recolor:[{id,color}], skipped:[kind], cost:{finishes, furniture, total}, lines}.
 */
export function proposeRoom(model, room, { style = "modern", level = "mediu", products = [], finishes = true, furniture = true } = {}) {
  const pal = STYLE_PALETTES[style] || STYLE_PALETTES.modern;
  const lv = LEVELS[level] || LEVELS.mediu;
  const type = roomType(room);
  const areas = roomAreas(model, room);
  const lines = [];

  let floor = null, wall = null, finishCost = 0;
  if (finishes) {
    floor = WET.has(type) ? pal.wet : pal.floor;
    wall = TILE_WALLS.has(type) ? pal.tiles : pal.wall;
    const fc = roundTo(areas.floor * finishPrice(floor, "floor") * lv.k);
    const wc = roundTo(areas.wall * finishPrice(wall, "wall") * lv.k);
    finishCost = fc + wc;
    lines.push({ label: `Pardoseală: ${MATERIALS[floor]?.label} (${areas.floor} m²)`, cost: fc });
    lines.push({ label: `Pereți: ${MATERIALS[wall]?.label} (${areas.wall} m²)`, cost: wc });
  }

  const existing = itemsInRoom(model, room);
  const add = [], recolor = [], skipped = [];
  let furnCost = 0;
  if (furniture) {
    for (const it of existing) {
      const c = styleColor(it.kind, pal);
      if (c && !it.locked && !it.product_id && !it.model && it.color !== c) recolor.push({ id: it.id, color: c });
    }
    // ce lipsește: fiecare obiect existent „acoperă” un esențial de același tip sau înrudit
    const pool = existing.map((it) => it.kind);
    const missing = [];
    for (const e of ESSENTIALS[type] || []) {
      const i = pool.findIndex((k) => kindRank(e.kind, k) != null && k !== "box" && k !== "custom");
      if (i >= 0) pool.splice(i, 1); else missing.push(e);
    }
    const objs = missing.map((e) => {
      const f = FURNITURE[e.kind];
      const p = pickProduct(e.kind, products, level);
      return {
        kind: e.kind, against: e.against, u: e.u ?? 0.5, v: e.v ?? 0.5,
        w: p ? +p.w : e.w || f.w, d: p ? +p.d : e.d || f.d, h: p ? +p.h : f.h,
        color: styleColor(e.kind, pal) || f.color, label: p ? p.name : f.label,
        _p: p,
      };
    });
    const faces = roomFaces(model, room);
    const { items, skipped: sk } = placeScan(model, room, defaultFacing(faces), objs, { keepItems: existing });
    // placeScan nu păstrează câmpurile extra: le refacem după ordinea tipurilor
    const left = objs.filter((o) => !sk.includes(o));
    for (const it of items) {
      const i = left.findIndex((o) => o.kind === it.kind);
      const o = left.splice(i, 1)[0];
      const p = o?._p;
      const price = p ? +p.price_min : roundTo((BASE_PRICE[it.kind] || 300) * lv.k);
      add.push({ ...it, product_id: p?.id || null, model: p?.model_url || null });
      furnCost += price;
      lines.push({ label: p ? `${p.name} (${[p.partner_name, p.brand].filter(Boolean).join(" · ") || "partener"})` : FURNITURE[it.kind]?.label || it.kind, cost: price, partner: !!p, url: p?.url || null });
    }
    skipped.push(...sk.map((o) => o.kind));
  }
  return { room: room.id, name: room.name || "", type, floor, wall, add, recolor, skipped,
    cost: { finishes: finishCost, furniture: furnCost, total: finishCost + furnCost }, lines };
}

/** Propunerile pentru toată casa + comparația cu bugetul. */
export function proposeDesign(model, opts = {}) {
  const rooms = (model.rooms || []).filter((r) => (r.points || []).length >= 3).map((r) => proposeRoom(model, r, opts));
  const total = rooms.reduce((s, r) => s + r.cost.total, 0);
  const budget = +opts.budget || 0;
  return { rooms, total, budget, over: budget > 0 && total > budget ? total - budget : 0 };
}

/** Nivelul potrivit pentru un buget dat (RON) și suprafața casei: sub ~1500 RON/m² economic, peste ~4000 premium. */
export function levelForBudget(model, budget) {
  const area = (model.rooms || []).reduce((s, r) => s + polygonArea((r.points || []).map((p) => [+p[0], +p[1]])) / 1e4, 0);
  if (!(budget > 0) || !(area > 0)) return "mediu";
  const perM2 = budget / area;
  return perM2 < 1500 ? "economic" : perM2 > 4000 ? "premium" : "mediu";
}

/** Aplică propunerile acceptate (camerele din `accepted`) într-un singur model nou. */
export function applyDesign(model, proposals, accepted, newId) {
  let m = model;
  const recolor = new Map();
  const added = [];
  for (const p of proposals) {
    if (!accepted.has(p.room)) continue;
    const room = (m.rooms || []).find((r) => r.id === p.room);
    if (!room) continue;
    if (p.floor) m = applyMaterial(m, { key: p.floor, target: "floor", scope: "room", room });
    if (p.wall) m = applyMaterial(m, { key: p.wall, target: "wall", scope: "room", room });
    for (const r of p.recolor) recolor.set(r.id, r.color);
    added.push(...p.add.map((it) => ({ ...it, id: newId() })));
  }
  if (!recolor.size && !added.length) return m;
  return { ...m, items: [...(m.items || []).map((it) => (recolor.has(it.id) ? { ...it, color: recolor.get(it.id) } : it)), ...added] };
}
