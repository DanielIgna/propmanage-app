# Migrare Vercel + Supabase — Faza 3: reziduuri Emergent

Data: 2026-12-09. Branch `migrare-vercel`. Commit-uri locale `migrare(f3): …`, fără push.

## 1. Ce a fost înlocuit
- **LLM:** `emergentintegrations` eliminat din cod; `llm_chat.py` (Anthropic/Gemini) cu `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`. `content_factory` migrat; healthcheck-ul valida greșit prefixul `sk-emergent-` (reparat la `sk-ant-`).
- **Plăți:** `stripe_checkout.py` (SDK oficial); sentinela de cheie demo `sk_test_demo` (`sk_test_emergent` rămâne doar ca valoare legacy acceptată).
- **Stocare:** etichete și texte „Supabase Storage”; `storage_client.py` era deja pe Supabase.
- **Login Google:** texte/comentarii fără Emergent; fluxul rămâne Supabase (`NEXT_PUBLIC_SUPABASE_GOOGLE`) sau OAuth direct, plus GSC separat.
- **CI:** `mirror-to-app.yml` șters (`git rm`); `smoke-test.yml` fără URL Emergent implicit (`vars.SMOKE_BASE_URL`).
- **Teste/poartă:** `isolation_gate.py` acceptă doar Postgres local `localhost:54329` + `PG_SCHEMA=app_test`; `conftest.py` refuză blocanții doar dacă sunt selectați explicit (pytest 8 îi evalua și pe cei nerelevanți).
- **pgmongo:** `index_information` repară numele (fără prefix de colecție), cheile compuse și `sparse` (altfel backup/restaurare producea indecși greșiți). Verificate pe `app_test`: `create_index(unique)`, `$group`, `$unwind`, `$count` — test în `tests/test_pgmongo_indexes.py`.
- **Sitemap:** `frontend/public/sitemap.xml` listează acum și marketplace, specialists, estate.

## 2. Inventar reziduuri (grupat)

### (1) Cod executabil
| Loc | Rămas | Motiv |
|---|---|---|
| `backend/supabase_migration/copy_objects.py` | `EMERGENT_LLM_KEY`, URL `integrations.emergentagent.com/objstore` | Intenționat: citește stocarea veche la migrarea datelor. |
| `backend/import_mongo_dump.py`, `externalize_media.py` | referințe Emergent | Intenționat: migrare date (neatinse). |
| `backend/llm_chat.py:1`, `stripe_checkout.py:1` | docstring „replaces emergentintegrations” | Informativ. |
| `backend/qa_content_audit.py:59` | regex „emergent llm key” | Detector de texte interzise. |
| `sk_test_emergent` | tuple legacy în `payments.py`, `wallet.py` etc. | Compatibilitate chei vechi. |
| `emergent.chat.inject` (`AdminTodoBoard.jsx`) | nume de mesaj postMessage | Nume legacy; fără efect fără agent extern. |
| `generate_emergent_prompt` | nume de funcții/API | Compatibilitate API. |

### (2) Texte vizibile utilizatorului/adminului
- `AdminDocumentation.jsx:266, 329` — procedură istorică cu `phased-document.emergent.host` (de rescris/șters, decizie Daniel). Rândul 678 corectat (`ANTHROPIC_API_KEY`).
- `LegalPages.jsx:60`, `routes/gdpr.py` — furnizori declarați: „Anthropic / Google (Gemini)” (de validat juridic, vezi §4).
- `FutureIdeasVault.jsx`, `futureIdeas.js`, câmpuri `emergent_credits_*` (`knowledge_*`, `routes/future_ideas.py`) — date istorice.

### (3) Documentație / Knowledge Center / istoric
- `backend/docs_content.py` — arhitectura actualizată; FAQ/istoric (rollback Emergent) păstrat.
- `knowledge_reconciliation.py:162` — etichetă istorică de commit.
- `deployer-agent-docs/RCA_*.MD`, `.github/GITHUB_ACTIONS_SETUP.md` (rânduri 25, 50, 66: remote `emergent`, „Save to GitHub”).
- `.gitconfig` din rădăcină (`email = github@emergent.sh`), `index.html` + `static/js/*` (artefacte CRA comise în rădăcină).
- ~40 teste vechi cu fallback `phased-document`/`/app/...env` (poarta le blochează la rulare completă; migrare treptată).

### (4) CI
- `smoke-test.yml`: implicit `'Admin123!'` pentru parola admin demo (de scos).
- `SMOKE_BASE_URL` trebuie setată ca variabilă GitHub (fără implicit).

## 3. Variabile de mediu (nume)
`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_DB_URL`, `PG_SCHEMA`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GSC_OAUTH_REDIRECT_URI`, `NEXT_PUBLIC_SUPABASE_GOOGLE`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `SMOKE_BASE_URL` (variabilă GitHub). `EMERGENT_LLM_KEY` doar pentru `copy_objects.py`.

Redirect URI-uri Google: (a) login prin Supabase: `https://<proiect>.supabase.co/auth/v1/callback` în clientul OAuth, plus Site URL și redirect `/auth/callback` al aplicației în Supabase; (b) Search Console, separat: valoarea `GSC_OAUTH_REDIRECT_URI` adăugată în clientul OAuth Google.

## 4. Decizii pentru Daniel
1. Texte juridice: lista furnizorilor (Anthropic, Google/Gemini, Supabase, Vercel, Resend, Stripe) de validat în `LegalPages.jsx` și `gdpr.py`.
2. `.gitconfig` cu email Emergent și artefactele CRA din rădăcină: ștergem?
3. Parola implicită demo din `smoke-test.yml`.
4. `ux-preview`: 70 imagini, 2,9 MB, nereferite din cod — păstrate (de decis dacă le ștergem).
5. Câmpurile `emergent_credits_*` și textele istorice din `AdminDocumentation.jsx` (rândurile 266, 329).
6. `resource_monitor`: neînregistrat; în faza 4 sub `ENABLE_RESOURCE_MONITOR` (implicit oprit).
7. Fișierele Railway: se tratează în faza 4.

## 5. Verificări
- `rg` final (pct. 11): doar `copy_objects.py`, docstring-uri `llm_chat`/`stripe_checkout`, etichetă istorică, `AdminDocumentation.jsx` 266/329 (+ `docs_content.py`, exclus).
- `compileall backend`: OK. `yarn build`: OK.
- Teste atinse pe `app_test` (Postgres local :54329): `test_content_factory_iter232`, `test_phase10`, `test_autonomy_engine`, `test_phase76_auto_match_schedule`, `test_pgmongo_indexes` → 56 trecute, 2 picate, 8 sărite. Cele 2 picate (`test_autonomy_engine::test_get_targets`, `test_put_targets_normalize_and_persist`) sunt teste vechi: codul cere acum 6 ponderi (inclusiv `human`), nu 5.
