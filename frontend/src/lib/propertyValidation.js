// Validare pentru formularul de proprietate (aceleași reguli ca backend/models.py PropertyIn).
export function propertyFormProblems(form) {
  const f = form || {};
  const problems = [];
  const name = String(f.name || "").trim();
  const address = String(f.address || "").trim();
  if (name.length < 2) problems.push("numele proprietății");
  if (address.length < 3) problems.push("adresa (cel puțin orașul)");
  if (!String(f.type || "").trim()) problems.push("tipul proprietății");
  const surface = Number(f.surface);
  if (!Number.isFinite(surface) || surface <= 0) problems.push("suprafața în m²");
  const rooms = Number(f.rooms);
  if (!Number.isInteger(rooms) || rooms < 0) problems.push("numărul de camere");
  return problems;
}

export function propertyFormHint(form) {
  const p = propertyFormProblems(form);
  return p.length ? `Completează: ${p.join(", ")}.` : "";
}

// Numele afișat pentru o proprietate; niciodată gol.
export function propertyDisplayName(p, fallback = "locuința ta") {
  const n = String(p?.name || "").trim();
  return n || fallback;
}
