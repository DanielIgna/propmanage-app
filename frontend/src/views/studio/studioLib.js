// Studio design interior — constante și geometrie (unități: cm, y în jos ca în desen).

export const uid = () => Math.random().toString(36).slice(2, 12);

export const ROOM_TYPES = {
  living: "Living", sufragerie: "Sufragerie", dormitor: "Dormitor", camera_copii: "Cameră copii",
  bucatarie: "Bucătărie", baie: "Baie", hol: "Hol", birou: "Birou", dressing: "Dressing",
  balcon: "Balcon", debara: "Debara", alta: "Altă cameră",
};

// Materiale: `pattern` decide desenul procedural (vezi textures.js); `tile` = cm pe o repetare.
export const MATERIALS = {
  // pereți
  vopsea_alb: { label: "Vopsea albă", group: "wall", pattern: "paint", color: "#f4f2ee" },
  vopsea_gri: { label: "Vopsea gri perlat", group: "wall", pattern: "paint", color: "#c9cbcf" },
  vopsea_bej: { label: "Vopsea bej", group: "wall", pattern: "paint", color: "#e6d8c3" },
  vopsea_salvie: { label: "Vopsea verde salvie", group: "wall", pattern: "paint", color: "#a9b8a0" },
  vopsea_albastru: { label: "Vopsea albastru petrol", group: "wall", pattern: "paint", color: "#3e6672" },
  vopsea_terracotta: { label: "Vopsea terracotta", group: "wall", pattern: "paint", color: "#c27454" },
  vopsea_antracit: { label: "Vopsea antracit", group: "wall", pattern: "paint", color: "#3b3f45" },
  caramida_rosie: { label: "Cărămidă aparentă roșie", group: "wall", pattern: "brick", color: "#a4553a", joint: "#d9cfc4", tile: 100 },
  caramida_alba: { label: "Cărămidă albă", group: "wall", pattern: "brick", color: "#ece8e1", joint: "#bdb6ab", tile: 100 },
  piatra_naturala: { label: "Piatră naturală", group: "wall", pattern: "stone", color: "#9d968a", joint: "#6f6a61", tile: 120 },
  piatra_ardezie: { label: "Piatră ardezie", group: "wall", pattern: "stone", color: "#5c6066", joint: "#3d4045", tile: 120 },
  tapet_dungi: { label: "Tapet cu dungi", group: "wall", pattern: "stripes", color: "#e9e3d6", color2: "#cdbf9f", tile: 60 },
  tapet_floral: { label: "Tapet floral", group: "wall", pattern: "floral", color: "#eef0ea", color2: "#8aa38b", tile: 50 },
  tapet_geometric: { label: "Tapet geometric", group: "wall", pattern: "geo", color: "#1f3b4d", color2: "#c9a65a", tile: 50 },
  lambriu_lemn: { label: "Lambriu lemn", group: "wall", pattern: "wood", color: "#b98a5e", tile: 120 },
  beton_aparent: { label: "Beton aparent", group: "both", pattern: "concrete", color: "#a7a7a2", tile: 150 },
  faianta_alba: { label: "Faianță albă 30×60", group: "both", pattern: "tiles", color: "#f3f3f1", joint: "#d4d4d0", tw: 60, th: 30, tile: 120 },
  faianta_verde: { label: "Faianță verde metro", group: "both", pattern: "tiles", color: "#5f8a75", joint: "#e7e7e2", tw: 20, th: 10, tile: 60 },
  marmura_alba: { label: "Marmură albă", group: "both", pattern: "marble", color: "#f1efec", color2: "#a9a6a2", tile: 120 },
  // pardoseli
  parchet_stejar: { label: "Parchet stejar natur", group: "floor", pattern: "wood", color: "#c49a6c", tile: 120 },
  parchet_nuc: { label: "Parchet nuc", group: "floor", pattern: "wood", color: "#7a5438", tile: 120 },
  parchet_alb: { label: "Parchet stejar albit", group: "floor", pattern: "wood", color: "#ddd0bd", tile: 120 },
  parchet_herringbone: { label: "Parchet în spic", group: "floor", pattern: "herringbone", color: "#b88a5a", tile: 80 },
  gresie_alba: { label: "Gresie albă 60×60", group: "floor", pattern: "tiles", color: "#ecebe8", joint: "#c9c8c4", tw: 60, th: 60, tile: 120 },
  gresie_gri: { label: "Gresie gri 60×60", group: "floor", pattern: "tiles", color: "#9a9b9b", joint: "#7d7e7e", tw: 60, th: 60, tile: 120 },
  gresie_lemn: { label: "Gresie imitație lemn", group: "floor", pattern: "wood", color: "#a07f61", tile: 160 },
  mocheta: { label: "Mochetă", group: "floor", pattern: "concrete", color: "#8c8f94", tile: 100 },
};

const CEILING_PATTERNS = new Set(["paint", "concrete", "wood"]);
/** Materialele potrivite pentru o suprafață: „wall” | „floor” | „ceiling”; cele din poză după `targets`. */
export const materialsFor = (target) => Object.entries(MATERIALS).filter(([, m]) => {
  if (m.custom) return (m.targets || []).includes(target);
  if (target === "ceiling") return m.group !== "floor" && CEILING_PATTERNS.has(m.pattern);
  return target === "wall" ? m.group !== "floor" : m.group !== "wall";
});
export const wallMaterials = () => materialsFor("wall");
export const floorMaterials = () => materialsFor("floor");

// Mobilier parametric — dimensiuni implicite în cm (w = lățime, d = adâncime, h = înălțime).
export const FURNITURE = {
  sofa: { label: "Canapea 3 locuri", cat: "Living", w: 220, d: 95, h: 85, color: "#7b8794" },
  sofa_l: { label: "Canapea colțar", cat: "Living", w: 280, d: 180, h: 85, color: "#8d8a83" },
  armchair: { label: "Fotoliu", cat: "Living", w: 85, d: 85, h: 90, color: "#b0846a" },
  table: { label: "Măsuță / masă", cat: "Living", w: 110, d: 60, h: 45, color: "#8b6a4e" },
  tv: { label: "Comodă TV + televizor", cat: "Living", w: 180, d: 45, h: 55, color: "#2f2f33" },
  shelf: { label: "Bibliotecă", cat: "Living", w: 120, d: 35, h: 200, color: "#c9a77f" },
  rug: { label: "Covor", cat: "Living", w: 240, d: 170, h: 1, color: "#cbbba3" },
  plant: { label: "Plantă", cat: "Decor", w: 45, d: 45, h: 120, color: "#4d7c4f" },
  lamp: { label: "Lampă de podea", cat: "Decor", w: 40, d: 40, h: 165, color: "#d8c9a8" },
  bed: { label: "Pat dublu", cat: "Dormitor", w: 160, d: 205, h: 50, color: "#e5e7eb" },
  bed_single: { label: "Pat single", cat: "Dormitor", w: 90, d: 200, h: 50, color: "#e5e7eb" },
  nightstand: { label: "Noptieră", cat: "Dormitor", w: 45, d: 40, h: 50, color: "#a88563" },
  wardrobe: { label: "Dulap", cat: "Dormitor", w: 200, d: 60, h: 230, color: "#e8e2d8" },
  desk: { label: "Birou", cat: "Birou", w: 140, d: 70, h: 75, color: "#c4a27c" },
  chair: { label: "Scaun", cat: "Birou", w: 45, d: 50, h: 90, color: "#3f3f46" },
  dining: { label: "Masă dining 6 pers.", cat: "Bucătărie", w: 180, d: 90, h: 75, color: "#8b6a4e" },
  kitchen: { label: "Corp bucătărie (jos+sus)", cat: "Bucătărie", w: 300, d: 60, h: 90, color: "#f1efea" },
  island: { label: "Insulă bucătărie", cat: "Bucătărie", w: 180, d: 90, h: 92, color: "#e8e4dc" },
  fridge: { label: "Frigider", cat: "Bucătărie", w: 60, d: 65, h: 200, color: "#d4d6d8" },
  toilet: { label: "Vas WC", cat: "Baie", w: 40, d: 65, h: 40, color: "#ffffff" },
  sink: { label: "Lavoar cu mobilier", cat: "Baie", w: 60, d: 45, h: 85, color: "#ffffff" },
  bathtub: { label: "Cadă", cat: "Baie", w: 170, d: 75, h: 58, color: "#ffffff" },
  shower: { label: "Cabină duș", cat: "Baie", w: 90, d: 90, h: 200, color: "#dfe9ee" },
  washer: { label: "Mașină de spălat", cat: "Baie", w: 60, d: 60, h: 85, color: "#f4f4f5" },
  box: { label: "Obiect (cutie)", cat: "Altele", w: 60, d: 60, h: 80, color: "#a1a1aa" },
};

export const STYLES = {
  modern: "Modern", scandinav: "Scandinav", industrial: "Industrial", clasic: "Clasic", minimalist: "Minimalist",
  japandi: "Japandi", boho: "Boho", luxury: "Luxury", rustic: "Rustic", mediteranean: "Mediteranean",
};

/** Modele de uși și ferestre: dimensiuni implicite (cm) la alegerea modelului. */
export const OPENING_STYLES = {
  door: {
    plina: { label: "Interior, plină", width: 80, height: 210 },
    geam: { label: "Interior, cu geam", width: 80, height: 210 },
    panouri: { label: "Interior, cu panouri", width: 80, height: 210 },
    dubla: { label: "Dublă (2 foi)", width: 140, height: 210 },
    glisanta: { label: "Glisantă din sticlă", width: 160, height: 220 },
    intrare: { label: "De intrare (metal)", width: 90, height: 210 },
  },
  window: {
    c1: { label: "Un canat", width: 60, height: 120, sill: 90 },
    c2: { label: "Două canate", width: 120, height: 140, sill: 90 },
    c3: { label: "Trei canate", width: 180, height: 140, sill: 90 },
    fix: { label: "Fixă panoramică", width: 200, height: 180, sill: 40 },
    balcon: { label: "Ușă de balcon", width: 80, height: 210, sill: 0 },
    mansarda: { label: "Mansardă / mică", width: 55, height: 80, sill: 120 },
  },
};
export const OPENING_DEFAULT_STYLE = { door: "plina", window: "c2" };
export const FRAME_COLORS = {
  alb: { label: "Alb", color: "#f8fafc" },
  antracit: { label: "Antracit", color: "#374151" },
  stejar: { label: "Stejar", color: "#a87a4d" },
  nuc: { label: "Nuc", color: "#6b4a2f" },
  negru: { label: "Negru", color: "#18181b" },
};
export const LEAF_COLORS = {
  stejar: { label: "Stejar", color: "#b08968" },
  alb: { label: "Alb", color: "#f5f5f4" },
  nuc: { label: "Nuc", color: "#6b4a2f" },
  gri: { label: "Gri", color: "#9ca3af" },
  wenge: { label: "Wenge", color: "#3f2e23" },
  antracit: { label: "Antracit", color: "#374151" },
};

// ------------------------------------------------------------------ geometrie
export const wallLen = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
export const wallAngle = (w) => Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
export const pointOnWall = (w, off) => {
  const L = wallLen(w) || 1;
  return { x: w.x1 + ((w.x2 - w.x1) * off) / L, y: w.y1 + ((w.y2 - w.y1) * off) / L };
};

export function projectOnWall(px, py, w) {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / L2));
  const qx = w.x1 + t * dx, qy = w.y1 + t * dy;
  return { t, offset: t * Math.sqrt(L2), dist: Math.hypot(px - qx, py - qy), x: qx, y: qy };
}

export function nearestWall(px, py, walls, maxDist = Infinity) {
  let best = null;
  for (const w of walls) {
    const p = projectOnWall(px, py, w);
    if (p.dist <= maxDist && (!best || p.dist < best.p.dist)) best = { w, p };
  }
  return best;
}

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

export function centroid(pts) {
  let x = 0, y = 0;
  pts.forEach((p) => { x += p[0]; y += p[1]; });
  return [x / pts.length, y / pts.length];
}

export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function bounds(model) {
  const xs = [], ys = [];
  (model.walls || []).forEach((w) => { xs.push(w.x1, w.x2); ys.push(w.y1, w.y2); });
  (model.rooms || []).forEach((r) => r.points.forEach(([x, y]) => { xs.push(x); ys.push(y); }));
  (model.items || []).forEach((i) => { xs.push(i.x); ys.push(i.y); });
  const u = model.underlay;
  if (u && !xs.length) { xs.push(u.x, u.x + u.w * u.scale); ys.push(u.y, u.y + u.h * u.scale); }
  if (!xs.length) return { minX: 0, minY: 0, maxX: 800, maxY: 600 };
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Segmentele unui perete tăiat de goluri: [{a, b, y0, y1, opening?}] (a,b = offset în lungul peretelui). */
export function wallSegments(w, openings, wallHeight) {
  const L = wallLen(w);
  const H = w.height || wallHeight || 260;
  const ops = openings.filter((o) => o.wall === w.id)
    .map((o) => ({ ...o, a: Math.max(0, o.offset - o.width / 2), b: Math.min(L, o.offset + o.width / 2) }))
    .filter((o) => o.b - o.a > 5).sort((p, q) => p.a - q.a);
  const segs = [];
  let cur = 0;
  for (const o of ops) {
    if (o.a < cur) continue; // suprapuse — ignorăm
    if (o.a > cur) segs.push({ a: cur, b: o.a, y0: 0, y1: H });
    const sill = o.kind === "window" ? o.sill || 0 : 0;
    const top = Math.min(H, sill + o.height);
    if (sill > 0) segs.push({ a: o.a, b: o.b, y0: 0, y1: sill });
    if (top < H) segs.push({ a: o.a, b: o.b, y0: top, y1: H });
    segs.push({ a: o.a, b: o.b, y0: sill, y1: top, opening: o });
    cur = o.b;
  }
  if (cur < L) segs.push({ a: cur, b: L, y0: 0, y1: H });
  return segs;
}

/** Scalează tot modelul (calibrare): pereți, goluri, camere, poziții obiecte, poza de fundal. */
export function scaleModel(model, k) {
  const s = (v) => Math.round(v * k * 10) / 10;
  return {
    ...model,
    walls: model.walls.map((w) => ({ ...w, x1: s(w.x1), y1: s(w.y1), x2: s(w.x2), y2: s(w.y2) })),
    openings: model.openings.map((o) => ({ ...o, offset: s(o.offset), width: Math.max(30, s(o.width)) })),
    rooms: model.rooms.map((r) => ({ ...r, points: r.points.map(([x, y]) => [s(x), s(y)]) })),
    items: model.items.map((i) => ({ ...i, x: s(i.x), y: s(i.y) })),
    underlay: model.underlay ? { ...model.underlay, x: s(model.underlay.x), y: s(model.underlay.y), scale: model.underlay.scale * k } : null,
  };
}

/** Cantități pentru buget: m² pardoseală per material, m² perete per finisaj. */
export function quantities(model) {
  const floors = {}, wallsQ = {};
  (model.rooms || []).forEach((r) => {
    const k = r.floor || "parchet_stejar";
    floors[k] = (floors[k] || 0) + polygonArea(r.points) / 10000;
  });
  (model.walls || []).forEach((w) => {
    const H = (w.height || 260) / 100, L = wallLen(w) / 100;
    const holes = (model.openings || []).filter((o) => o.wall === w.id).reduce((s, o) => s + (o.width * o.height) / 10000, 0);
    ["a", "b"].forEach((side) => {
      const k = (w.finish || {})[side] || "vopsea_alb";
      wallsQ[k] = (wallsQ[k] || 0) + Math.max(0, L * H - holes);
    });
  });
  return { floors, walls: wallsQ };
}

export const fmtM = (cm) => `${(cm / 100).toFixed(2)} m`;
