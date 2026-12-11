/**
 * Fotorealism în 3D (F4): presetările de calitate și luminile calde din camere. Funcții pure, fără React.
 *
 * „standard” = vederea de lucru (rapidă); „realist” = expunere, mediu de lumină detaliat, umbre moi,
 * umbre de contact sub obiecte și o lumină de tavan caldă în fiecare cameră.
 */
const arr = (v) => (Array.isArray(v) ? v : []);

export const REALISM_MODES = ["standard", "realist"];

export const REALISM = {
  standard: { exposure: 1, envRes: 128, envIntensity: 1, hemi: 0.55, sun: 1.9, shadowMap: 2048, shadowRadius: 1, contact: false, roomLights: false },
  realist: { exposure: 1.08, envRes: 512, envIntensity: 1.25, hemi: 0.3, sun: 2.4, shadowMap: 4096, shadowRadius: 6, contact: true, roomLights: true },
};

export const realismOf = (mode) => REALISM[mode] || REALISM.standard;

const MAX_LIGHTS = 12; // peste atât, costul de randare crește fără câștig vizibil

/** Temperatura luminii după tipul camerei: dormitor mai cald, baie și bucătărie mai neutre. */
function tone(room) {
  const t = `${room.type || ""} ${room.name || ""}`.toLowerCase();
  if (/baie|bucat|kitchen|bath|birou|office/.test(t)) return "#fff1e0";
  if (/dormitor|bedroom|copii/.test(t)) return "#ffd6a3";
  return "#ffe2b8";
}

function areaOf(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

/**
 * O lumină de tavan pe cameră, în centrul ei (cm), sub tavan; intensitatea crește cu suprafața.
 * Întoarce [{ id, x, y, z, color, intensity, distance }] în cm; camerele mari au prioritate.
 */
export function roomLights(model, wallHeight = 260) {
  return arr(model?.rooms)
    .filter((r) => arr(r.points).length >= 3)
    .map((r) => {
      const pts = r.points.map((p) => [+p[0], +p[1]]);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const area = areaOf(pts) / 10000; // m²
      return {
        id: r.id,
        x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
        y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
        z: Math.round(wallHeight - 25),
        color: tone(r),
        intensity: +Math.min(14, 4 + area * 0.4).toFixed(2),
        distance: Math.round(Math.max(350, Math.sqrt(area) * 180)),
        area,
      };
    })
    .sort((a, b) => b.area - a.area)
    .slice(0, MAX_LIGHTS)
    .map(({ area, ...l }) => l); // eslint-disable-line no-unused-vars
}
