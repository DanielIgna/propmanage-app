/**
 * Geometria instalațiilor: poziții pe perete, fețele camerei (A, B, C, D), zone de instalare.
 * Unități cm, origine stânga-sus, y în jos. Fără React — testabil cu node --test.
 */
import { ELEMENT_TYPES } from "./schema";

/** Cadrul unui perete: lungime, direcție u, normala stângă n = (-uy, ux), unghi în grade. */
export function wallFrame(w) {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  return { L, ux, uy, nx: -uy, ny: ux, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
}

/** Punctul de pe perete la `offset` de capătul (x1,y1), deplasat `dist` cm spre fața `side`. */
export function wallPoint(w, offset, side = 1, dist = 0) {
  const f = wallFrame(w);
  return [w.x1 + f.ux * offset + f.nx * side * dist, w.y1 + f.uy * offset + f.ny * side * dist];
}

/** Proiecția unui punct pe peretele w: offset nelimitat, distanță cu semn (pozitivă pe fața +1). */
export function projectSigned(px, py, w) {
  const f = wallFrame(w);
  const rx = px - w.x1, ry = py - w.y1;
  return { offset: rx * f.ux + ry * f.uy, signed: rx * f.nx + ry * f.ny, L: f.L };
}

/**
 * Peretele cel mai apropiat de (x,y), dacă e la cel mult `maxDist` cm de față.
 * Întoarce { wall, offset, side } — ce trebuie salvat pe un fixture prins de perete.
 */
export function snapToWall(walls, x, y, maxDist = 40) {
  let best = null;
  for (const w of walls || []) {
    const p = projectSigned(x, y, w);
    if (p.offset < 0 || p.offset > p.L) continue;
    const gap = Math.abs(p.signed) - (w.thickness || 20) / 2;
    if (gap <= maxDist && (!best || gap < best.gap)) {
      best = { gap, wall: w.id, offset: Math.round(p.offset), side: p.signed >= 0 ? 1 : -1 };
    }
  }
  return best && { wall: best.wall, offset: best.offset, side: best.side };
}

/**
 * Pune un fixture prins de perete în coordonatele planului: centrul pe fața peretelui
 * (îngropat → în grosime, aplicat → în fața peretelui), rotit cu fața spre cameră.
 * Fixture-urile libere rămân neschimbate.
 */
export function placeOnWall(f, wall) {
  if (!f || !wall || f.wall !== wall.id) return f;
  const t = (wall.thickness || 20) / 2;
  const d = f.d || 4;
  const recessed = ELEMENT_TYPES[f.type]?.recessed;
  const side = f.side === -1 ? -1 : 1;
  const [x, y] = wallPoint(wall, f.offset || 0, side, recessed ? t - d / 2 : t + d / 2);
  const rot = Math.round(wallFrame(wall).angle + (side === 1 ? 0 : 180));
  return { ...f, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, rot };
}

/** Recalculează pozițiile tuturor fixture-urilor prinse de pereți (după ce s-au mutat pereții). */
export function syncAttached(model) {
  const byId = Object.fromEntries((model.walls || []).map((w) => [w.id, w]));
  let changed = false;
  const fixtures = (model.fixtures || []).map((f) => {
    if (!f.wall || !byId[f.wall]) return f;
    const g = placeOnWall(f, byId[f.wall]);
    if (g.x !== f.x || g.y !== f.y || g.rot !== f.rot) changed = true;
    return g;
  });
  return changed ? { ...model, fixtures } : model;
}

/** Aria cu semn a poligonului: pozitivă = sens orar pe ecran (y în jos). */
function signedArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

const LABELS = "ABCDEFGHIJKL";

/**
 * Fețele camerei, etichetate A, B, C, D… în sens orar, începând cu peretele ușii de intrare.
 * Fiecare față: { label, p1, p2, len, wall, side, a, b } unde a, b = offset-urile capetelor pe perete
 * (b < a când fața merge invers peretelui). `wall` = null dacă latura nu are perete desenat.
 */
export function roomFaces(model, room) {
  const pts = (room?.points || []).map((p) => [+p[0], +p[1]]);
  if (pts.length < 3) return [];
  if (signedArea(pts) < 0) pts.reverse();
  const walls = model.walls || [];
  const faces = pts.map((p1, i) => {
    const p2 = pts[(i + 1) % pts.length];
    const ex = p2[0] - p1[0], ey = p2[1] - p1[1];
    const len = Math.hypot(ex, ey) || 1;
    const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
    // normala spre interior la un poligon orar pe ecran = normala stângă a laturii
    const inx = -ey / len, iny = ex / len;
    let best = null;
    for (const w of walls) {
      const f = wallFrame(w);
      if (Math.abs(f.ux * ey / len - f.uy * ex / len) > 0.03) continue; // neparalel
      const pm = projectSigned(mx, my, w);
      if (pm.offset < -1 || pm.offset > f.L + 1) continue;
      const gap = Math.abs(pm.signed);
      if (gap > (w.thickness || 20) / 2 + 5) continue;
      if (!best || gap < best.gap) best = { gap, w, f };
    }
    const face = { p1, p2, len: Math.round(len), wall: null, side: 1, a: 0, b: len };
    if (best) {
      const { w, f } = best;
      face.wall = w.id;
      face.side = f.nx * inx + f.ny * iny >= 0 ? 1 : -1;
      face.a = projectSigned(p1[0], p1[1], w).offset;
      face.b = projectSigned(p2[0], p2[1], w).offset;
    }
    return face;
  });
  // fața A = cea cu ușa de intrare (prima ușă găsită pe o față a camerei)
  const doorFace = faces.findIndex((fc) => fc.wall && (model.openings || []).some((o) =>
    o.wall === fc.wall && o.kind === "door" && o.offset >= Math.min(fc.a, fc.b) && o.offset <= Math.max(fc.a, fc.b)));
  const start = Math.max(0, doorFace);
  return faces.map((_, i) => faces[(start + i) % faces.length]).map((fc, i) => ({ ...fc, label: LABELS[i] || `F${i + 1}` }));
}

/** Offset pe perete → coordonata u pe față (0 = colțul stâng al desfășuratei, privind peretele din cameră). */
export const faceU = (face, offset) => (face.b >= face.a ? offset - face.a : face.a - offset);
/** u pe față → offset pe perete. */
export const faceOffset = (face, u) => (face.b >= face.a ? face.a + u : face.a - u);

/**
 * Tot ce apare pe desfășurata unei fețe, în coordonate (u, z) cu z de la pardoseală.
 * openings: goluri; fixtures: puncte de pe fața asta; runs: trasee îngropate în perete;
 * items: mobilier lipit de perete (≤ 15 cm), ca siluetă.
 */
export function faceContents(model, face) {
  const out = { openings: [], fixtures: [], runs: [], items: [] };
  if (!face?.wall) return out;
  const w = (model.walls || []).find((x) => x.id === face.wall);
  if (!w) return out;
  const lo = Math.min(face.a, face.b) - 1, hi = Math.max(face.a, face.b) + 1;
  const within = (off) => off >= lo && off <= hi;
  for (const o of model.openings || []) {
    if (o.wall !== w.id || !within(o.offset)) continue;
    const z0 = o.kind === "window" ? +o.sill || 0 : 0;
    out.openings.push({ el: o, u: faceU(face, o.offset), w: +o.width, z0, z1: z0 + (+o.height || 210) });
  }
  for (const f of model.fixtures || []) {
    if (f.wall !== w.id || (f.side || 1) !== face.side || !within(f.offset)) continue;
    out.fixtures.push({ el: f, u: faceU(face, f.offset), z: +f.z || 0 });
  }
  for (const r of model.runs || []) {
    if (r.wall !== w.id) continue;
    const pts = (r.points || []).map((p) => {
      const q = projectSigned(p[0], p[1], w);
      return [faceU(face, q.offset), +p[2] || 0, q.signed];
    });
    if (pts.some(([u]) => u >= -1 && u <= face.len + 1) && pts.every((p) => Math.sign(p[2] || face.side) === face.side)) {
      out.runs.push({ el: r, pts: pts.map(([u, z]) => [u, z]) });
    }
  }
  const t = (w.thickness || 20) / 2;
  for (const it of model.items || []) {
    const q = projectSigned(it.x, it.y, w);
    if (Math.sign(q.signed) !== face.side || !within(q.offset)) continue;
    const half = Math.min(it.w || 60, it.d || 60) / 2;
    if (Math.abs(q.signed) - t - half > 15) continue;
    const along = Math.abs(Math.cos((((it.rot || 0) - wallFrame(w).angle) * Math.PI) / 180)) > 0.7 ? it.w : it.d;
    out.items.push({ el: it, u: faceU(face, q.offset), w: +along || 60, z0: +it.z || 0, z1: (+it.z || 0) + (+it.h || 80) });
  }
  return out;
}

/** Punctul (x, y, z) din lume pentru coordonatele (u, z) de pe față, în grosimea peretelui (`depth` cm sub față). */
export function faceToWorld(model, face, u, z, depth = 3) {
  const w = (model.walls || []).find((x) => x.id === face.wall);
  if (!w) return null;
  const [x, y] = wallPoint(w, faceOffset(face, u), face.side, (w.thickness || 20) / 2 - depth);
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(z)];
}

/**
 * Zonele de instalare pe o față (practica curentă pentru trasee îngropate):
 * orizontal 15–45 cm sub tavan și 15–45 cm deasupra pardoselii; vertical 10–30 cm de colțuri și de goluri.
 * Traseele și dozele în afara zonelor sunt greu de ghicit la găurit — de aici verificările.
 */
export function installZones(face, wallHeight, contents) {
  const H = wallHeight || 260, len = face.len;
  const zones = [
    { kind: "h", u0: 0, u1: len, z0: H - 45, z1: H - 15 },
    { kind: "h", u0: 0, u1: len, z0: 15, z1: 45 },
    { kind: "v", u0: 10, u1: 30, z0: 0, z1: H },
    { kind: "v", u0: len - 30, u1: len - 10, z0: 0, z1: H },
  ];
  for (const o of contents?.openings || []) {
    const l = o.u - o.w / 2, r = o.u + o.w / 2;
    zones.push({ kind: "v", u0: l - 30, u1: l - 10, z0: 0, z1: H }, { kind: "v", u0: r + 10, u1: r + 30, z0: 0, z1: H });
  }
  return zones.map((z) => ({ ...z, u0: Math.max(0, z.u0), u1: Math.min(len, z.u1) })).filter((z) => z.u1 > z.u0);
}

/** Punctul (u, z) e într-o zonă de instalare? */
export const inZone = (zones, u, z) => zones.some((q) => u >= q.u0 && u <= q.u1 && z >= q.z0 && z <= q.z1);

/**
 * Cutia 3D a unui fixture, în cm: centru [x, înălțime, y] (y al planului devine adâncimea scenei),
 * dimensiuni [w, h, d] și rotația în jurul verticalei (radiani, sensul scenei 3D).
 * `z` = cota de jos față de pardoseală.
 */
export function fixtureBox(f) {
  const w = Math.max(1, +f.w || 6), h = Math.max(1, +f.h || 6), d = Math.max(1, +f.d || 4);
  const z = Number.isFinite(+f.z) ? +f.z : 0;
  return { pos: [+f.x || 0, z + h / 2, +f.y || 0], size: [w, h, d], rotY: -((+f.rot || 0) * Math.PI) / 180 };
}

/** Segmentele unui traseu [[x,y,z],...] în coordonatele scenei [x, z, y] (cm); sare peste cele de lungime 0. */
export function runSegments(points) {
  const pts = (points || []).filter((p) => Array.isArray(p) && p.length >= 2)
    .map(([x, y, z]) => [+x || 0, Number.isFinite(+z) ? +z : 0, +y || 0]);
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (len > 0.01) out.push({ a, b, len, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] });
  }
  return out;
}
