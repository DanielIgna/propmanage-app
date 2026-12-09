"""P3 L2: fișa CPE a proprietății (validare, valabilitate, precompletare, acces).

Fără DB și fără rețea: colecțiile sunt dubluri în memorie.
Rulare: ./venv/bin/python -m pytest tests/test_energy_certificate.py -q --noconftest -p no:cacheprovider
"""
import os
import sys
import types
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import energy_certificate as ec  # noqa: E402
from deps import get_current_user  # noqa: E402
from routes import energy_certificate as route  # noqa: E402

TODAY = date(2026, 12, 9)


# ── logică pură ──────────────────────────────────────────────────────────────
def test_normalize_accepts_cpe_formats():
    out = ec.normalize({"energy_class": " a plus ", "issue_date": "31.05.2020",
                        "primary_energy_kwh_m2y": "123,45", "co2_kg_m2y": 30}, today=TODAY)
    assert out["energy_class"] == "A+"
    assert out["issue_date"] == "2020-05-31"
    assert out["primary_energy_kwh_m2y"] == 123.5
    assert out["source"] == "declarat"


@pytest.mark.parametrize("payload", [
    {"energy_class": "H"},
    {"energy_class": "B", "issue_date": "2030-01-01"},
    {"energy_class": "B", "issue_date": "01.01.2005"},
    {"energy_class": "B", "primary_energy_kwh_m2y": "mult"},
    {"energy_class": "B", "co2_kg_m2y": 9999},
    {"energy_class": "B", "source": "estimat"},
    {"energy_class": "B", "source": "cpe_document"},
    {"auditor_name": "X"},
    {"energy_class": "B", "auditor_name": "x" * 200},
])
def test_normalize_rejects_invalid(payload):
    with pytest.raises(ec.CertificateError):
        ec.normalize(payload, today=TODAY)


@pytest.mark.parametrize("issued,status", [
    ("2020-01-01", ec.STATUS_VALID),
    ("2017-03-01", ec.STATUS_EXPIRING),
    ("2016-01-01", ec.STATUS_EXPIRED),
    (None, ec.STATUS_UNKNOWN),
])
def test_validity_ten_years(issued, status):
    v = ec.validity({"issue_date": issued}, today=TODAY)
    assert v["status"] == status
    if issued:
        assert v["valid_until"] == f"{int(issued[:4]) + 10}{issued[4:]}"


def test_validity_leap_day():
    assert ec.validity({"issue_date": "2020-02-29"}, today=TODAY)["valid_until"] == "2030-02-28"


def test_summary_absent():
    s = ec.summary(None, today=TODAY)
    assert s["present"] is False and s["status"] == ec.STATUS_UNKNOWN


def test_prefill_uses_latest_cpe_doc_and_skips_bad_facts():
    docs = [
        {"_id": "old", "category": "certificat_energetic", "uploaded_at": "2023-01-01",
         "extracted_facts": [{"fact_type": "energy_class", "value": "D"}]},
        {"_id": "new", "category": "certificat_energetic", "uploaded_at": "2025-01-01", "title": "CPE",
         "extracted_facts": [{"fact_type": "energy_class", "value": "Z"},
                             {"fact_type": "energy_class", "value": "c"},
                             {"fact_type": "issue_date", "value": "12.03.2024"},
                             {"fact_type": "certificate_number", "value": "AB-123"}]},
        {"_id": "x", "category": "factura", "uploaded_at": "2026-01-01"},
    ]
    p = ec.prefill_from_documents(docs)
    assert p["document_id"] == "new"
    assert p["energy_class"] == "C" and p["issue_date"] == "2024-03-12" and p["certificate_number"] == "AB-123"
    assert ec.prefill_from_documents([{"category": "factura"}]) is None


# ── rute (acces + stocare) ───────────────────────────────────────────────────
class FakeColl:
    def __init__(self, docs):
        self.docs = docs

    async def update_one(self, flt, upd):
        d = next(d for d in self.docs if d["_id"] == flt["_id"])
        d.update(upd.get("$set", {}))
        for k in upd.get("$unset", {}):
            d.pop(k, None)

    def find(self, q):
        rows = [d for d in self.docs if d.get("property_id") == q["property_id"]]
        return types.SimpleNamespace(to_list=lambda n: _done(rows))


async def _done(v):
    return v


@pytest.fixture
def env(monkeypatch):
    props = [{"_id": "p1", "owner_id": "u1"}]
    docs = [{"_id": "d1", "property_id": "p1", "category": "certificat_energetic"},
            {"_id": "d9", "property_id": "p2", "category": "certificat_energetic"}]
    monkeypatch.setattr(route, "db", types.SimpleNamespace(properties=FakeColl(props),
                                                         property_documents=FakeColl(docs)))
    user = {"id": "u1", "role": "client"}

    async def load(u, pid):
        prop = next((p for p in props if p["_id"] == pid), None)
        if not prop:
            raise HTTPException(404, "nu")
        if u.get("role") != "admin" and prop["owner_id"] != u["id"]:
            raise HTTPException(403, "nu")
        return prop

    monkeypatch.setattr(route, "_load_property_for", load)
    app = FastAPI()
    app.include_router(route.router)
    app.dependency_overrides[get_current_user] = lambda: user
    return types.SimpleNamespace(client=TestClient(app), props=props, user=user)


def test_put_get_delete_roundtrip(env):
    c = env.client
    r = c.get("/api/properties/p1/energy-certificate")
    assert r.status_code == 200 and r.json()["certificate"]["present"] is False
    assert r.json()["prefill"]["document_id"] == "d1"
    r = c.put("/api/properties/p1/energy-certificate",
              json={"energy_class": "b", "issue_date": "2021-06-01", "source": "cpe_document", "document_id": "d1"})
    assert r.status_code == 200, r.text
    s = r.json()["certificate"]
    assert s["energy_class"] == "B" and s["valid_until"] == "2031-06-01" and s["status"] == "valabil"
    assert env.props[0]["energy_certificate"]["updated_by"] == "u1"
    assert c.get("/api/properties/p1/energy-certificate").json()["prefill"] is None
    assert c.delete("/api/properties/p1/energy-certificate").json()["certificate"]["present"] is False
    assert "energy_certificate" not in env.props[0]


def test_put_rejects_invalid_and_foreign_document(env):
    c = env.client
    assert c.put("/api/properties/p1/energy-certificate", json={"energy_class": "Q"}).status_code == 422
    r = c.put("/api/properties/p1/energy-certificate",
              json={"energy_class": "B", "source": "cpe_document", "document_id": "d9"})
    assert r.status_code == 422


def test_other_user_forbidden(env):
    env.user.update(id="intrus")
    assert env.client.put("/api/properties/p1/energy-certificate", json={"energy_class": "B"}).status_code == 403
    assert env.client.get("/api/properties/p1/energy-certificate").status_code == 403
    assert "energy_certificate" not in env.props[0]
