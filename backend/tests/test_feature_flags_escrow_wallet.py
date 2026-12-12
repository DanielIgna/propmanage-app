"""Escrow / Wallet / tokeni puși deoparte prin FEATURE_ESCROW și FEATURE_WALLET (implicit oprite).

Oprite: endpoint-urile răspund 404 „Funcție indisponibilă momentan." înainte de orice scriere,
iar confirmarea lucrării nu mai mută bani și nu mai dă tokeni.
Pornite: comportamentul de dinainte.

Rulează pe baza de test izolată (pm-test-pg, schema app_test) — vezi tests/TEST_ENVIRONMENT.md.
Stripe nu e atins: gate-ul oprește cererea înainte de orice apel.
"""
import asyncio
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

from tests.isolation_gate import enforce_test_environment  # noqa: E402

enforce_test_environment()

import pytest  # noqa: E402
from bson import ObjectId  # noqa: E402
from fastapi import HTTPException  # noqa: E402

import feature_flags  # noqa: E402

MSG = "Funcție indisponibilă momentan."


class Req:
    headers = {"origin": "http://localhost:3000"}
    base_url = "http://localhost:8002/"


@pytest.fixture
def flags_off(monkeypatch):
    monkeypatch.delenv("FEATURE_ESCROW", raising=False)
    monkeypatch.delenv("FEATURE_WALLET", raising=False)


@pytest.fixture
def flags_on(monkeypatch):
    monkeypatch.setenv("FEATURE_ESCROW", "true")
    monkeypatch.setenv("FEATURE_WALLET", "true")


async def _seed(status="completed", escrow_amount=500.0, client_tokens=0, spec_wallet=0.0):
    from db import db
    client_oid, spec_oid = ObjectId(), ObjectId()
    tag = uuid.uuid4().hex[:8]
    await db.users.insert_one({"_id": client_oid, "email": f"c-{tag}@example.test", "role": "client",
                               "name": "Client Test", "tokens": client_tokens, "wallet_balance": 1000.0})
    await db.users.insert_one({"_id": spec_oid, "email": f"s-{tag}@example.test", "role": "specialist",
                               "name": "Spec Test", "tokens": 0, "wallet_balance": spec_wallet})
    res = await db.requests.insert_one({
        "title": f"Lucrare {tag}", "client_id": str(client_oid), "specialist_id": str(spec_oid),
        "status": status, "escrow_amount": escrow_amount, "budget_estimate": 500.0,
    })
    client = {"id": str(client_oid), "role": "client", "name": "Client Test", "email": f"c-{tag}@example.test"}
    return client, str(spec_oid), str(res.inserted_id)


def _assert_unavailable(exc_info):
    assert exc_info.value.status_code == 404
    assert exc_info.value.detail == MSG


# ── flag-uri: citite la fiecare apel, implicit oprite ────────────────────────
def test_defaults_off_and_read_each_call(flags_off, monkeypatch):
    assert feature_flags.public_features() == {"escrow": False, "wallet": False}
    monkeypatch.setenv("FEATURE_ESCROW", "1")
    assert feature_flags.escrow() is True and feature_flags.wallet() is False
    with pytest.raises(HTTPException) as e:
        feature_flags.require_feature("wallet")
    _assert_unavailable(e)


def test_public_features_endpoint(flags_off, monkeypatch):
    from routes import public
    assert asyncio.run(public.public_features()) == {"escrow": False, "wallet": False}
    monkeypatch.setenv("FEATURE_WALLET", "yes")
    assert asyncio.run(public.public_features()) == {"escrow": False, "wallet": True}


# ── flag-uri oprite: 404 înainte de orice scriere ────────────────────────────
def test_request_escrow_off_no_write(flags_off):
    from routes import requests as rq

    async def go():
        from db import db
        client, _, rid = await _seed(status="assigned", escrow_amount=0)
        with pytest.raises(HTTPException) as e:
            await rq.place_escrow(rid, 750.0, user=client)
        doc = await db.requests.find_one({"_id": ObjectId(rid)})
        return e, doc

    e, doc = asyncio.run(go())
    _assert_unavailable(e)
    assert doc["escrow_amount"] == 0 and "escrow_status" not in doc


def test_payments_checkout_and_status_off_no_write(flags_off):
    from routes import payments

    async def go():
        from db import db
        client, _, rid = await _seed(status="assigned")
        before = await db.payment_transactions.count_documents({"request_id": rid})
        with pytest.raises(HTTPException) as e1:
            await payments.create_checkout_session(rid, Req(), user=client)
        with pytest.raises(HTTPException) as e2:
            await payments.payment_status("cs_test_whatever", Req(), user=client)
        after = await db.payment_transactions.count_documents({"request_id": rid})
        return e1, e2, before, after

    e1, e2, before, after = asyncio.run(go())
    _assert_unavailable(e1)
    _assert_unavailable(e2)
    assert before == after == 0


def test_wallet_topup_off_no_write(flags_off):
    from routes import wallet

    async def go():
        from db import db
        client, _, _ = await _seed()
        with pytest.raises(HTTPException) as e1:
            await wallet.topup_checkout_session(wallet.TopupCheckoutIn(amount=50), Req(), user=client)
        with pytest.raises(HTTPException) as e2:
            await wallet.topup_status("cs_topup_x", Req(), user=client)
        n = await db.payment_transactions.count_documents({"client_id": client["id"], "type": "wallet_topup"})
        return e1, e2, n

    e1, e2, n = asyncio.run(go())
    _assert_unavailable(e1)
    _assert_unavailable(e2)
    assert n == 0


def test_milestones_and_design_phases_off(flags_off):
    from routes import projects, design
    from models import DesignPhaseAcceptIn
    user = {"id": "u-x", "role": "client"}

    async def go():
        errs = []
        for coro in (
            projects.fund_milestone("p", "m", projects.MilestoneFundIn(), user=user),
            projects.release_milestone("p", "m", projects.MilestoneReleaseIn(), user=user),
            projects.warranty_claim("p", "m", projects.WarrantyClaimIn(reason="problema la tavan"), user=user),
            projects.warranty_resolve("p", "m", user=user),
            design.accept_phase_quote(DesignPhaseAcceptIn(quote_id="q"), "000000000000000000000000", user=user),
            design.complete_phase(DesignPhaseAcceptIn(quote_id="q"), "000000000000000000000000", user=user),
        ):
            with pytest.raises(HTTPException) as e:
                await coro
            errs.append(e)
        out = await projects.auto_release_warranty_holds()
        return errs, out

    errs, out = asyncio.run(go())
    for e in errs:
        _assert_unavailable(e)
    assert out["released"] == 0


def test_confirm_off_keeps_confirmation_without_money_or_tokens(flags_off):
    from routes import requests as rq

    async def go():
        from db import db
        client, spec_id, rid = await _seed(client_tokens=7, spec_wallet=10.0)
        out = await rq.confirm_complete(rid, user=client)
        req = await db.requests.find_one({"_id": ObjectId(rid)})
        c = await db.users.find_one({"_id": ObjectId(client["id"])})
        s = await db.users.find_one({"_id": ObjectId(spec_id)})
        tx = await db.transactions.count_documents({"request_id": rid, "type": "job_payment"})
        note = await db.notifications.find_one({"user_id": spec_id})
        return out, req, c, s, tx, note

    out, req, c, s, tx, note = asyncio.run(go())
    assert out["ok"] is True and out["tokens_earned"] == 0
    assert req["status"] == "confirmed" and req.get("confirmed_at")
    assert "escrow_status" not in req
    assert c["tokens"] == 7
    assert s["wallet_balance"] == 10.0
    assert tx == 0
    if note:  # notificarea e best-effort; dacă există, e neutră
        assert "eliberat" not in (note.get("message") or note.get("body") or "")


# ── flag-uri pornite: comportamentul de dinainte ─────────────────────────────
def test_confirm_on_releases_escrow_and_awards_tokens(flags_on):
    from routes import requests as rq

    async def go():
        from db import db
        client, spec_id, rid = await _seed(client_tokens=7, spec_wallet=10.0)
        out = await rq.confirm_complete(rid, user=client)
        req = await db.requests.find_one({"_id": ObjectId(rid)})
        c = await db.users.find_one({"_id": ObjectId(client["id"])})
        s = await db.users.find_one({"_id": ObjectId(spec_id)})
        tx = await db.transactions.count_documents({"request_id": rid, "type": "job_payment"})
        return out, req, c, s, tx

    out, req, c, s, tx = asyncio.run(go())
    assert out["tokens_earned"] == 100
    assert req["status"] == "confirmed" and req["escrow_status"] == "released"
    assert c["tokens"] == 107
    assert s["wallet_balance"] == pytest.approx(10.0 + 500 * 0.95)
    assert tx == 1


def test_request_escrow_on_writes(flags_on):
    from routes import requests as rq

    async def go():
        from db import db
        client, _, rid = await _seed(status="assigned", escrow_amount=0)
        out = await rq.place_escrow(rid, 750.0, user=client)
        return out, await db.requests.find_one({"_id": ObjectId(rid)})

    out, doc = asyncio.run(go())
    assert out == {"ok": True, "amount": 750.0}
    assert doc["escrow_amount"] == 750.0 and doc["escrow_status"] == "held"


def test_lead_fee_wallet_fallback_follows_flag(monkeypatch):
    import lead_credits

    async def go():
        from db import db
        oid = ObjectId()
        await db.users.insert_one({"_id": oid, "email": f"l-{oid}@example.test", "role": "specialist",
                                   "lead_credits": 0, "wallet_balance": 100.0})
        monkeypatch.delenv("FEATURE_WALLET", raising=False)
        with pytest.raises(HTTPException) as e:
            await lead_credits.debit_participation(oid)
        mid = await db.users.find_one({"_id": oid})
        monkeypatch.setenv("FEATURE_WALLET", "true")
        ok = await lead_credits.debit_participation(oid)
        end = await db.users.find_one({"_id": oid})
        return e, mid, ok, end

    e, mid, ok, end = asyncio.run(go())
    assert e.value.status_code == 400 and "portofel" not in e.value.detail
    assert mid["wallet_balance"] == 100.0
    assert ok["payment"] == "wallet" and end["wallet_balance"] == 55.0
