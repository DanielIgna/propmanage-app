/**
 * Etaje (niveluri) suprapuse. Nivelul activ stă în colecțiile de sus ale modelului (walls, rooms, ...)
 * cu meta în `model.level`; celelalte în `model.levels`. Schimbarea nivelului = schimb de colecții,
 * așa că editorul, 2D, 3D și salvarea lucrează mereu doar cu nivelul activ.
 * `elev` = cota pardoselii (cm) față de parter.
 */
export const LEVEL_KEYS = ["walls", "openings", "rooms", "items", "fixtures", "runs"];
export const MAX_LEVELS = 6;
export const FLOOR_SLAB = 20;

const nid = () => Math.random().toString(36).slice(2, 10);
const arr = (v) => (Array.isArray(v) ? v : []);
const fin = (v, d) => (Number.isFinite(+v) ? +v : d);

export const DEFAULT_LEVEL = { id: "L0", name: "Parter", elev: 0 };

/** Normalizează meta-datele de nivel (modele vechi: un singur nivel „Parter”). */
export function cleanLevels(m) {
  const level = m.level && typeof m.level === "object"
    ? { id: String(m.level.id || "L0"), name: String(m.level.name || "Parter").slice(0, 40), elev: fin(m.level.elev, 0) }
    : { ...DEFAULT_LEVEL };
  const seen = new Set([level.id]);
  const levels = arr(m.levels).filter((l) => l && typeof l === "object").slice(0, MAX_LEVELS - 1).map((l) => {
    let id = String(l.id || nid());
    if (seen.has(id)) id = nid();
    seen.add(id);
    const out = { id, name: String(l.name || "Etaj").slice(0, 40), elev: fin(l.elev, 0) };
    for (const k of LEVEL_KEYS) out[k] = arr(l[k]);
    return out;
  });
  return { level, levels };
}

const pack = (m) => {
  const o = { ...m.level };
  for (const k of LEVEL_KEYS) o[k] = arr(m[k]);
  return o;
};

/** Toate nivelurile, de jos în sus: [{id, name, elev, active}]. */
export function listLevels(m) {
  const cur = m.level || DEFAULT_LEVEL;
  return [{ ...cur, active: true }, ...arr(m.levels).map((l) => ({ id: l.id, name: l.name, elev: l.elev, active: false }))]
    .sort((a, b) => a.elev - b.elev);
}

/** Datele unui nivel (activ sau nu) ca obiect cu colecții. */
export function levelData(m, id) {
  if (!id || id === m.level?.id) return pack(m);
  return arr(m.levels).find((l) => l.id === id) || null;
}

/** Comută pe nivelul `id`: nivelul curent intră în `levels`, cel ales urcă în colecțiile de sus. */
export function switchLevel(m, id) {
  if (!id || id === m.level?.id) return m;
  const target = arr(m.levels).find((l) => l.id === id);
  if (!target) return m;
  const out = { ...m, level: { id: target.id, name: target.name, elev: target.elev } };
  for (const k of LEVEL_KEYS) out[k] = arr(target[k]);
  out.levels = [...arr(m.levels).filter((l) => l.id !== id), pack(m)];
  return out;
}

/** Înălțimea de etaj tipică (perete + placă). */
export const storeyHeight = (m) => fin(m.settings?.wall_height, 260) + FLOOR_SLAB;

/**
 * Adaugă un nivel deasupra (dir=1) sau dedesubt (dir=-1) și comută pe el.
 * copyWalls: copiază pereții nivelului activ (fără uși/ferestre) — punct de plecare pentru etajul nou.
 */
export function addLevel(m, dir = 1, { copyWalls = true, name } = {}) {
  const all = listLevels(m);
  if (all.length >= MAX_LEVELS) return m;
  const h = storeyHeight(m);
  const edge = dir > 0 ? all[all.length - 1].elev + h : all[0].elev - h;
  const above = all.filter((l) => l.elev > 0).length, below = all.filter((l) => l.elev < 0).length;
  const lv = {
    id: nid(),
    name: name || (dir > 0 ? `Etaj ${above + 1}` : below ? `Subsol ${below + 1}` : "Subsol"),
    elev: edge, walls: [], openings: [], rooms: [], items: [], fixtures: [], runs: [],
  };
  if (copyWalls) lv.walls = arr(m.walls).map((w) => ({ ...w, id: nid(), finishes: w.finishes, locked: false }));
  return switchLevel({ ...m, levels: [...arr(m.levels), lv] }, lv.id);
}

export function renameLevel(m, id, name) {
  const n = String(name || "").trim().slice(0, 40);
  if (!n) return m;
  if (id === m.level?.id) return { ...m, level: { ...m.level, name: n } };
  return { ...m, levels: arr(m.levels).map((l) => (l.id === id ? { ...l, name: n } : l)) };
}

/** Șterge un nivel; dacă e cel activ, trece pe cel mai apropiat. Ultimul nivel nu se poate șterge. */
export function deleteLevel(m, id) {
  if (!arr(m.levels).length) return m;
  let cur = m;
  if (id === m.level?.id) {
    const others = listLevels(m).filter((l) => !l.active);
    const near = others.sort((a, b) => Math.abs(a.elev - m.level.elev) - Math.abs(b.elev - m.level.elev))[0];
    cur = switchLevel(m, near.id);
  }
  return { ...cur, levels: arr(cur.levels).filter((l) => l.id !== id), views: arr(cur.views).filter((v) => v.level !== id) };
}

/** Nivelul imediat de dedesubt (pentru conturul fantomă din plan). */
export function levelBelow(m) {
  const all = listLevels(m);
  const i = all.findIndex((l) => l.active);
  return i > 0 ? levelData(m, all[i - 1].id) : null;
}
