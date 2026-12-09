# Migrare Vercel + Supabase — Faza 2: unire Emergent

Data: 2026-12-09. Branch `migrare-vercel`. Merge-uri reale `--no-ff -X find-renames=40%`, local (fără push).

## Commit-uri
| Etapă | Limită Emergent | Commit |
|---|---|---|
| A | 2d137d355 (≤19 sep) | 019dbb4 |
| B | 14dc9f219 (≤26 sep) | 4a56fd8 |
| C | 20f1b17cb (≤26 oct) | f119cf2 |
| D | online/main c98001c (9 dec) | fd493db |
| fix | import `scheduler_admin` Emergent din `register.py` | 9a35911 |

`c98001c` (9 dec) = „Auto-generated changes": doar `.emergent/emergent.yml` și `.emergent/stripped_env_names` (nu e cod).

## Conflicte
- A: 18 (1 modify/delete, 2 backup, App.js, MorningBriefing, 2 LocalHub/SpecialistLocal, 8 clientv2 „file location", 3 rename/delete V2).
- B: 13 (emergent.yml, 6 sitemap-uri, App.js, 5 „file location").
- C: 10 (emergent.yml, .gitignore, house_health_recommendations, requests, App.js, StrategicPartnersDashboard, 4 „file location").
- D: 10 (emergent.yml, requirements.txt, scheduler_admin.py add/add, server.py, index.html, sitemap-specialists, App.js, useDynamicSEO.js, NotFoundPage, SchedulerControlPage).
- Total ≈ 51 intrări, sub pragul de 100. Manuale (conținut): App.js ×4, MorningBriefing, StrategicPartnersDashboard, requests.py, house_health_recommendations.py, server.py, requirements.txt, useDynamicSEO.js, .gitignore, backup_service.py, admin_backups.py, scheduler_admin.py, register.py.
- „File location" pages→views: acceptate la calea `views/` (git a mutat fișierele).

## Rezolvări
- `git rm`: `.emergent/**` (inclusiv fișiere de testare browser aduse), `frontend/public/index.html`, `backend/scheduler_control.py`, `frontend/src/views/admin/SchedulerControlPage.jsx`, `clientv2/HomeV2|JobsV2|PropertyHubV2.jsx` (șterse de Emergent, înlocuite cu V3).
- App.js (clonă, refactorizat): portate manual rute/importuri Emergent: LocalHub, SpecialistLocal, Blog, Article, IrenesWorld, ServiciiOverview, PartnerPortal, AcceptInvite, redirecturi `/despre-noi`, `/mobilier`, `NotFoundPage` pe `*`, `ExplainThis` ascuns pentru `city_partner`. Footere (Cluj, Blog) în `landing/LandingPage.jsx`.
- backup_service / admin_backups / MorningBriefing: versiunea clonei (mai nouă, cu lock și retenție).
- requests.py, house_health_recommendations.py: combinat `initial_fulfillment_fields` (clonă) + `referred_partner_*`/`coverage_zone` (Emergent).
- requirements.txt: `+et_xmlfile`, `openpyxl`, `psutil` (folosit de `resource_monitor.py`); fără `emergentintegrations`.
- Scheduler: rămâne `job_control.py` + `/admin/scheduler`; `server.py` a preluat automat frecvențele rărite Emergent (preset_schedules 1→15 min, orchestrator_retry 5→30 min etc.). `resource_monitor.py` adus dar NEPORNIT (nu e înregistrat în `server.py`).
- index.html: meta robots/GSC/JSON-LD erau deja în `app/layout.jsx` + `app/structured-data.js`; singura modificare Emergent (scoaterea `googlebot` meta) nu a fost portată (layout are `googleBot` în metadata).
- `useDynamicSEO.js`: păstrat varianta clonei (canonical e server-side prin `app/seo.js`).
- Sitemap-uri `frontend/public/*`: varianta Emergent (domeniu verificat: `https://propmanage.ro`); `sitemap-estate.xml` păstrat.

## Verificări
- `compileall`: OK după fiecare etapă. `import server` (PG local, `app_test`): OK; 1630 rute, 9 sub `/api/admin/scheduler`.
- `emergentintegrations`: o singură importare reală rămasă, `routes/content_factory.py:540` (import lazy, nu blochează) → faza 3. Restul sunt doar texte/docstring.
- `yarn build` (Next): OK după C și după D (~10 s).
- pytest: NU rulat. Poarta de izolare (`tests/isolation_gate.py`) refuză orice rulare cât timp 258 teste Emergent/vechi conțin fallback-uri (host Emergent, port dev, `.env`); nu am modificat poarta. Serverul de test pornește corect pe :8002 pe schema `app_test`. 0 passed / 0 failed / toate nerulate.
- Teste Emergent aduse (10 fișiere noi) neadaptate: de migrat în faza 3 la poarta de izolare.

## Operații Mongo
- `backup_service.py` (opțiuni index unique/sparse/TTL/partial/weights) și `server.py` `create_index("normalized", unique=True)`: neverificate pe pgmongo; faza 3.
- Agregări `$group/$unwind/$count` în module noi: neverificate; fallback doar pentru stagii full-doc.

## Deschise
1. Regenerare sitemap: necesită date reale (prod), nerulată; `frontend/public/sitemap.xml` (index Emergent) listează 4 din 7 sub-sitemap-uri, indexul din rădăcină e complet.
2. Joburi noi Emergent: niciunul nou în afara resource_monitor (neînregistrat).
3. 70 imagini `frontend/public/ux-preview/*.jpg` aduse de Emergent (preview-uri UX) — de decis dacă se păstrează.
4. Pornirea resource_monitor pe Vercel: decizie de produs.
