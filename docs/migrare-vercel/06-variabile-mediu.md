# Variabile de mediu (inventar generat din cod, Faza 6)

Doar NUME; valorile se pun direct în Vercel (Project → Settings → Environment Variables), nu în repo. Proiecte Vercel: `propmanage-api` (FastAPI, `backend/`) și `propmanage-web` (Next.js, `frontend/`).
Legendă: **O** obligatorie, **opț** opțională (are implicit), **mig** doar la migrarea datelor, **test** doar teste.
Surse: din `os.environ`/`os.getenv` (backend) și `process.env` (frontend). Variabilele `NEXT_PUBLIC_*` se citesc la BUILD (setate înainte de deploy; schimbarea cere redeploy).

## propmanage-api

| Nume | Tip | Sursa valorii | Note |
|---|---|---|---|
| `SUPABASE_URL` | O | Supabase → Settings → API | URL proiect |
| `SUPABASE_PUBLISHABLE_KEY` | O | Supabase → API keys | cheia publică (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | O | Supabase → API keys | secretă (`sb_secret_…`), doar server |
| `SUPABASE_DB_URL` | O | Supabase → Connect | pooler tranzacție (port 6543); fără prepared statements (deja tratat) |
| `SUPABASE_STORAGE_BUCKET` | O | Supabase Storage | bucket media |
| `SUPABASE_BACKUP_BUCKET` | opț | Supabase Storage | implicit `propmanage-backups` |
| `PG_SCHEMA` | O | stabilit | `app` în producție (niciodată `app_test`) |
| `PG_POOL_MAX` | opț | stabilit | mic pe serverless (ex. 3–5) |
| `PG_CONNECT_TIMEOUT`, `PG_COMMAND_TIMEOUT` | opț | stabilit | secunde |
| `JWT_SECRET` | O | generată (≥32 caractere aleatoare) | schimbarea invalidează sesiunile |
| `COOKIE_DOMAIN` | O (SSO) | stabilit | `.propmanage.ro` (gol = cookie host-only) |
| `COOKIE_SECURE` | O | stabilit | `true` |
| `COOKIE_SAMESITE` | opț | stabilit | `lax` |
| `CORS_ORIGINS` | opț | stabilit | listă separată prin virgulă |
| `CORS_ORIGIN_REGEX` | opț | stabilit | implicit acoperă `*.propmanage.ro/.io` și localhost |
| `APP_URL`, `FRONTEND_URL`, `PUBLIC_APP_URL`, `APP_PUBLIC_URL`, `FRONTEND_PUBLIC_URL` | O (cel puțin `APP_URL`/`FRONTEND_URL`) | stabilit | `https://propmanage.ro`; folosite la linkuri din emailuri/sitemap |
| `RADACINI_PUBLIC_URL` | opț | stabilit | implicit `https://radacini.propmanage.ro` |
| `ADMIN_EMAILS` | O | stabilit | emailuri admin, separate prin virgulă |
| `ADMIN_EMAIL`, `ADMIN_NOTIFICATION_EMAILS`, `ADMIN_NOTIFY_EMAIL` | opț | stabilit | destinatari notificări |
| `OWNER_EMAIL` | O | stabilit | proprietar/super-admin |
| `ADMIN_PASSWORD`, `SEED_ADMIN_PASSWORD` | doar-migrare | generată | parola contului admin la seed/bootstrap; scoate-le după |
| `SEED_DEMO_DATA` | opț | stabilit | **NU** `true` în producție (creează conturi demo) |
| `DEMO_MASTER_CODE` | opț | generată | cod demo; nesetat în producție |
| `ANTHROPIC_API_KEY` | O (funcții AI) | Anthropic Console | fără ea AI-ul răspunde 503 |
| `GEMINI_API_KEY` | opț | Google AI Studio | |
| `STRIPE_API_KEY` | O (plăți) | Stripe | `sk_live_…` doar în producție |
| `STRIPE_WEBHOOK_SECRET` | O (plăți) | Stripe → Webhooks | `whsec_…`; endpoint pe `propmanage-api` |
| `RESEND_API_KEY` | O (email) | Resend | |
| `SENDER_EMAIL` | O (email) | Resend | domeniu verificat pentru ambele branduri |
| `SENDGRID_API_KEY`, `SENDGRID_SENDER` | opț | SendGrid | cale veche de email; neobligatorii |
| `SUPPORT_EMAIL`, `SUPPORT_CONTACT_EMAIL`, `DPO_EMAIL` | opț | stabilit | texte legale/contact |
| `COMPANY_LEGAL_NAME`, `COMPANY_ADDRESS`, `COMPANY_REGISTRY` | opț | stabilit | date firmă în documente legale |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY_PEM`, `VAPID_CLAIM_EMAIL` | O (push) | generate (web-push VAPID) | cheia privată PEM, multi-linie |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | opț | Google Cloud Console | login Google direct (calea Supabase nu le cere) |
| `GSC_SERVICE_ACCOUNT_JSON` | opț | Google Cloud | cont de serviciu Search Console (JSON) |
| `GSC_PROPERTY` | opț | Search Console | |
| `GSC_OAUTH_REDIRECT_URI` | opț | stabilit | implicit `https://propmanage.ro/api/admin/seo/gsc/oauth/callback` |
| `OAUTHLIB_RELAX_TOKEN_SCOPE` | opț | stabilit | `1` dacă Google întoarce scope-uri extinse |
| `GOOGLE_MAPS_ENABLED` | opț | stabilit | `true`/`false` |
| `GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_SERVER_API_KEY` | opț | Google Cloud | restricționate pe domeniu / IP |
| `CLOUDCONVERT_API_KEY`, `CLOUDCONVERT_BASE_URL` | opț | CloudConvert | conversii 3D |
| `CRON_SECRET` | O | generată | autentifică `/api/internal/cron/tick` (Vercel Cron trimite `Authorization: Bearer`) |
| `CRON_TICK_BUDGET_S` | opț | stabilit | buget secunde/tick (implicit 50; cu `maxDuration` 300 se poate crește) |
| `CRON_FIRST_WINDOW_MIN` | opț | stabilit | fereastra primului rulaj |
| `SCHEDULER_PROFILE`, `SCHEDULER_ENABLED` | opț | stabilit | pe Vercel schedulerul intern nu rulează; joburile merg prin cron |
| `RUN_STARTUP_TASKS` | opț | stabilit | pe Vercel implicit sărit; `true` doar la bootstrap controlat |
| `VERCEL` | automat | Vercel | setată de platformă |
| `KC_PROJECT_ROOT`, `KC_DOCS_ROOT`, `KC_MEMORY_ROOT` | opț | stabilit | rădăcini documentație internă |
| `ENABLE_BLENDER`, `ENABLE_PLAYWRIGHT_QA`, `ENABLE_RESOURCE_MONITOR`, `ENABLE_WEBSOCKET_CHAT` | opț | stabilit | `false` pe serverless |
| `PLAYWRIGHT_BROWSERS_PATH`, `RESOURCE_ALERT_CPU_PCT`, `RESOURCE_ALERT_MEM_PCT` | opț | stabilit | nefolosite pe Vercel |
| `RADACINI_ENABLED` | O | stabilit | `true` |
| `RADACINI_ALLOWED_EMAILS` | O la lansare | stabilit | **recomandat: `danieligna1@gmail.com`** (beta închisă); goală = deschis oricui |
| `RADACINI_MARK_DEMO` | opț | stabilit | `false` în producție |
| `RADACINI_PUBLIC_RATE_LIMIT_PER_MIN`, `PUBLIC_RATE_LIMIT_PER_MIN` | opț | stabilit | rate limit public |
| `RADACINI_RATE_LIMIT_PROXY_HOPS` | opț | stabilit | nr. proxy-uri de încredere pentru IP (Vercel: 1) |
| `RELEASE_GATE_WEBHOOK_URL`, `RELEASE_GATE_SLACK_WEBHOOK_URL`, `RELEASE_GATE_DISCORD_WEBHOOK_URL` | opț | Slack/Discord | notificări release |
| `FEATURE_VERIFIED_ESTATE`, `VE_COMMISSION_PCT`, `VE_PRICE_AUDIT_RON`, `VE_PRICE_TWIN_RON` | opț | stabilit | parametri „Imobile verificate” |
| `APP_VERSION`, `BACKUP_DIR`, `PREVIEW_API`, `PREVIEW_PUBLIC_URL` | opț | stabilit | informative / dev |
| `BACKEND_URL` | opț | stabilit | folosit în scripturi/teste interne |
| `MONGO_URL`, `DB_NAME` | învechit | — | rămase din versiunea Mongo (Emergent); nu se setează |

## propmanage-web

| Nume | Tip | Sursa valorii | Note |
|---|---|---|---|
| `BACKEND_URL` | O | URL `propmanage-api` | țintă pentru rewrites `/api/*`, `/uploads/*` (build) |
| `NEXT_PUBLIC_BACKEND_URL` | opț | stabilit | gol = same-origin (recomandat, cookie-uri comune) |
| `NEXT_PUBLIC_SUPABASE_URL` | O | Supabase | |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | O | Supabase | cheia publică |
| `NEXT_PUBLIC_SUPABASE_GOOGLE` | opț | stabilit | `true` = login Google prin Supabase |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | opț | Google Cloud | doar pe calea Google directă |
| `NEXT_PUBLIC_ENABLE_WEBSOCKET_CHAT` | opț | stabilit | `false` pe Vercel |
| `NEXT_PUBLIC_RADACINI_ENABLED` | O | stabilit | `true` |
| `NEXT_PUBLIC_RADACINI_URL` | O | stabilit | `https://radacini.propmanage.ro` |
| `NEXT_PUBLIC_MAIN_URL` | O | stabilit | `https://propmanage.ro` |
| `NEXT_PUBLIC_RADACINI_TILE_URL`, `NEXT_PUBLIC_RADACINI_TILE_ATTRIBUTION` | opț | furnizor hărți | implicit OSM |
| `RADACINI_HOST` | O | stabilit | `radacini.propmanage.ro` (citit de `proxy.js`) |
| `MAIN_HOSTS` | O | stabilit | `propmanage.ro,www.propmanage.ro` |
| `NEXT_DIST_DIR` | doar-dev | — | director de build alternativ local |
| `REACT_APP_BACKEND_URL` | învechit | — | compatibilitate CRA; nefolosit în producție |
| `NODE_ENV` | automat | Next/Vercel | |

## Doar la migrarea datelor
- `EMERGENT_LLM_KEY` — `backend/supabase_migration/copy_objects.py` (copiere obiecte media din sursa veche). Nu se pune în Vercel; se exportă local în shell, la rularea scriptului.
- Supabase: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_URL`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_BACKUP_BUCKET` (aceleași ca la API).

## Doar teste (nu se setează în Vercel)
- Izolare: `REACT_APP_BACKEND_URL=http://localhost:8002`, `SUPABASE_DB_URL` doar pe `localhost:54329`, `PG_SCHEMA=app_test` (vezi `backend/tests/TEST_ENVIRONMENT.md`).
- Pentru conturile demo din suită: `SEED_DEMO_DATA=true` pe serverul de test (după golirea schemei `app_test`, așteaptă ~1 min ca seed-ul de fundal să termine).
- `SMOKE_TEST_BASE_URL`, `SMOKE_TEST_EMAIL`, `SMOKE_TEST_PASSWORD`, `SMOKE_ADMIN_EMAIL`, `SMOKE_ADMIN_PASSWORD`, `SMOKE_CLIENT_EMAIL`, `SMOKE_CLIENT_PASSWORD`, `SMOKE_SPECIALIST_EMAIL`, `SMOKE_SPECIALIST_PASSWORD`, `SMOKE_OPERATOR_EMAIL`, `SMOKE_OPERATOR_PASSWORD`.
- `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`, `RADACINI_TEST_STORAGE`, `PREVIEW_API`.

## Valori recomandate la lansare (pe scurt)
`COOKIE_DOMAIN=.propmanage.ro`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`, `RADACINI_ENABLED=true`, `RADACINI_ALLOWED_EMAILS=danieligna1@gmail.com`, `RADACINI_MARK_DEMO=false`, `SEED_DEMO_DATA` nesetat, `PG_SCHEMA=app`.

## Lot P0 (siguranță) — variabile și comportament nou
| Variabilă | Unde | Efect |
|---|---|---|
| `JWT_SECRET` | api | **obligatoriu**; lipsa = eroare clară la pornire (fără valoare implicită) |
| `STRIPE_API_KEY` | api | cheie reală (`sk_test_…`/`sk_live_…`, nu placeholder). Fără ea, wallet/escrow/checkout răspund 503 „Plățile nu sunt disponibile momentan” (fail-closed); UI arată „în curând” + listă de așteptare |
| `ALLOW_DEMO_STRIPE` | doar local/test | `true` activează plățile simulate (demo). **Nu se setează pe Vercel** |
| `AUTH_RATE_LIMIT_PER_MIN` | api | limită in-memory pe IP pentru `/api/auth/*` (implicit 10; best-effort per instanță pe Vercel). În teste se ridică |
| `TRUST_PROXY_HEADERS` | api | IP-ul clientului din `X-Forwarded-For` (pe Vercel se detectează automat) |
| `COOKIE_SAMESITE` | api | implicit `lax` (era `none`); pentru cookie cross-site setează explicit |
| `SEED_DEMO_DATA` | api | seed demo/sub-admini doar cu `true` |
| `SEED_ADMIN_PASSWORD` | api | fără ea, contul admin nu se creează/atinge (nicio parolă fixă în cod) |
| `SEED_RESET_PASSWORDS` | api | `true` resetează parolele conturilor seed (implicit doar în demo) |
| `SENDER_EMAIL` | api | implicit `PropManage <noreply@propmanage.ro>`; fără `RESEND_API_KEY` emailul NU e raportat ca trimis |

**CSRF:** mutațiile autentificate (non-admin) cu cookie cer `Origin` din lista permisă. Pe preview Vercel, hostul web (`*.vercel.app`) trebuie să fie în `CORS_ORIGINS` sau să se potrivească `CORS_ORIGIN_REGEX`, altfel primești 403.
**Listă de așteptare plăți:** `POST /api/public/payments-waitlist` (colecția `payments_waitlist`: email, `consent_at`, fără duplicate).
