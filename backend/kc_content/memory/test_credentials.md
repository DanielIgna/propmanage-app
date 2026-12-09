# PropManage Test Credentials

## Demo Accounts (Pre-seeded, idempotent)

| Role | Email | Password |
|------|-------|----------|
| Client | client@propmanage.io | Client123! |
| Specialist (HVAC, verified) | specialist@propmanage.io | Spec123! |
| Specialist (Plumbing, verified) | specialist2@propmanage.io | Spec123! |
| Admin | admin@propmanage.io | Admin123! |
| Founder / Owner (PREVIEW ONLY — prod folosește Google) | danieligna1@gmail.com | Founder2026!kc |
| Operator | operator@propmanage.io | Op123! |
| Franchise Admin (tenant: cluj) | franciza.cluj@propmanage.io | Franciza123! |

Notă Founder: Enterprise Knowledge Center (`/admin/knowledge-center`, API `/api/founder/knowledge/*`)
este vizibil DOAR pentru OWNER_EMAIL (danieligna1@gmail.com). Ceilalți admini primesc 403.

## Auth Endpoints
- POST /api/auth/login - Body: {email, password}
- POST /api/auth/register - Body: {email, password, name, role}
- POST /api/auth/logout
- GET /api/auth/me

## Test Flow
1. Login as client → see properties + requests
2. Login as specialist → see open requests, accept lead (pays 45 RON)
3. Login as admin → see stats, verify specialists
4. Login as operator → validate maintenance logs

Client starts with 5000 RON wallet + 250 tokens
Specialists start with 800 RON wallet, 4.9 rating, 24 reviews, VERIFIED tier
