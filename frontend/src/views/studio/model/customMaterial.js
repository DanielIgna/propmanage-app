/**
 * Materiale din poză: analiză, recunoaștere automată (tip + suprafață), textură fără cusături,
 * aplicarea pe pereți / pardoseli / tavane. Funcții pure (fără DOM, fără React), testate.
 *
 * Un material propriu stă în `model.materials`:
 *   { id, label, kind, src (dataURL JPEG), color, tw, th (cm pe o placă), nx, ny (plăci în poză),
 *     joint: { mm, color } | null, gloss: 0..1, targets: ["floor","wall","ceiling"] }
 * În catalog apare cu cheia `c_<id>` și pattern "photo".
 */
const arr = (v) => (Array.isArray(v) ? v : []);
export const CUSTOM_PREFIX = "c_";
export const customKey = (id) => `${CUSTOM_PREFIX}${id}`;
export const isCustomKey = (k) => typeof k === "string" && k.startsWith(CUSTOM_PREFIX);

export const SURFACES = [
  { id: "floor", label: "Pardoseală" },
  { id: "wall", label: "Perete" },
  { id: "ceiling", label: "Tavan" },
];

/** Tâmplărie: tocul ușilor/ferestrelor și foaia ușii (nu sunt în paleta de suprafețe a camerelor). */
export const JOINERY = [
  { id: "frame", label: "Toc (uși, ferestre)" },
  { id: "leaf", label: "Foaie ușă" },
];
export const isJoinery = (t) => t === "frame" || t === "leaf";

/** Golurile vizate: „one” = cel selectat, „kind” = toate de același fel, „all” = toate ușile și ferestrele. */
export function targetOpenings(model, { target, scope, opening = null }) {
  const ops = arr(model?.openings).filter((o) => o.kind !== "opening" && (target !== "leaf" || o.kind === "door"));
  const sel = opening ? ops.find((o) => o.id === opening) : null;
  if (scope === "one") return sel ? [sel] : [];
  if (scope === "kind") return sel ? ops.filter((o) => o.kind === sel.kind) : [];
  return ops;
}

/** Tipuri recunoscute: unde se potrivesc (primul = sugestia), mărimea tipică a plăcii, luciul, fără cusături. */
export const KINDS = {
  gresie: { label: "Gresie", targets: ["floor", "wall"], tw: 60, th: 60, gloss: 0.6, seamless: false },
  faianta: { label: "Faianță", targets: ["wall", "floor"], tw: 30, th: 60, gloss: 0.75, seamless: false },
  parchet: { label: "Parchet", targets: ["floor", "wall"], tw: 120, th: 120, gloss: 0.4, seamless: true },
  lambriu: { label: "Lambriu", targets: ["ceiling", "wall"], tw: 120, th: 120, gloss: 0.35, seamless: true },
  tapet: { label: "Tapet", targets: ["wall"], tw: 53, th: 53, gloss: 0.1, seamless: true },
  caramida: { label: "Cărămidă", targets: ["wall"], tw: 100, th: 100, gloss: 0.05, seamless: true },
  piatra: { label: "Piatră", targets: ["wall", "floor"], tw: 120, th: 120, gloss: 0.15, seamless: true },
  marmura: { label: "Marmură", targets: ["floor", "wall"], tw: 120, th: 120, gloss: 0.85, seamless: true },
  beton: { label: "Beton / microciment", targets: ["floor", "wall", "ceiling"], tw: 150, th: 150, gloss: 0.2, seamless: true },
  vopsea: { label: "Vopsea / tencuială", targets: ["wall", "ceiling"], tw: 100, th: 100, gloss: 0.05, seamless: true },
};

// ------------------------------------------------------------------ analiza pozei
function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h;
  if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

/** Linii de rost pe un profil (medii pe rânduri/coloane): benzi înguste, clar diferite de vecini. */
function groutLines(profile) {
  const n = profile.length;
  if (n < 16) return [];
  const win = Math.max(3, Math.round(n / 24));
  const dev = profile.map((v, i) => {
    let s = 0, c = 0;
    for (let j = i - win; j <= i + win; j++) if (j >= 0 && j < n && Math.abs(j - i) > 1) { s += profile[j]; c++; }
    return v - s / c;
  });
  // rosturile sunt toate de același fel (mai închise sau mai deschise) și net peste rest;
  // pragul relativ la cel mai puternic taie „ecourile” de lângă un rost
  const abs = dev.map(Math.abs);
  const sorted = [...abs].sort((a, b) => a - b);
  const med = sorted[Math.floor(n / 2)], top = sorted[n - 1];
  if (top < 6 || top < 3 * med) return [];
  const sign = Math.sign(dev[abs.indexOf(top)]);
  const lines = [];
  for (let i = 1; i < n - 1; i++) {
    const a = abs[i];
    if (Math.sign(dev[i]) === sign && a >= 0.45 * top && a >= abs[i - 1] && a >= abs[i + 1]) {
      if (!lines.length || i - lines[lines.length - 1] > n / 20) lines.push(i);
    }
  }
  return lines;
}

/** Câte plăci se văd pe o axă, din pozițiile rosturilor (cu marginile ca limite). */
function tilesFromLines(lines, n) {
  if (!lines.length) return 1;
  const inner = lines.filter((i) => i > n * 0.04 && i < n * 0.96);
  return Math.max(1, inner.length + 1);
}

/**
 * Statistici din pixeli RGBA (w×h). Întoarce culoarea medie, contrastul, orientarea fibrei
 * și rosturile găsite pe fiecare axă.
 */
export function analyzePixels(data, w, h) {
  const n = w * h;
  let R = 0, G = 0, B = 0;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    R += r; G += g; B += b;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  R /= n; G /= n; B /= n;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += lum[i];
  mean /= n;
  let v = 0, satSum = 0;
  for (let i = 0; i < n; i++) {
    v += (lum[i] - mean) ** 2;
    if (i % 7 === 0) satSum += hsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])[1];
  }
  const contrast = Math.sqrt(v / n);
  // fibră: energia variațiilor pe orizontală vs verticală
  let gx = 0, gy = 0;
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) {
    const i = y * w + x;
    gx += Math.abs(lum[i] - lum[i - 1]);
    gy += Math.abs(lum[i] - lum[i - w]);
  }
  const rows = Array.from({ length: h }, (_, y) => { let s = 0; for (let x = 0; x < w; x++) s += lum[y * w + x]; return s / w; });
  const cols = Array.from({ length: w }, (_, x) => { let s = 0; for (let y = 0; y < h; y++) s += lum[y * w + x]; return s / h; });
  const lx = groutLines(cols), ly = groutLines(rows);
  const [hue, sat, light] = hsl(R, G, B);
  return {
    color: `#${[R, G, B].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`,
    hue, sat, light, contrast,
    satVar: satSum / Math.ceil(n / 7),
    grain: gx + gy ? Math.abs(gx - gy) / (gx + gy) : 0, // 0 = la fel pe ambele axe, 1 = doar pe una
    grainDir: gx > gy ? "v" : "h", // fibră verticală = variații mari pe orizontală
    linesX: lx.length, linesY: ly.length,
    nx: tilesFromLines(lx, w), ny: tilesFromLines(ly, h),
  };
}

// ------------------------------------------------------------------ recunoaștere
const HINTS = [
  [/faian/i, "faianta"], [/gresi|tile|placa|plac[aă]/i, "gresie"], [/parchet|parquet|floor|lemn|wood|stejar|nuc/i, "parchet"],
  [/lambri|panel/i, "lambriu"], [/tapet|wallpaper/i, "tapet"], [/c[aă]r[aă]mid|brick/i, "caramida"],
  [/piatr|stone|ardez/i, "piatra"], [/marmur|marble/i, "marmura"], [/beton|microciment|concrete|ciment/i, "beton"],
  [/vopsea|tencuial|paint|lavabil/i, "vopsea"],
];

/** Tipul din numele fișierului (ex. „gresie-60x60.jpg”), dacă se poate. */
export function kindFromName(name = "") {
  for (const [re, k] of HINTS) if (re.test(name)) return k;
  return null;
}

/** Dimensiuni scrise în nume (ex. „30x60”, „60 X 120”) → { tw, th } în cm. */
export function sizeFromName(name = "") {
  const m = String(name).match(/(\d{2,3})\s*[x×X*]\s*(\d{2,3})/);
  if (!m) return null;
  const a = +m[1], b = +m[2];
  return a >= 5 && b >= 5 && a <= 300 && b <= 300 ? { tw: a, th: b } : null;
}

/**
 * Ghicește tipul materialului din statistici (+ numele fișierului, dacă ajută).
 * Întoarce { kind, confidence (0..1), reason }.
 */
export function classifyMaterial(st, name = "") {
  const byName = kindFromName(name);
  if (byName) return { kind: byName, confidence: 0.95, reason: "din numele fișierului" };
  const warm = st.hue >= 15 && st.hue <= 50 && st.sat > 0.18;
  const reddish = (st.hue < 22 || st.hue > 340) && st.sat > 0.28;
  const grid = st.linesX >= 1 && st.linesY >= 1;
  const oneAxis = (st.linesX >= 2) !== (st.linesY >= 2);
  if (grid && reddish && st.contrast > 18) return { kind: "caramida", confidence: 0.7, reason: "rosturi și culoare de cărămidă" };
  if (grid) {
    const small = st.nx * st.ny >= 6;
    return small ? { kind: "faianta", confidence: 0.75, reason: "plăci mici cu rost" } : { kind: "gresie", confidence: 0.75, reason: "plăci cu rost" };
  }
  if (warm && st.grain > 0.12) {
    return oneAxis && st.light > 0.5
      ? { kind: "lambriu", confidence: 0.6, reason: "fâșii de lemn deschis" }
      : { kind: "parchet", confidence: 0.7, reason: "fibră de lemn" };
  }
  if (warm && st.contrast > 12) return { kind: "parchet", confidence: 0.55, reason: "nuanță de lemn" };
  if (st.sat > 0.3 && st.contrast > 22) return { kind: "tapet", confidence: 0.6, reason: "model colorat" };
  if (st.sat < 0.12 && st.light > 0.7 && st.contrast > 8 && st.contrast < 40) return { kind: "marmura", confidence: 0.55, reason: "deschis, cu vinișoare" };
  if (st.sat < 0.2 && st.contrast > 28) return { kind: "piatra", confidence: 0.5, reason: "textură neregulată" };
  if (st.contrast < 9) return { kind: "vopsea", confidence: 0.6, reason: "suprafață uniformă" };
  if (st.sat < 0.15) return { kind: "beton", confidence: 0.5, reason: "gri, fără model" };
  return { kind: "tapet", confidence: 0.35, reason: "model" };
}

const BATH = /baie|bath|wc|bucat|kitchen/i;

/**
 * Unde să pun materialul: suprafața sugerată după tip, ajustată după ce e selectat acum
 * (ex. gresie cu o baie selectată → pardoseala băii; faianță cu un perete selectat → peretele).
 */
export function suggestTarget(kind, selection = null, room = null) {
  const k = KINDS[kind] || KINDS.vopsea;
  const ok = (s) => k.targets.includes(s);
  if (selection?.type === "wall" && ok("wall")) return "wall";
  if (selection?.type === "room") {
    if ((kind === "faianta") && room && BATH.test(`${room.type} ${room.name}`)) return "wall";
    return k.targets[0];
  }
  return k.targets[0];
}

/** Material nou din analiză: mărimi din nume sau tipice, câte plăci se văd, luciu. */
export function makeCustomMaterial({ id, name = "", stats, kind: forced = null, src = "" }) {
  const guess = forced ? { kind: forced, confidence: 1, reason: "ales" } : classifyMaterial(stats, name);
  const k = KINDS[guess.kind];
  const size = sizeFromName(name);
  const tiles = !k.seamless;
  const base = (name || k.label).replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();
  return {
    id, src, kind: guess.kind,
    label: base.length > 2 && base.length < 40 && !/^(img|image|photo|dsc|pxl|screenshot)/i.test(base) ? base : `${k.label} din poză`,
    color: stats.color,
    tw: size?.tw || k.tw, th: size?.th || k.th,
    nx: tiles ? stats.nx : 1, ny: tiles ? stats.ny : 1,
    joint: null, gloss: k.gloss, seamless: k.seamless,
    targets: k.targets,
    confidence: guess.confidence, reason: guess.reason,
  };
}

/** Câți cm acoperă o repetare a pozei (pe lățime și pe înălțime). */
export function repeatCm(cm) {
  return { w: Math.max(5, (cm.tw || 60) * (cm.nx || 1)), h: Math.max(5, (cm.th || 60) * (cm.ny || 1)) };
}

/** Intrarea din catalog (aceeași formă ca MATERIALS) pentru un material propriu. */
export function catalogEntry(cm) {
  const r = repeatCm(cm);
  const group = cm.targets?.includes("floor") ? (cm.targets.includes("wall") ? "both" : "floor") : "wall";
  return {
    label: cm.label, group, pattern: "photo", color: cm.color || "#cccccc", src: cm.src,
    tile: r.w, tileH: r.h, gloss: cm.gloss ?? 0.3, joint: cm.joint || null, nx: cm.nx || 1, ny: cm.ny || 1,
    targets: arr(cm.targets), custom: true,
    rev: `${cm.src?.length || 0}|${r.w}|${r.h}|${cm.gloss}|${cm.joint?.mm || 0}|${cm.joint?.color || ""}`,
  };
}

/** Pune materialele proprii în catalog (și le scoate pe cele șterse). Întoarce catalogul. */
export function registerCustom(catalog, materials) {
  const keep = new Set();
  for (const cm of arr(materials)) {
    if (!cm?.id || !cm.src) continue;
    const key = customKey(cm.id);
    keep.add(key);
    catalog[key] = catalogEntry(cm);
  }
  for (const k of Object.keys(catalog)) if (isCustomKey(k) && !keep.has(k)) delete catalog[k];
  return catalog;
}

// ------------------------------------------------------------------ fără cusături
/**
 * Îmbină marginile pozei ca să nu se vadă unde se repetă: amestecă fiecare pixel din banda de margine
 * cu pixelul din partea opusă (cu jumătate de pondere la margine). RGBA, întoarce un tablou nou.
 */
export function makeSeamless(data, w, h, band = 0.12) {
  const out = new Uint8ClampedArray(data);
  const bx = Math.max(1, Math.round(w * band)), by = Math.max(1, Math.round(h * band));
  const mix = (i, j, t) => { for (let c = 0; c < 3; c++) out[i + c] = data[i + c] * (1 - t) + data[j + c] * t; };
  for (let y = 0; y < h; y++) for (let x = 0; x < bx; x++) {
    const t = 0.5 * (1 - x / bx);
    mix((y * w + x) * 4, (y * w + (w - 1 - x)) * 4, t);
    mix((y * w + (w - 1 - x)) * 4, (y * w + x) * 4, t);
  }
  const src = new Uint8ClampedArray(out);
  const mix2 = (i, j, t) => { for (let c = 0; c < 3; c++) out[i + c] = src[i + c] * (1 - t) + src[j + c] * t; };
  for (let y = 0; y < by; y++) for (let x = 0; x < w; x++) {
    const t = 0.5 * (1 - y / by);
    mix2((y * w + x) * 4, ((h - 1 - y) * w + x) * 4, t);
    mix2(((h - 1 - y) * w + x) * 4, (y * w + x) * 4, t);
  }
  return out;
}

// ------------------------------------------------------------------ aplicare pe model
const inside = (pts, x, y) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/**
 * Fețele de perete care dau spre o cameră: pereții de pe conturul ei și fața („a” = stânga sensului
 * peretelui, ca în 3D) spre interior. Întoarce [{ wall, side }].
 */
export function roomWallFaces(model, room) {
  const pts = arr(room?.points);
  if (pts.length < 3) return [];
  const out = [];
  for (const w of arr(model?.walls)) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy);
    if (L < 1) continue;
    const nx = -dy / L, ny = dx / L, off = (w.thickness || 15) / 2 + 8;
    // probe de-a lungul peretelui, de o parte și de alta (un perete lung poate trece pe lângă mai multe camere)
    let a = 0, b = 0;
    for (let t = 0.05; t < 1; t += 0.1) {
      const px = w.x1 + dx * t, py = w.y1 + dy * t;
      if (inside(pts, px + nx * off, py + ny * off)) a++;
      if (inside(pts, px - nx * off, py - ny * off)) b++;
    }
    if (a >= 2 && a > b) out.push({ wall: w.id, side: "a" });
    else if (b >= 2 && b > a) out.push({ wall: w.id, side: "b" });
  }
  return out;
}

export const sameType = (a, b) => (a?.type || "") === (b?.type || "") && !!a?.type;

/** Camerele vizate: „room” = doar cea aleasă, „type” = toate de același tip, „all” = toate. */
export function targetRooms(model, room, scope) {
  const rooms = arr(model?.rooms);
  if (scope === "all") return rooms;
  if (scope === "type" && room) return rooms.filter((r) => r.id === room.id || sameType(r, room));
  return room ? rooms.filter((r) => r.id === room.id) : [];
}

/**
 * Aplică materialul `key` pe suprafața `target` și întoarce un model nou.
 * scope: "wall" (peretele selectat, fața dată), "room", "type", "all".
 */
export function applyMaterial(model, { key, target, scope, room = null, wall = null, side = null, opening = null }) {
  const m = { ...model };
  if (isJoinery(target)) {
    const ids = new Set(targetOpenings(model, { target, scope, opening }).map((o) => o.id));
    m.openings = arr(model.openings).map((o) => (ids.has(o.id) ? { ...o, [target]: key } : o));
    return m;
  }
  if (target === "wall" && scope === "wall" && wall) {
    m.walls = arr(model.walls).map((w) => {
      if (w.id !== wall) return w;
      const sides = side ? [side] : ["a", "b"];
      return { ...w, finish: { ...(w.finish || {}), ...Object.fromEntries(sides.map((s) => [s, key])) } };
    });
    return m;
  }
  const rooms = targetRooms(model, room, scope);
  const ids = new Set(rooms.map((r) => r.id));
  if (target === "floor" || target === "ceiling") {
    m.rooms = arr(model.rooms).map((r) => (ids.has(r.id) ? { ...r, [target]: key } : r));
    return m;
  }
  // pereți: fețele dinspre camerele vizate
  const faces = new Map();
  for (const r of rooms) for (const f of roomWallFaces(model, r)) faces.set(`${f.wall}|${f.side}`, f);
  m.walls = arr(model.walls).map((w) => {
    const fs = ["a", "b"].filter((s) => faces.has(`${w.id}|${s}`));
    return fs.length ? { ...w, finish: { ...(w.finish || {}), ...Object.fromEntries(fs.map((s) => [s, key])) } } : w;
  });
  return m;
}

/** Câte suprafețe ar schimba aplicarea (pentru eticheta butonului). */
export function applyCount(model, opts) {
  if (isJoinery(opts.target)) return targetOpenings(model, opts).length;
  if (opts.target === "wall" && opts.scope === "wall") return opts.wall ? 1 : 0;
  const rooms = targetRooms(model, opts.room, opts.scope);
  if (opts.target !== "wall") return rooms.length;
  const s = new Set();
  for (const r of rooms) for (const f of roomWallFaces(model, r)) s.add(`${f.wall}|${f.side}`);
  return s.size;
}

/** Scoate un material propriu și pune la loc finisajele implicite unde era folosit. */
export function removeCustomMaterial(model, id) {
  const key = customKey(id);
  return {
    ...model,
    materials: arr(model.materials).filter((c) => c.id !== id),
    rooms: arr(model.rooms).map((r) => {
      const o = { ...r };
      if (o.floor === key) delete o.floor;
      if (o.ceiling === key) delete o.ceiling;
      return o;
    }),
    walls: arr(model.walls).map((w) => (w.finish && (w.finish.a === key || w.finish.b === key)
      ? { ...w, finish: { ...w.finish, a: w.finish.a === key ? null : w.finish.a, b: w.finish.b === key ? null : w.finish.b } }
      : w)),
    ...(model.openings ? { openings: arr(model.openings).map((o) => {
      if (o.frame !== key && o.leaf !== key) return o;
      const n = { ...o };
      if (n.frame === key) delete n.frame;
      if (n.leaf === key) delete n.leaf;
      return n;
    }) } : {}),
  };
}
