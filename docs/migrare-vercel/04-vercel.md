# Faza 4 — Adaptare Vercel

Branch `migrare-vercel`. Nimic nu e deployat; nu există proiecte Vercel create. Două proiecte din același repo.

## Setări proiecte Vercel

| | `propmanage-web` | `propmanage-api` |
|---|---|---|
| Root Directory | `frontend` | `backend` |
| Framework | Next.js | Other (funcție Python, `server.py` / `app`) |
| Install | `yarn install --frozen-lockfile` | automat din `requirements.txt` |
| Build | `yarn build` | — |
| Node / Python | node >= 22 | Python 3.11+ |
| Config | `next.config.mjs` (rewrites `/api/*` → `BACKEND_URL`) | `backend/vercel.json` (maxDuration 60, excludeFiles, cron) |

Variabile (doar nume):
- web: `BACKEND_URL` (URL-ul `propmanage-api`), opțional `NEXT_PUBLIC_BACKEND_URL` (gol = same-origin prin rewrites).
- api: `SUPABASE_DB_URL` (pooler, port 6543), `PG_SCHEMA` (implicit `app`), `CRON_SECRET`, `CORS_ORIGINS`, cheile Supabase/Storage existente, `SMOKE_ADMIN_PASSWORD` (doar CI), cheile de e-mail/Stripe/AI existente.
- api, **nu se setează pe Vercel**: `HH_UPLOAD_DIR`, `DT_UPLOAD_DIR`, `BACKUP_DIR` (discul e doar `/tmp`).
- Opționale api: `PG_POOL_MAX` (implicit 2), `PG_COMMAND_TIMEOUT` (55), `PG_CONNECT_TIMEOUT` (10), `SCHEDULER_PROFILE` (full/lite), `CRON_TICK_BUDGET_S` (50), `SUPABASE_BACKUP_BUCKET` (`propmanage-backups`), `PUBLIC_RATE_LIMIT_PER_MIN` (120).

## Feature flags (implicit OFF)
`ENABLE_BLENDER`, `ENABLE_PLAYWRIGHT_QA`, `ENABLE_RESOURCE_MONITOR`, `ENABLE_WEBSOCKET_CHAT`. OFF: funcțiile respective nu se încarcă, endpoint-urile răspund „dezactivat”, chatul folosește polling REST. Dependențele lor sunt în `requirements-optional.txt`.

## Dependențe / mărime bundle
`requirements.txt` (runtime) / `requirements-dev.txt` (teste) / `requirements-optional.txt` (3D, Playwright, psutil, video, PDF→imagine). Venv: ~1042 MB → ~337 MB (incl. pip/setuptools), sub limita de 500 MB. Verificarea reală se face la primul build Vercel.

## Cron (înlocuiește APScheduler)
- `vercel.json`: `GET /api/internal/cron/tick` la `*/10 * * * *`, cu `Authorization: Bearer $CRON_SECRET` (503 fără secret, 401 token greșit).
- Tick-ul rulează joburile scadente (aceleași funcții ca în APScheduler, registrul `register_jobs()`), secvențial, în bugetul de 50 s; starea per job în `db.cron_state`, jurnal și în `agent_runs`.
- Profil `lite`: joburile neesențiale sunt oprite.
- Cron rulează doar pe deployment-uri **production**; frecvența `*/10` cere Vercel Pro; Deployment Protection nu trebuie să blocheze `/api/internal/cron/*` (altfel 401).
- Scheduler-ul nu pornește niciodată pe Vercel.

## Startup și DB
- Startup greu doar la cerere: `POST /api/admin/bootstrap` (admin) sau `RUN_STARTUP_TASKS=true`; local: `scripts/bootstrap_db.py`.
- Pooler Supabase în **modul tranzacție (6543)** pe Vercel: fiecare invocare poate lua altă conexiune, iar 5432 (sesiune) ar epuiza rapid limita. `pgmongo` e compatibil: `statement_cache_size=0`, doar `conn.transaction()` și `pg_advisory_xact_lock`, fără LISTEN / tabele temporare. Pool 2, `min_size=0`, timeouturi scurte. Local: 5432.

## Decizii
- **Knowledge Center**: snapshot din repo (`memory/`, `docs/`) inclus la build, nu citit de pe disc scriibil.
- **Backup**: în bucket privat Supabase `propmanage-backups` (**de creat manual**), retenție 7 zilnice / 3 lunare, descărcare admin din bucket. Atașamentele de backup pe e-mail rămân limitate la 15 MB.

## Ce nu merge / riscuri pe Vercel
- WebSocket: indisponibil (chat prin polling REST).
- Rate limit public (`rate_limit.py`) în memorie, per instanță, pierdut la cold start: best-effort; pentru limitare strictă, Vercel Firewall.
- `agent_journal` (listener APScheduler) nu se atașează; jurnalul vine din `cron_state` / `agent_runs`.
- Durata funcției max 60 s; joburile lungi trebuie împărțite.
- Rewrite-ul `/uploads/*` nu are efect (fără disc persistent); fișierele sunt în Supabase Storage.
- Stare în memorie persistată deja în DB: `event_bus` (`activity_events`), `ai_session_store` (`ai_sessions`).

## De validat
- Textele legale (termeni, confidențialitate) au rămas neschimbate; de validat de Daniel/jurist.
- Artefacte CRA rămase în `frontend/public` (`static/css`, `static/media`, `_redirects`, `asset-manifest.json`, `sw.js`): neșterse, în așteptarea aprobării.

## Datorie tehnică
~40 teste vechi (anterioare migrării) eșuează independent de Faza 4; de reparat separat. `ux-preview` păstrat.

## Redenumire modul local (f7)
Modulul local `pm_supabase_auth` (fost `supabase_auth`) a fost redenumit pentru că pachetul pip `supabase-auth` (adus de `supabase`) îl umbrea pe Vercel: site-packages vine înaintea folderului funcției în `sys.path`, deci `import supabase_auth` încărca pachetul pip (fără `verify_token`) și login-ul dădea 500. Importul rămâne `import pm_supabase_auth as supabase_auth` în `deps.py` și `routes/auth.py`.
