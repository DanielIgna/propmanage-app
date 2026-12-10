/**
 * Tur virtual: puncte de vedere salvate și deplasare la înălțimea ochilor cu coliziuni.
 * Unități cm, plan cu originea sus-stânga (y în jos). yaw = unghiul privirii în plan
 * (0 = spre +x, π/2 = spre +y), pitch = în sus/jos (radiani).
 */
import { wallLen, wallSegments, centroid, pointInPolygon } from "../studioLib";

export const EYE = 160;
export const BODY_R = 22; // raza „corpului” la coliziuni
export const MAX_VIEWS = 40;

const nid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fin = (v, d) => (Number.isFinite(+v) ? +v : d);

export function makeView(pose, name) {
  return {
    id: nid(), name: (name || "Vedere").slice(0, 60),
    x: Math.round(fin(pose.x, 0)), y: Math.round(fin(pose.y, 0)), z: Math.round(clamp(fin(pose.z, EYE), 20, 3000)),
    yaw: +fin(pose.yaw, 0).toFixed(4), pitch: +clamp(fin(pose.pitch, 0), -1.4, 1.4).toFixed(4),
    ...(pose.level ? { level: String(pose.level).slice(0, 40) } : {}),
  };
}

export const cleanViews = (v) => (Array.isArray(v) ? v : [])
  .filter((x) => x && Number.isFinite(+x.x) && Number.isFinite(+x.y))
  .slice(0, MAX_VIEWS)
  .map((x) => ({ ...makeView(x, x.name), id: x.id || nid() }));

/** Obstacole ca segmente [ax, ay, bx, by, jumătate de grosime]. Ușile și golurile se pot traversa; ferestrele nu. */
export function blockers(model) {
  const out = [];
  const ops = model.openings || [];
  for (const w of model.walls || []) {
    const L = wallLen(w);
    if (L < 1) continue;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, h = (w.thickness || 20) / 2;
    const segs = wallSegments(w, ops, 260).filter((s) => s.y0 === 0);
    for (const s of segs) {
      if (s.opening && s.opening.kind !== "window") continue; // ușă/gol → trecere
      out.push([w.x1 + ux * s.a, w.y1 + uy * s.a, w.x1 + ux * s.b, w.y1 + uy * s.b, h]);
    }
  }
  // mobilierul înalt (masă, dulap, canapea) blochează; covoarele și obiectele joase nu
  for (const it of model.items || []) {
    if ((it.h || 0) < 40 || (it.z || 0) > 100) continue;
    const a = ((it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const hw = (it.w || 60) / 2, hd = (it.d || 60) / 2;
    const p = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => [it.x + x * c - y * s, it.y + x * s + y * c]);
    for (let i = 0; i < 4; i += 1) { const q = p[(i + 1) % 4]; out.push([p[i][0], p[i][1], q[0], q[1], 0]); }
  }
  return out;
}

function segDist(px, py, [ax, ay, bx, by]) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

export const collides = (x, y, bl, r = BODY_R) => bl.some((s) => segDist(x, y, s) < r + s[4]);

/** Mută din (x,y) cu (dx,dy); alunecă de-a lungul pereților. Pași mici ca să nu sară prin pereți subțiri. */
export function step(x, y, dx, dy, bl, r = BODY_R) {
  if (collides(x, y, bl, r)) return [x + dx, y + dy]; // deja „în” obstacol → lasă-l să iasă
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5));
  const sx = dx / n, sy = dy / n;
  for (let i = 0; i < n; i += 1) {
    if (!collides(x + sx, y + sy, bl, r)) { x += sx; y += sy; } else if (!collides(x + sx, y, bl, r)) x += sx;
    else if (!collides(x, y + sy, bl, r)) y += sy;
    else break;
  }
  return [x, y];
}

/** Cel mai apropiat punct liber de (x,y), căutat în spirală (până la ~3 m). */
export function freeSpot(x, y, bl, r = BODY_R) {
  if (!collides(x, y, bl, r)) return [x, y];
  for (let d = 10; d <= 300; d += 10) {
    for (let a = 0; a < 16; a += 1) {
      const px = x + Math.cos((a * Math.PI) / 8) * d, py = y + Math.sin((a * Math.PI) / 8) * d;
      if (!collides(px, py, bl, r)) return [px, py];
    }
  }
  return [x, y];
}

/** Distanța liberă până la cel mai apropiat obstacol. */
export const clearance = (x, y, bl) => bl.reduce((m, s) => Math.min(m, segDist(x, y, s) - s[4]), Infinity);

/** Cât de departe vezi/mergi din (x,y) pe direcția yaw (până la max cm). */
export function freeRun(x, y, yaw, bl, max = 800, r = BODY_R) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (let d = 10; d <= max; d += 10) if (collides(x + c * d, y + s * d, bl, r)) return d - 10;
  return max;
}

/** Direcția cea mai deschisă (nu spre un perete sau un colț). */
export function openYaw(x, y, bl) {
  let best = 0, bd = -1;
  for (let a = 0; a < 24; a += 1) {
    const yaw = (a * Math.PI) / 12, d = freeRun(x, y, yaw, bl);
    if (d > bd + 1) { bd = d; best = yaw; }
  }
  return best;
}

/** Locul de pornire într-o cameră: cât mai departe de pereți și mobilier, aproape de centru; privirea spre spațiul liber. */
export function roomStart(points, bl) {
  const [cx, cy] = centroid(points);
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  let best = null, bs = -Infinity;
  for (let x = Math.min(...xs) + 10; x < Math.max(...xs); x += 15) {
    for (let y = Math.min(...ys) + 10; y < Math.max(...ys); y += 15) {
      if (!pointInPolygon(x, y, points)) continue;
      const c = clearance(x, y, bl);
      if (c < BODY_R + 5) continue;
      const sc = Math.min(c, 90) - Math.hypot(x - cx, y - cy) * 0.15;
      if (sc > bs) { bs = sc; best = [x, y]; }
    }
  }
  const [x, y] = best || freeSpot(cx, cy, bl);
  return { x, y, yaw: openYaw(x, y, bl) };
}

/** Interpolare între două poze (unghiul pe drumul cel mai scurt), t ∈ [0,1] cu ease-in-out. */
export function lerpPose(a, b, t) {
  const e = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
  let dy = (b.yaw - a.yaw) % (2 * Math.PI);
  if (dy > Math.PI) dy -= 2 * Math.PI;
  if (dy < -Math.PI) dy += 2 * Math.PI;
  const L = (k) => a[k] + (b[k] - a[k]) * e;
  return { x: L("x"), y: L("y"), z: L("z"), pitch: L("pitch"), yaw: a.yaw + dy * e };
}
