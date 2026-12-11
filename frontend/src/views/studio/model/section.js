/**
 * Secțiuni 3D: un plan de tăiere orizontal (la o înălțime) sau vertical (pe axa X sau Y a planului).
 * Logica e pură (cm, coordonatele planului) ca să fie testabilă; View3D o transformă în THREE.Plane.
 *
 * Convenția THREE: se păstrează punctele cu normal·p + constant >= 0.
 * Scena: x = x_plan, y = înălțime, z = y_plan (toate în metri, M = 0.01).
 */

export const SECTION_MODES = [
  { id: "off", label: "Oprit" },
  { id: "h", label: "Orizontal" },
  { id: "x", label: "Vertical ↔" },
  { id: "y", label: "Vertical ↕" },
];

export const SECTION_OFF = { mode: "off", pos: null, flip: false };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Intervalul (cm) în care se poate muta planul, plus poziția implicită. */
export function sectionRange(mode, b, wallHeight = 260) {
  if (mode === "h") return { min: 10, max: Math.max(20, wallHeight - 5), def: Math.min(120, Math.max(20, wallHeight - 5)) };
  if (mode === "x") return { min: Math.floor(b.minX), max: Math.ceil(b.maxX), def: Math.round((b.minX + b.maxX) / 2) };
  if (mode === "y") return { min: Math.floor(b.minY), max: Math.ceil(b.maxY), def: Math.round((b.minY + b.maxY) / 2) };
  return null;
}

/** Poziția efectivă (cm): cea aleasă, limitată la interval; implicită dacă lipsește. */
export function sectionPos(section, b, wallHeight) {
  const r = sectionRange(section?.mode, b, wallHeight);
  if (!r) return null;
  const p = section.pos == null || !Number.isFinite(+section.pos) ? r.def : +section.pos;
  return clamp(p, r.min, r.max);
}

/**
 * Planul de tăiere în scenă: { normal: [x,y,z], constant } (metri) sau null când secțiunea e oprită.
 * Orizontal: păstrează ce e sub înălțime (flip = ce e deasupra). Vertical: păstrează partea mică (flip = partea mare).
 */
export function sectionPlane(section, b, wallHeight, M = 0.01) {
  const pos = sectionPos(section, b, wallHeight);
  if (pos == null) return null;
  const s = section.flip ? -1 : 1;
  const d = pos * M;
  const axis = section.mode === "h" ? [0, 1, 0] : section.mode === "x" ? [1, 0, 0] : [0, 0, 1];
  return { normal: axis.map((v) => (v ? -s * v : 0)), constant: s * d };
}

/** Un punct din scenă (metri) rămâne vizibil? Folosit în teste și la ascunderea marcajelor tăiate. */
export function keeps(plane, p) {
  if (!plane) return true;
  return plane.normal[0] * p[0] + plane.normal[1] * p[1] + plane.normal[2] * p[2] + plane.constant >= 0;
}
