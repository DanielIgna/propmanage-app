/**
 * Evaluările House Health puse în model: sesiuni de evaluare (`model.evals`) și măsurători
 * (`model.readings`) legate de un punct din 3D. Din ele rezultă starea fiecărei camere
 * (hartă pe camere), scorul, comparația cu evaluarea anterioară și zonele de remediat.
 *
 * Pragurile sunt orientative (confort și risc de igrasie/mucegai), nu înlocuiesc raportul specialistului.
 */
import { pointInPolygon, centroid } from "../studioLib";

const arr = (v) => (Array.isArray(v) ? v : []);
const nid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Tipuri de măsurători. Prag numeric:
 *  - `max: {limit, fix}`: valoare ≥ limit → la limită, > fix → de remediat
 *  - `min: {limit, fix}`: valoare < limit → la limită, < fix → de remediat
 *  - `band: {ok:[a,b], limit:[c,d]}`: în [a,b] bine, în [c,d] la limită, altfel de remediat
 *  - `options`: rezultat dintr-o listă; doar `ok` e în regulă
 */
export const READING_KINDS = {
  rh: { label: "Umiditate aer", unit: "%", group: "humidity", device: "Testo 605i",
    band: { ok: [40, 60], limit: [30, 65] }, hint: "Ideal 40–60%. Peste 65% apare riscul de mucegai." },
  wall: { label: "Umiditate în perete", unit: "%", group: "humidity", device: "Bosch D-Tect 200C",
    max: { limit: 3, fix: 5 }, hint: "Tencuială/zidărie uscată: sub 3%. Peste 5%: infiltrație sau igrasie." },
  co2: { label: "CO₂", unit: "ppm", group: "air", device: "Testo 405i",
    max: { limit: 1000, fix: 1400 }, hint: "Sub 1000 ppm aer bun. Peste 1400 ppm ventilație insuficientă." },
  surface: { label: "Temperatură suprafață", unit: "°C", group: "thermal", device: "Testo 860i",
    min: { limit: 15, fix: 12.6 }, hint: "Sub 12,6 °C (la 20 °C în cameră) suprafața condensează: punte termică." },
  radon: { label: "Radon", unit: "Bq/m³", group: "radon", device: "Detector radon",
    max: { limit: 100, fix: 300 }, hint: "Nivel de referință național: 300 Bq/m³. Recomandat sub 100." },
  socket: { label: "Verificare priză", unit: "", group: "electric", device: "UNI-T UT682D",
    options: { ok: "Corectă", no_earth: "Fără împământare", polarity: "Polaritate inversată", rcd: "Diferențialul nu declanșează" },
    hint: "Orice defect de priză se remediază." },
};

export const HEALTH_GROUPS = { humidity: "Umiditate", air: "Aer", thermal: "Termic", radon: "Radon", electric: "Electric" };
export const HEALTH_LABEL = { ok: "Bun", limit: "La limită", fix: "De remediat", none: "Nemăsurat" };
export const HEALTH_COLOR = { ok: "#16a34a", limit: "#d97706", fix: "#dc2626", none: "#94a3b8" };
const LEVEL_SCORE = { ok: 100, limit: 60, fix: 20 };
const RANK = { ok: 0, limit: 1, fix: 2 };
export const worse = (a, b) => (RANK[a] >= RANK[b] ? a : b);

/** Nivelul unei măsurători: "ok" | "limit" | "fix" (null dacă valoarea lipsește). */
export function readingLevel(r) {
  const k = READING_KINDS[r?.kind];
  if (!k) return null;
  if (k.options) return k.options[r.value] ? (r.value === "ok" ? "ok" : "fix") : null;
  const v = Number(r.value);
  if (r.value === "" || r.value == null || !Number.isFinite(v)) return null;
  if (k.max) return v > k.max.fix ? "fix" : v >= k.max.limit ? "limit" : "ok";
  if (k.min) return v < k.min.fix ? "fix" : v < k.min.limit ? "limit" : "ok";
  if (k.band) {
    const [a, b] = k.band.ok, [c, d] = k.band.limit;
    return v >= a && v <= b ? "ok" : v >= c && v <= d ? "limit" : "fix";
  }
  return null;
}

/** Valoarea cu unitate, pentru etichete: „68 %”, „Fără împământare”. */
export function readingText(r) {
  const k = READING_KINDS[r?.kind];
  if (!k) return String(r?.value ?? "");
  if (k.options) return k.options[r.value] || "—";
  return `${String(r.value).replace(".", ",")} ${k.unit}`.trim();
}

// ------------------------------------------------------------------ evaluări (sesiuni)

/** Evaluările, cea mai recentă prima (după dată, apoi după creare). */
export const evalList = (model) => [...arr(model.evals)].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.created || "").localeCompare(a.created || ""));
export const latestEval = (model) => evalList(model)[0] || null;
/** Evaluarea dinaintea celei date (pentru comparație), sau null. */
export function previousEval(model, evalId) {
  const list = evalList(model);
  const i = list.findIndex((e) => e.id === evalId);
  return i >= 0 ? list[i + 1] || null : null;
}

export function addEval(model, { date, title = "" }, by, now = new Date().toISOString()) {
  const ev = { id: nid("ev"), date: /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : now.slice(0, 10), title: String(title).slice(0, 80), by: by || "—", created: now };
  return { model: { ...model, evals: [...arr(model.evals), ev] }, ev };
}
export const updateEval = (model, id, patch) => ({ ...model, evals: arr(model.evals).map((e) => (e.id === id ? { ...e, ...patch } : e)) });
/** Șterge evaluarea împreună cu măsurătorile ei. */
export const removeEval = (model, id) => ({
  ...model, evals: arr(model.evals).filter((e) => e.id !== id), readings: arr(model.readings).filter((r) => r.eval !== id),
});

// ------------------------------------------------------------------ măsurători

export function addReading(model, { eval: evalId, kind, value, at, note = "" }, by, now = new Date().toISOString()) {
  if (!READING_KINDS[kind] || !arr(model.evals).some((e) => e.id === evalId) || arr(at).length !== 3) return { model, reading: null };
  const reading = {
    id: nid("rd"), eval: evalId, kind, value: READING_KINDS[kind].options ? String(value) : Number(value),
    at: at.map((v) => Math.round(v)), lvl: model.level?.id || null, note: String(note).slice(0, 300), by: by || "—", created: now,
  };
  return { model: { ...model, readings: [...arr(model.readings), reading] }, reading };
}
export const updateReading = (model, id, patch) => ({ ...model, readings: arr(model.readings).map((r) => (r.id === id ? { ...r, ...patch } : r)) });
export const removeReading = (model, id) => ({ ...model, readings: arr(model.readings).filter((r) => r.id !== id) });

/** Măsurătorile unei evaluări de pe etajul curent, cu nivelul calculat. */
export function evalReadings(model, evalId) {
  const lvl = model.level?.id || null;
  return arr(model.readings)
    .filter((r) => r.eval === evalId && (r.lvl || null) === lvl && arr(r.at).length === 3)
    .map((r) => ({ ...r, level: readingLevel(r) }))
    .filter((r) => r.level);
}

/** Camera în care cade un punct (doar camerele etajului curent). */
export function roomAt(model, at) {
  return arr(model.rooms).find((r) => arr(r.points).length >= 3 && pointInPolygon(at[0], at[1], r.points)) || null;
}
/** Punctul de măsură implicit al unei camere: centrul, la 120 cm. */
export function roomPoint(room, z = 120) {
  const [x, y] = centroid(room.points);
  return [Math.round(x), Math.round(y), z];
}

const avg = (xs) => Math.round(xs.reduce((s, v) => s + v, 0) / xs.length);

/**
 * Starea camerelor pentru o evaluare: [{ room, level, score, readings, worst, delta, prevScore }].
 * `level` = cea mai rea măsurătoare din cameră; `score` 0–100 = media (bun 100, la limită 60, de remediat 20);
 * `delta` = diferența de scor față de evaluarea anterioară (null dacă nu există).
 */
export function roomHealth(model, evalId) {
  const rooms = arr(model.rooms).filter((r) => arr(r.points).length >= 3);
  const prev = previousEval(model, evalId);
  const group = (id) => {
    const by = new Map(rooms.map((r) => [r.id, []]));
    for (const r of id ? evalReadings(model, id) : []) {
      const room = roomAt(model, r.at);
      if (room) by.get(room.id).push(r);
    }
    return by;
  };
  const cur = group(evalId), old = group(prev?.id);
  return rooms.map((room) => {
    const rs = cur.get(room.id);
    const ps = old.get(room.id);
    const score = rs.length ? avg(rs.map((r) => LEVEL_SCORE[r.level])) : null;
    const prevScore = ps.length ? avg(ps.map((r) => LEVEL_SCORE[r.level])) : null;
    const level = rs.length ? rs.map((r) => r.level).reduce(worse, "ok") : "none";
    const worst = rs.filter((r) => r.level === level && level !== "ok");
    return { room, level, score, readings: rs, worst, prevScore, delta: score != null && prevScore != null ? score - prevScore : null };
  });
}

/** Scorul general al unei evaluări (media camerelor măsurate) sau null. */
export function healthScore(list) {
  const s = list.filter((x) => x.score != null).map((x) => x.score);
  return s.length ? avg(s) : null;
}

/** Zonele de remediat din cea mai recentă evaluare (pentru `remediation`). */
export function healthZones(model) {
  const ev = latestEval(model);
  if (!ev) return [];
  return evalReadings(model, ev.id).filter((r) => r.level !== "ok").map((r) => {
    const k = READING_KINDS[r.kind];
    const room = roomAt(model, r.at);
    return {
      id: `h:${r.id}`, level: r.level, source: "evaluare", at: r.at, ref: room ? { type: "room", id: room.id } : null, reading: r.id,
      msg: `${k.label}${room?.name ? ` (${room.name})` : ""}: ${readingText(r)}. ${k.hint}`,
    };
  });
}
