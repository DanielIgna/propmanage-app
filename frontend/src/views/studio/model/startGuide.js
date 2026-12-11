/**
 * Ghidul de start din editor (F2): pașii de la plan gol la casă completă, bifați din model.
 * Fiecare pas are o acțiune: o unealtă (tool), un panou (tab) sau pipeline-ul automat (auto).
 */
const arr = (v) => (Array.isArray(v) ? v : []);
const POINTS = new Set(["priza", "priza_dubla", "intrerupator", "lampa"]);

export function guideSteps(model) {
  const m = model || {};
  const fx = arr(m.fixtures);
  const steps = [
    { id: "walls", label: "Pereții", hint: "Încarcă poza planului sau desenează pereții.", done: arr(m.walls).length >= 3, action: { tool: "wall" } },
    { id: "rooms", label: "Camerele", hint: "Marchează camerele și dă-le nume (living, baie, hol).", done: arr(m.rooms).some((r) => (r.name || "").trim()), action: { tool: "room" } },
    { id: "openings", label: "Uși și ferestre", hint: "Pune ușile; întrerupătoarele se așază lângă ele.", done: arr(m.openings).some((o) => o.kind === "door"), action: { tool: "door" } },
    { id: "install", label: "Instalații", hint: "Prize, lumini, tablou, cabluri, încălzire și ventilație, generate automat.", done: fx.some((f) => POINTS.has(f.type)) && arr(m.runs).some((r) => r.type === "cablu"), action: { auto: true } },
    { id: "furniture", label: "Mobilier", hint: "Adaugă mobilierul din catalog.", done: arr(m.items).length > 0, action: { tab: "catalog" } },
  ];
  const next = steps.find((s) => !s.done);
  return { steps, done: steps.filter((s) => s.done).length, total: steps.length, next: next?.id || null };
}
