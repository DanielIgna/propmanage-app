# P4 — Studio de design interior 3D (analiză + soluție + costuri)

Stare: propunere. Nimic din acest document nu e implementat încă. Prețurile sunt la 12/2026, din surse publice (lista la final) — de reverificat pe paginile oficiale înainte de lansare.

---

## 1. Ce avem azi (verificat în cod)

| Zonă | Unde | Stare |
|---|---|---|
| Pagina publică design interior + asistent + lead | `app/design-interior/**`, `InteriorDesignLanding.jsx`, `routes/interior_design.py` | **Merge** |
| Flux proiect client (eligibilitate, concept, ofertă pe faze, 2200 RON/cameră, max 50% în tokeni) | `views/InteriorDesign.jsx`, `routes/design.py` | **Nerutat** — importat doar în `SpecialistDashboard.jsx`; clientul nu ajunge la el |
| Digital Twin: proiecte, upload, viewer 3D (R3F, GLB) | `routes/digital_twin.py`, `DigitalTwinViewer.jsx`, `ViewerScene.jsx` | **Merge** pentru GLB încărcate |
| „Generare AI” din plan | `_ai_infer_layout` (LLM ghicește camere) → `_build_massing_glb` (cutii trimesh) | **Stub** — cutii „orientative”, fără pereți reali, uși, ferestre, scară |
| Concepte de design (stil, buget, materiale, render Nano Banana) | `DesignConceptStudio.jsx`, `digital_twin.py:877-1201` | **Merge parțial** — randarea e text→imagine, nu pornește din camera reală; ID model `gemini-3.1-flash-image-preview` (preview) |
| Potrivire produs partener | `_match_partner_product` (`digital_twin.py:1179`) | **Slab** — catalogul n-are poze/dimensiuni, deci potrivirea e doar pe text |
| Conversii Blender / SKP→GLB | `blender_service.py`, `cloudconvert_client.py` | **Oprit** — `ENABLE_BLENDER=false`, întoarce 503; Vercel nu poate rula Blender |
| Operator: Twins, DT Pro, upload 3D/2D | `OperatorDashboard.jsx`, `operator_twins.py` | **Merge** pentru upload/validare; fără designeri, mobilier, randări |
| City Partner: tip `supplier`/`brand`, catalog produse | `routes/city_partners.py:1371-1504` | **Parțial** — CRUD doar super-admin; `ProductIn` fără imagini și dimensiuni; portalul partenerului e DEMO, read-only |
| Abonamente | `house_health_billing.py` (9/29/79 €/lună), `entitlements.py` | **Parțial** — perioada „yearly” există în cod dar fără plan anual; `stripe_checkout.py` e doar plată unică, fără abonamente recurente |
| Roluri | client, specialist, admin, operator, city_partner | „Designer” nu există ca rol — e specialist cu nivel |
| Knowledge Center | `kc_content/docs/viitor/3d-bim.md`, `DESIGN_PARTNER_ECOSYSTEM_MISSIONS.md`, `ARCHITECTURE_REVIEW_DESIGN_ECOSYSTEM.md`, `DIGITAL_TWIN_GAP_ANALYSIS_2026.md` | Planuri bune (DXF→extrude→glTF pe worker, designeri multipli pe proiect, bibliotecă materiale) — **neimplementate**; soluția de mai jos le continuă, nu le contrazice |

**Concluzie:** avem vitrina, viewer-ul 3D, randarea AI și partenerii ca entități. Lipsește inima: **un model de locuință editabil** (pereți, goluri, camere, obiecte, materiale) din care să iasă și 3D, și randare, și listă de cumpărături.

---

## 2. Soluția — arhitectură țintă

```
Poză plan / PDF / DXF ──► [Recunoaștere plan] ──► Model locuință (JSON parametric)
                              │ AI vision + calibrare scară   │
                              ▼                              ▼
                     Corectare în editor 2D ◄──► Editor 3D (R3F, în browser)
                                                     │  obiecte din catalog (GLB)
                                                     │  materiale PBR (piatră, cărămidă, vopsea, tapet)
                                                     ▼
                         ┌───────── Randare ─────────┐
                         │ Rapid: Nano Banana img2img │  (secunde, din captura camerei)
                         │ Premium: Blender Cycles    │  (worker GPU, minute)
                         └────────────────────────────┘
                                                     ▼
                            Listă produse + oferte parteneri + proiect cu designer
```

### 2.1 Modelul locuinței (fundația)
- Un document JSON per proiect: `walls[]` (capete, grosime, înălțime), `openings[]` (ușă/fereastră pe perete), `rooms[]` (poligon, tip, pardoseală), `items[]` (produs, poziție, rotație), `materials{}` (per perete/față).
- 3D-ul se **generează în browser** din JSON (extrudare). Fără server, fără cost, editare instant. Export GLB/IFC din același model (continuă planul din `3d-bim.md`).
- Versiuni: fiecare salvare = versiune; owner și designer văd istoricul.

### 2.2 Plan din poză („ridică automat în 3D”)
1. Utilizatorul încarcă poza/PDF-ul releveului.
2. Un model vision (Gemini 3 Pro sau Claude) extrage pereți, uși, ferestre, camere și cotele citite ca JSON structurat.
3. **Calibrare:** utilizatorul confirmă o cotă cunoscută (ex. „peretele ăsta are 3,60 m”) → scara se fixează pe tot planul.
4. Rezultatul apare în editorul 2D peste poză, semitransparent; owner-ul sau designerul corectează (trage pereți, mută uși).
5. Varianta manuală: designerul desenează direct peste poză (snap la 90°, cote live) — exact ce ai cerut pentru „să-l ridic eu”.

Alternative evaluate: Planner5D B2B API (bun, dar plătit per plan și te leagă de ei), CubiCasa5k / Raster-to-Vector (open source, pe worker GPU, bune pe planuri curate). **Recomandare:** vision LLM la început (zero infrastructură), open source pe worker dacă volumul crește.

### 2.3 „Antrenarea” modelului — onest
Nu antrenăm un model de la zero (costă sute de mii €, nu se justifică). Facem trei lucruri care chiar îmbunătățesc rezultatele:
- **Set de date propriu:** fiecare plan corectat de un designer = pereche (poză → JSON corect). Primele ~200 devin exemple few-shot în prompt; peste ~1000, fine-tuning pe un model open source sau pe un model vision cu fine-tuning disponibil.
- **Preseturi de stil per designer:** paletă, materiale, mobilier preferat, prompt de randare — „stilul tău” aplicat cu un click.
- **Kituri de materiale:** combinații salvate (ex. „Scandinav cald”: stejar, alb cald, in) refolosibile în proiecte.

### 2.4 Randare fotorealistă — două niveluri
| Nivel | Cum | Timp | Cost/imagine |
|---|---|---|---|
| **Rapid** | captură din editorul 3D (geometrie + materiale + lumină) → Nano Banana 2 img2img cu lista exactă de materiale și produse | 10–20 s | ~$0,07 (1K) / $0,10 (2K) |
| **Pro** | aceeași captură → Nano Banana Pro | 15–30 s | ~$0,13 (1K/2K) / $0,24 (4K) |
| **Premium** | scena exportată → Blender Cycles pe GPU (Modal), PBR real, dimensiuni exacte | 1–4 min | ~$0,03–0,06 GPU + stocare |

Diferența față de ce avem azi: randarea **pornește din camera reală** (pereții, ferestrele, mobilierul plasat), nu din text, deci arată proiectul, nu o imagine generică.

Blender rulează pe un **worker separat** (Modal recomandat: plată pe secundă, scalează la zero, fără server pornit degeaba). Vercel doar pune jobul în coadă (`render_jobs` în pgmongo) și primește rezultatul.

### 2.5 Magazine partenere → produse 3D
1. Furnizorul (City Partner tip `supplier`/`brand`) primește în portal: **Produsele mele** — adaugă manual sau importă din URL/CSV/feed: nume, link, preț, **poze, dimensiuni L×l×h**, materiale, variante de culoare.
2. Platforma generează modelul 3D:
   - mobilier simplu (dulapuri, rafturi, mese): **parametric din dimensiuni** — cost zero, exact la cm;
   - obiecte organice (canapele, fotolii, lămpi): **imagine→3D** (Tripo ~$0,30–0,45/model; Meshy/Rodin ~$1,5–2 calitate mai bună), apoi **scalat la dimensiunile reale**.
3. Validare: furnizorul sau adminul aprobă modelul (coada de review există deja în `digital_twin.py:1462-1587`).
4. Furnizorii care au deja GLB/USDZ (IKEA, branduri mari) le încarcă direct.
5. În proiect: produsul plasat apare în **lista de cumpărături** cu link, preț și „Cere ofertă” → lead pentru partener.

### 2.6 Texturi pereți și pardoseli
- Bibliotecă PBR inițială gratuită (ambientCG, Poly Haven — CC0): piatră, cărămidă, tencuieli, lemn, gresie.
- Culori: paletă cu coduri de vopsea (partenerii de vopsele își pot încărca nuanțele).
- Tapet și texturi de la parteneri: poză → textură repetabilă (tileable) generată AI + hărți de relief.
- Fiecare textură poate fi legată de un produs real (cod, preț per m²) → cantitatea se calculează automat din suprafața pereților.

### 2.7 Colaborare owner ↔ designer
- Membrii proiectului: `owner`, `designer` (editare), `viewer` (doar vede, ex. partenerul, familia).
- Owner-ul lucrează singur sau apasă **„Cere un designer”** → potrivire după stil, oraș, buget, rating (planul din `DESIGN_PARTNER_ECOSYSTEM_MISSIONS.md`).
- Comentarii fixate în 3D („aici vreau priză”), aprobare pe variante, istoric.
- Rol nou **designer** (specialist verificat cu portofoliu) — tu ca designer folosești același studio, cu locuri pentru clienții tăi.
- Fluxul existent `InteriorDesign.jsx` (ofertă pe faze, 2200 RON/cameră) devine „proiect cu designer plătit” — trebuie doar rutat și legat de studio.

---

## 3. Analiză financiară

### 3.1 Costuri unitare (surse la final)
| Operație | Cost unitar |
|---|---|
| Recunoaștere plan (vision LLM, 1–2 apeluri) | ~$0,02–0,08 |
| Randare Nano Banana 2 — 1K / 2K / 4K | $0,067 / $0,101 / $0,151 (batch ≈ jumătate) |
| Randare Nano Banana Pro — 1K-2K / 4K | $0,134 / $0,24 |
| Randare Blender Cycles (L4, ~2–4 min) | ~$0,03–0,06 |
| Produs 3D imagine→3D | $0,30–0,45 (Tripo) · $1,5–2 (Meshy/Rodin) · ~$0,05–0,15 open source pe GPU propriu |
| Produs 3D parametric din dimensiuni | ~$0 |
| GPU Modal L4 / A10G | ~$0,80 / $1,10 pe oră, facturat pe secundă |
| Stocare (Supabase) | marginal; GLB comprimat (Draco/Meshopt) 0,2–3 MB |

### 3.2 Credite (ca să nu pierdem bani la utilizatorii intensivi)
1 credit = o randare rapidă 1K. 2K = 1,5 · 4K = 4 · Pro = 2 · Blender HD = 2 · plan AI = 1 · produs 3D AI = 5. Creditele lunare nefolosite nu se reportează; pachete extra 50 credite ≈ 9 €.

### 3.3 Planuri propuse (anual)
| Plan | Preț | Include | Cost AI estimat/an | Marjă brută |
|---|---|---|---|---|
| **Free** | 0 | 1 proiect, editor complet, 3D manual, 5 randări 1K/lună | ~$4 | — (achiziție) |
| **Plus** | 99 €/an | 3 proiecte, plan din poză, 40 credite/lună, texturi complete | ~$25–35 | ~65–75% |
| **Pro** | 249 €/an | proiecte nelimitate, 120 credite/lună, Pro + 4K, export GLB/PDF, 1 consultație designer | ~$80–110 | ~55–65% |
| **Designer** | 39 €/lună sau 390 €/an | studio pentru clienți, preseturi de stil, 300 credite/lună, branding pe PDF, listare în „Cere un designer” | ~$200–250 | ~40–50% |
| **Furnizor** | 290–990 €/an după mărime catalog | portal produse, 3D generat (cost transferat), leaduri | variabil | + 5–10% comision pe vânzări |

Prag de rentabilitate pentru infrastructura fixă (Modal la zero când nu rulează, Meshy Business doar dacă îl alegem: ~$120/lună): **~15 abonați Plus** sau **4 designeri**. Fără Meshy, costul fix e practic zero — plătim doar ce se folosește.

Scenariu an 1 (ipoteză, nu prognoză): 300 Plus + 80 Pro + 25 Designer + 15 furnizori ≈ 29.700 + 19.920 + 9.750 + ~9.000 = **~68.000 €** venit, cost AI/GPU ~**12.000–16.000 €**.

### 3.4 Ce lipsește la plăți
- Stripe **Subscriptions** (recurente) + webhook (`invoice.paid`, `customer.subscription.updated/deleted`) — azi avem doar Checkout one-shot.
- Planuri anuale în `house_health_billing` / `entitlements` + contor de credite per utilizator.

---

## 4. Ce construim — pe loturi

| Lot | Conținut | Infrastructură nouă | Mărime |
|---|---|---|---|
| **D1 Editor + plan din poză** | model JSON, editor 2D/3D în browser, recunoaștere plan cu vision LLM + calibrare, desen manual peste poză | niciuna | Mare |
| **D2 Texturi + materiale** | bibliotecă PBR CC0, culori, tapet, cantități automate | niciuna | Mediu |
| **D3 Randare AI din cameră** | captură viewport → Nano Banana 2/Pro, ID-uri GA, credite | niciuna | Mediu |
| **D4 Catalog furnizori + 3D** | câmpuri poze/dimensiuni, portal „Produsele mele”, parametric + imagine→3D, review, listă cumpărături | cont Tripo (sau Meshy) | Mare |
| **D5 Colaborare + designer** | membri proiect, rol designer, „Cere un designer”, comentarii 3D, rutare `InteriorDesign.jsx` | niciuna | Mediu |
| **D6 Abonamente anuale** | Stripe Subscriptions + webhook, planuri, credite | config Stripe | Mediu |
| **D7 Worker Blender** | coadă joburi, Modal + Blender Cycles, `ENABLE_BLENDER` doar pe worker | cont Modal | Mediu |
| **D8 „Antrenare”** | set de date corecturi, few-shot, preseturi stil designer | niciuna | Mic → crește |

**Ordinea recomandată:** D1 → D2 → D3 (produs utilizabil și frumos, fără costuri fixe) → D6 (încasăm) → D4 → D5 → D7 → D8.

Decizii de business necesare înainte de D4/D6/D7: furnizor imagine→3D (Tripo vs. Meshy), prețurile finale ale planurilor, deschiderea conturilor Modal și Stripe Subscriptions.

---

## Surse prețuri
- Nano Banana: https://www.myarchitectai.com/blog/nano-banana-api-pricing · https://www.getaiperks.com/en/ai/nano-banana-2-pricing · https://benchlm.ai/media-pricing/nano-banana
- Meshy: https://docs.meshy.ai/api/pricing · cost per asset utilizabil: https://startupik.com/ai-3d-model-generation-cost-per-usable-asset/
- Planner5D B2B: https://tool.planner5d.com/b2b-floor-plan-recognition
- Modal: https://www.spheron.network/blog/modal-gpu-pricing-2026-per-second-billing/ · RunPod: https://docs.runpod.io/serverless/pricing
