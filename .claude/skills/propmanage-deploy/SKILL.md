---
name: propmanage-deploy
description: Deploy and verify PropManage - Vercel (frontend propmanage-web + backend propmanage-api) with Supabase. Invoke as /propmanage-deploy (asks before deploying). Use for build failures, env vars, cron, Vercel config.
---

# Deploy PropManage (intreaba inainte de deploy)

Detalii complete: `docs/migrare-vercel/04-vercel.md`.

## Frontend (Vercel `propmanage-web`, Root Directory `frontend`)
- Install `yarn install --frozen-lockfile`, Build `yarn build`. Next fixat 16.3.x.
- Env: `BACKEND_URL` (URL-ul `propmanage-api`), folosit de rewrites `/api/*`. Fara `_redirects` in `public/`.
- Verificare locala: `cd frontend && BACKEND_URL=http://localhost:8001 yarn build`.

## Backend (Vercel `propmanage-api`, Root Directory `backend`)
- Functie Python FastAPI (`server.py` / `app`), `vercel.json` in `backend/`, maxDuration 300 s (Pro, Fluid Compute; tick implicit 50 s, CRON_TICK_BUDGET_S), doar `/tmp` scriibil.
- Fara scheduler APScheduler: joburile ruleaza prin Vercel Cron `GET /api/internal/cron/tick` (Bearer `CRON_SECRET`, doar production, `*/10` cere Pro; Deployment Protection nu trebuie sa blocheze cron-ul).
- Startup greu doar la cerere: `POST /api/admin/bootstrap` (admin) sau `RUN_STARTUP_TASKS=true`.
- DB: `SUPABASE_DB_URL` pe pooler Supabase mod tranzactie (port 6543); pool 2 pe Vercel.
- Backup-uri: bucket privat Supabase `propmanage-backups` (se creeaza manual).
- Variabilele secrete le pune utilizatorul in Vercel (Settings -> Environment Variables); tu doar pe cele nesecrete. `CORS_ORIGINS` contine URL-ul frontend-ului.
- Nu seta `RESEND_API_KEY`/Stripe live fara acordul utilizatorului (cron-ul ruleaza pe date reale).
- Nu seta `HH_UPLOAD_DIR`/`DT_UPLOAD_DIR`/`BACKUP_DIR` pe Vercel.

## Reguli
- TODO: ID proiecte Vercel (`propmanage-web`, `propmanage-api`), URL-uri, team.
- Fara deploy/push/merge fara acordul utilizatorului.
