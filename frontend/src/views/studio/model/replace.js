// Click pe un obiect → înlocuiri potrivite: produse de la parteneri, biblioteca de modele, produsele proprii din proiect.
// Funcții pure, testabile.

/** Tipuri înrudite: apar și ele ca înlocuiri, după cele de același tip. */
export const RELATED = {
  sofa: ["sofa_l"], sofa_l: ["sofa"], bed: ["bed_single"], bed_single: ["bed"], table: ["dining"], dining: ["table"],
  shelf: ["wardrobe"], wardrobe: ["shelf"], bathtub: ["shower"], shower: ["bathtub"], kitchen: ["island"], island: ["kitchen"],
  armchair: ["chair"], chair: ["armchair"],
};

const GENERIC = new Set(["box", "custom"]);

/** Cât de bine se potrivește tipul: 0 același, 1 înrudit, null deloc. Obiectele generice acceptă orice. */
export function kindRank(from, to) {
  if (GENERIC.has(from) || GENERIC.has(to)) return 1;
  if (from === to) return 0;
  return (RELATED[from] || []).includes(to) ? 1 : null;
}

/** Diferența relativă de gabarit (0 = identic). */
export function sizeDiff(a, b) {
  const r = (x, y) => Math.abs((+x || 0) - (+y || 0)) / Math.max(1, +y || 1);
  return r(b.w, a.w) + r(b.d, a.d) + 0.5 * r(b.h, a.h);
}

const sig = (it) => `${it.label || ""}|${it.model || ""}|${it.spec ? JSON.stringify(it.spec) : ""}|${it.w}x${it.d}x${it.h}`;

/** Candidatele, într-o formă comună: {source, key, label, kind, w, d, h, color, product_id, model, spec, image, price, currency, partner, url}. */
export function candidates({ products = [], library = [], items = [] }) {
  const out = [];
  for (const p of products) {
    out.push({ source: "partner", key: `p:${p.id}`, label: p.name, kind: p.kind || "box", w: +p.w, d: +p.d, h: +p.h,
      product_id: p.id, model: p.model_url || null, image: p.image_url || null, price: p.price_min || null,
      currency: p.currency || "RON", partner: [p.partner_name, p.brand].filter(Boolean).join(" · "), url: p.url || null });
  }
  for (const m of library) {
    out.push({ source: "library", key: `l:${m.url}`, label: m.label, kind: m.kind || "box", w: +m.w, d: +m.d, h: +m.h,
      model: m.url, image: m.thumb || null });
  }
  const seen = new Set();
  for (const it of items) {
    if (it.product_id || !(it.spec || it.model) || (it.model || "").startsWith("/studio-models/")) continue;
    const s = sig(it);
    if (seen.has(s)) continue;
    seen.add(s);
    out.push({ source: "mine", key: `m:${s}`, label: it.label || "Produsul meu", kind: it.kind, w: +it.w, d: +it.d, h: +it.h,
      color: it.color || null, model: it.model || null, spec: it.spec || null });
  }
  return out;
}

/**
 * Înlocuirile pentru `item`, grupate pe sursă, ordonate: tip potrivit, apoi gabarit apropiat.
 * Obiectul însuși (același produs / model) nu apare.
 */
export function suggestReplacements(item, sources, { limit = 12 } = {}) {
  const groups = { partner: [], library: [], mine: [] };
  const self = sig(item);
  for (const c of candidates(sources)) {
    const k = kindRank(item.kind, c.kind);
    if (k == null) continue;
    if ((item.product_id && c.product_id === item.product_id) || (c.source !== "partner" && sig(c) === self)) continue;
    if (c.source === "library" && item.model && c.model === item.model) continue;
    groups[c.source].push({ ...c, rank: k + sizeDiff(item, c) });
  }
  for (const g of Object.keys(groups)) groups[g] = groups[g].sort((a, b) => a.rank - b.rank).slice(0, limit);
  return groups;
}

/** Direcția spatelui (latura -y locală) pentru rotația dată, în grade. */
export const backDir = (rot) => {
  const r = ((+rot || 0) * Math.PI) / 180;
  return [Math.sin(r), -Math.cos(r)];
};

/** Obiectul înlocuit: păstrează locul, rotația, ridicarea și blocarea; spatele rămâne lipit unde era. */
export function replaceItem(item, c) {
  const d0 = +item.d || 0, d1 = +c.d || d0;
  const [bx, by] = backDir(item.rot);
  const k = (d0 - d1) / 2;
  const out = {
    ...item, kind: c.kind || item.kind, label: c.label || item.label, w: Math.round(+c.w || item.w), d: Math.round(d1),
    h: Math.round(+c.h || item.h), color: c.color || item.color, product_id: c.product_id || null, model: c.model || null,
    x: Math.round(item.x + bx * k), y: Math.round(item.y + by * k),
  };
  if (c.spec) out.spec = c.spec; else delete out.spec;
  return out;
}

const corners = (it) => {
  const r = ((+it.rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const lx = (a * it.w) / 2, ly = (b * it.d) / 2;
    return [it.x + lx * c - ly * s, it.y + lx * s + ly * c];
  });
};

/** Suprapunere de dreptunghiuri rotite (axe separatoare), cu toleranță de câțiva cm. */
export function overlaps(a, b, tol = 2) {
  const A = corners(a), B = corners(b);
  for (const P of [A, B]) {
    for (let i = 0; i < 2; i++) {
      const [x1, y1] = P[i], [x2, y2] = P[i + 1];
      const n = [y1 - y2, x2 - x1], L = Math.hypot(...n) || 1;
      const proj = (Q) => Q.map(([x, y]) => (x * n[0] + y * n[1]) / L);
      const pa = proj(A), pb = proj(B);
      if (Math.max(...pa) - tol <= Math.min(...pb) || Math.max(...pb) - tol <= Math.min(...pa)) return false;
    }
  }
  return true;
}

/** Verifică dacă înlocuirea încape: {next, clash: [etichete], dw, dd} (diferențele de gabarit, în cm). */
export function fitCheck(model, item, c) {
  const next = replaceItem(item, c);
  const z0 = +next.z || 0, z1 = z0 + (+next.h || 0);
  const clash = (model.items || []).filter((o) => o.id !== item.id && o.kind !== "rug" && item.kind !== "rug"
    && (+o.z || 0) < z1 && z0 < (+o.z || 0) + (+o.h || 0) && overlaps(next, o)).map((o) => o.label || o.kind);
  return { next, clash, dw: next.w - item.w, dd: next.d - item.d };
}
