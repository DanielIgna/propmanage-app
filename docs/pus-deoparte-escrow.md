# Escrow, Wallet și tokeni — puse deoparte (nu șterse)

Stare: **oprite implicit.** Singura plată online este abonamentul House Health prin Stripe: plată unică pentru 30 de zile, fără reînnoire automată și fără perioadă de probă. Lucrările se plătesc direct specialistului, pe etapele din deviz. PropManage nu încasează, nu ține și nu blochează bani pentru lucrări, nu ia comision din ele și nu oferă garanție pentru lucrări.

## Flag-uri

| Variabilă (backend) | Implicit | Ce pornește |
|---|---|---|
| `FEATURE_ESCROW` | oprit | escrow pe cereri, plata cu cardul a lucrărilor, tranșe (milestones) și garanția de 30 de zile, plata fazelor de design, înghețarea fondurilor la dispute, textele „plata se eliberează” din e-mailuri |
| `FEATURE_WALLET` | oprit | reîncărcarea portofelului, plata lead-fee din portofel (fallback), tokenii (+100 la confirmare, +20 la recenzie, +500 la referral), discountul în tokeni la design |

Valori acceptate pentru pornit: `1`, `true`, `yes`, `on`. Se citesc la fiecare cerere (`backend/feature_flags.py`), deci nu e nevoie de redeploy de cod, doar de variabila de mediu.

Frontend-ul află starea din `GET /api/public/features` (`{"escrow": bool, "wallet": bool}`, inclus și în `/api/public/status`). Cât timp nu a răspuns sau dacă dă eroare, totul e considerat oprit (`frontend/src/lib/useFeatures.js`).

## Ce e oprit în backend (404 „Funcție indisponibilă momentan.”, înainte de orice scriere)

- `routes/requests.py`: `place_escrow`. La `confirm_complete` lucrarea se confirmă, dar fără mutare de bani și fără tokeni.
- `routes/payments.py`: checkout-ul și statusul plății unei lucrări.
- `routes/wallet.py`: checkout-ul și statusul reîncărcării portofelului.
- `routes/projects.py`: `fund_milestone`, `release_milestone`, `warranty_claim`, `warranty_resolve`; `auto_release_warranty_holds` nu face nimic.
- `routes/design.py`: `accept_phase_quote`, `complete_phase`; discountul în tokeni devine 0.
- `routes/disputes.py`: disputa nu mai pune `escrow_status: frozen`; rezolvarea nu mută bani.
- `routes/reviews_v2.py`: fără +20 tokeni la recenzie.
- `routes/auth.py`: referral fără +500 tokeni.
- `email_service.py`: fără texte despre eliberarea plății.
- `lead_credits.py`: lead-fee doar din Lead Credits. **Specialiștii fără Lead Credits nu mai pot plăti fee-ul ofertei din portofel.**

Teste: `backend/tests/test_feature_flags_escrow_wallet.py` (oprit și pornit).

## Ce e ascuns în frontend

- Tab-ul „Plăți” din `ProjectWorkspace`, butoanele „Acceptă & Plătește” și „Marchează completă” ale fazelor de design.
- Pagina de după reîncărcare (`PaymentSuccess`), care face redirect la `/`.
- Tile-ul Wallet din `SpecialistCockpit` și pasul „Reîncarcă portofel” din `GettingStartedWidget`.
- Pașii de tur `client-escrow-info` și `specialist-wallet`.
- Tokenii și discountul din `InteriorDesign`, „+20 tokeni” la recenzie, „+500 tokeni” la referral.
- Acțiunea „Plătește avansul” și textele „plata se eliberează” din clientv2 (`data3.js`, `JobsV3`, `HomeV3`, `ClientDashboardV2`, `MoreV3`).
- FAQ-ul „Cum funcționează escrow-ul?” a devenit „Cum plătesc o lucrare?”. FAQ-ul „Ce sunt tokenii?” a fost scos. Textul lui vechi era: „Tokenii sunt recompense pe care le câștigi pentru activitate pe platformă (joburi finalizate, recenzii, referrals). 1 token = 1 RON discount pe serviciile premium.”

Textele publice (Termeni, Confidențialitate, landing, status, trust center, imaginea OG, asistentul AI) au fost rescrise ca să spună adevărul. Textul legal vechi e păstrat în comentarii `{/* */}` în `LegalPages.jsx` și mai jos.

## Reactivare (pași)

1. Decizie juridică și contabilă: escrow înseamnă că PropManage ține bani ai clienților. Trebuie verificat dacă e nevoie de licență de instituție de plată sau de agent, sau dacă se folosește un furnizor care ține banii (vezi Stripe Connect mai jos).
2. Rescrierea Termenilor (secțiunea 4, rolurile, răspunderea, cookie-urile Stripe) cu avocatul; punct de plecare: textul vechi de mai jos.
3. Setează `FEATURE_ESCROW=true` și/sau `FEATURE_WALLET=true` întâi pe un mediu de test, cu chei Stripe de test.
4. Rulează `test_feature_flags_escrow_wallet.py` și testele de plăți.
5. Webhook Stripe: adaugă evenimentele necesare pentru plățile lucrărilor și reîncărcări (azi sunt doar cele pentru House Health).
6. Scoate restricția din `STRIPE_ENABLED_SCOPES` pentru scope-urile respective.
7. Verifică textele din aplicație: apar din nou automat, fiind condiționate de flag-uri.

## Stripe Connect — de analizat înainte de reactivare

- Tipul de cont pentru specialiști (Express sau Standard) și onboarding-ul KYC (PFA, SRL, persoană fizică).
- Destination charges sau separate charges and transfers. Pentru tranșe și garanție de 30 de zile trebuie fonduri ținute pe platformă și transferuri ulterioare, iar limita de păstrare a fondurilor trebuie verificată.
- `application_fee_amount`, dacă se reintroduce comisionul (azi 0), și TVA-ul pe comision.
- Cine e „merchant of record”, cum se emit facturile (specialistul către client, PropManage pentru comision) și cum se tratează e-Factura.
- Rambursări și dispute (chargeback): cine suportă costul și cum se leagă de modulul intern de dispute.
- Plăți în RON, comisioane Stripe și payout-uri către conturi românești.
- Impactul asupra GDPR și DPA (Stripe ca împuternicit, transfer de date).

## Textul legal vechi (Termeni și condiții)

- Scopul prelucrării: „Furnizarea serviciilor platformei (matching specialiști, plăți escrow, Digital Twin).”
- Meta description: „...drepturi, obligații, plăți escrow și responsabilități.”
- Roluri:
  - „Client: postează cereri, contractează specialiști, plătește în escrow.”
  - „Specialist: oferă servicii contra cost, plătește 45 RON / lead acceptat, primește 95% din valoarea proiectului.”
- Secțiunea 4, „Plăți și escrow”:
  - Toate plățile sunt procesate prin Stripe (PCI-DSS Level 1).
  - Fondurile sunt blocate în escrow până la confirmarea livrării de către client.
  - Pentru proiecte multi-milestone, fiecare tranșă (25%) se eliberează după acceptul clientului.
  - Garanție 30 zile: pe tranșa finală există rețineți o garanție automată, eliberată după 30 zile sau confirmare explicită.
  - Comision platformă: 5% din valoarea fiecărei tranșe.
  - Lead-fee specialist: 45 RON per acceptare.
- Interdicții: „Comunicarea în afara platformei pentru a evita comisionul (anti-circumvent).”
- Răspundere: „Răspunderea noastră maximă este limitată la valoarea comisioanelor încasate în ultimele 12 luni de la utilizator.”
- Cookie-uri Stripe: „— anti-fraudă pentru plățile escrow. Strict necesar.”
- Confidențialitate: „...lansa cereri și efectua plăți escrow.”
