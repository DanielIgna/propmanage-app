"""Endpoint-urile publice de specialiști nu expun date private și ascund conturile de test/demo.
Teste unitare cu colecție falsă (fără DB reală). Colecția falsă NU aplică filtrele, ca să verificăm
și filtrarea din Python, nu doar interogarea."""
import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_DB_URL", "postgresql://u:p@localhost:1/x")
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

import pytest  # noqa: E402
from bson import ObjectId  # noqa: E402
from fastapi import HTTPException  # noqa: E402

REAL_ID = ObjectId()


def _user(email, name, **extra):
    return {
        "_id": ObjectId(), "role": "specialist", "name": name, "email": email,
        "phone": "+40722000111", "wallet_balance": 250.0, "email_verification_token": "tok-secret-123",
        "supabase_id": "sb-uuid-1", "password_hash": "hash", "consents": {"marketing": True},
        "vouchers": ["V1"], "specialty": "instalatii", "tier": "PREMIUM", "rating": 4.8,
        "verified": True, "city": "Oradea", "premium_profile": {"bio_extended": "Bio"}, **extra,
    }


USERS = [
    _user("ion.pop@gmail.com", "Ion Popescu", _id=REAL_ID),
    _user("e2e_spec@gmail.com", "E2E Spec"),
    _user("lifecycle_x@gmail.com", "Life Cycle"),
    _user("cineva@test.com", "Test Com"),
    _user("sters@propmanage.deleted", "Cont Sters"),
    _user("demo@gmail.com", "Demo Flag", is_demo_account=True),
]


class Cursor:
    def __init__(self, docs):
        self.docs = [dict(d) for d in docs]

    def sort(self, *a, **k): return self
    def skip(self, *a, **k): return self
    def limit(self, *a, **k): return self

    async def to_list(self, n=None):
        return self.docs

    def __aiter__(self):
        self._it = iter(self.docs)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


class Users:
    def find(self, q=None, proj=None):
        return Cursor(USERS)

    async def count_documents(self, q=None):
        return len(USERS)

    async def find_one(self, q=None, proj=None):
        for u in USERS:
            if u["_id"] == q.get("_id"):
                return dict(u)
        return None


FORBIDDEN = ["@", "+40722000111", "wallet_balance", "250.0", "tok-secret-123", "email_verification_token",
             "supabase_id", "sb-uuid-1", "password", "consents", "vouchers", "phone", "email"]


def _assert_clean(payload):
    s = json.dumps(payload, default=str)
    for bad in FORBIDDEN:
        assert bad not in s, f"date private în răspuns public: {bad!r}"


@pytest.fixture
def fake_users(monkeypatch):
    import routes.requests as rq
    import routes.premium_marketplace as pm
    monkeypatch.setattr(rq.db, "users", Users(), raising=False)
    monkeypatch.setattr(pm.db, "users", Users(), raising=False)
    return rq, pm


def test_api_specialists_allowlist_si_fara_conturi_test(fake_users):
    rq, _ = fake_users
    out = asyncio.run(rq.list_specialists(category=None))
    _assert_clean(out)
    assert [x["id"] for x in out] == [str(REAL_ID)]
    assert out[0]["name"] == "Ion P.."
    assert set(out[0]) <= {"id", "name", "specialty", "service_categories", "city", "county",
                           "coverage_zones", "rating", "reviews_count", "tier", "verified", "picture"}


def test_marketplace_premium_fara_date_private(fake_users):
    _, pm = fake_users
    out = asyncio.run(pm.list_premium_specialists(category=None, zone=None, limit=20, skip=0))
    _assert_clean(out)
    assert [x["id"] for x in out["items"]] == [str(REAL_ID)]


def test_card_premium_fara_date_private_si_404_pe_test(fake_users):
    _, pm = fake_users
    _assert_clean(asyncio.run(pm.get_premium_card(str(REAL_ID))))
    with pytest.raises(HTTPException) as e:
        asyncio.run(pm.get_premium_card(str(USERS[1]["_id"])))
    assert e.value.status_code == 404


def test_regex_conturi_test():
    from seo_gate import is_test_account
    for em in ("e2e_a@x.ro", "lifecycle_b@x.ro", "a@test.com", "a@propmanage.deleted"):
        assert is_test_account({"email": em})
    assert not is_test_account({"email": "ion.pop@gmail.com", "name": "Ion Popescu"})
