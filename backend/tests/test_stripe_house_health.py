"""Plăți House Health prin Stripe: promo code, webhook semnat, activare idempotentă, scope guard.

Stripe e complet simulat (monkeypatch pe SDK). Rulează pe baza de test izolată
(pm-test-pg, schema app_test) — vezi tests/TEST_ENVIRONMENT.md.
"""
import asyncio
import importlib
import os
import sys
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

from tests.isolation_gate import enforce_test_environment  # noqa: E402

enforce_test_environment()

import pytest  # noqa: E402
import stripe  # noqa: E402
from fastapi import HTTPException  # noqa: E402

FAKE_KEY = "sk_test_" + "x" * 24  # cheie falsă, nu atinge Stripe
FAKE_WHSEC = "whsec_fake_for_tests"


class Req:
    def __init__(self, body=b"{}", sig="t=1,v1=fake"):
        self._body = body
        self.headers = {"Stripe-Signature": sig, "origin": "http://localhost:3000"}
        self.base_url = "http://localhost:8002/"

    async def body(self):
        return self._body


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("STRIPE_API_KEY", FAKE_KEY)
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", FAKE_WHSEC)
    monkeypatch.delenv("ALLOW_DEMO_STRIPE", raising=False)
    monkeypatch.delenv("STRIPE_ENABLED_SCOPES", raising=False)
    import stripe_mode
    importlib.reload(stripe_mode)
    yield stripe_mode
    monkeypatch.undo()
    importlib.reload(stripe_mode)


def _session_obj(sid, *, paid=True, total=900, discount=0, promo=None):
    breakdown = {"discounts": [{"discount": {"promotion_code": promo}}] if promo else []}
    return {
        "id": sid, "object": "checkout.session", "currency": "eur",
        "status": "complete" if paid else "open",
        "payment_status": "paid" if paid else "unpaid",
        "amount_total": total, "amount_subtotal": total + discount,
        "total_details": {"amount_discount": discount, "breakdown": breakdown},
        "metadata": {"source": "house_health_checkout"},
    }


async def _seed_plan_and_user():
    from db import db
    uid = f"u-{uuid.uuid4().hex[:10]}"
    plan_id = f"plan-{uuid.uuid4().hex[:8]}"
    slug = f"basic-test-{uuid.uuid4().hex[:6]}"
    await db.hh_plans.insert_one({
        "id": plan_id, "slug": slug, "name": "Basic", "price_eur": 9.0,
        "currency": "EUR", "billing_period": "monthly", "active": True,
    })
    return {"id": uid, "email": f"{uid}@example.test"}, slug, plan_id


def _patch_create(monkeypatch, calls, sid):
    def fake_create(**kw):
        calls.append(kw)
        return SimpleNamespace(id=sid, url=f"https://checkout.stripe.test/{sid}")
    monkeypatch.setattr(stripe.checkout.Session, "create", staticmethod(fake_create))


# (a) + (e): checkout Basic cu promo code activ, URL întors, tranzacție salvată
def test_basic_checkout_allows_promo_and_saves_tx(env, monkeypatch):
    from routes import house_health_billing as hb
    calls = []
    sid = f"cs_test_{uuid.uuid4().hex}"
    _patch_create(monkeypatch, calls, sid)

    async def go():
        from db import db
        user, slug, plan_id = await _seed_plan_and_user()
        out = await hb.create_checkout_session(
            hb.CheckoutSessionIn(plan_slug=slug, origin_url="http://localhost:3000/"), Req(), user=user)
        tx = await db.payment_transactions.find_one({"session_id": sid})
        return out, tx, plan_id

    out, tx, plan_id = asyncio.run(go())
    assert out == {"url": f"https://checkout.stripe.test/{sid}", "session_id": sid}
    kw = calls[0]
    assert kw["allow_promotion_codes"] is True
    assert kw["locale"] == "ro"
    assert kw["mode"] == "payment"
    pd = kw["line_items"][0]["price_data"]
    assert pd["unit_amount"] == 900 and pd["currency"] == "eur"
    assert tx and tx["amount"] == 9.0 and tx["plan_id"] == plan_id
    assert tx["payment_status"] == "initiated" and tx["activated"] is False


# (b): semnătură greșită → 400, fără secret → 503
def test_webhook_bad_signature_400_and_missing_secret_503(env, monkeypatch):
    from routes import payments

    def bad(*a, **k):
        raise stripe.error.SignatureVerificationError("bad sig", "t=1,v1=fake")
    monkeypatch.setattr(stripe.Webhook, "construct_event", bad)
    with pytest.raises(HTTPException) as e:
        asyncio.run(payments.stripe_webhook(Req()))
    assert e.value.status_code == 400

    monkeypatch.delenv("STRIPE_WEBHOOK_SECRET")
    with pytest.raises(HTTPException) as e:
        asyncio.run(payments.stripe_webhook(Req()))
    assert e.value.status_code == 503


def test_webhook_ignores_other_events(env, monkeypatch):
    from routes import payments
    monkeypatch.setattr(stripe.Webhook, "construct_event", lambda *a, **k: {
        "id": "evt_other", "type": "invoice.paid", "data": {"object": {"object": "invoice"}}})
    out = asyncio.run(payments.stripe_webhook(Req()))
    assert out["ignored"] is True


# (c): același eveniment de 2 ori + polling simultan → o singură extindere de 30 de zile
def test_duplicate_event_and_polling_extend_once(env, monkeypatch):
    from routes import house_health_billing as hb
    from routes import payments
    sid = f"cs_test_{uuid.uuid4().hex}"
    _patch_create(monkeypatch, [], sid)
    monkeypatch.setattr(stripe.checkout.Session, "retrieve", staticmethod(
        lambda *a, **k: _session_obj(sid, total=720, discount=180, promo="promo_123")))
    monkeypatch.setattr(stripe.PromotionCode, "retrieve", staticmethod(
        lambda *a, **k: {"id": "promo_123", "code": "LANSARE20"}))
    evt_id = f"evt_{uuid.uuid4().hex}"
    monkeypatch.setattr(stripe.Webhook, "construct_event", lambda *a, **k: {
        "id": evt_id, "type": "checkout.session.completed",
        "data": {"object": _session_obj(sid)}})

    async def go():
        from db import db
        user, slug, _ = await _seed_plan_and_user()
        await hb.create_checkout_session(
            hb.CheckoutSessionIn(plan_slug=slug, origin_url="http://localhost:3000"), Req(), user=user)
        t0 = datetime.now(timezone.utc)
        results = await asyncio.gather(
            payments.stripe_webhook(Req()),
            payments.stripe_webhook(Req()),
            hb.checkout_status(sid, user=user),
            hb.checkout_status(sid, user=user),
        )
        again = await payments.stripe_webhook(Req())  # retrimitere după procesare
        sub = await db.hh_subscriptions.find_one({"user_id": user["id"]})
        tx = await db.payment_transactions.find_one({"session_id": sid})
        audits = await db.hh_audit_log.count_documents(
            {"session_id": sid, "action": "subscription_activated"})
        evt = await db.stripe_events.find_one({"_id": evt_id})
        return t0, results, again, sub, tx, audits, evt

    t0, results, again, sub, tx, audits, evt = asyncio.run(go())
    assert audits == 1
    expires = datetime.fromisoformat(sub["expires_at"])
    days = (expires - t0).total_seconds() / 86400
    assert 29.99 < days < 30.01, days
    assert tx["activated"] is True and tx["expires_at"] == sub["expires_at"]
    assert tx["amount_paid"] == 7.2 and tx["amount_discount"] == 1.8
    assert tx["promotion_code"] == "LANSARE20" and tx["currency"] == "eur"
    assert again.get("duplicate") is True
    assert evt["status"] == "processed"
    polled = [r for r in results[2:]]
    assert all(r["payment_status"] == "paid" for r in polled)
    assert all(r["amount"] == 7.2 for r in polled)  # fără dublă împărțire la 100


# (d): cheie setată, dar scope-ul nu e activ → 503 pe wallet / escrow / verified estate
@pytest.mark.parametrize("scope", ["wallet", "escrow", "verified_estate"])
def test_other_scopes_stay_closed(env, scope):
    stripe_mode = env
    assert stripe_mode.HAS_REAL_KEY
    stripe_mode.require_payments("house_health")  # activ implicit
    with pytest.raises(HTTPException) as e:
        stripe_mode.require_payments(scope)
    assert e.value.status_code == 503


def test_scope_enabled_by_env(env, monkeypatch):
    monkeypatch.setenv("STRIPE_ENABLED_SCOPES", "house_health, wallet")
    env.require_payments("wallet")
    with pytest.raises(HTTPException):
        env.require_payments("escrow")
