# P3 — Ghiduri plătite EPBD/CO2 și calculator de clasă energetică (plan, fără cod)

> **Notă 2026-12-09:** afirmațiile despre EPBD, CPE și ETS2 din acest document pot fi depășite. Sursa la zi: `memory/audits/EPBD_STATUS_2026-12.md`.

Stare: propunere. Nimic din ce e mai jos nu e implementat. Deciziile marcate **[Decizie]** sunt de business și se iau de Daniel.

> Notă juridică: datele legislative de mai jos sunt rezumate de lucru. Înainte de orice text public se verifică la sursă (EUR-Lex, MDLPA, Monitorul Oficial), cu data verificării trecută în ghid.

## 1. De ce acum

- **Directiva EPBD reformată (UE) 2024/1275** trebuie transpusă de statele membre până în **mai 2026**. Pentru proprietarii de locuințe aduce:
  - o scară A–G armonizată pentru certificatul energetic (A = clădire cu emisii zero, G = cele mai slabe ~15% din fondul național); _[învechit — vezi EPBD_STATUS_2026-12]_
  - pașaportul de renovare;
  - ținte naționale de reducere a consumului mediu al locuințelor (aprox. 16% până în 2030 și 20–22% până în 2035; cea mai mare parte a reducerii vine din clădirile cele mai slabe);
  - eliminarea treptată a subvențiilor pentru centralele pe combustibili fosili;
  - jurnalul digital al clădirii (*digital building logbook*).
- **ETS2**, prețul carbonului pentru combustibilii folosiți la încălzire, a fost amânat spre 2028 (de confirmat la zi). _[învechit — vezi EPBD_STATUS_2026-12]_ Efectul: costul încălzirii cu gaz crește pentru clasele slabe, iar „cât mă costă clasa F” devine o întrebare reală și căutată.
- **Cadrul din România:**
  - Legea 372/2005 privind performanța energetică a clădirilor (cu modificările de transpunere);
  - metodologia **Mc 001/2022**;
  - certificatul de performanță energetică (CPE) e emis doar de **auditori energetici atestați** și e obligatoriu la vânzare și închiriere.
- **Ce avem azi în produs:**
  - nu avem conținut dedicat;
  - nu avem câmpuri structurate (clasă, kWh/m²·an, CO2);
  - avem doar documentul `certificat_energetic` (`property_documents.py:30`, `house_health.py:133`) și tipul de diagnostic `energy_performance` (`property_technical_record.py:54`);
  - anul construcției există doar în `property_intelligence.py:329` (`year_built`).

## 2. Limita legală (de respectat peste tot)

- PropManage **nu emite CPE** și nu afișează „clasa energetică a casei tale” ca fapt.
- Calculatorul dă o **estimare orientativă**, cu interval, și spune explicit: „nu înlocuiește certificatul energetic; doar un auditor atestat îl poate emite”.
- CTA-ul natural e **„Cere un audit energetic”**, prin marketplace-ul de specialiști (lead → venit din lead fee). Asta e monetizarea principală, nu calculatorul în sine.
- În Cartea Casei, valorile se etichetează după sursă, la fel ca regulile din `digital_twin_qa.py:38-51`:
  - **DECLARAT** (introdus de proprietar);
  - **ESTIMAT** (calculator);
  - **DOCUMENTAT** (CPE încărcat).

## 3. Calculatorul de clasă energetică (gratuit, cu captare email)

### 3.1 Ce întreabă (max. 10 întrebări, ~2 minute)

1. Tip locuință: apartament în bloc / casă / duplex.
2. Anul construcției, pe intervale: <1960, 1960–1977, 1978–1989, 1990–2005, 2006–2015, >2015.
3. Suprafață utilă (m²).
4. Zona climatică I–V. Se deduce din județ, cu listă fixă.
5. Izolație pereți: nu / parțial / da (cu grosimea, dacă se știe).
6. Ferestre: lemn vechi / PVC dublu / PVC triplu.
7. Acoperiș sau planșeu izolat (casă / ultimul etaj).
8. Sursă de încălzire: termoficare / centrală gaz / centrală condensare / pompă de căldură / lemne / electric direct.
9. Apă caldă: aceeași sursă / boiler electric / solar.
10. Fotovoltaice: nu / da (kWp).

### 3.2 Ce calculează

- **Consum de energie primară estimat** (kWh/m²·an), ca interval, nu ca valoare unică:
  - pornește de la o valoare de referință pe tip și perioadă de construcție;
  - se aplică corecții pentru izolație, ferestre, acoperiș și sursa de căldură;
  - se aplică factorii de conversie în energie primară din Mc 001/2022.
- **Emisii CO2** (kg/m²·an și t/an pe locuință), cu factorii de emisie din Mc 001/2022, pe vector energetic.
- **Clasa orientativă A–G**, din pragurile Mc 001/2022 pentru clădiri rezidențiale, pe zonă climatică.
  - Pragurile și valorile de referință **nu se inventează**: se transcriu din metodologie într-un tabel de configurare și se validează cu un auditor energetic (vezi §6).
- **Top 3 măsuri** cu efect estimat (de ex. „izolație 10 cm → ~1–2 clase”), cu cost orientativ luat din tarifele existente (`/preturi`), și CTA spre specialiști.
- **Cost anual estimat al încălzirii**: azi și cu un scenariu de preț al carbonului (ETS2), cu ipotezele scrise vizibil.

### 3.3 Unde stă în produs

- **Pagină publică `/calculator-clasa-energetica`:**
  - SSR, cu metadate și JSON-LD (`WebApplication` + `FAQPage`), după tiparul P1;
  - calculul rulează în browser;
  - rezultatul complet (PDF/email) se primește lăsând emailul, cu consimțământ.
- **Captarea emailului** reutilizează `POST /api/public/lead-magnet` cu un magnet nou `energy_class` în `MAGNETS` (`lead_magnets.py:22-25`), cu aceleași reguli:
  - consimțământ GDPR obligatoriu;
  - fără duplicate pe email + magnet + zi;
  - `sync_lead`;
  - email cu rezultatul.
  - Calculul trebuie mutat și **pe server** (aceeași funcție, testată), ca rezultatul trimis pe email să nu depindă de ce trimite browserul. La Scorul Casei, scorul vine azi din payload.
- **Pentru utilizatori logați:**
  - butonul „Salvează în Cartea Casei” scrie un bloc `energy_estimate` pe proprietate (valori + sursa „ESTIMAT” + data + versiunea metodologiei);
  - când proprietarul încarcă un CPE, poate introduce clasa și valorile din certificat (sursa „DOCUMENTAT”), iar estimarea rămâne doar pentru istoric.
- **Scorul Casei:** axa `thermal` (pondere 20 în `DEFAULT_SCORING_CONFIG`) poate folosi estimarea sau CPE-ul. Se face doar după validarea calculatorului.

### 3.4 Câmpuri noi propuse (pe proprietate, JSON)

`energy.class_estimated`, `energy.primary_kwh_m2_range`, `energy.co2_kg_m2_range`, `energy.inputs` (răspunsurile), `energy.method_version`, `energy.source` (`ESTIMAT`|`DOCUMENTAT`), `energy.cpe` (`class`, `primary_kwh_m2`, `co2_kg_m2`, `issued_at`, `valid_until`, `auditor`, `document_id`), `energy.updated_at`.

Nu cer migrare de schemă: datele sunt JSONB prin `pgmongo`. Testele rulează doar pe Postgres local.

## 4. Ghidurile EPBD/CO2

### 4.1 Gratuite (SEO/AEO, în `frontend/src/data/ghiduri.js`, același format)

1. „Clasa energetică a locuinței: ce înseamnă A–G după noua directivă EPBD”.
2. „Certificatul energetic la vânzare sau închiriere: cine îl emite, cât costă, cât e valabil”.
3. „ETS2 și încălzirea cu gaz: cât te poate costa din 2028” (cu ipotezele scrise).
4. „Renovarea energetică a unui apartament de bloc: ordinea corectă a lucrărilor”.
5. „Pașaportul de renovare: ce este și când devine obligatoriu în România”.

Fiecare are FAQ, dată de actualizare și link spre calculator și spre specialiști. Ghidurile intră automat în SSR, în sitemap și în `llms.txt` (P1).

### 4.2 Plătite: ce primești în plus față de ghidul gratuit

Ghidul gratuit explică ce spune legea. Conținutul plătit e **personalizat pe locuința ta** și practic:

- **Raport PDF „Plan de renovare energetică”:**
  - rezultatul calculatorului;
  - pașii în ordine, cu cost și efect estimat;
  - ce documente trebuie pregătite;
  - întrebări de pus auditorului și constructorului;
  - programe de finanțare active, cu data verificării.
- **Checklist-uri descărcabile:**
  - vânzare/închiriere (CPE);
  - recepția lucrărilor de izolație;
  - alegerea pompei de căldură.
- **Actualizări:** emailuri când se schimbă legislația (transpunerea EPBD, calendarul ETS2).

### 4.3 Cum se vinde — **Decis: varianta A (inclus în Pro)**

> Decizie Daniel, 2026-12-09: raportul energetic personalizat intră în planul Pro (feature `energy_plan`). Plata unică (B) se reanalizează după pornirea Stripe, pe baza datelor de conversie.

| Variantă | Cum | Pro | Contra |
|---|---|---|---|
| A. Inclus în Pro (29€) | Feature nou `energy_plan` în `TIER_FEATURES` (`entitlements.py:76-92`), gate prin `require_entitlement` (402) | Zero infrastructură nouă de plată; motiv în plus pentru Pro | Cine vrea doar raportul nu plătește un abonament |
| B. Plată unică (ex. 19–49 RON) | Produs separat în Stripe | Barieră mică, bun pentru trafic SEO | `billing_period: one_time` înseamnă azi 90 de zile de House Health (`house_health_billing.py:51-56`), nu produs separat → trebuie un tip nou de comandă |
| C. A + B | Gratuit în Pro, plată unică pentru restul | Acoperă ambele publicuri | Cel mai mult de construit |

Recomandare tehnică: **A întâi**, pentru că refolosește tot ce există. B doar după ce plățile Stripe sunt pornite și există date de conversie. Cât timp Stripe e oprit, butonul de cumpărare duce la lista de așteptare (`PaymentsWaitlist`, `source="energy_plan"`), ca la /pricing.

## 5. Pași și estimare

| # | Pas | Estimare |
|---|---|---|
| 1 | Transcrierea tabelelor din Mc 001/2022 (referințe, factori, praguri) în configurație + validare cu un auditor | 2–3 zile + timpul auditorului |
| 2 | Funcția de calcul (server, testată pe 10–15 cazuri reale de CPE) + aceeași logică în browser | 2–3 zile |
| 3 | Pagina publică SSR + lead magnet `energy_class` + email cu rezultatul | 2 zile |
| 4 | Cele 5 ghiduri gratuite (text verificat la sursă) | 3–4 zile |
| 5 | Salvare în Cartea Casei + câmpuri CPE + legătura cu axa `thermal` | 2 zile |
| 6 | Raportul PDF plătit + gate (varianta aleasă) + waitlist | 3 zile |

Ordinea propusă: 1 → 2 → 3 → 4 (lansabil fără plăți), apoi 5 → 6.

## 6. Riscuri și întrebări deschise

- **Precizie:** o estimare din 10 întrebări poate greși cu 1–2 clase. De aceea afișăm interval și disclaimer, și verificăm pe CPE-uri reale înainte de lansare.
- **Auditor partener:** **[Decizie]** cine validează metodologia (colaborare plătită sau parteneriat contra lead-uri).
- **Transpunerea EPBD în România** poate schimba scara A–G. Calculatorul trebuie să aibă `method_version` și praguri în configurație, nu în cod.
- **Finanțări** (Casa Verde, PNRR etc.): se schimbă des. Fiecare mențiune are data verificării, altfel se scoate.
- **Includerea în Pro:** decisă (varianta A). Prețul unei eventuale plăți unice rămâne deschis până la pornirea Stripe.
