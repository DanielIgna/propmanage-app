"""P0 siguranță: Stripe fail-closed, rate limit auth, email console, waitlist. Teste unitare, fără DB reală."""
import asyncio
import importlib
import os
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_DB_URL", "postgresql://u:p@localhost:1/x")
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402


def _mode(monkeypatch, key=None, allow=None):
    for k, v in (("STRIPE_API_KEY", key), ("ALLOW_DEMO_STRIPE", allow)):
        if v is None:
            monkeypatch.delenv(k, raising=False)
        else:
            monkeypatch.setenv(k, v)
    import stripe_mode
    return importlib.reload(stripe_mode)


def test_fara_cheie_fara_demo_plati_indisponibile(monkeypatch):
    m = _mode(monkeypatch)
    assert not m.PAYMENTS_AVAILABLE and not m.DEMO_STRIPE
    with pytest.raises(HTTPException) as e:
        m.require_payments("house_health")
    assert e.value.status_code == 503


def test_placeholder_nu_e_cheie_reala(monkeypatch):
    m = _mode(monkeypatch, key="sk_test_demo")
    assert not m.HAS_REAL_KEY and not m.PAYMENTS_AVAILABLE


def test_demo_doar_cu_flag_explicit(monkeypatch):
    m = _mode(monkeypatch, allow="true")
    assert m.DEMO_STRIPE and m.PAYMENTS_AVAILABLE


def test_cheie_reala_dezactiveaza_demo(monkeypatch):
    m = _mode(monkeypatch, key="sk_test_51AbCdEf", allow="true")
    assert m.HAS_REAL_KEY and not m.DEMO_STRIPE and m.PAYMENTS_AVAILABLE


def test_email_console_nu_raporteaza_succes(monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("SENDGRID_API_KEY", raising=False)
    import email_service
    email_service = importlib.reload(email_service)
    r = asyncio.run(email_service.send_email("a@b.ro", "t", "<p>x</p>"))
    assert r["ok"] is False
    assert "noreply@propmanage.ro" in email_service.SENDER_EMAIL


def _req(path, ip="1.2.3.4", xff=None, method="POST"):
    headers = [(b"x-forwarded-for", xff.encode())] if xff else []
    scope = {"type": "http", "method": method, "path": path, "headers": headers, "client": (ip, 1), "query_string": b""}
    from starlette.requests import Request
    return Request(scope)


def test_rate_limit_login_dupa_limita(monkeypatch):
    import rate_limit
    rate_limit = importlib.reload(rate_limit)

    async def nxt(_r):
        return types.SimpleNamespace(status_code=200)

    async def run():
        out = []
        for _ in range(rate_limit.AUTH_LIMIT + 2):
            out.append((await rate_limit.rate_limit_middleware(_req("/api/auth/login"), nxt)).status_code)
        return out

    codes = asyncio.run(run())
    assert codes[:rate_limit.AUTH_LIMIT] == [200] * rate_limit.AUTH_LIMIT
    assert codes[-1] == 429


def test_xff_ignorat_fara_proxy_de_incredere(monkeypatch):
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("TRUST_PROXY_HEADERS", raising=False)
    import rate_limit
    rate_limit = importlib.reload(rate_limit)
    assert rate_limit.client_ip(_req("/x", ip="9.9.9.9", xff="6.6.6.6")) == "9.9.9.9"
    monkeypatch.setenv("VERCEL", "1")
    rate_limit = importlib.reload(rate_limit)
    assert rate_limit.client_ip(_req("/x", ip="9.9.9.9", xff="6.6.6.6, 10.0.0.1")) == "6.6.6.6"


def test_waitlist_consimtamant_si_dedupe(monkeypatch):
    import routes.public as pub
    rows = []

    class Coll:
        async def find_one(self, q):
            return next((r for r in rows if r["email"] == q["email"]), None)

        async def insert_one(self, d):
            rows.append(d)

    monkeypatch.setattr(pub.db, "payments_waitlist", Coll(), raising=False)

    async def run():
        with pytest.raises(HTTPException):
            await pub.payments_waitlist({"email": "x@y.ro", "consent": False})
        with pytest.raises(HTTPException):
            await pub.payments_waitlist({"email": "invalid", "consent": True})
        a = await pub.payments_waitlist({"email": "X@Y.ro", "consent": True})
        b = await pub.payments_waitlist({"email": "x@y.ro", "consent": True})
        return a, b

    a, b = asyncio.run(run())
    assert a == {"ok": True} and b.get("deduped") and len(rows) == 1 and rows[0]["consent_at"]
