/**
 * Upgrade din demo-ul 3D: ce pas e inclus în pachetul clientului și un mesaj legat de casa lui.
 * Logică pură (fără React) ca să fie testabilă.
 */

export const PACK_ORDER = ["free", "basic", "pro", "premium"];
const rank = (p) => Math.max(0, PACK_ORDER.indexOf(p));

/** Cel mai mic pachet care include pasul. */
export function minPack(step) {
  const packs = step?.packs?.length ? step.packs : ["free"];
  return packs.reduce((a, b) => (rank(b) < rank(a) ? b : a));
}

/**
 * userPack = null → vizitator public (fără lacăt, doar badge-uri).
 * Altfel: { included: true } sau { included: false, unlock: "basic" | "pro" | "premium" }.
 */
export function stepAccess(step, userPack) {
  if (!userPack) return null;
  const need = minPack(step);
  return rank(userPack) >= rank(need) ? { included: true } : { included: false, unlock: need };
}

/**
 * Un mesaj scurt legat de datele clientului (completitudinea proprietății), cu pasul demo-ului care îl ilustrează.
 * Întoarce null dacă nu avem date (cardul rămâne generic).
 */
export function demoHook(completeness) {
  const items = completeness?.items;
  if (!Array.isArray(items) || !items.length) return null;
  const missing = (id) => {
    const it = items.find((x) => x.id === id);
    return it ? !it.done : false;
  };
  if (missing("garantii_manuale"))
    return { step: "care", text: "Echipamentele tale nu au încă fișă sau manual. În 3D fiecare are fișa lui: garanție, revizii, ce urmează." };
  if (missing("assets"))
    return { step: "xray", text: "Instalațiile casei tale nu sunt încă mapate. Vezi cum arată țevile și cablurile din pereți, pe razele X." };
  if (missing("plan_tehnic"))
    return { step: "plan", text: "Încarcă planul casei și îl vezi la scară, în 3D, cu fiecare cameră." };
  if (missing("maintenance"))
    return { step: "health", text: "Nu ai încă jurnal de mentenanță. Vezi cum arată sănătatea casei, cameră cu cameră." };
  return null;
}
