/**
 * Pipeline automat după încărcarea planului (F2): pune punctele standard pe un plan recunoscut,
 * apoi rulează instalațiile (autoMep). Funcții pure, fără React.
 *
 * Puncte standard, pe cameră (doar în camerele fără puncte electrice puse de mână):
 *  - o lampă în centru;
 *  - un întrerupător lângă fiecare ușă, pe interior;
 *  - o priză dublă pe fiecare față cu perete de min. 120 cm, în cel mai lung segment liber (în camerele umede max. una).
 * Echipamente, doar dacă lipsesc: tabloul electric și distribuitorul lângă ușa holului (sau a primei camere),
 * recuperatorul în tavanul holului.
 * Tot ce se generează poartă `gen: "points"`, ca o nouă rulare să înlocuiască doar ce a pus ea.
 */
import { makeFixture } from "./schema";
import { roomFaces, placeOnWall } from "./geometry";
import { autoMep, isWet } from "./autoMep";
import { roomOf } from "./circuits";

const arr = (v) => (Array.isArray(v) ? v : []);
const ELECTRIC = new Set(["priza", "priza_dubla", "intrerupator", "lampa"]);
const HALL = /hol|hall|antreu/i;
const MIN_FACE = 120;
const SWITCH_GAP = 15;
const EDGE = 30;

function center(pts) {
  const xs = pts.map((p) => +p[0]), ys = pts.map((p) => +p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** Golurile (uși, ferestre) de pe o față, ca intervale [lo, hi] pe offset-ul peretelui. */
function faceGaps(model, face) {
  return arr(model.openings).filter((o) => o.wall === face.wall).map((o) => {
    const h = (+o.width || 90) / 2;
    return { o, lo: +o.offset - h, hi: +o.offset + h };
  }).filter((g) => g.hi >= Math.min(face.a, face.b) && g.lo <= Math.max(face.a, face.b));
}

/** Mijlocul celui mai lung segment liber de pe față (offset pe perete) sau null dacă nu încape o priză. */
function freeSpot(model, face) {
  const lo = Math.min(face.a, face.b) + EDGE, hi = Math.max(face.a, face.b) - EDGE;
  if (hi - lo < 20) return null;
  const busy = faceGaps(model, face).map((g) => [g.lo - SWITCH_GAP - 10, g.hi + SWITCH_GAP + 10]).sort((p, q) => p[0] - q[0]);
  let best = null, cur = lo;
  for (const [a, b] of [...busy, [hi, hi]]) {
    const end = Math.min(a, hi);
    if (end - cur >= 20 && (!best || end - cur > best[1] - best[0])) best = [cur, end];
    cur = Math.max(cur, b);
  }
  return best ? Math.round((best[0] + best[1]) / 2) : null;
}

function onWall(model, type, face, offset, extra = {}) {
  const wall = arr(model.walls).find((w) => w.id === face.wall);
  return placeOnWall(makeFixture(type, 0, 0, { wall: face.wall, offset: Math.round(offset), side: face.side, gen: "points", auto: true, ...extra }), wall);
}

/** Lângă ușa camerei: offset-ul întrerupătorului (partea dinspre interiorul feței). */
function besideDoor(face, door) {
  const h = (+door.width || 90) / 2 + SWITCH_GAP;
  const lo = Math.min(face.a, face.b), hi = Math.max(face.a, face.b);
  const right = +door.offset + h, left = +door.offset - h;
  return right <= hi - 5 ? right : left >= lo + 5 ? left : null;
}

/** Puncte electrice standard. Întoarce { model, added }. */
export function electricPoints(model) {
  const kept = arr(model.fixtures).filter((f) => f.gen !== "points");
  const m = { ...model, fixtures: kept };
  const manualRooms = new Set(kept.filter((f) => ELECTRIC.has(f.type)).map((f) => roomOf(m, f)?.id).filter(Boolean));
  const added = [];
  const rooms = arr(model.rooms).filter((r) => arr(r.points).length >= 3);

  for (const room of rooms) {
    if (manualRooms.has(room.id)) continue;
    const faces = roomFaces(m, room).filter((fc) => fc.wall);
    const [cx, cy] = center(room.points);
    added.push(makeFixture("lampa", Math.round(cx), Math.round(cy), { room: room.id, gen: "points", auto: true }));
    for (const fc of faces) {
      for (const g of faceGaps(m, fc).filter((g) => g.o.kind === "door")) {
        const off = besideDoor(fc, g.o);
        if (off != null) added.push(onWall(m, "intrerupator", fc, off, { room: room.id }));
      }
    }
    let sockets = 0;
    for (const fc of faces) {
      if (fc.len < MIN_FACE || (isWet(room) && sockets >= 1)) continue;
      const off = freeSpot(m, fc);
      if (off == null) continue;
      added.push(onWall(m, "priza_dubla", fc, off, { room: room.id }));
      sockets++;
    }
  }

  // echipamente: doar dacă lipsesc
  const has = (t) => kept.some((f) => f.type === t);
  const host = rooms.find((r) => HALL.test(`${r.type || ""} ${r.name || ""}`)) || rooms[0];
  if (host) {
    const faces = roomFaces(m, host).filter((fc) => fc.wall);
    const fc = faces[0];
    if (fc) {
      const door = faceGaps(m, fc).find((g) => g.o.kind === "door");
      const lo = Math.min(fc.a, fc.b) + EDGE, hi = Math.max(fc.a, fc.b) - EDGE;
      const near = (d) => Math.min(hi, Math.max(lo, door ? +door.o.offset + d : (lo + hi) / 2 + d));
      if (!has("tablou")) added.push(onWall(m, "tablou", fc, near(door ? -((+door.o.width || 90) / 2 + 40) : 0), { room: host.id, label: "Tablou electric" }));
      if (!has("distribuitor")) added.push(onWall(m, "distribuitor", fc, near(door ? -((+door.o.width || 90) / 2 + 90) : 60), { room: host.id }));
    }
    if (!has("recuperator")) {
      const [cx, cy] = center(host.points);
      added.push(makeFixture("recuperator", Math.round(cx), Math.round(cy), { room: host.id, gen: "points", auto: true }));
    }
  }

  return { model: { ...m, fixtures: [...kept, ...added] }, added: added.length };
}

/** Puncte standard + instalațiile complete (electric, încălzire, ventilație). Întoarce { model, errors, added }. */
export function autoPipeline(model) {
  const p = electricPoints(model);
  const r = autoMep(p.model);
  return { model: r.model, errors: r.errors, added: p.added };
}
