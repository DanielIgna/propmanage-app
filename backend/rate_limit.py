"""Rate limiting in-memory pentru endpoint-urile publice (TD-07, EO-026 Phase 1).

Pe Vercel (serverless) contorul `_hits` e per instanta de functie si se pierde la cold start,
deci limitarea este best-effort, nu globala. Pentru limitare stricta: Vercel Firewall / WAF rate limit.
"""
import os
import time
from collections import defaultdict, deque

from fastapi.responses import JSONResponse

PUBLIC_PREFIXES = ("/api/public/", "/api/p/", "/api/track", "/api/go/", "/api/marketplace/")
LIMIT = int(os.environ.get("PUBLIC_RATE_LIMIT_PER_MIN", "120"))
WINDOW = 60.0
AUTH_LIMITED = ("/api/auth/login", "/api/auth/register", "/api/auth/password/forgot")
AUTH_LIMIT = int(os.environ.get("AUTH_RATE_LIMIT_PER_MIN", "10"))
_hits = defaultdict(deque)
_auth_hits = defaultdict(deque)
_TRUST_XFF = bool(os.environ.get("VERCEL")) or os.environ.get("TRUST_PROXY_HEADERS", "").lower() == "true"


def client_ip(request) -> str:
    """IP real: pe Vercel primul hop din x-forwarded-for (pus de edge); altfel adresa conexiunii (XFF fals ignorat)."""
    if _TRUST_XFF:
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd.strip():
            return fwd.split(",")[0].strip()
    return request.client.host if request.client else "?"
_last_gc = time.time()


async def rate_limit_middleware(request, call_next):
    path = request.url.path.rstrip("/")
    if request.method == "POST" and path in AUTH_LIMITED:
        now = time.time()
        dq = _auth_hits[(client_ip(request), path)]
        while dq and now - dq[0] > WINDOW:
            dq.popleft()
        if len(dq) >= AUTH_LIMIT:
            return JSONResponse({"detail": "Prea multe încercări. Reîncearcă în 60 de secunde."},
                                status_code=429, headers={"Retry-After": "60"})
        dq.append(now)
        if len(_auth_hits) > 5000:
            for k in [k for k, v in list(_auth_hits.items()) if not v or now - v[-1] > WINDOW]:
                _auth_hits.pop(k, None)
    path = request.url.path
    if path.startswith(PUBLIC_PREFIXES):
        ip = client_ip(request)
        now = time.time()
        dq = _hits[ip]
        while dq and now - dq[0] > WINDOW:
            dq.popleft()
        if len(dq) >= LIMIT:
            return JSONResponse(
                {"detail": "Prea multe cereri. Încearcă din nou într-un minut."},
                status_code=429, headers={"Retry-After": "60"})
        dq.append(now)
        global _last_gc
        if now - _last_gc > 300:
            _last_gc = now
            for k in [k for k, v in list(_hits.items()) if not v]:
                _hits.pop(k, None)
    return await call_next(request)
