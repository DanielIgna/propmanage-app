// Poză → siluetă → date pentru corp 3D (varianta gratuită, totul în browser).
// Funcții pure peste RGBA (ImageData.data), testabile fără DOM.

/** Culoarea de fundal estimată din marginile pozei (mediană pe canale). */
export function backgroundColor(data, width, height) {
  const samples = [];
  const push = (x, y) => { const i = (y * width + x) * 4; samples.push([data[i], data[i + 1], data[i + 2]]); };
  const step = Math.max(1, Math.floor(Math.min(width, height) / 40));
  for (let x = 0; x < width; x += step) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y += step) { push(0, y); push(width - 1, y); }
  const med = (k) => { const v = samples.map((s) => s[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
  return [med(0), med(1), med(2)];
}

/**
 * Masca obiectului: fundalul e ce se poate atinge de la margini prin pixeli apropiați de culoarea fundalului
 * (umplere din margini), deci zonele deschise din interiorul obiectului rămân. 1 = obiect, 0 = fundal.
 */
export function extractMask(data, width, height, { tolerance = 38 } = {}) {
  const n = width * height;
  const bg = backgroundColor(data, width, height);
  const tol2 = tolerance * tolerance * 3;
  const isBg = (p) => {
    const i = p * 4;
    if (data[i + 3] < 24) return true;
    const dr = data[i] - bg[0], dg = data[i + 1] - bg[1], db = data[i + 2] - bg[2];
    return dr * dr + dg * dg + db * db <= tol2;
  };
  const mask = new Uint8Array(n).fill(1);
  const stack = [];
  const seed = (p) => { if (mask[p] && isBg(p)) { mask[p] = 0; stack.push(p); } };
  for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { seed(y * width); seed(y * width + width - 1); }
  while (stack.length) {
    const p = stack.pop();
    const x = p % width, y = (p - x) / width;
    if (x > 0) seed(p - 1);
    if (x < width - 1) seed(p + 1);
    if (y > 0) seed(p - width);
    if (y < height - 1) seed(p + width);
  }
  return keepLargest(mask, width, height);
}

/** Copie micșorată (cel mai apropiat pixel), ca alegerea sensibilității să fie rapidă. */
function shrink(data, width, height, edge) {
  const k = Math.min(1, edge / Math.max(width, height));
  if (k === 1) return { data, width, height };
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (Math.min(height - 1, Math.floor(y / k)) * width + Math.min(width - 1, Math.floor(x / k))) * 4;
    const o = (y * w + x) * 4;
    out[o] = data[s]; out[o + 1] = data[s + 1]; out[o + 2] = data[s + 2]; out[o + 3] = data[s + 3];
  }
  return { data: out, width: w, height: h };
}

/**
 * Sensibilitatea aleasă automat: pragul la care suprafața obiectului se schimbă cel mai puțin între praguri
 * vecine (marginea reală a obiectului), preferând pragul mai mic când stabilitatea e apropiată, ca produsele
 * închise la culoare pe fundal închis să nu fie mâncate de fundal.
 */
export function autoTolerance(data, width, height, { min = 12, max = 56, step = 4, edge = 200 } = {}) {
  const s = shrink(data, width, height, edge);
  const ts = [];
  for (let t = min - step; t <= max + step; t += step) ts.push(t);
  const area = ts.map((t) => {
    const m = extractMask(s.data, s.width, s.height, { tolerance: t });
    let a = 0;
    for (let p = 0; p < m.length; p++) a += m[p];
    return a;
  });
  const score = [];
  for (let i = 1; i < ts.length - 1; i++) score.push(area[i] ? Math.abs(area[i - 1] - area[i + 1]) / area[i] : Infinity);
  const best = Math.min(...score);
  if (!Number.isFinite(best)) return 38;
  const limit = Math.max(best * 1.5, best + 0.015);
  return ts[1 + score.findIndex((v) => v <= limit)];
}

/** Păstrează doar cea mai mare zonă conexă (scapă de praf și umbre mici). */
export function keepLargest(mask, width, height) {
  const label = new Int32Array(width * height);
  let best = 0, bestSize = 0, cur = 0;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    cur++;
    let size = 0;
    const stack = [s];
    label[s] = cur;
    while (stack.length) {
      const p = stack.pop();
      size++;
      const x = p % width;
      const nb = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width];
      for (const q of nb) if (q >= 0 && q < mask.length && mask[q] && !label[q]) { label[q] = cur; stack.push(q); }
    }
    if (size > bestSize) { bestSize = size; best = cur; }
  }
  const out = new Uint8Array(mask.length);
  if (best) for (let p = 0; p < mask.length; p++) out[p] = label[p] === best ? 1 : 0;
  return out;
}

export function maskBBox(mask, width, height) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!mask[y * width + x]) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Conturul exterior (urmărire Moore), puncte în pixeli, în sens orar pe ecran. */
export function traceOutline(mask, width, height) {
  const at = (x, y) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  let start = -1;
  for (let p = 0; p < mask.length; p++) if (mask[p]) { start = p; break; }
  if (start < 0) return [];
  const sx = start % width, sy = (start - sx) / width;
  const pts = [[sx, sy]];
  let x = sx, y = sy, dir = 6; // am venit de sus (primul pixel pe rând, de la stânga)
  const limit = mask.length * 4;
  for (let guard = 0; guard < limit; guard++) {
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (dir + 6 + k) % 8; // începe căutarea în stânga direcției curente
      const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
      if (at(nx, ny)) { x = nx; y = ny; dir = d; found = true; break; }
    }
    if (!found || (x === sx && y === sy)) break;
    pts.push([x, y]);
  }
  return pts;
}

/** Ramer–Douglas–Peucker pe un contur închis. */
export function simplify(points, epsilon = 1.5) {
  if (points.length < 4) return points.slice();
  const rdp = (pts) => {
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    let maxD = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD <= epsilon) return [a, b];
    const left = rdp(pts.slice(0, idx + 1));
    return left.slice(0, -1).concat(rdp(pts.slice(idx)));
  };
  // contur închis: împarte la punctul cel mai depărtat de primul
  let far = 0, fd = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[0][0], points[i][1] - points[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  const a = rdp(points.slice(0, far + 1));
  const b = rdp(points.slice(far).concat([points[0]]));
  return a.slice(0, -1).concat(b.slice(0, -1));
}

/** Contur normalizat la bbox: x 0..1 (stânga→dreapta), y 0..1 (jos→sus). */
export function normalizeOutline(points, bbox) {
  return points.map(([x, y]) => [
    round3((x - bbox.x0 + 0.5) / bbox.w),
    round3(1 - (y - bbox.y0 + 0.5) / bbox.h),
  ]);
}

/**
 * Profil pentru corp de rotație: pe rânduri de jos în sus, raza relativă (0..1 din jumătatea lățimii bbox).
 * Rândurile fără obiect primesc 0. Returnează [[r, y], ...] cu y 0..1.
 */
export function latheProfile(mask, width, height, bbox, { rows = 48 } = {}) {
  const out = [];
  const cx = bbox.x0 + bbox.w / 2;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = Math.min(bbox.y1, Math.round(bbox.y1 - t * (bbox.h - 1)));
    let l = -1, r = -1;
    for (let x = bbox.x0; x <= bbox.x1; x++) if (mask[y * width + x]) { if (l < 0) l = x; r = x; }
    const half = l < 0 ? 0 : Math.max(cx - l, r + 1 - cx);
    out.push([round3(Math.min(1, half / (bbox.w / 2))), round3(t)]);
  }
  return out;
}

/** Tot lanțul: RGBA → { outline, profile, aspect, coverage } sau null dacă nu s-a găsit obiect. */
export function analyzePhoto(data, width, height, opts = {}) {
  const mask = extractMask(data, width, height, opts);
  const bbox = maskBBox(mask, width, height);
  if (!bbox || bbox.w < 8 || bbox.h < 8) return null;
  const raw = traceOutline(mask, width, height);
  const eps = Math.max(1, Math.min(bbox.w, bbox.h) / 120);
  const outline = normalizeOutline(simplify(raw, eps), bbox);
  if (outline.length < 3) return null;
  let filled = 0, r = 0, g = 0, b = 0;
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    filled++; r += data[p * 4]; g += data[p * 4 + 1]; b += data[p * 4 + 2];
  }
  const hex = (v) => Math.round(v / filled).toString(16).padStart(2, "0");
  return {
    color: `#${hex(r)}${hex(g)}${hex(b)}`,
    outline,
    profile: latheProfile(mask, width, height, bbox, opts),
    bbox,
    aspect: round3(bbox.w / bbox.h),
    coverage: round3(filled / (bbox.w * bbox.h)),
  };
}

export const PHOTO_MODES = {
  frontal: { label: "Din față", hint: "Silueta din față, extrudată pe adâncime (fotolii, dulapuri, oglinzi, tăblii)." },
  profil: { label: "Din lateral", hint: "Profilul din lateral, extrudat pe lățime (canapele, scaune văzute din profil)." },
  rotatie: { label: "Rotund", hint: "Corp de rotație din siluetă (lămpi, vase, mese rotunde, taburete)." },
};

/** Spec-ul salvat în item (kind "custom", spec.type "photo"). */
export function photoSpec({ mode, analysis, tex, color, name }) {
  return {
    type: "photo",
    mode: PHOTO_MODES[mode] ? mode : "frontal",
    outline: analysis.outline,
    profile: analysis.profile,
    tex: typeof tex === "string" ? tex : null,
    color: color || "#9a8f84",
    name: (name || "").slice(0, 80),
  };
}

function round3(v) { return Math.round(v * 1000) / 1000; }
