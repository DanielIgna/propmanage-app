# GitHub Actions Setup

Codul trăiește în `DanielIgna/propmanage-app` (GitHub). Vercel (`propmanage-web`, `propmanage-api`) face deploy din acest repo; baza de date și stocarea sunt pe Supabase. Nu există mirror către alt repo.

## Smoke test (`.github/workflows/smoke-test.yml`)

Rulează un test end-to-end rapid (~90 s) pe un URL de preview, înainte de producție.

### Configurare (repo → Settings → Secrets and variables → Actions)

**Variables**
| Nume | Valoare | Implicit |
|---|---|---|
| `SMOKE_BASE_URL` | URL-ul de preview/staging (Vercel) | _obligatoriu, fără implicit_ |
| `SMOKE_ADMIN_EMAIL` | email-ul contului admin demo | `admin@propmanage.io` |

**Secrets**
| Nume | Valoare |
|---|---|
| `SMOKE_ADMIN_PASSWORD` | parola contului admin de test (fără implicit) |

Dacă secretul `SMOKE_ADMIN_PASSWORD` lipsește, pasul de smoke test este sărit și jobul afișează un avertisment clar. Nu folosi parola admin reală de producție; folosește un cont demo separat.

### Triggere
- Pull Request spre `main`/`master`
- Push în `main`/`master`
- Manual (Actions → Run workflow)

### Pași
1. Checkout, Python 3.11, Playwright + Chromium
2. Verificare secret
3. `python backend/tests/test_dashboards_smoke.py`
4. Log-uri ca artifact dacă eșuează

## Troubleshooting
- „Failed to login as admin": verifică `SMOKE_ADMIN_PASSWORD` și că `SMOKE_BASE_URL` e URL-ul corect.
- Rulare contra producției: setează `SMOKE_BASE_URL` la domeniul public; recomandat doar manual (`workflow_dispatch`).
- Profile specifice: editează `PROFILES` în `test_dashboards_smoke.py`.
