"""Checkout Verified Estate e fail-closed: fără cheie Stripe reală → 503, nicio comandă creată/marcată plătită."""
import asyncio
import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_DB_URL", "postgresql://u:p@localhost:1/x")
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402


class Orders:
    def __init__(self):
        self.inserted = []

    async def insert_one(self, doc):
        self.inserted.append(doc)

    async def update_one(self, *a, **k):
        self.inserted.append(("update", a))


class Req:
    headers = {"origin": "http://localhost:3000"}


def _run(monkeypatch, key=None, allow=None):
    for k, v in (("STRIPE_API_KEY", key), ("ALLOW_DEMO_STRIPE", allow)):
        if v is None:
            monkeypatch.delenv(k, raising=False)
        else:
            monkeypatch.setenv(k, v)
    import stripe_mode
    importlib.reload(stripe_mode)
    import routes.verified_estate as ve
    monkeypatch.setattr(ve, "FEATURE_FLAG", True, raising=False)
    orders = Orders()
    monkeypatch.setattr(ve.db, "verified_estate_orders", orders, raising=False)
    body = ve.CheckoutRequest(package="audit", contact_name="Ion Pop", contact_email="ion@gmail.com",
                              property_address="Str. Exemplu 1, Oradea")
    with pytest.raises(HTTPException) as e:
        asyncio.run(ve.create_checkout(body, Req()))
    return e.value, orders


@pytest.mark.parametrize("key", [None, "sk_test_demo", "sk_test_emergent", "nu-e-cheie"])
def test_fara_cheie_reala_503_si_nicio_comanda(monkeypatch, key):
    err, orders = _run(monkeypatch, key=key)
    assert err.status_code == 503
    assert "curând" in str(err.detail)
    assert orders.inserted == []
