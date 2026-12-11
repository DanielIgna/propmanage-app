// Modelator parametric de produse (Pro): din tip + parametri + dimensiuni -> piese 3D.
// Coordonate în cm, originea la mijlocul bazei; x = lățime, y = sus, z = adâncime (fața la +z).
// Piesă: { shape: "box"|"cyl", pos: [x,y,z] (centru), size: [w,h,d] | [r,h], mat }.

export const FINISHES = {
  stejar: { label: "Stejar natural", color: "#b88a5a", roughness: 0.55, wood: "parchet_stejar" },
  nuc: { label: "Nuc", color: "#5d3a22", roughness: 0.5, wood: "parchet_nuc" },
  alb_mat: { label: "Alb mat", color: "#efede8", roughness: 0.85 },
  antracit: { label: "Antracit", color: "#33363b", roughness: 0.6 },
  verde_salvie: { label: "Verde salvie", color: "#8a9a82", roughness: 0.8 },
  lucios: { label: "Alb lucios", color: "#f7f7f5", roughness: 0.15 },
};
export const FABRICS = {
  bej: { label: "Stofă bej", color: "#cbbba2" },
  gri: { label: "Stofă gri", color: "#8d8f93" },
  bleumarin: { label: "Catifea bleumarin", color: "#2f3d5c" },
  teracota: { label: "Bouclé teracotă", color: "#b8694a" },
};
export const METALS = {
  negru: { label: "Negru mat", color: "#1f1f22", roughness: 0.45, metalness: 0.6 },
  alama: { label: "Alamă", color: "#c9a45c", roughness: 0.3, metalness: 1 },
  inox: { label: "Inox", color: "#c4c7cc", roughness: 0.25, metalness: 1 },
};

const P = (key, label, min, max, def, step = 1) => ({ key, label, min, max, def, step });

export const PRODUCT_TYPES = {
  dulap: {
    label: "Dulap", dims: { w: 160, d: 60, h: 220 },
    params: [P("doors", "Uși", 1, 6, 3), P("drawers", "Sertare jos", 0, 4, 0), P("plinth", "Soclu (cm)", 0, 15, 8)],
  },
  comoda: {
    label: "Comodă", dims: { w: 120, d: 45, h: 80 },
    params: [P("cols", "Coloane", 1, 4, 2), P("drawers", "Sertare pe coloană", 1, 6, 3), P("legH", "Picioare (cm)", 0, 30, 12)],
  },
  raft: {
    label: "Bibliotecă / raft", dims: { w: 120, d: 35, h: 200 },
    params: [P("shelves", "Polițe", 1, 10, 5), P("cols", "Coloane", 1, 6, 3), P("back", "Spate (0/1)", 0, 1, 1)],
  },
  masa: {
    label: "Masă", dims: { w: 180, d: 90, h: 75 },
    params: [P("top", "Blat (cm)", 2, 8, 4), P("legs", "Picioare: 4 / 1 = picior central", 1, 4, 4, 3), P("round", "Rotundă (0/1)", 0, 1, 0)],
  },
  canapea: {
    label: "Canapea", dims: { w: 220, d: 95, h: 82 },
    params: [P("seats", "Locuri", 1, 5, 3), P("arm", "Brațe (cm)", 0, 30, 16), P("legH", "Picioare (cm)", 0, 20, 10)],
  },
  pat: {
    label: "Pat", dims: { w: 180, d: 210, h: 100 },
    params: [P("head", "Tăblie (cm)", 0, 140, 100), P("base", "Bază (cm)", 15, 45, 30), P("drawers", "Sertare laterale (0/1)", 0, 1, 0)],
  },
  bucatarie: {
    label: "Corp bucătărie", dims: { w: 240, d: 60, h: 220 },
    params: [P("modules", "Module", 1, 8, 4), P("upper", "Corpuri sus (0/1)", 0, 1, 1), P("counter", "Blat (cm)", 2, 6, 4)],
  },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Parametrii completați cu valori implicite și limitați la intervalele permise. */
export function normalizeSpec(spec = {}) {
  const t = PRODUCT_TYPES[spec.type] ? spec.type : "dulap";
  const def = PRODUCT_TYPES[t];
  const params = {};
  for (const p of def.params) {
    const v = Number(spec.params?.[p.key]);
    params[p.key] = Number.isFinite(v) ? clamp(Math.round(v), p.min, p.max) : p.def;
  }
  return {
    type: t, params,
    finish: FINISHES[spec.finish] ? spec.finish : "stejar",
    front: FINISHES[spec.front] ? spec.front : (FINISHES[spec.finish] ? spec.finish : "stejar"),
    fabric: FABRICS[spec.fabric] ? spec.fabric : "bej",
    metal: METALS[spec.metal] ? spec.metal : "negru",
  };
}

const box = (x, y, z, w, h, d, mat) => ({ shape: "box", pos: [x, y, z], size: [w, h, d], mat });
const cyl = (x, y, z, r, h, mat) => ({ shape: "cyl", pos: [x, y, z], size: [r, h], mat });
const GAP = 0.3; // rost între fronturi

function handle(x, y, z, vertical, len = 14) {
  return vertical ? box(x, y, z + 1, 1.2, len, 1.5, "metal") : box(x, y, z + 1, len, 1.2, 1.5, "metal");
}

function carcass(parts, w, d, y0, h, th = 1.8) {
  parts.push(box(-w / 2 + th / 2, y0 + h / 2, 0, th, h, d, "body"));
  parts.push(box(w / 2 - th / 2, y0 + h / 2, 0, th, h, d, "body"));
  parts.push(box(0, y0 + th / 2, 0, w - 2 * th, th, d, "body"));
  parts.push(box(0, y0 + h - th / 2, 0, w - 2 * th, th, d, "body"));
  parts.push(box(0, y0 + h / 2, -d / 2 + 0.4, w - 2 * th, h - 2 * th, 0.8, "body"));
}

function drawerStack(parts, x, w, y0, h, n, zf) {
  const dh = h / n;
  for (let i = 0; i < n; i++) {
    const cy = y0 + dh * i + dh / 2;
    parts.push(box(x, cy, zf, w - GAP, dh - GAP, 1.8, "front"));
    parts.push(handle(x, cy + dh * 0.25, zf + 0.9, false, Math.min(20, w * 0.4)));
  }
}

const BUILDERS = {
  dulap(p, w, d, h, parts) {
    const pl = p.plinth;
    if (pl) parts.push(box(0, pl / 2, -1, w - 4, pl, d - 6, "body"));
    carcass(parts, w, d - 2, pl, h - pl);
    const zf = (d - 2) / 2 + 0.9;
    const drH = p.drawers ? Math.min((h - pl) * 0.35, p.drawers * 22) : 0;
    if (p.drawers) drawerStack(parts, 0, w, pl, drH, p.drawers, zf);
    const dw = w / p.doors, doorH = h - pl - drH;
    for (let i = 0; i < p.doors; i++) {
      const x = -w / 2 + dw * i + dw / 2;
      parts.push(box(x, pl + drH + doorH / 2, zf, dw - GAP, doorH - GAP, 1.8, "front"));
      const hx = x + (i % 2 ? -1 : 1) * (dw / 2 - 4);
      parts.push(handle(hx, pl + drH + doorH * 0.5, zf + 0.9, true, Math.min(30, doorH * 0.2)));
    }
  },
  comoda(p, w, d, h, parts) {
    const lh = p.legH, bh = h - lh;
    if (lh) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push(cyl(sx * (w / 2 - 5), lh / 2, sz * (d / 2 - 5), 1.6, lh, "leg"));
    carcass(parts, w, d - 2, lh, bh);
    const zf = (d - 2) / 2 + 0.9, cw = w / p.cols;
    for (let c = 0; c < p.cols; c++) drawerStack(parts, -w / 2 + cw * c + cw / 2, cw, lh, bh, p.drawers, zf);
  },
  raft(p, w, d, h, parts) {
    const th = 2.5;
    for (let c = 0; c <= p.cols; c++) parts.push(box(-w / 2 + th / 2 + (c * (w - th)) / p.cols, h / 2, 0, th, h, d, "body"));
    const n = p.shelves + 1;
    for (let s = 0; s <= n; s++) parts.push(box(0, th / 2 + (s * (h - th)) / n, 0, w - 2 * th, th, d, "body"));
    if (p.back) parts.push(box(0, h / 2, -d / 2 + 0.4, w - 2 * th, h - 2 * th, 0.8, "front"));
  },
  masa(p, w, d, h, parts) {
    const t = p.top, lh = h - t;
    if (p.round) parts.push(cyl(0, h - t / 2, 0, Math.min(w, d) / 2, t, "top"));
    else parts.push(box(0, h - t / 2, 0, w, t, d, "top"));
    if (p.legs <= 1) {
      parts.push(cyl(0, lh / 2, 0, 5, lh, "leg"));
      parts.push(cyl(0, 1.5, 0, Math.min(w, d) * 0.28, 3, "leg"));
    } else {
      const ix = p.round ? Math.min(w, d) * 0.3 : w / 2 - 8, iz = p.round ? Math.min(w, d) * 0.3 : d / 2 - 8;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push(box(sx * ix, lh / 2, sz * iz, 5, lh, 5, "leg"));
      if (!p.round) {
        parts.push(box(0, lh - 4, iz, 2 * ix, 8, 2, "body"));
        parts.push(box(0, lh - 4, -iz, 2 * ix, 8, 2, "body"));
      }
    }
  },
  canapea(p, w, d, h, parts) {
    const lh = p.legH, arm = p.arm, seatTop = Math.min(46, h * 0.56);
    const base = Math.max(8, seatTop - lh - 14);
    if (lh) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push(cyl(sx * (w / 2 - 6), lh / 2, sz * (d / 2 - 6), 1.8, lh, "leg"));
    parts.push(box(0, lh + base / 2, 0, w, base, d, "fabric"));
    const inner = w - 2 * arm, sw = inner / p.seats, back = 20;
    for (let i = 0; i < p.seats; i++) {
      const x = -inner / 2 + sw * i + sw / 2;
      parts.push(box(x, lh + base + 7, back / 2, sw - 1, 14, d - back - 2, "fabric"));
      parts.push(box(x, seatTop + (h - seatTop) / 2, -d / 2 + back / 2 + 4, sw - 1, h - seatTop - 2, 12, "fabric"));
    }
    parts.push(box(0, lh + (h - lh) / 2, -d / 2 + 4, w, h - lh, 8, "fabric"));
    if (arm) for (const sx of [-1, 1]) parts.push(box(sx * (w / 2 - arm / 2), lh + (seatTop + 14 - lh) / 2, 0, arm, seatTop + 14 - lh, d, "fabric"));
  },
  pat(p, w, d, h, parts) {
    const b = p.base, mat = 22;
    parts.push(box(0, b / 2, 0, w, b, d, "body"));
    if (p.drawers) for (const sx of [-1, 1]) for (const z of [-d / 4, d / 4]) {
      parts.push(box(sx * (w / 2 + 0.9), b / 2, z, 1.8, b - 4, d / 2 - 4, "front"));
    }
    parts.push(box(0, b + mat / 2, 2, w - 4, mat, d - 8, "fabric"));
    parts.push(box(0, b + mat + 6, -d / 2 + 25, w * 0.4, 12, 40, "fabric"));
    if (p.head) parts.push(box(0, Math.min(h, b + p.head) / 2, -d / 2 + 4, w + 4, Math.min(h, b + p.head), 8, "fabric"));
  },
  bucatarie(p, w, d, h, parts) {
    const pl = 10, baseH = 86, ct = p.counter, mw = w / p.modules, zf = (d - 2) / 2 + 0.9;
    parts.push(box(0, pl / 2, -2, w, pl, d - 8, "metal"));
    carcass(parts, w, d - 2, pl, baseH - pl);
    for (let i = 0; i < p.modules; i++) {
      const x = -w / 2 + mw * i + mw / 2;
      if (i % 2) drawerStack(parts, x, mw, pl, baseH - pl, 3, zf);
      else {
        parts.push(box(x, pl + (baseH - pl) / 2, zf, mw - GAP, baseH - pl - GAP, 1.8, "front"));
        parts.push(handle(x, baseH - 8, zf + 0.9, false, Math.min(24, mw * 0.4)));
      }
    }
    parts.push(box(0, baseH + ct / 2, 1, w + 2, ct, d + 2, "top"));
    if (p.upper && h > baseH + 100) {
      const ud = 35, uh = Math.min(72, h - baseH - 60), y0 = h - uh;
      parts.push(box(0, (baseH + ct + y0) / 2, -d / 2 + 0.6, w, y0 - baseH - ct, 1.2, "top"));
      carcass(parts, w, ud, y0, uh);
      for (let i = 0; i < p.modules; i++) {
        const x = -w / 2 + mw * i + mw / 2;
        parts.push(box(x, y0 + uh / 2, -d / 2 + ud + 0.9, mw - GAP, uh - GAP, 1.8, "front"));
        parts.push(handle(x, y0 + 8, -d / 2 + ud + 1.8, false, Math.min(24, mw * 0.4)));
      }
    }
  },
};

/** Piesele produsului pentru dimensiunile date (cm). */
export function buildProduct(spec, w, d, h) {
  const s = normalizeSpec(spec);
  const W = clamp(Number(w) || 0, 10, 1000), D = clamp(Number(d) || 0, 10, 1000), H = clamp(Number(h) || 0, 10, 400);
  const parts = [];
  BUILDERS[s.type](s.params, W, D, H, parts);
  return parts;
}

/** Proprietățile de material (culoare, luciu, metal) pentru fiecare rol de piesă. */
export function partMaterials(spec) {
  const s = normalizeSpec(spec);
  const f = FINISHES[s.finish], fr = FINISHES[s.front], fab = FABRICS[s.fabric], mt = METALS[s.metal];
  const top = s.type === "bucatarie" ? { color: "#e9e6df", roughness: 0.2, stone: "marmura_alba" } : f;
  return {
    body: { color: f.color, roughness: f.roughness, wood: f.wood },
    front: { color: fr.color, roughness: fr.roughness, wood: fr.wood },
    top: { color: top.color, roughness: top.roughness, wood: top.wood, stone: top.stone },
    fabric: { color: fab.color, roughness: 0.95 },
    metal: { color: mt.color, roughness: mt.roughness, metalness: mt.metalness },
    leg: s.type === "canapea" || s.type === "comoda" ? { color: f.color, roughness: f.roughness, wood: f.wood } : { color: mt.color, roughness: mt.roughness, metalness: mt.metalness },
  };
}

/** Eticheta implicită a produsului ("Dulap 3 uși · 160×60×220"). */
export function productLabel(spec, w, d, h) {
  const s = normalizeSpec(spec);
  const t = PRODUCT_TYPES[s.type].label;
  const extra = s.type === "dulap" ? ` ${s.params.doors} uși` : s.type === "canapea" ? ` ${s.params.seats} locuri` : "";
  return `${t}${extra} · ${Math.round(w)}×${Math.round(d)}×${Math.round(h)}`;
}

/** Culoarea dominantă (pentru planul 2D). */
export function productColor(spec) {
  const s = normalizeSpec(spec);
  return ["canapea", "pat"].includes(s.type) ? FABRICS[s.fabric].color : FINISHES[s.front].color;
}
