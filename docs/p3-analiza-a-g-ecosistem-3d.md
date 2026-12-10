# P3 — Analiză: scara A–G din contul clientului, Knowledge Center, harta blocurilor 3D și pașaportul locuinței

Data: 2026-12-09 · Branch: `migrare-vercel` · **Doar analiză. Nicio modificare de cod până la acord.**

---

## 1. Concluzia pe scurt

1. **Conflict de nume.** În contul clientului, harta „A→G” e un parcurs de produs în 7 capitole (`frontend/src/lib/houseHealthAxis.js`). EPBD folosește tot literele A–G, dar pentru **clasa energetică** (scara din CPE). Pentru client, „C = Performanță energetică” arată ca „clasa C”. Textul de clarificare există, dar într-o notă (`AXIS_NOT_ENERGY_CLASS`), nu în eticheta pe care o vede omul. ~~Recomandare: scoatem literele din harta de produs.~~ **Decizie (09.12.2026): literele A–G rămân.** Conținutul fiecărui capitol se adaptează la legea în vigoare. Fiecare capitol are acum trei blocuri: ce verifici singur, ce cere legea (verificat la sursă) și cum te ajutăm (servicii și ghiduri). Eticheta spune explicit că literele nu sunt clasa energetică, iar capitolul C trimite la CPE-ul oficial.
2. **Clasa energetică reală lipsește din dosarul casei.** Clientul nu are un câmp „clasa din CPE + data + cod unic + auditor”. Fără el, nu se leagă nimic: calculatorul, pașaportul și vânzarea.
3. **Knowledge Center** e intern (doar owner), deci nu e risc public. Are însă câteva afirmații învechite sau contradictorii care pot ajunge în texte noi; trebuie marcate.
4. **Harta blocurilor** are tipologie (an, eră, structură, regim de înălțime, formă), dar **nu are geometrie** (contur, înălțime). O hartă 3D proprie se poate face cu contururile din OpenStreetMap, cu înălțimea calculată din numărul de etaje. Planul e în §5.
5. **Ecosistemul:** bloc (tipologie) → calculator (estimare pornind de la tipologie) → audit (CPE real) → Cartea Casei → pașaport → vânzare (Imobile verificate). Majoritatea pieselor există deja; lipsesc legăturile dintre ele (§6).

---

## 2. Contul clientului vs. scara EPBD A–G

### Ce există azi

| Unde | Ce arată | Ce este de fapt |
|---|---|---|
| `clientv2/HouseV3.jsx:13` | Secțiunea „Rezumat — harta A→G și indicatorii” | parcurs de produs |
| `lib/houseHealthAxis.js:32-124` | 7 capitole A→G: A Identitate, B Documentație, **C Performanță energetică**, D Sănătate, E Sisteme, F Riscuri, G Twin & Pașaport | statusuri din completeness (lipsă / documentat / verificat), fără scor energetic |
| `views/growth/HealthScorePage.jsx:41-45` | Scor 0–100 cu verdict A/B/C/D | test de stare din 12 întrebări (lead magnet) |
| `backend/routes/verified_estate.py:251-261` | trust score A+/A/B/C | scor de încredere al anunțului |
| `backend/seo_clusters.py:54, 247` | „House Health (Scorul Casei A→G)” în textele publice ale paginilor de bloc | același parcurs de produs |
| `backend/energy_estimate.py` + calculator | clasa A+…G estimată | **singura clasă energetică** (orientativă) |

Avem deci **patru scări cu litere** care nu au legătură între ele, iar două apar chiar în aceeași pagină a clientului.

### Ce e în regulă
- Disclaimerele sunt corecte (`AXIS_DISCLAIMER`, `AXIS_NOT_ENERGY_CLASS`, `CARTEA_CASEI_DISCLAIMER`, nota de la capitolul G că pașaportul PropManage ≠ pașaportul de renovare EPBD).
- „Legea 238/2024”, citată ca modificare a Legii 372/2005, este confirmată în textul legii republicate.

### Ce recomand (schimbare unitară)

| # | Schimbare | Fișiere atinse |
|---|---|---|
| 2.1 | ~~Harta A→G devine „Cei 7 pași ai casei”~~ **Înlocuit de decizia din 09.12.2026: literele rămân; s-au adăugat `law`, `checks` și `help` pe fiecare capitol (vezi §7, L1).** Varianta inițială: (numerotați 1–7 sau doar pe nume). Literele A–G rămân rezervate clasei energetice. | `houseHealthAxis.js` (cheile rămân, se schimbă doar eticheta afișată), componentele care afișează litera (`HouseHealthAxisSnapshot`, Rezumat, `PassportCard`, `PublicPassportPage`), `LandingPage` dacă afișează axa, `seo_clusters.py:54,247`, textele din `ghiduri.js` care spun „A→G” pentru Scorul Casei |
| 2.2 | Verdictul de la Scorul Casei (A/B/C/D) devine **„Excelent / Bun / Atenție / Risc”**, fără litere. | `HealthScorePage.jsx:41-45`, emailul magnetului din `lead_magnets.py` (dacă trimite litera), textul de share |
| 2.3 | Trust score A+/A/B/C devine **„Încredere ridicată / bună / medie / scăzută”** sau un procent. | `verified_estate.py`, view-urile `imobile-verificate` |
| 2.4 | Capitolul „Performanță energetică” afișează **clasa din CPE**, dacă există (vezi 2.5), altfel „necunoscută — estimează / cere audit”. | `houseHealthAxis.js` (item nou în completeness), `routes/completeness` |
| 2.5 | **Câmp nou în dosarul tehnic: certificatul energetic** (clasa, consumul de energie primară, emisiile CO2, data emiterii, codul unic, auditorul, PDF). Valabilitatea se calculează automat (10 ani). Sursa poate fi `cpe` (document încărcat) sau `estimat` (calculator), și se afișează întotdeauna. | model proprietate (JSONB, fără migrare de schemă), `SectionDosar` din `HouseSectionsV3.jsx`, completeness |

**Cum ne asigurăm că nu strică nimic:** cheile interne rămân aceleași (`A`…`G` din `houseHealthAxis.js` pot rămâne identificatori), se schimbă doar **etichetele afișate**. Înainte de modificare: `rg -n "A→G|A-G|A–G|letter"` pe tot `frontend/src` + `backend`, ca să avem o listă completă; testele existente care verifică textul (`test_seo_clusters_iter226.py` și alte teste care conțin „A→G”) se actualizează în același commit. Verificare: Rezumat, Pașaport (privat și public `/p/:slug`), `/scorul-casei`, paginile de bloc.

---

## 3. Knowledge Center

- Rută: `backend/routes/knowledge_center.py`, `/api/founder/knowledge`, admin + owner. **Nu e public.** Conținut: `memory/`, `docs/` și snapshot-ul `backend/kc_content/`.
- Documente relevante: `memory/audits/ROMANIA_PROPERTY_TRANSACTION_REGULATORY_AUDIT_v1.0.md`, `REGULATORY_DIAGNOSTICS_FRANCE_REFERENCE_AUDIT_v1.0.md`, `BUILDING_TYPOLOGY_FOUNDATION_AUDIT_v1.0.md`, `HARTABLOCURI_*`, `memory/board/EXECUTION_ORDER_CX3_PROPERTY_PASSPORT.md`, `docs/PPOS/PM-100-ECOSYSTEM-ENGINE.md`, `docs/DIGITAL_TWIN_GAP_ANALYSIS_2026.md`, `memory/PRD.md`.

**De corectat sau de marcat „învechit”:**

| Document | Afirmație | Stare la 2026-12-09 |
|---|---|---|
| ROMANIA_…AUDIT l.105, 259 | „RO va aplica cerințe mai stricte 2027–2030 (previzibil)” | Termenul de transpunere EPBD a fost 29.05.2026; nu am identificat legea finală de transpunere. De reformulat. |
| ROMANIA_…AUDIT l.176 | „CPE format hârtie predominant” | De verificat; EPBD cere format digital și registru. |
| PRD.md l.1008 | „NU se implementează notă generală A-G” | Contrazis de calculatorul P3, care dă A+…G. De actualizat: „clasa A–G doar pentru estimarea energetică, cu disclaimer”. |
| PRD.md l.7061 vs HARTABLOCURI_INTEGRATION.md l.105 | C1 = 1120 vs ≈785 clădiri | Cifre diferite; se verifică din DB local, nu din documente. |
| `docs/p3-epbd-co2-calculator.md` l.10, 15 | „A = emisii zero, G = ~15% cele mai slabe”; „ETS2 amânat spre 2028 (de confirmat)” | Prima afirmație nu e confirmată pentru RO (în ghid e formulată prudent); ETS2 2028 e confirmat de Comisie. |
| — | ETS2 | Lipsește complet din KC; adăugăm o notă scurtă cu sursele ghidului. |

Propun un singur fișier nou, `memory/audits/EPBD_STATUS_2026-12.md`: ce e sigur, ce nu, sursele și data. La documentele vechi adăugăm un rând în antet: „vezi EPBD_STATUS_2026-12”. Le marcăm, nu le rescriem.

---

## 4. Harta blocurilor → idei pentru calculator

**Ce avem:** `backend/hartablocuri_import.py`, cu date din `hartablocuri_cluj.xlsx`: an finalizare, eră, proiect-tip, structură (panouri prefabricate / cadre / zidărie), regim de înălțime, scări, apartamente, risc seismic, lift. Tipologii: C1 (panou prefabricat P+4), C4 (turn înalt); forme: bară / turn / drept / cruce / mixt.

**Idei concrete:**

1. **Calculatorul pornește de la bloc.** Pasul 0: „Găsește-ți blocul” (componenta `BuildingDiscovery` există deja). Dacă alegi blocul, completăm automat tipul locuinței (apartament), banda de an, structura și numărul de etaje, iar omul răspunde doar la ce ține de apartament (ferestre, încălzire, etaj intermediar sau ultimul etaj). Întrebările scad de la 10 la ~5, iar precizia crește.
2. **Valori implicite pe tipologie** (validate de auditor, la fel ca restul Mc 001): de exemplu, panou prefabricat 1970–1989 neizolat → valori U tipice ale perioadei. Le punem în `energy_mc001.json` ca `typology_priors`, cu `null` până la validare.
3. **Poziția apartamentului în bloc** (parter / intermediar / ultimul etaj, colț sau nu) contează mult la bloc. Propun o întrebare nouă în calculator: „etaj și poziție”.
4. **Aliniem benzile de an.** Calculatorul folosește `pre1960, 1960_1977, 1978_1989, 1990_2005, 2006_2015, post2015`; harta folosește `<1950, 1950–69, 1970–89, ≥1990`. Propun să **păstrăm anul exact** din hartă și să-l mapăm pe banda calculatorului (o funcție, fără să schimbăm benzile existente).
5. **Profil energetic pe tipologie (agregat, anonim):** când avem destule estimări sau CPE-uri pe C1, pagina publică de tipologie poate spune „blocurile de acest tip au, de regulă, clasa estimată D–F; măsurile cu cel mai mare efect: …”. Este conținut SEO bun și **nu expune nicio locuință**.
6. **Campanie de bloc:** secțiunea „Blocul meu” din contul clientului poate arăta „X vecini au făcut estimarea; izolarea fațadei se decide prin asociație” → cerere comună de audit sau ofertă (marketplace). Aici se leagă ghidul de renovare.

---

## 5. Harta 3D proprie a blocurilor

### Ce lipsește
Blocurile din hartă au doar un punct (lat/lng), nu contur sau înălțime. Pentru 3D avem nevoie de **contur + înălțime**.

### Sursa de geometrie (fără costuri)
- **OpenStreetMap** are contururi de clădiri pentru Cluj, multe cu `building:levels`. Licența ODbL cere atribuire („© OpenStreetMap contributors”) și share-alike pentru baza derivată. Pentru o hartă afișată e în regulă; dacă publicăm setul de date combinat, trebuie publicat sub ODbL.
- **Înălțime:** `etaje × ~2,8 m`, din regimul de înălțime din hartă (P+4 → 5 niveluri ≈ 14 m), cu fallback pe `building:levels` din OSM.
- **Potrivire bloc ↔ contur:** punctul din hartă intră în poligonul OSM (point-in-polygon). Ce nu se potrivește automat ajunge într-o coadă de verificare în admin.
- Import o singură dată (Overpass sau extras Geofabrik), salvat ca GeoJSON în `buildings.context.geometry`, fără tabel nou.

### Randare (două variante)

| Variantă | Cum | Pro | Contra |
|---|---|---|---|
| **A. MapLibre GL** (recomandat) | `fill-extrusion`, cu înălțimea din date și culoarea după tipologie sau clasa estimată | hartă reală, zoom, performant la mii de clădiri, open-source | dependență nouă (`maplibre-gl` ~800 KB, încărcată doar pe pagina hărții cu `next/dynamic`); stilul hărții de bază cere un furnizor de tile-uri (OpenFreeMap gratuit sau MapTiler cu cheie) |
| B. three.js / R3F (există deja) | extrudăm poligoanele în scenă proprie | fără dependență nouă | trebuie construite de la zero harta de bază, zoom-ul și performanța |

**Recomand varianta A** pentru harta orașului. three.js rămâne pentru Digital Twin-ul apartamentului (interior), unde e deja folosit.

### Confidențialitate (decizie necesară)
Azi harta publică **agregă pe zone și rotunjește coordonatele** (`routes/hartablocuri.py:183, 221-260`): o decizie de produs deja luată. Clădirile în 3D arată poziția exactă a blocului. Blocurile sunt clădiri publice și se văd oricum pe orice hartă, deci riscul e mic **atâta timp cât nu legăm de bloc date ale proprietarilor** (clasă estimată pe apartament, anunțuri private). Propun: 3D public = tipologie + an + regim (date despre clădire); tot ce ține de un apartament rămâne în contul clientului.

### Etape
1. Prototip pe un singur cartier din Cluj: import OSM, potrivire, pagină `/blocuri/3d` (noindex), culori pe tipologie.
2. Clic pe bloc → fișa blocului existentă (`/blocuri/cladire/:id`) + „Estimează clasa apartamentului tău în acest bloc” (calculator precompletat).
3. Extindere la tot Clujul + strat opțional „clasa estimată medie pe tipologie” (agregat, §4.5).

---

## 6. Ecosistemul și pașaportul locuinței la vânzare

```
Bloc (hartă 3D, tipologie)
  → Calculator (estimare precompletată din bloc)
    → Audit energetic (marketplace) → CPE real în Dosarul tehnic
      → Cartea Casei (lucrări, documente, istoric)
        → Pașaportul locuinței (/p/:slug): profil partajabil
          → Vânzare: Imobile verificate (/imobile-verificate/sell)
```

**Ce există:** pașaportul (`backend/routes/property_passport.py`: enable, get, pagină publică `/p/:slug`, analytics), Cartea Casei, Imobile verificate cu trust score, marketplace.

**Ce lipsește pentru „vreau să vând”:**
1. **Pachet de vânzare în pașaport:** CPE valabil (obligatoriu prin lege, cu verificare de valabilitate), clasa și indicatorii gata de pus în anunț (art. 24), istoricul lucrărilor, documentele (din ghidul „ce documente verifici”), tipologia și anul blocului din hartă.
2. **Listă de verificare înainte de vânzare** (CPE valabil? clasa în anunț? copie pentru cumpărător?), legată de ghidul CPE.
3. **Butonul „Pregătește vânzarea”** din pașaport: duce la `/imobile-verificate/sell` cu datele precompletate.
4. **Denumire:** în texte rămâne „Pașaportul digital PropManage al locuinței”, niciodată „pașaport de renovare” (nota legală există deja la capitolul G).

---

## 7. Ordine propusă (fiecare pas e un lot separat, cu acord)

| Lot | Conținut | Risc |
|---|---|---|
| **L1** ✅ | Redefinit: literele A–G rămân. Fiecare capitol are trei blocuri: „Verifică singur”, „Ce cere legea” (Legea 372/2005 art. 21/22/24/36, EPBD, ETS2, autorizații, părți comune) și „Cum te ajutăm” (marketplace, audit/CPE, calculator, Imobile verificate, ghiduri). Pașaportul de renovare este marcat corect ca neobligatoriu încă în RO. Fișiere: `houseHealthAxis.js`, `HouseMapV3.jsx`. §2.2–2.3 (Scor/Trust fără litere) rămân opționale | mic |
| **L2** ✅ | Fișa CPE: câmp JSONB `energy_certificate` pe proprietate (clasă, energie primară, CO2, dată emitere, cod unic, număr, auditor, sursă `cpe_document`/`declarat`); GET/PUT/DELETE `/api/properties/{id}/energy-certificate` (proprietar/admin); valabilitate 10 ani calculată pe server (valabil / expiră curând / expirat / necunoscut); precompletare din faptele extrase din documentul CPE; rezumat în completeness (scorul neschimbat); card „Certificat energetic” în Dosar tehnic; capitolul C arată clasa oficială și valabilitatea. Fișiere: `backend/energy_certificate.py`, `backend/routes/energy_certificate.py`, `EnergyCertificateCard.jsx`, `HouseMapV3.jsx` | mediu (model de date JSONB) |
| **L3** ✅ | §3: nota `EPBD_STATUS_2026-12.md` + marcaje în documentele KC | foarte mic |
| **L4** ✅ | §4.1–4.4: calculator pornit din bloc + întrebarea despre poziția apartamentului (valorile rămân `null` până la validarea auditorului) | mediu |
| **L4b** ✅ | Profilul blocului din toate datele HartaBlocuri (`backend/building_profile.py`): 18 câmpuri cu statut sigur / estimat / parțial / de completat; estimările nu se șterg, se marchează și pot fi corectate de locatari (`POST /api/public/buildings/{id}/facts`, doar locatari cu locuința legată de bloc; 2 locatari de acord = „confirmat de vecini”, sursa nu se suprascrie). Volumetrie pentru 3D (lungime × adâncime × niveluri, amprentă din proiect sau estimată). Calculatorul folosește anul confirmat de vecini sau intervalul erei, dacă e neambiguu. UI: `BuildingProfile.jsx` pe pagina blocului | mic |
| **L5** ✅ | Hartă 3D a blocurilor fără plăți de hărți: fundal OpenFreeMap (fără cheie; URL-ul stilului e o singură setare, `NEXT_PUBLIC_MAP_STYLE_URL`, pentru tile-uri proprii PMTiles mai târziu), MapLibre (`maplibre-gl` 5.6.0, singura dependență nouă). Stratul nostru: `GET /api/public/blocuri/geo` (poziția exactă a blocului + volumetrie + completare; nimic despre locatari/proprietăți), clustere, culoare după completarea datelor, volume 3D estimate de la zoom 15. Pe `/blocuri` înlocuiește harta pe zone; pe pagina blocului: mini-hartă 3D + butonul „Locuiesc aici” (`/register` sau `/client?binvite=`). Imagini reale: linkuri Street View / Mapillary / satelit fără cheie + Street View încorporat opțional (`NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY`, gratuit). Stratul satelit e amânat (licențe ANCPI/Esri neclare). Fișiere: `BlocksMap3D.jsx`, `StreetViews.jsx`, `BlocuriPublic.jsx`, `routes/hartablocuri.py` | mediu |
| **L5c** ✅ | „Blocul meu lipsește”: locatarul pune pinul + adresa (+ niveluri/scări/an/lift opțional) → propunere în `block_proposals` (separat de hartă, anti-spam: max 5 deschise/cont, doar în România, duplicat sub 30 m → trimite la blocul existent sau contează ca confirmare). La al 2-lea vecin (sau aprobare admin) devine bloc `source="community"` pe harta 3D, cu volumetria din datele propuse; datele rămân propuneri ale locatarilor. Public: pin, adresă, nr. confirmări — niciodată cine. Rute: `routes/blocuri_propuneri.py` (+ admin `GET/POST /api/admin/blocuri/propuneri`); UI: `AddBlockPanel.jsx` pe `/blocuri`. Poze de la locatari ✅: doar locatarii cu locuința conectată trimit (fațadă, scară, lift, subsol, lucrări…); fiecare poză e re-encodată JPEG fără EXIF/GPS/ICC, 1600 px + miniatură 480 px; intră „în verificare”, devine publică după aprobarea unui admin (respinsele se șterg din stocare); public fără autor, servite prin backend cu cache immutable (egress mic); limite 12/bloc, 6 în verificare. Rute: `routes/building_photos.py` (+ admin `GET/POST /api/admin/building-photos`); UI: `BuildingPhotos.jsx` pe pagina blocului. UI admin ✅: tab „Moderare locatari” în `/admin/hartablocuri` (`BlocuriModerare.jsx`) — poze (în verificare / aprobate / respinse: aprobă, respinge, șterge) și blocuri propuse (în așteptare / aprobate / respinse: aprobă, respinge cu motiv intern, pin pe hartă) | mic |
| **L6** ✅ | §6: pachetul de vânzare în Pașaportul digital PropManage al locuinței (doar proprietarul): listă de verificare CPE (prezent, valabil, clasa + indicatorii pentru anunț, copie pentru cumpărător, acte), text gata de pus în anunț, blocul, documentele pe categorii, istoricul lucrărilor; „Pregătește vânzarea” precompletează `/imobile-verificate/sell` prin `sessionStorage` (nimic în URL). `GET /api/properties/{id}/passport/sale-pack`. Fișiere: `backend/sale_pack.py`, `routes/property_passport.py`, `SalePackSection.jsx`, `PassportCard.jsx`, `SellMyProperty.jsx`. Denumirea unificată și în textul de share WhatsApp | mediu |

**Decizii care îți aparțin:**
1. ~~Scoatem literele A–G?~~ Decis: rămân, cu conținut adaptat legii (L1 făcut).
2. Pentru 3D: MapLibre (dependență nouă + furnizor de tile-uri) sau three.js?
3. 3D public cu poziția exactă a blocurilor, sau doar în contul clientului?
4. Cine validează valorile pe tipologie (același auditor ca pentru Mc 001)?
