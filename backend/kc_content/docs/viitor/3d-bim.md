# 3D / BIM — analiză (fără cod)

Stare: analiză pentru decizii viitoare. Nimic nu e implementat. `ENABLE_BLENDER` rămâne **false**. Deciziile marcate **[Decizie]** sunt de business.

> Datele legislative și de cost sunt rezumate de lucru. Se verifică la sursă înainte de orice text public sau angajament.

## 1. Ce avem azi

**Backend**
- `backend/blender_service.py` rulează Blender prin subprocess (`blender --background --python blender_convert.py -- IN OUT`), cu timeout de 600s.
  - Intrări acceptate: `.dae .obj .fbx .stl .ply`. Ieșire: doar GLB.
- `digital_twin.py`:
  - upload la `:438-606`;
  - conversie asincronă în `_run_blender_conversion` (`:1631-1705`);
  - retry la `:1866-1889`, care întoarce 503 când flag-ul e oprit.
- `.skp` doar ca download; vizualizare prin Trimble Connect.
- Planurile 2D sunt doar PDF (`ALLOWED_PLAN_EXTS`).
- **IFC nu există.** Apare doar mențiunea `element_id = "IFC GlobalId"` la pinuri (`:2075`).
- `digital_twin_qa.py`: întrebări prin LLM, cu etichete de sursă (DECLARAT / DOCUMENTAT / REZULTAT LUCRĂRI / MOTOR / INFERAT). Nu face validări automate.
- Dependențe opționale (`requirements-optional.txt`): trimesh, numpy, pdf2image. Blender e binar de sistem.

**Frontend**
- `three ^0.184`, `@react-three/fiber ^9.6.1`, `drei 9.122.0`. Fără web-ifc.
- `DigitalTwinViewer`: clipping planes, X-Ray, pinuri (`PinSystem`), măsurare (`MeasureSection`). Încarcă doar glb/gltf.
- `DigitalTwinPlans.jsx`: PDF pe canvas, cu markeri 2D.
- **Nu există suprapunere 2D peste 3D.**

**Cartea Casei**
- UI: `PropertyTechnicalRecord.jsx:803,1017`.
- Backend: `property_technical_record.py` („dosarul tehnic viu”).
- `property_passport.py` e un profil public de încredere, nu un logbook tehnic.

## 2. Plan 2D → model 3D

**Blender nu citește PDF.** Ruta depinde de ce primim de la proprietar:

| Intrare | Drum | Calitate | Unde rulează |
|---|---|---|---|
| **DXF/DWG vectorial** (de la arhitect) | `ezdxf` citește straturile de pereți/goluri → poligoane → extrudare la înălțimea etajului (Python: trimesh sau IfcOpenShell) → export **IFC + glTF** | Bună, la scară reală | Worker Python, fără Blender |
| **PDF vectorial** (exportat din CAD) | Extragere de linii (de ex. PyMuPDF) → aceeași filieră ca DXF, după calibrarea scării | Medie: straturile se pierd, pereții trebuie deduși | Worker Python |
| **PDF scanat / poză** | Detecție ML de pereți/uși/ferestre (modele antrenate pe seturi gen CubiCasa5k) → vectorizare → extrudare | Slabă–medie, **necesită validare umană** | Worker cu CPU mare sau GPU |
| **Model 3D existent** (`.obj/.fbx/.dae`, `.ifc`) | Conversie directă (fluxul Blender actual) sau încărcare IFC directă în browser | Cea mai bună | Browser (IFC) / worker (Blender) |

Recomandare: **DXF + PDF vectorial întâi**, fără Blender. Rasterul (ML) doar ca serviciu asistat, cu un operator care corectează rezultatul înainte să-l vadă clientul.

Blender rămâne util pentru: conversii de formate exotice, curățarea geometriei, randări statice (imagini de prezentare). Nu e necesar pentru extrudarea pereților.

## 3. Ce merge în browser (fără server)

- **Citire IFC:** `web-ifc` (WASM, ~1–2 MB) sau `@thatopen/components` (construit peste web-ifc + three.js).
  - Încarcă `.ifc` direct, cu proprietăți pe element (tip, material, etaj, GlobalId).
  - Limită: fișierele mari (>100 MB) blochează telefoanele. Pentru ele se face conversia o dată pe server, în glTF + JSON cu proprietăți.
- **Suprapunerea planului peste model:**
  - pagina PDF se randează cu pdf.js într-un canvas → textură pe un plan orizontal la cota etajului;
  - **calibrare din 2 puncte**: utilizatorul marchează două puncte pe plan și aceleași două puncte pe model → rezultă scara, rotația și translația;
  - slider de opacitate + comutare pe etaje; reutilizează clipping planes existente (secțiune orizontală la nivelul etajului).
  - Totul se poate face în viewerul actual, fără dependențe noi în afară de pdf.js.
- **Pinuri legate de elemente IFC:** pinul memorează `IFC GlobalId` (câmpul există deja), deci rămâne valid când modelul se reîncarcă.
- Măsurători, secțiuni, X-Ray: există deja.

## 4. Ce cere server (worker separat)

- **Blender nu poate rula pe Vercel:**
  - binarul are sute de MB;
  - funcțiile serverless au limită de timp și de dimensiune a pachetului;
  - nu există binare de sistem.
- La fel pentru ML pe planuri raster și pentru conversia IFC mare → glTF.
- **Arhitectura propusă:**
  - coadă de joburi în baza de date (colecție `conversion_jobs`: `status`, `input`, `output`, `error`, `attempts`);
  - API-ul de pe Vercel doar creează jobul și întoarce `job_id`;
  - un **worker separat** (container Docker pe un VPS generic sau pe un serviciu de containere) preia joburile, descarcă fișierul din Storage, convertește, urcă rezultatul, actualizează jobul;
  - frontend-ul face polling pe `job_id` (fluxul de status există deja la conversia Blender).
- **Fără Railway** (regulă de proiect). Furnizorul worker-ului e **[Decizie]**.

## 5. Verificare față de legislația UE / RO

Ce **se poate** verifica automat și ce **nu**:

- **EPBD (UE) 2024/1275** e despre performanța energetică, nu despre geometrie. Din model se pot extrage suprafețe (anvelopă, vitraj, volum încălzit), utile ca **intrări** pentru calculatorul de clasă energetică (vezi `docs/p3-epbd-co2-calculator.md`). Nu înlocuiesc auditul.
- **IDS (Information Delivery Specification, buildingSMART)** verifică dacă un IFC conține datele cerute (de ex. „fiecare perete exterior are valoare U”, „fiecare spațiu are suprafață”). E **verificare de completitudine**, nu de conformitate.
- **Normele RO** (de ex. P118 securitate la incendiu, NP 051 accesibilitate, C107 termotehnică) cer un IFC bine structurat (spații, uși, căi de evacuare, materiale). Câteva reguli simple se pot automatiza (lățimea ușilor, înălțimi), dar:
  - rezultatul se afișează doar ca **„indicații de verificat”**, niciodată ca „conform”;
  - avizele și verificarea proiectelor țin de specialiști atestați.
- Modelele obținute din planuri scanate **nu** sunt suficient de precise pentru astfel de verificări.

## 6. Legătura cu Cartea Digitală

- **EU Digital Building Logbook** (menționat în EPBD): depozit digital al datelor clădirii (documente, CPE, pașaport de renovare, lucrări).
- **Cartea tehnică a construcției** (HG 273/1994): obligatorie în România; azi e de obicei pe hârtie.
- PropManage are deja „Cartea Casei” (`property_technical_record.py`). Propunerea:
  - modelul 3D/IFC devine **o vedere** a Cărții Casei, nu un produs separat;
  - documentele, lucrările, diagnosticele și CPE-ul se leagă de elemente (`IFC GlobalId`) sau de spații (etaj/cameră);
  - pașaportul de renovare (din P3) se poate arăta direct pe model („aici: izolație planșeu, etapa 2”);
  - export: PDF al Cărții + IFC + glTF, ca dosar predat la vânzare.
- Etichetele de sursă rămân aceleași (DECLARAT / DOCUMENTAT / ESTIMAT / INFERAT).

## 7. Costuri orientative

| Element | Cost | Note |
|---|---|---|
| Viewer IFC în browser (web-ifc) | 0 € infrastructură | Doar timp de dezvoltare |
| Suprapunere plan 2D peste 3D | 0 € infrastructură | pdf.js + viewerul actual |
| Worker CPU (DXF/IFC/Blender) | ~5–20 €/lună | VPS generic 2–4 vCPU, 4–8 GB RAM, fără GPU |
| ML pe planuri raster | +GPU la cerere sau API extern | Variabil; doar dacă există cerere plătită |
| Stocare modele | Inclusă în Storage-ul existent | Atenție la egress (modelele GLB/IFC sunt mari; vezi problema de egress deja cunoscută) |
| Operator pentru validare (raster) | timp uman / proiect | Se poate vinde ca serviciu |

## 8. Ordinea pașilor

| # | Pas | Depinde de | Estimare |
|---|---|---|---|
| 1 | Suprapunere plan PDF peste modelul GLB (calibrare 2 puncte, opacitate, etaje) | nimic | 3–4 zile |
| 2 | Încărcare `.ifc` în browser (web-ifc), proprietăți pe element, pinuri pe `GlobalId` | nimic | 4–5 zile |
| 3 | Legătura model ↔ Cartea Casei (documente/lucrări pe elemente/spații) | 2 | 3 zile |
| 4 | Coadă de joburi + worker separat (DXF → IFC + glTF; Blender mutat aici) | **[Decizie]** furnizor worker | 5–7 zile |
| 5 | Extragere suprafețe din IFC → intrări pentru calculatorul energetic | 2 + P3 pasul 2 | 2–3 zile |
| 6 | Verificări IDS / indicații simple pe norme RO | 2 | 5+ zile |
| 7 | Planuri raster cu ML + validare umană | 4, cerere confirmată | necunoscut |

Pașii 1–3 merg integral în browser și pe Vercel, fără costuri noi. `ENABLE_BLENDER` se pornește abia la pasul 4, pe worker, nu pe Vercel.

## 9. Riscuri

- **Precizie:** modelele din planuri scanate pot greși cu zeci de centimetri. Nu se folosesc pentru măsurători contractuale.
- **Răspundere:** orice „verificare față de normă” trebuie formulată ca indicație. Formularea finală trebuie văzută de un jurist.
- **Performanță pe mobil:** IFC-urile mari cer conversie pe server și niveluri de detaliu.
- **Egress Storage:** modelele mari cresc traficul; sunt necesare cache și compresie (Draco/Meshopt pe glTF).
- **Cerere reală:** pașii 4–7 au sens doar dacă există clienți (arhitecți, administratori, vânzători) dispuși să plătească. **[Decizie]** validarea cererii înainte de pasul 4.
