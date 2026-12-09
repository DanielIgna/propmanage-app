# Faza 5 — Rădăcini pe subdomeniu (`radacini.propmanage.ro`)

Același cod, același deployment (`propmanage-web`), aceeași DB. Rădăcini iese public pe subdomeniu, cu conturi comune cu PropManage (SSO prin cookie pe `.propmanage.ro`). Nimic nu e deployat sau configurat extern.

## Proxy pe host (`frontend/proxy.js`, Next 16)
Activ doar cu `NEXT_PUBLIC_RADACINI_ENABLED=true` și `RADACINI_HOST` setat.

| Host | Cale | Acțiune |
|---|---|---|
| Rădăcini | `/` | 307 → `/radacini` (+ query) |
| Rădăcini | `/radacini*`, `/api`, `/uploads`, `/auth/callback`, `/_next`, `/sw.js`, `/favicon*`, `/.well-known` | trece |
| Rădăcini | `/robots.txt` | `Disallow: /` (beta închisă) |
| Rădăcini | `/sitemap*` | 404 (sitemap-urile PropManage nu se servesc aici) |
| Rădăcini | orice altă cale (ex. `/login`, `/terms`) | 307 → `https://<MAIN_HOSTS[0]><cale+query>` |
| principal | `/radacini`, `/radacini/*` | 301 → `https://radacini.propmanage.ro<cale+query>` |
| principal | restul | neatins |

`Location` se setează explicit absolut (în dev Next îl face relativ când host-ul țintă are același hostname de bază → buclă). Testat local cu `radacini.localhost:3010` / `main.localhost:3010` (nu e nevoie de `/etc/hosts`). `curl -H "Host: …"` NU e suficient în dev; se folosește hostul real `*.localhost`.

## Variabile noi (doar nume; valoare recomandată prod)
- web: `RADACINI_HOST=radacini.propmanage.ro`, `MAIN_HOSTS=propmanage.ro,www.propmanage.ro`, `NEXT_PUBLIC_RADACINI_ENABLED=true`, `NEXT_PUBLIC_RADACINI_URL=https://radacini.propmanage.ro`, `NEXT_PUBLIC_MAIN_URL=https://propmanage.ro`.
- api: `COOKIE_DOMAIN=.propmanage.ro`, `COOKIE_SAMESITE=lax`, `COOKIE_SECURE=true`, `RADACINI_PUBLIC_URL=https://radacini.propmanage.ro` (implicit tot această valoare), `RADACINI_ENABLED=true`, `RADACINI_ALLOWED_EMAILS` (vezi mai jos), `RADACINI_MARK_DEMO=false`.
- Local: `radacini.localhost:3000`, `COOKIE_DOMAIN` gol.

## Sesiune / SSO
- Sesiunea reală = cookie-urile httpOnly `access_token` / `refresh_token` setate de backend; `axios.withCredentials` și API-ul same-origin prin rewrites `/api/*`. Sesiunea Supabase din localStorage doar adaugă Bearer (per-origin; pe subdomeniu lipsește, dar cookie-ul comun acoperă).
- Cu `COOKIE_DOMAIN` setat, cookie-urile (`access_token`, `refresh_token`, `admin_access_token`, cele de impersonare) se setează cu `Domain=.propmanage.ro`; ștergerea folosește același domain și șterge și varianta host-only veche.
- `pm_session_hint` (localStorage) lipsea pe subdomeniu → `AuthProvider` sondează acum `/auth/me` pe origin-ul Rădăcini fără hint, iar după succes îl setează.
- Fără `COOKIE_DOMAIN` comportamentul vechi (host-only) rămâne.

## Login Google
`Login.jsx` și `Auth.jsx` folosesc deja `window.location.origin + "/auth/callback"`; `/auth/callback` e permis de proxy. După callback, pe origin-ul Rădăcini destinația implicită e `/radacini` (nu panoul de rol).

## CORS
Regex-ul implicit (`*.propmanage.ro/.io`) și garda CSRF (sufix `propmanage.ro`) acoperă deja subdomeniul; cu rewrites same-origin CORS nici nu intervine. Nicio modificare de cod.

## PWA
Manifest `start_url=/radacini`, `scope=/radacini`; `PwaHead` nu conține referințe PropManage. `sw.js` (push) păstrat.

## Flaguri / beta
- `RADACINI_ENABLED` (citit la pornire): oprit → toate `/api/radacini/*` dau 404 (verificat local); pornit → `GET /api/radacini/meta` 200.
- `RADACINI_ALLOWED_EMAILS`: goală = deschis oricui are cont; setată = doar acele emailuri + super-admin + impersonare (alții primesc 403 `beta_closed`); `/health`, `/meta`, `/legal/documents`, `/operator` rămân deschise.
- `RADACINI_MARK_DEMO=false` în producție.

## De configurat extern (de către Daniel)
1. Supabase Auth → URL Configuration: Site URL; Redirect URLs: `https://propmanage.ro/**`, `https://www.propmanage.ro/**`, `https://radacini.propmanage.ro/**`, `http://localhost:3000/**`, preview-uri Vercel.
2. Google Cloud Console: redirect URI `https://<ref>.supabase.co/auth/v1/callback`; Authorized JavaScript origins: ambele domenii.
3. `GSC_OAUTH_REDIRECT_URI` (implicit `https://propmanage.ro/api/admin/seo/gsc/oauth/callback`, rută în `backend/routes/admin_seo.py`) — rămâne pe domeniul principal.
4. Resend: domeniul expeditorului (`SENDER_EMAIL`) verificat pentru ambele branduri.
5. DNS: `radacini` (CNAME către Vercel) + domeniul adăugat în proiectul `propmanage-web`.

## Limitare: adresa cu prefix
URL-urile Rădăcini rămân `radacini.propmanage.ro/radacini/...`. Adresa curată (fără prefix) cere rescrierea a ~290 apariții hardcodate ale `/radacini` din `frontend/src/apps/radacini` (rute, linkuri, `navigate`, manifest, notificări backend) sau un rewrite în proxy (`/x` → `/radacini/x`) plus basename în router. Estimare: 1–2 zile cu rewrite în proxy + teste; nu e implementat.

## Observații
- `frontend/public/_headers` (format Netlify/Cloudflare) rămâne; pe Vercel nu are efect.
- Teste: `pytest` pe fișierele `*radacini*` + `test_f5_cookie_domain.py` (schema `app_test`). Există reziduuri de date de test în `app_test` care pot face să pice `test_radacini_reports` / `test_radacini_s4` la rulări repetate.
