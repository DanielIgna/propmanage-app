/**
 * Planșe tehnice A3 (vedere): plan general de arhitectură + câte o planșă pe fiecare plan de instalații
 * care are elemente. Fiecare planșă e un SVG în milimetri (420 × 297) cu cote, legendă, cartuș și,
 * la planurile electrice, tabelul circuitelor. Export: printSheets() → dialogul de printare („Salvează ca PDF”).
 */
import { ELEMENT_TYPES, PLANS, DISCIPLINES, inPlan } from "./schema";
import { circuitsOf } from "./circuits";
import { wallLen, pointOnWall, polygonArea, centroid } from "../studioLib";

const arr = (v) => (Array.isArray(v) ? v : []);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const r1 = (v) => Math.round(v * 100) / 100;

export const SHEET = { w: 420, h: 297, side: 112, margin: 10, bind: 20 };
export const SCALES = [20, 25, 50, 75, 100, 150, 200, 250, 500, 1000];
const AREA = { x: SHEET.bind + 16, y: SHEET.margin + 14, w: SHEET.w - SHEET.bind - SHEET.margin - SHEET.side - 32, h: SHEET.h - 2 * SHEET.margin - 30 };

/** Limitele desenului (cm): pereți, camere, obiecte, puncte și trasee. */
export function extent(model) {
  const xs = [], ys = [];
  const add = (x, y) => { if (Number.isFinite(+x) && Number.isFinite(+y)) { xs.push(+x); ys.push(+y); } };
  arr(model.walls).forEach((w) => { add(w.x1, w.y1); add(w.x2, w.y2); });
  arr(model.rooms).forEach((r) => arr(r.points).forEach(([x, y]) => add(x, y)));
  arr(model.items).forEach((i) => add(i.x, i.y));
  arr(model.fixtures).forEach((f) => add(f.x, f.y));
  arr(model.runs).forEach((r) => arr(r.points).forEach(([x, y]) => add(x, y)));
  if (!xs.length) return null;
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Cea mai mare scară standard (1:n) la care desenul încape în zona planșei. */
export function pickScale(ext, area = AREA) {
  const w = Math.max(1, ext.maxX - ext.minX), h = Math.max(1, ext.maxY - ext.minY);
  return SCALES.find((n) => (w * 10) / n <= area.w && (h * 10) / n <= area.h) || SCALES[SCALES.length - 1];
}

/** Lista planșelor care au ce arăta: [{ id, label, color }]. */
export function sheetList(model) {
  const els = [...arr(model.fixtures), ...arr(model.runs)];
  return [{ id: "arhitectura", label: "Plan general – arhitectură", color: DISCIPLINES.arhitectura.color },
    ...Object.entries(PLANS).filter(([k]) => els.some((el) => inPlan(k, el))).map(([id, p]) => ({ id, label: `Plan ${p.label.toLowerCase()}`, color: p.color }))];
}

function dimension(P, a, b, off, label) {
  // a, b în mm pe planșă; off = deplasare perpendiculară (mm)
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L, ny = dx / L;
  const A = [a[0] + nx * off, a[1] + ny * off], B = [b[0] + nx * off, b[1] + ny * off];
  const ext = (p, q) => `<line x1="${r1(p[0] + nx * Math.sign(off) * 1)}" y1="${r1(p[1] + ny * Math.sign(off) * 1)}" x2="${r1(q[0] + nx * Math.sign(off) * 1.5)}" y2="${r1(q[1] + ny * Math.sign(off) * 1.5)}"/>`;
  const tick = (p) => `<line x1="${r1(p[0] - 1)}" y1="${r1(p[1] + 1)}" x2="${r1(p[0] + 1)}" y2="${r1(p[1] - 1)}" stroke-width="0.35"/>`;
  let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (ang > 90 || ang <= -90) ang += 180;
  const mx = (A[0] + B[0]) / 2 + nx * Math.sign(off) * 1.2, my = (A[1] + B[1]) / 2 + ny * Math.sign(off) * 1.2;
  P.push(`<g class="dim">${ext(a, A)}${ext(b, B)}<line x1="${r1(A[0])}" y1="${r1(A[1])}" x2="${r1(B[0])}" y2="${r1(B[1])}"/>${tick(A)}${tick(B)}`
    + `<text x="${r1(mx)}" y="${r1(my)}" transform="rotate(${r1(ang)} ${r1(mx)} ${r1(my)})" text-anchor="middle" dominant-baseline="${off < 0 ? "auto" : "hanging"}">${esc(label)}</text></g>`);
}

/** O planșă SVG (string). `planId` = "arhitectura" sau o cheie din PLANS. */
export function sheetSvg(model, planId, meta = {}) {
  const ext = extent(model) || { minX: 0, minY: 0, maxX: 800, maxY: 600 };
  const n = meta.scale || pickScale(ext);
  const k = 10 / n; // mm pe cm
  const W = (ext.maxX - ext.minX) * k, H = (ext.maxY - ext.minY) * k;
  const ox = AREA.x + (AREA.w - W) / 2 - ext.minX * k, oy = AREA.y + (AREA.h - H) / 2 - ext.minY * k;
  const X = (x) => r1(ox + x * k), Y = (y) => r1(oy + y * k);
  const arch = planId === "arhitectura";
  const plan = PLANS[planId];
  const out = [];

  // camere: umplere ușoară + nume și suprafață
  for (const r of arr(model.rooms)) {
    const pts = arr(r.points);
    if (pts.length < 3) continue;
    out.push(`<polygon points="${pts.map(([x, y]) => `${X(x)},${Y(y)}`).join(" ")}" fill="${arch ? "#f8fafc" : "#fafafa"}" stroke="none"/>`);
  }
  // pereți cu goluri tăiate
  for (const w of arr(model.walls)) {
    const L = wallLen(w);
    if (!(L > 0)) continue;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy, ny = ux, h = (w.thickness || 15) / 2;
    const cuts = arr(model.openings).filter((o) => o.wall === w.id).map((o) => [o.offset - o.width / 2, o.offset + o.width / 2]).sort((a, b) => a[0] - b[0]);
    let at = 0;
    const pieces = [];
    for (const [a, b] of cuts) { if (a > at) pieces.push([at, a]); at = Math.max(at, b); }
    if (at < L) pieces.push([at, L]);
    for (const [a, b] of pieces) {
      const p = (o, s) => `${X(w.x1 + ux * o + nx * h * s)},${Y(w.y1 + uy * o + ny * h * s)}`;
      out.push(`<polygon class="wall" points="${p(a, 1)} ${p(b, 1)} ${p(b, -1)} ${p(a, -1)}"/>`);
    }
  }
  // goluri: ferestre cu linii duble, uși cu foaie și arc
  for (const o of arr(model.openings)) {
    const w = arr(model.walls).find((x) => x.id === o.wall);
    if (!w || !(wallLen(w) > 0)) continue;
    const a = pointOnWall(w, o.offset - o.width / 2), b = pointOnWall(w, o.offset + o.width / 2);
    const L = wallLen(w), nx = -(w.y2 - w.y1) / L, ny = (w.x2 - w.x1) / L, t = w.thickness || 15;
    if (o.kind === "window") {
      for (const s of [-0.5, 0, 0.5]) out.push(`<line class="win" x1="${X(a.x + nx * t * s)}" y1="${Y(a.y + ny * t * s)}" x2="${X(b.x + nx * t * s)}" y2="${Y(b.y + ny * t * s)}"/>`);
    } else if (o.kind === "door") {
      const f = o.flip ? -1 : 1, R = o.width * k;
      const e = [X(a.x + nx * o.width * f), Y(a.y + ny * o.width * f)];
      out.push(`<line class="door" x1="${X(a.x)}" y1="${Y(a.y)}" x2="${e[0]}" y2="${e[1]}"/>`
        + `<path class="arc" d="M ${e[0]} ${e[1]} A ${r1(R)} ${r1(R)} 0 0 ${f > 0 ? 0 : 1} ${X(b.x)} ${Y(b.y)}"/>`);
    }
  }
  // nume camere
  for (const r of arr(model.rooms)) {
    const pts = arr(r.points);
    if (pts.length < 3) continue;
    const c = centroid(pts), area = Math.abs(polygonArea(pts)) / 1e4;
    out.push(`<text class="room" x="${X(c.x ?? c[0])}" y="${Y(c.y ?? c[1])}" text-anchor="middle">${esc(r.name || "Cameră")}</text>`
      + `<text class="room-a" x="${X(c.x ?? c[0])}" y="${r1(Y(c.y ?? c[1]) + 3.2)}" text-anchor="middle">${area.toFixed(2)} m²</text>`);
  }
  // mobilier doar pe planul general (contur discret)
  if (arch) for (const i of arr(model.items)) {
    const w = (+i.w || 50) * k, d = (+i.d || 50) * k;
    out.push(`<rect class="item" x="${r1(X(i.x) - w / 2)}" y="${r1(Y(i.y) - d / 2)}" width="${r1(w)}" height="${r1(d)}" transform="rotate(${+i.rot || 0} ${X(i.x)} ${Y(i.y)})"/>`);
  }

  // instalațiile planului
  const runs = plan ? arr(model.runs).filter((r) => inPlan(planId, r) && arr(r.points).length >= 2) : [];
  const fixtures = plan ? arr(model.fixtures).filter((f) => inPlan(planId, f)) : [];
  const color = (t) => DISCIPLINES[ELEMENT_TYPES[t]?.discipline]?.color || "#334155";
  for (const r of runs) {
    const dash = r.type === "teava_calda" || r.type === "teava_retur" ? ' stroke-dasharray="2 1"' : r.type === "teava_gaz" ? ' stroke-dasharray="4 1 1 1"' : "";
    out.push(`<polyline class="run" stroke="${color(r.type)}"${dash} points="${r.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(" ")}"/>`);
  }
  for (const f of fixtures) {
    const t = ELEMENT_TYPES[f.type] || {};
    const c = color(f.type), x = X(f.x), y = Y(f.y);
    out.push(`<g class="fx"><circle cx="${x}" cy="${y}" r="2" stroke="${c}"/><text x="${x}" y="${r1(y + 0.7)}" fill="${c}" text-anchor="middle">${esc(t.sym || "?")}</text>`
      + (f.circuit ? `<text class="circ" x="${r1(x + 2.4)}" y="${r1(y - 1.8)}">${esc(f.circuit)}</text>` : "")
      + (t.mount === "wall" && Number.isFinite(+f.z) ? `<text class="hz" x="${r1(x + 2.4)}" y="${r1(y + 3.2)}">h${Math.round(+f.z)}</text>` : "")
      + `</g>`);
  }

  // cote generale (jos și stânga) + lungimea pereților pe planul general
  dimension(out, [X(ext.minX), Y(ext.maxY)], [X(ext.maxX), Y(ext.maxY)], 8, `${Math.round(ext.maxX - ext.minX)}`);
  dimension(out, [X(ext.minX), Y(ext.maxY)], [X(ext.minX), Y(ext.minY)], 8, `${Math.round(ext.maxY - ext.minY)}`);
  if (arch) for (const w of arr(model.walls)) {
    const L = wallLen(w);
    if (L < 60) continue;
    dimension(out, [X(w.x1), Y(w.y1)], [X(w.x2), Y(w.y2)], -((w.thickness || 15) * k) / 2 - 2.5, `${Math.round(L)}`);
  }

  return frame({ ...meta, scale: n, planId, title: plan ? `Plan ${plan.label.toLowerCase()}` : "Plan general – arhitectură" }, out.join(""), legend(planId, fixtures, runs), plan && (planId === "electric" || planId === "iluminat") ? circuitTable(model, planId) : "");
}

function legend(planId, fixtures, runs) {
  const rows = [];
  if (planId === "arhitectura") {
    rows.push(`<polygon class="wall" points="0,-1.5 8,-1.5 8,1.5 0,1.5"/><text x="11" y="1">Perete (cote în cm)</text>`);
    rows.push(`<line class="win" x1="0" y1="-1" x2="8" y2="-1"/><line class="win" x1="0" y1="1" x2="8" y2="1"/><text x="11" y="1">Fereastră</text>`);
    rows.push(`<line class="door" x1="0" y1="1.5" x2="0" y2="-2"/><path class="arc" d="M 0 -2 A 3.5 3.5 0 0 1 3.5 1.5"/><text x="11" y="1">Ușă</text>`);
  }
  const count = (list) => list.reduce((m, el) => ({ ...m, [el.type]: (m[el.type] || 0) + 1 }), {});
  for (const [t, c] of Object.entries(count(fixtures))) {
    const T = ELEMENT_TYPES[t] || {}, col = DISCIPLINES[T.discipline]?.color;
    rows.push(`<g class="fx"><circle cx="4" cy="0" r="2" stroke="${col}"/><text x="4" y="0.7" fill="${col}" text-anchor="middle">${esc(T.sym)}</text></g><text x="11" y="1">${esc(T.label)} × ${c}</text>`);
  }
  for (const [t, c] of Object.entries(count(runs))) {
    const T = ELEMENT_TYPES[t] || {}, col = DISCIPLINES[T.discipline]?.color;
    rows.push(`<line class="run" stroke="${col}" x1="0" y1="0" x2="8" y2="0"/><text x="11" y="1">${esc(T.label)} (${c === 1 ? "un traseu" : `${c} trasee`})</text>`);
  }
  if (fixtures.length) rows.push(`<text x="0" y="1" class="note">h = înălțimea de montaj de la pardoseală (cm)</text>`);
  return rows.length ? `<text class="h" x="0" y="0">Legendă</text>${rows.slice(0, 22).map((r, i) => `<g transform="translate(0 ${6 + i * 5.2})">${r}</g>`).join("")}` : "";
}

function circuitTable(model, planId) {
  const { list } = circuitsOf(model);
  const rows = list.filter((c) => (planId === "iluminat") === (c.kind === "iluminat"));
  if (!rows.length) return "";
  const cols = [0, 14, 38, 52, 66, 84];
  const head = ["Circ.", "Tip", "Puncte", "Sig. A", "mm²", "ΔU %"];
  const line = (cells, y, cls = "") => cells.map((v, i) => `<text class="${cls}" x="${cols[i]}" y="${y}">${esc(v)}</text>`).join("");
  return `<text class="h" x="0" y="0">Circuite</text>${line(head, 5, "th")}<line x1="0" y1="6.3" x2="${SHEET.side - 8}" y2="6.3" class="rule"/>`
    + rows.slice(0, 14).map((c, i) => line([c.id, c.spec.label, c.points.length, c.spec.breaker, c.spec.section, c.length > 0 ? c.drop.toFixed(1) : "–"], 10 + i * 4.2, c.warnings.length ? "warn" : "")).join("");
}

function frame(meta, body, legendSvg, tableSvg) {
  const { w: SW, h: SH, side, margin: m, bind } = SHEET;
  const sx = SW - m - side; // începutul coloanei din dreapta
  const tb = SH - m - 58; // cartuș
  const date = meta.date || new Date().toLocaleDateString("ro-RO");
  const cell = (y, label, value, big) => `<text class="lbl" x="${sx + 3}" y="${y}">${esc(label)}</text><text class="${big ? "val big" : "val"}" x="${sx + 3}" y="${y + (big ? 5.5 : 4.2)}">${esc(value)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SW} ${SH}" width="${SW}mm" height="${SH}mm" data-plan="${esc(meta.planId)}" font-family="Helvetica, Arial, sans-serif">`
    + `<style>text{font-size:2.4px;fill:#0f172a}.wall{fill:#334155;stroke:#0f172a;stroke-width:.15}.win{stroke:#0284c7;stroke-width:.3}.door{stroke:#475569;stroke-width:.3}.arc{fill:none;stroke:#94a3b8;stroke-width:.2;stroke-dasharray:1 .6}`
    + `.room{font-size:2.8px;font-weight:600}.room-a{font-size:2.2px;fill:#475569}.item{fill:none;stroke:#cbd5e1;stroke-width:.2}.run{fill:none;stroke-width:.5;stroke-linejoin:round}`
    + `.fx circle{fill:#fff;stroke-width:.3}.fx text{font-size:1.7px;font-weight:700}.circ{font-size:1.8px;fill:#b91c1c}.hz{font-size:1.6px;fill:#64748b}.dim line{stroke:#475569;stroke-width:.15}.dim text{font-size:2.2px;fill:#334155}`
    + `.h{font-size:3px;font-weight:700}.th{font-weight:700;fill:#475569}.warn{fill:#b45309}.rule{stroke:#94a3b8;stroke-width:.15}.lbl{font-size:1.8px;fill:#64748b}.val{font-size:2.8px;font-weight:600}.big{font-size:3.8px}.note{font-size:1.9px;fill:#64748b}</style>`
    + `<rect x="0" y="0" width="${SW}" height="${SH}" fill="#fff"/>`
    + `<rect x="${bind}" y="${m}" width="${SW - bind - m}" height="${SH - 2 * m}" fill="none" stroke="#0f172a" stroke-width=".5"/>`
    + `<line x1="${sx}" y1="${m}" x2="${sx}" y2="${SH - m}" stroke="#0f172a" stroke-width=".35"/>`
    + `<text x="${bind + 6}" y="${m + 8}" class="h" style="font-size:4.5px">${esc(meta.title)}</text>`
    + `<text x="${bind + 6}" y="${m + 12.5}" class="note">Scara 1:${meta.scale}${meta.level ? ` · ${esc(meta.level)}` : ""}</text>`
    + `<g class="drawing">${body}</g>`
    + `<g transform="translate(${sx + 4} ${m + 8})">${legendSvg}</g>`
    + (tableSvg ? `<g transform="translate(${sx + 4} ${tb - 62})">${tableSvg}</g>` : "")
    + `<g><line x1="${sx}" y1="${tb}" x2="${SW - m}" y2="${tb}" stroke="#0f172a" stroke-width=".35"/>`
    + cell(tb + 5, "Proiect", meta.project || "Proiect", true)
    + cell(tb + 16, "Planșă", meta.title)
    + cell(tb + 25.5, "Nivel", meta.level || "–")
    + cell(tb + 35, "Întocmit", meta.author || "–")
    + `<text class="lbl" x="${sx + 60}" y="${tb + 25.5}">Scara</text><text class="val" x="${sx + 60}" y="${tb + 29.7}">1:${meta.scale}</text>`
    + `<text class="lbl" x="${sx + 60}" y="${tb + 35}">Data</text><text class="val" x="${sx + 60}" y="${tb + 39.2}">${esc(date)}</text>`
    + `<text class="lbl" x="${sx + 88}" y="${tb + 25.5}">Planșa</text><text class="val" x="${sx + 88}" y="${tb + 29.7}">${esc(meta.sheet || "1/1")}</text>`
    + `<text class="note" x="${sx + 3}" y="${tb + 47}">Plan orientativ, nu e proiect de execuție. Cotele sunt în cm.</text>`
    + `<text class="note" x="${sx + 3}" y="${tb + 50.5}">Instalațiile se execută și se verifică de specialiști autorizați.</text></g>`
    + `</svg>`;
}

/** Toate planșele modelului: [{ id, label, svg }]. `only` = listă de id-uri (opțional). */
export function technicalSheets(model, meta = {}, only = null) {
  const list = sheetList(model).filter((s) => !only || only.includes(s.id));
  const ext = extent(model);
  const scale = ext ? pickScale(ext) : 100; // aceeași scară pe toate planșele
  return list.map((s, i) => ({ ...s, svg: sheetSvg(model, s.id, { ...meta, scale, level: meta.level ?? model.level?.name, sheet: `${i + 1}/${list.length}` }) }));
}

/** Deschide dialogul de printare cu planșele (A3 landscape); „Salvează ca PDF” dă fișierul. Doar în browser. */
export function printSheets(sheets, title = "Planșe") {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>`
    + `<style>@page{size:420mm 297mm;margin:0}html,body{margin:0;padding:0}svg{display:block;width:420mm;height:297mm;page-break-after:always;break-after:page}svg:last-child{page-break-after:auto;break-after:auto}</style>`
    + `</head><body>${sheets.map((s) => s.svg).join("")}</body></html>`;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.setAttribute("data-testid", "studio-print-frame");
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open(); doc.write(html); doc.close();
  const prevTitle = document.title;
  document.title = title; // numele implicit al PDF-ului
  setTimeout(() => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); } finally {
      document.title = prevTitle;
      setTimeout(() => frame.remove(), 1000);
    }
  }, 150);
}

