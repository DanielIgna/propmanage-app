// Calculator clasă energetică (P3): texte comune pentru pagină (view) și JSON-LD (server).
export const CALC_PATH = "/calculator-clasa-energetica";

export const CALC_TITLE = "Calculator clasă energetică locuință (estimare gratuită) | PropManage";
export const CALC_DESCRIPTION =
  "Estimează gratuit clasa energetică a apartamentului sau casei tale din 10 întrebări: consum de energie primară, emisii CO2, costul încălzirii și măsurile cu cel mai mare efect.";

export const NOT_READY_TEXT =
  "Calculator în validare de un auditor energetic atestat. Lasă emailul și te anunțăm când e gata.";

export const CALC_FAQ = [
  {
    q: "Calculatorul îmi dă certificatul energetic?",
    a: "Nu. Rezultatul este o estimare orientativă, cu interval. Certificatul de performanță energetică (CPE) poate fi emis doar de un auditor energetic atestat.",
  },
  {
    q: "Cât de precisă este estimarea?",
    a: "O estimare din 10 întrebări poate diferi cu una-două clase față de CPE. De aceea afișăm un interval, nu o valoare unică.",
  },
  {
    q: "Pe ce metodologie se bazează?",
    a: "Pe valorile de referință și pragurile din metodologia Mc 001/2022, transcrise într-o configurație validată de un auditor energetic atestat.",
  },
  {
    q: "Ce fac după estimare?",
    a: "Dacă vinzi, închiriezi sau vrei să renovezi, cere un audit energetic: auditorul emite CPE-ul și îți spune ce lucrări au cel mai mare efect.",
  },
];
