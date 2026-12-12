// PropManage · House Health A→G — SURSĂ UNICĂ (SSOT) pentru cadrul narativ A→G.
//
// A→G este un FRAMEWORK NARATIV / DE ORIENTARE („harta casei"), NU un nou sistem
// de scoring. NU calculează niciun scor propriu, NU are backend/DB/endpoint propriu.
// Statusul fiecărui capitol este derivat EXCLUSIV din motoarele existente:
//   • Property Completeness (`GET /api/properties/{id}/completeness`) — 14 itemi reali
//   • Maturity L0–L5 / PVI (context, doar afișare)
// House Health, Completeness, Maturity, PVI, PTR rămân separate și neatinse.
//
// Statusuri permise (Regula 6): "lipsa" | "documentat" | "verificat" | "lipsa_date".
// Nu inventăm stări: dacă nu se poate determina din date, => "lipsa_date".

export const AXIS_DISCLAIMER =
  "PropManage House Health A→G este un cadru de produs pentru a explica și organiza " +
  "starea locuinței. Nu înlocuiește certificatul de performanță energetică, documentația " +
  "tehnică sau orice evaluare/diagnostic obligatoriu prin lege. Cadrul se inspiră din " +
  "Legea 372/2005 (modificată prin Legea 238/2024) și Directiva (UE) 2024/1275 (EPBD), " +
  "dar PropManage nu emite certificări legale.";

// Clarificare vizibilă: A→G (cadru de produs) ≠ clasele energetice A–G reglementate.
export const AXIS_NOT_ENERGY_CLASS =
  "Literele A→G sunt capitolele hărții casei, nu clasa energetică. Clasa energetică oficială apare doar pe certificatul energetic (capitolul C).";

// Data la care textele „Ce cere legea” au fost verificate la sursă (legislatie.just.ro, eur-lex).
export const AXIS_LAW_CHECKED_AT = "2026-12-09";

// Fiecare capitol are, pe lângă câmpurile de mai jos:
//   law    — ce cere legea în vigoare (doar afirmații verificate; fără sfaturi juridice)
//   checks — întrebări prin care clientul își identifică singur problemele
//   help   — cum îl ajută PropManage: [{ label, to }] (servicii, unelte, ghiduri)

// Clarificare vizibilă: Cartea Casei (dosar digital PropManage) ≠ Cartea tehnică a construcției.
export const CARTEA_CASEI_DISCLAIMER =
  "Cartea Casei PropManage este un dosar digital al informațiilor, documentelor și istoricului " +
  "locuinței. Nu înlocuiește Cartea tehnică a construcției sau documentația legală obligatorie.";

// Cele 7 capitole A→G. Fiecare mapează pe funcții EXISTENTE (target) + itemi reali din
// Completeness (items). `target` e interpretat de UI: "section:<hubSectionId>" sau
// "action:<actionName>" (openHealth / openTwin / openPropManager).
export const HOUSE_HEALTH_AXIS = [
  {
    code: "A",
    key: "identitate",
    title: "Identitatea locuinței",
    homepageVerb: "Identifică locuința",
    question: "Ce este casa mea?",
    why: "Fără o identitate clară — adresă, cadastru, act de proprietate — nimic altceva nu poate fi documentat corect.",
    evidence: "Act de proprietate, cadastru / carte funciară, atribute de bază.",
    nextHint: "Completează actele de identitate ale locuinței.",
    legal: "Cadastru & Carte funciară (RO); fundament pentru Cartea tehnică a construcției.",
    items: ["act_proprietate", "cadastru", "dna_attrs"],
    target: "section:rezumat",
    law: "La vânzare, notarul cere actul de proprietate și un extras de carte funciară pentru autentificare. Datele din cartea funciară (suprafață, compartimentare) trebuie să corespundă cu realitatea.",
    checks: [
      "Ai actul de proprietate și știi unde e originalul?",
      "Suprafața și compartimentarea din cartea funciară sunt aceleași cu cele de acum?",
      "Știi anul construcției și tipul blocului (structură, regim de înălțime)?",
    ],
    help: [
      { label: "Găsește-ți blocul pe hartă (an, tipologie)", to: "/blocuri" },
      { label: "Ghid: ce documente verifici la un apartament", to: "/ghiduri/ce-documente-verifici-cumparare-apartament" },
    ],
  },
  {
    code: "B",
    key: "documentatie",
    title: "Documentație & Cartea Casei",
    homepageVerb: "Documentează casa",
    question: "Ce acte am și ce îmi lipsește?",
    why: "Documentele, planurile și facturile adunate într-un singur loc devin memoria permanentă a casei.",
    evidence: "Fotografii, plan / schiță tehnică, garanții & manuale, facturi & contracte.",
    nextHint: "Încarcă documentele importante în Cartea Casei.",
    legal: "Cartea tehnică a construcției (RO); documentare conform bunei practici.",
    items: ["foto", "plan_tehnic", "garantii_manuale", "facturi"],
    target: "section:carte",
    law: "Modificările care ating structura (pereți portanți, goluri noi) se fac pe bază de autorizație. Lucrările nedocumentate pot ridica întrebări la vânzare sau la un nou certificat energetic.",
    checks: [
      "Ai planul apartamentului (releveu) actualizat?",
      "S-au mutat sau demolat pereți? Există autorizație pentru asta?",
      "Păstrezi facturile, contractele și garanțiile lucrărilor făcute?",
    ],
    help: [
      { label: "Ghid: Cartea Casei și istoricul locuinței", to: "/ghiduri/cartea-casei-istoric-locuinta" },
      { label: "Cere un releveu sau o verificare tehnică", to: "/marketplace" },
    ],
  },
  {
    code: "C",
    key: "energie",
    title: "Performanță energetică",
    homepageVerb: "Înțelege performanța energetică",
    question: "Cât de eficientă energetic este casa?",
    why: "Performanța energetică influențează costurile, confortul termic și valoarea locuinței.",
    evidence: "Certificat de performanță energetică (emis de un auditor energetic autorizat — nu de PropManage), analiză termică.",
    nextHint: "Adaugă certificatul energetic sau comandă o analiză termică.",
    legal: "Legea 372/2005 (mod. Legea 238/2024) + Directiva (UE) 2024/1275 — performanță energetică. DPE A–G (Franța) folosit doar ca exemplu internațional, nu ca echivalent legal.",
    items: ["certificat_energetic"],
    target: "action:openHealth",
    law: "Certificatul de performanță energetică (CPE) e obligatoriu la vânzare și la închiriere. Îl emite un auditor energetic, e valabil 10 ani (mai puțin dacă faci o renovare majoră) și are un cod unic de înregistrare, fără de care e nul. Anunțul de vânzare sau închiriere trebuie să conțină indicatorii din certificat; altfel, amenda e de 5.000–7.500 lei (Legea 372/2005, art. 21, 22, 24, 36).",
    checks: [
      "Ai un certificat energetic? Are cod unic de înregistrare?",
      "A fost emis acum mai puțin de 10 ani și înainte de ultima renovare mare?",
      "Știi cât te costă încălzirea pe an și cum se schimbă costul cu gazul din 2028 (ETS2)?",
    ],
    help: [
      { label: "Cere un audit energetic / certificat (CPE)", to: "/marketplace" },
      { label: "Estimează clasa energetică (calculator în validare)", to: "/calculator-clasa-energetica" },
      { label: "Ghid: certificatul energetic la vânzare sau închiriere", to: "/ghiduri/certificat-energetic-vanzare-inchiriere" },
      { label: "Ghid: ETS2 și încălzirea cu gaz din 2028", to: "/ghiduri/ets2-incalzire-gaz-cost-2028" },
    ],
  },
  {
    code: "D",
    key: "sanatate",
    title: "Sănătate & siguranță (mediu interior)",
    homepageVerb: "Verifică sănătatea și siguranța",
    question: "Este casa sigură și sănătoasă?",
    why: "Calitatea aerului, umiditatea, siguranța electrică și radonul afectează direct sănătatea celor care locuiesc.",
    evidence: "Scor House Health (autoevaluare de produs), plus rapoarte de la specialiști, unde există.",
    nextHint: "Generează scorul House Health sau comandă o inspecție.",
    legal: "Directiva (UE) 2024/1275 — calitatea mediului interior; norme RO de siguranță electrică.",
    items: ["audit"],
    target: "action:openHealth",
    law: "La blocurile vechi, verifică dacă clădirea a fost expertizată și încadrată într-o clasă de risc seismic; listele sunt publicate de primării. Instalația de gaz are verificări periodice făcute de un operator autorizat.",
    checks: [
      "Blocul are o expertiză tehnică sau o încadrare în clasă de risc seismic?",
      "Instalația electrică e veche (aluminiu, fără împământare, siguranțe vechi)?",
      "Ai urme de umezeală, condens sau mucegai la colțuri sau după mobilă?",
      "Verificarea instalației de gaz e la zi?",
    ],
    help: [
      { label: "Fă testul gratuit „Scorul casei”", to: "/scorul-casei" },
      { label: "Cere o inspecție tehnică a locuinței", to: "/marketplace" },
      { label: "Ghid: riscurile unui apartament în bloc vechi", to: "/ghiduri/riscuri-cumparare-apartament-bloc-vechi" },
    ],
  },
  {
    code: "E",
    key: "sisteme",
    title: "Sisteme, active & mentenanță",
    homepageVerb: "Cunoaște și întreține sistemele",
    question: "Ce echipamente am și când le întrețin?",
    why: "Instalațiile mapate și un jurnal de mentenanță previn avariile și prelungesc viața echipamentelor.",
    evidence: "Instalații/echipamente înregistrate, jurnal de mentenanță, garanții active.",
    nextHint: "Înregistrează instalațiile majore și pornește jurnalul de mentenanță.",
    legal: "Directiva (UE) 2024/1275 — sistemele tehnice ale clădirii. Modernizarea sau înlocuirea sistemelor tehnice poate necesita evaluare, documentație sau intervenția unui specialist autorizat, în funcție de lucrare și de cerințele aplicabile.",
    items: ["assets", "maintenance", "warranty"],
    target: "section:twin",
    law: "Din 1 ianuarie 2025, directiva EPBD a oprit stimulentele financiare pentru centralele de sine stătătoare pe combustibili fosili. Înainte să schimbi sursa de încălzire pe baza unei subvenții, verifică eligibilitatea.",
    checks: [
      "Știi vârsta centralei sau a sursei de încălzire și când a avut ultima revizie?",
      "Ai garanțiile active trecute undeva, cu data de expirare?",
      "Ai un plan de mentenanță (ce verifici lunar, anual, la câțiva ani)?",
    ],
    help: [
      { label: "Ghid: planul de mentenanță al locuinței", to: "/ghiduri/plan-mentenanta-locuinta" },
      { label: "Programează o revizie la un specialist verificat", to: "/marketplace" },
    ],
  },
  {
    code: "F",
    key: "lucrari",
    title: "Riscuri, recomandări & lucrări",
    homepageVerb: "Rezolvă riscurile și lucrările",
    question: "Ce trebuie reparat și de către cine?",
    why: "Recomandările devin lucrări reale, executate de specialiști verificați, plătiți direct, pe etapele din deviz.",
    evidence: "Lucrări confirmate prin platformă, recomandări House Health.",
    nextHint: "Rezolvă o recomandare cerând ofertă de la un specialist verificat.",
    legal: "Directiva (UE) 2024/1275 — recomandări de renovare. Pașaportul de renovare (art. 12) nu este încă o obligație pentru proprietari în România; recomandările PropManage nu îl înlocuiesc.",
    items: ["works"],
    target: "section:istoric",
    law: "La bloc, fațada și acoperișul sunt părți comune: izolarea lor se decide prin asociația de proprietari. După o renovare majoră care schimbă consumurile, certificatul energetic vechi nu mai e valabil (Legea 372/2005, art. 21). Pașaportul de renovare din directiva EPBD nu e încă obligatoriu în România.",
    checks: [
      "Știi ordinea corectă: audit, apoi anvelopă, ferestre și ventilare, abia apoi încălzirea?",
      "Lucrarea atinge părți comune (fațadă, acoperiș, coloane)? Ai acordul asociației?",
      "Ai cel puțin două oferte comparabile și garanție scrisă pentru lucrare?",
    ],
    help: [
      { label: "Cere ofertă de la un specialist verificat (plată protejată)", to: "/marketplace" },
      { label: "Ghid: ordinea lucrărilor de renovare energetică", to: "/ghiduri/renovare-energetica-apartament-bloc" },
      { label: "Ghid: pașaportul de renovare (ce e și ce nu e)", to: "/ghiduri/pasaport-renovare-locuinta" },
    ],
  },
  {
    code: "G",
    key: "twin",
    title: "Digital Twin & Pașaport digital al locuinței",
    homepageVerb: "Construiește memoria digitală a casei",
    question: "Cum arată progresul și cum îl pot arăta altora?",
    why: "Digital Twin-ul și pașaportul transformă tot ce ai documentat într-o memorie vie, ușor de partajat.",
    evidence: "Proiect Digital Twin, pașaportul digital PropManage al locuinței (profil de încredere bazat pe informațiile documentate în platformă), pregătire pentru tranzacție.",
    nextHint: "Pornește sau validează Digital Twin-ul casei.",
    legal: "Pașaportul digital PropManage al locuinței este un profil digital bazat pe informațiile documentate în platformă și NU reprezintă un pașaport de renovare reglementat (renovation passport, EPBD). PropManage nu emite renovation passport.",
    items: ["twin"],
    target: "action:openTwin",
    law: "Când vinzi, legea cere: copie a certificatului energetic pusă la dispoziția cumpărătorului înainte de contract (altfel contractul poate fi anulat), originalul predat la vânzare și indicatorii energetici trecuți în anunț (Legea 372/2005, art. 22, 24).",
    checks: [
      "Ai certificatul energetic valabil, gata de dat cumpărătorului?",
      "Documentele de proprietate și istoricul lucrărilor sunt într-un singur loc?",
      "Poți arăta unui cumpărător starea casei (fotografii, rapoarte, Digital Twin)?",
    ],
    help: [
      { label: "Pregătește vânzarea ca Imobil Verificat", to: "/imobile-verificate/sell" },
      { label: "Ghid: verificarea imobilului cu Digital Twin", to: "/ghiduri/verificare-imobil-digital-twin" },
    ],
  },
];

export const STATE_META = {
  verificat: {
    label: "Verificat",
    tone: "emerald",
    hint: "«Verificat» = complet documentat în PropManage; nu înseamnă verificare sau certificare legală.",
  },
  documentat: {
    label: "Documentat",
    tone: "lime",
    hint: "Ai început să documentezi acest capitol — mai poți adăuga informații.",
  },
  lipsa: {
    label: "Lipsă",
    tone: "slate",
    hint: "Acest capitol nu are încă nimic documentat.",
  },
  lipsa_date: {
    label: "Lipsă date",
    tone: "amber",
    hint: "Nu putem determina încă starea din datele existente.",
  },
};

// Derivă starea unui capitol EXCLUSIV din răspunsul `completeness` (fără scor nou).
// completeness.items = [{ id, earned, max, done }]
export function deriveChapterState(chapter, completeness) {
  if (!completeness || !Array.isArray(completeness.items)) return "lipsa_date";
  const byId = {};
  completeness.items.forEach((i) => { byId[i.id] = i; });
  const present = chapter.items.filter((id) => byId[id]);
  if (present.length === 0) return "lipsa_date";
  let earned = 0;
  let max = 0;
  present.forEach((id) => { earned += byId[id].earned || 0; max += byId[id].max || 0; });
  if (earned <= 0) return "lipsa";
  if (max > 0 && earned >= max) return "verificat";
  return "documentat";
}

// Găsește capitolul de care aparține `next_step` din completeness (item id).
export function chapterForNextStep(completeness) {
  const id = completeness?.next_step?.id;
  if (!id) return null;
  return HOUSE_HEALTH_AXIS.find((c) => c.items.includes(id)) || null;
}
