---
name: propmanage
description: Core rules, architecture map and resource IDs for the PropManage project (Next.js and FastAPI on Vercel, Supabase). Load for any PropManage code task; load propmanage-ssr / propmanage-db / propmanage-deploy only when that area is touched.
---

# PropManage — bază

## Reguli
- Română, scurt: ce s-a schimbat, ce s-a testat, ce rămâne. Nu pomeni site-ul live decât dacă ești întrebat.
- Fără commit/push/deploy fără să întrebi.

## Economie de tokeni
- Nu re-explora: harta și ID-urile de aici sunt sursa de adevăr; citește doar fișierele pe care le modifici.
- Căutări țintite (`rg -n`, `sed -n 'a,bp'`); nu citi integral `src/App.js`, `routes/*.py` (mii de linii).
- Ieșiri limitate (`| head`, `| tail -n 20`, doar erori); fără suite complete de teste, fără polling repetat.
- Apeluri de tool-uri independente în paralel; răspuns final 3–6 bullet-uri.

## Hartă
| Zonă | Unde | Skill detaliat |
|---|---|---|
| Frontend Next.js 16.3 (App Router), SPA React Router în `app/[...slug]`, ecrane `src/views/` | `frontend/` | `propmanage-ssr` |
| Backend FastAPI, rute `backend/routes/`, auth `deps.py`/`supabase_auth.py` | `backend/` | — |
| Date: Supabase Postgres (schema `app`, JSONB) prin `backend/pgmongo.py`; fișiere Supabase Storage | `backend/db.py`, `storage_client.py` | `propmanage-db` |
| AI `llm_chat.py` (Anthropic/Gemini), plăți `stripe_checkout.py` | `backend/` | — |
| Deploy Vercel (2 proiecte) | `backend/vercel.json`, `frontend/vercel.json`, `docs/migrare-vercel/` | `propmanage-deploy` |
| Knowledge Center: fișiere `memory/`, `docs/` | `routes/knowledge_center.py` | — |

## ID-uri și resurse
- GitHub `DanielIgna/propmanage-app`: `main` = sursa de deploy, branch de lucru `3D`.
- Supabase `nvkcxcquksdtodgikznc` (eu-west-1): schema `app`, bucket `propmanage-files`.
- Vercel: proiecte `propmanage-web` (Root `frontend`) si `propmanage-api` (Root `backend`). TODO: ID-uri proiect/team si URL-uri dupa creare.
- Local: backend `cd backend && ./venv/bin/python -m uvicorn server:app --port 8001`; frontend `cd frontend && yarn dev` (3000). Conturi demo: `backend/seed.py` (doar local). Mongo local oprit.
