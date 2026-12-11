/**
 * „Cere ofertă” dintr-o zonă de remediat: categoria de marketplace, cantitățile, textul cererii
 * și evidența cererilor trimise (`model.quotes`, se salvează odată cu proiectul):
 *   { id, zone, request_id, title, category, date, by }
 */
import { findElement, ELEMENT_TYPES } from "./schema";
import { pts3 } from "./clashes";
import { elementName } from "./care";
import { roomAt, READING_KINDS } from "./health";
import { polygonArea } from "../studioLib";

const arr = (v) => (Array.isArray(v) ? v : []);

/** Categoriile cererilor din marketplace (aceleași chei ca în formularul de cerere). */
export const QUOTE_CATEGORIES = {
  electric: "Electric",
  plumbing: "Instalații sanitare",
  hvac: "Climatizare și ventilație",
  eficienta_energetica: "Eficiență energetică",
  handyman: "Reparații diverse",
  zugravit: "Zugrăvit",
  gips_carton: "Gips-carton",
  faianta: "Faianță și gresie",
  parchet: "Parchet",
  interior_design: "Design interior",
};

const BY_DISCIPLINE = { electric: "electric", apa: "plumbing", canalizare: "plumbing", gaz: "plumbing", hvac: "hvac", incalzire: "hvac" };
const BY_READING = { rh: "eficienta_energetica", surface: "eficienta_energetica", wall: "eficienta_energetica", co2: "hvac", radon: "hvac", socket: "electric" };

const readingOf = (model, zone) => (zone?.reading ? arr(model.readings).find((r) => r.id === zone.reading) || null : null);

/** Categoria de marketplace potrivită zonei. */
export function quoteCategory(model, zone) {
  const r = readingOf(model, zone);
  if (r && BY_READING[r.kind]) return BY_READING[r.kind];
  const ref = zone?.ref;
  if (ref && (ref.type === "fixture" || ref.type === "run")) {
    const el = findElement(model, ref.type, ref.id);
    const d = ELEMENT_TYPES[el?.type]?.discipline;
    if (BY_DISCIPLINE[d]) return BY_DISCIPLINE[d];
  }
  return "handyman";
}

const m = (cm) => (cm / 100).toFixed(2).replace(".", ",");
const m2 = (cm2) => (cm2 / 10000).toFixed(2).replace(".", ",");

/** Cantitățile elementului din zonă: [{ label, value }]. */
export function quoteQuantities(model, zone) {
  const ref = zone?.ref;
  if (!ref) return [];
  const el = findElement(model, ref.type, ref.id);
  if (!el) return [];
  if (ref.type === "run") {
    const p = pts3(el);
    const len = p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1], q[2] - p[i][2]), 0);
    const out = [{ label: "Lungime traseu", value: `${m(len)} m` }];
    if (el.diameter) out.push({ label: "Diametru", value: `${el.diameter} cm` });
    if (el.section) out.push({ label: "Secțiune cablu", value: `${el.section} mm²` });
    return out;
  }
  if (ref.type === "wall") {
    const len = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
    const h = +el.height || model.settings?.wall_height || 260;
    return [{ label: "Lungime perete", value: `${m(len)} m` }, { label: "Înălțime", value: `${m(h)} m` }, { label: "Suprafață", value: `${m2(len * h)} m²` }];
  }
  if (ref.type === "room") {
    const p = arr(el.points);
    if (p.length < 3) return [];
    const per = p.reduce((s, q, i) => { const n = p[(i + 1) % p.length]; return s + Math.hypot(n[0] - q[0], n[1] - q[1]); }, 0);
    const h = model.settings?.wall_height || 260;
    return [{ label: "Suprafață pardoseală", value: `${m2(polygonArea(p))} m²` }, { label: "Perimetru", value: `${m(per)} m` }, { label: "Suprafață pereți", value: `${m2(per * h)} m²` }];
  }
  if (ref.type === "fixture" || ref.type === "item") return [{ label: "Bucăți", value: "1" }];
  return [];
}

/** Locul zonei, în cuvinte: etaj, cameră, poziție. */
export function quoteLocation(model, zone) {
  const at = arr(zone?.at);
  const parts = [];
  if (model.level?.name) parts.push(`Etaj: ${model.level.name}`);
  const room = at.length === 3 ? roomAt(model, at) : null;
  if (room?.name) parts.push(`Cameră: ${room.name}`);
  if (at.length === 3) parts.push(`Poziție în plan: x ${m(at[0])} m, y ${m(at[1])} m, la ${m(at[2])} m de pardoseală`);
  return parts;
}

/** Ciorna cererii de ofertă pentru o zonă. */
export function quoteDraft(model, zone) {
  const name = zone?.ref ? elementName(model, zone.ref) : null;
  const r = readingOf(model, zone);
  const what = r ? READING_KINDS[r.kind]?.label : name;
  const room = arr(zone?.at).length === 3 ? roomAt(model, zone.at) : null;
  const title = `${zone?.level === "fix" ? "Remediere" : "Verificare"}: ${what || "problemă semnalată"}${room?.name ? ` – ${room.name}` : ""}`.slice(0, 120);
  const lines = quoteQuantities(model, zone);
  const loc = quoteLocation(model, zone);
  const description = [
    `Problemă: ${zone?.msg || "—"}`,
    name ? `Element: ${name}` : null,
    lines.length ? `Cantități:\n${lines.map((l) => `- ${l.label}: ${l.value}`).join("\n")}` : null,
    loc.length ? `Loc:\n${loc.map((l) => `- ${l}`).join("\n")}` : null,
    zone?.level === "fix" ? "Stare: de remediat." : "Stare: la limită (de verificat).",
  ].filter(Boolean).join("\n\n");
  return { category: quoteCategory(model, zone), title, description, priority: zone?.level === "fix" ? "high" : "normal", lines, location: loc };
}

let seq = 0;
/** Notează în model că s-a cerut ofertă pentru zonă. */
export function addQuote(model, { zone, request_id, title = "", category = "" }, by, now = new Date().toISOString()) {
  const q = { id: `q${Date.now().toString(36)}${(seq++).toString(36)}`, zone, request_id, title: String(title).slice(0, 120), category, date: now, by: by || "—" };
  return { model: { ...model, quotes: [...arr(model.quotes), q] }, quote: q };
}

/** Ultima cerere de ofertă trimisă pentru zonă (sau null). */
export function quoteOf(model, zoneId) {
  return arr(model?.quotes).filter((q) => q.zone === zoneId).sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0] || null;
}
