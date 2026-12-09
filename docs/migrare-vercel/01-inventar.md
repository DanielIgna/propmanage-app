# Migrare Vercel + Supabase — Faza 1: inventar Emergent

Data: 2026-12-09. Branch: `migrare-vercel` (din `radacini` @ `790b7b9`). Nu s-a modificat cod.

## 1. Stare
- `online/main` = `c98001c` (2026-12-09 07:43 UTC). Merge-base = `095320393ab5` (18 sep).
- Commit-uri Emergent după merge-base (fără merge-uri): **72** = 34 funcționale + 38 „Auto-generated/checkpoint”.
- Pe date: 18 sep: 13 · 19 sep: 2 · 25 sep: 24 · 26 sep: 2 · 26 oct: 25 · 25 nov: 3 · 4 dec: 2 · 9 dec: 1.
- Diff `backend frontend/src frontend/public` (MB→online/main): 182 fișiere = 113 noi, 66 modificate, 3 șterse.
  - Backend: 20 noi (10 module + 10 teste), 28 modificate (inclusiv teste).
  - Frontend: 93 noi, 37 modificate, 3 șterse (`clientv2/HomeV2|JobsV2|PropertyHubV2.jsx`).
- Diferențe `requirements.txt`: `+et_xmlfile==2.0.0`, `+openpyxl==3.1.5`, `+psutil==7.2.2`.
- Redenumiri pages→views între HEAD și online/main: 234 detectate (99 la 100%).

## 2. Funcționalități Emergent noi (cronologic)
- 18 sep: dump BSON nativ + buton admin; Local SEO Cluj (32 pagini, funnel /scorul-casei); Client Beta V3 (HomeV3/JobsV3/HouseV3…).
- 19 sep: dovezi sociale locale + tracking conversie.
- 25 sep: GSC OAuth + proprietate propmanage.ro; SEO/Acquisition Intelligence (f1–2); SEO ranking+conversie; Faze 3–4 (expansiune comercială națională); Design Ecosystem 4A (`design_ecosystem.py`); Content Factory + Growth Loop (`routes/content_factory.py`).
- 26 sep: Content Factory ↔ GSC unificat.
- 26 oct: zone de acoperire naționale (cont Specialist); reparații rute publice + UX autentificare; marketplace curățat + redesign; City Partners (registru prospecting); portal Bucin Mob; corelare City Partners ↔ zone; atribuire la vânzare + comision editabil.
- 25 nov: RCA performanță (memorie/CPU), fix SEO/indexare Google.
- 4 dec: joburi rărite; control rulări automate + alertă resurse (`scheduler_control.py`, `resource_monitor.py`).
- 9 dec: ultimul commit (de verificat în faza 2: conținut, probabil auto-generat).
- Module backend noi: `coverage_mapping.py`, `design_ecosystem.py`, `privacy.py`, `resource_monitor.py`, `scheduler_control.py`, `seed_bucinmob_prospect.py`, `seed_freshr_prospect.py`, `routes/content_factory.py`, `routes/scheduler_admin.py`, `routes/suggested_services.py`.
- Backend modificate (non-test): backup_service, construction/taxonomy(+data), email_service, models, rate_limit, requirements, routes/{admin_backups, admin_seo, analytics_growth, auth, city_partners, hartablocuri, house_health_recommendations, marketplace, marketplace_offers, marketplace_partners, public, register, requests, site_menu, specialist_profile, strategic_partners, trust}, seo_design, seo_gate, server, service_content_design.

## 3. Conflicte simulate (`git merge --no-commit --no-ff online/main`, apoi `--abort`; arbore curat după)
**Total: 45 fișiere cu conflict.**
- Infrastructură (9): `.emergent/emergent.yml` (modify/delete → se șterge), `.gitignore`, `backend/requirements.txt`, `backend/server.py`, `backend/backup_service.py`, `backend/routes/admin_backups.py`, `backend/routes/requests.py`, `backend/routes/house_health_recommendations.py`, `backend/routes/scheduler_admin.py` (add/add).
  - NU intră în conflict: `db.py`, `storage_client.py`, `deps.py`, `core_utils.py`, `routes/auth.py`.
- Funcționalități backend: practic doar cele de mai sus; restul modulelor noi/modificate se aplică curat.
- Frontend: `frontend/public/index.html` (modify/delete), `src/App.js`, `src/lib/useDynamicSEO.js`; 13 „file location” pages→views (ArticlePage, BlogIndex, IrenesWorldPage, LocalHubPage, NotFoundPage, ServiciiOverview, SpecialistLocalPage, admin/SchedulerControlPage, admin/analytics/SeoOrganicTab, admin/partnerTabs, admin/seo/ContentFactoryTab, partner/AcceptInvitePage, partner/PartnerPortal); clientv2: HomeV3, HouseMapV3, HouseSectionsV3, HouseV3, JobsV3, MoreV3, data3.js, ui3.jsx (file location) + HomeV2, JobsV2, PropertyHubV2 (rename/delete: Emergent le șterge, clona le-a modificat); admin: MorningBriefing, StrategicPartnersDashboard.
- Sitemap-uri (7): `frontend/public/sitemap{,-blocuri,-content,-design,-marketplace,-specialists,-static}.xml`.
- Teste: niciun conflict.
- Notă: „file location” = fișiere Emergent noi aterizate în `src/pages/` (dir redenumit); trebuie mutate în `src/views/` (git sugerează calea).

## 4. Suprapuneri
- a) Scheduler: clona are `backend/job_control.py` + `backend/routes/scheduler_admin.py` (există și în clonă! add/add) + `frontend/src/views/admin/SchedulerJobsPage.jsx`; Emergent are `scheduler_control.py` + `routes/scheduler_admin.py` + `pages/admin/SchedulerControlPage.jsx`. Ambele definesc `scheduler_admin.py` → conflict real. Propunere: decizie de produs (păstrăm profilurile full/lite ale clonei și portăm alerta de resurse + controlul de rulare Emergent peste `job_control.py`, sau invers).
- b) `frontend/public/index.html` (Emergent, SEO/meta) vs `frontend/app/layout.jsx`: în clonă index.html e șters. Propunere: păstrăm șters, portăm modificările meta/GSC în `layout.jsx`/metadata.
- c) Sitemap: clona are copii în rădăcina repo (8 fișiere, inclusiv `sitemap-estate.xml`) și în `frontend/public/`; Emergent modifică 7 în `frontend/public/`. Propunere: luăm varianta Emergent pentru conținut, păstrăm `sitemap-estate.xml`, regenerăm la final.
- d) Operații Mongo speciale în fișiere noi/modificate (`online/main`): `backup_service.py:162` (opțiuni index unique/sparse/expireAfterSeconds/partialFilterExpression/weights — verificare restaurare index), `routes/public.py:222` (`db.command("ping")`; pgmongo are `ping`, OK), `server.py:308` (`create_index("normalized", unique=True)`). Nu apar `$lookup/$facet/$graphLookup/$merge/$out/bulk_write/GridFS/watch/$text/$geoNear/$near`. Agregări în ~15 fișiere (`$group` ×30, `$match` ×18, `$sort`, `$limit`, `$count`, `$unwind`, `$project`): `pgmongo.py` are fallback doar pentru stagii „full-doc” (`$unset`, `$merge`, `$unionWith` etc.); `$group/$unwind/$count` de verificat în testele fazei 3.
- e) `emergentintegrations` în `online/main`: **47 apeluri în 30 fișiere** (requirements.txt:27 + `ai_core/provider.py`, `routes/{ai,admin_ai,concierge,digital_twin,kyc,it_collaborators,it_digest,manual_tester,house_health_billing(Stripe)}`, `qa_*`, `orchestrator/llm.py`, `dev_velocity_service.py`, ș.a.). Din fișiere noi/modificate de Emergent: `city_partners.py`, `content_factory.py`, `marketplace_partners.py`, `strategic_partners.py`. Se înlocuiesc cu `llm_chat.py` / `stripe_checkout.py` în faza 3 (`rg -n emergentintegrations backend` după merge).

## 5. Mediu de test
- Există: Node v26.2.0, Python 3.9.6 (sistem), yarn/npm, Docker (daemon pornit).
- Lipsesc: `psql`, `postgres` local (se poate folosi un container Postgres în Docker).
- `backend/.env`: citirea e blocată de permisiuni, deci existența `SUPABASE_DB_URL` și răspunsul gazdei **nu au fost verificate**. Proiectul vechi `nvkcxcquksdtodgikznc` nu mai are DNS (verificat 9 dec).
- Testele backend pot rula pe Postgres local (Docker) cu `PG_SCHEMA=app_test` (`db.py:18` citește `PG_SCHEMA`) și `SUPABASE_DB_URL` către containerul local. Venv-ul backend nu a fost verificat; probabil Python ≥3.11 de instalat (sistemul are 3.9).

## 6. Plan de unire în 4 etape (faza 2+)
1. `online/main` ≤ 19 sep (Local SEO Cluj, Client Beta V3, BSON dump): rezolvăm pages→views și V3.
2. ≤ 26 sep (GSC, Acquisition/SEO Intelligence, Design Ecosystem, Content Factory): sitemap-uri, `server.py`, `requirements.txt`.
3. ≤ 26 oct (marketplace, City/Strategic Partners, Bucin Mob, comision): `requests.py`, backup, V2 șterse.
4. Restul până la `online/main` (RCA, joburi rărite, control rulări): rezolvare `scheduler_admin.py`; apoi faza 3 = înlocuire `emergentintegrations`.
Merge pe etape, cu `git merge <commit-limită>`; după fiecare, commit `migrare(f2.N)`.
