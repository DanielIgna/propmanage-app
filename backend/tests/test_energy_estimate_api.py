"""P3 pasul 3: endpoint-urile publice ale calculatorului + magnetul `energy_class`.

Fără DB și fără rețea: colecția și emailul sunt înlocuite cu dubluri în memorie.
Rulare: ./venv/bin/python -m pytest tests/test_energy_estimate_api.py -q --noconftest -p no:cacheprovider
"""
import os
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pytest  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import energy_estimate as ee  # noqa: E402
from routes import energy_estimate_public, lead_magnets  # noqa: E402
from test_energy_estimate import BASE, synthetic_config  # noqa: E402

ANSWERS = {**{k: v for k, v in BASE.items() if k != "climate_zone"}, "county": "cluj"}


class FakeColl:
    def __init__(self):
        self.docs = []

    async def find_one(self, q):
        day = q["created_at"]["$regex"].lstrip("^")
        return next((d for d in self.docs if d["email"] == q["email"] and d["magnet"] == q["magnet"]
                     and d["created_at"].startswith(day)), None)

    async def insert_one(self, doc):
        doc["_id"] = len(self.docs) + 1
        self.docs.append(doc)
        return types.SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, flt, upd):
        d = next(d for d in self.docs if d["_id"] == flt["_id"])
        d.update(upd["$set"])


@pytest.fixture
def env(monkeypatch):
    sent, coll = [], FakeColl()
    monkeypatch.setattr(lead_magnets, "db", types.SimpleNamespace(lead_magnet_leads=coll))

    async def fake_sync(*a, **k):
        return None

    async def fake_send(to, subject, html):
        sent.append({"to": to, "subject": subject, "html": html})

    monkeypatch.setitem(sys.modules, "leads_store", types.SimpleNamespace(sync_lead=fake_sync))
    monkeypatch.setitem(sys.modules, "email_service", types.SimpleNamespace(
        _layout=lambda title, preheader, body_html: body_html, send_email=fake_send))
    app = FastAPI()
    app.include_router(energy_estimate_public.router)
    app.include_router(lead_magnets.router)
    return types.SimpleNamespace(client=TestClient(app), sent=sent, coll=coll)


def use_synthetic(monkeypatch):
    cfg = synthetic_config()
    monkeypatch.setattr(ee, "load_config", lambda *a, **k: cfg)
    return cfg


def lead(**extra):
    return {"magnet": "energy_class", "name": "Ana <b>", "email": "Ana@Example.com", "consent": True,
            "answers": ANSWERS, **extra}


# ---------------------------------------------------------------- /options și estimare
def test_options_in_validare(env):
    r = env.client.get("/api/public/energy-estimate/options").json()
    assert r["ready"] is False
    assert {o["value"] for o in r["heating"]} == set(ee.load_config()["heating_systems"])
    assert len(r["county"]) == 42 and r["county"][0]["label"] == "Alba"


def test_estimare_503_cat_timp_nu_e_validat(env):
    r = env.client.post("/api/public/energy-estimate", json=ANSWERS)
    assert r.status_code == 503 and "validare" in r.json()["detail"]


def test_estimare_cu_config_validat(env, monkeypatch):
    use_synthetic(monkeypatch)
    assert env.client.get("/api/public/energy-estimate/options").json()["ready"] is True
    r = env.client.post("/api/public/energy-estimate", json=ANSWERS)
    assert r.status_code == 200 and r.json()["source"] == "ESTIMAT"


def test_estimare_input_invalid_400(env, monkeypatch):
    use_synthetic(monkeypatch)
    r = env.client.post("/api/public/energy-estimate", json={**ANSWERS, "area_m2": 3})
    assert r.status_code == 400 and "Suprafața" in r.json()["detail"]


# ---------------------------------------------------------------- magnetul energy_class
def test_lead_in_validare_email_te_anuntam(env):
    r = env.client.post("/api/public/lead-magnet", json=lead())
    assert r.json() == {"ok": True, "deduped": False}
    d = env.coll.docs[0]
    assert d["email"] == "ana@example.com" and d["energy_pending"] is True and d["energy_estimate"] is None
    user_mail = env.sent[0]
    assert "te anunțăm" in user_mail["subject"].lower()
    assert "Ana &lt;b&gt;" in user_mail["html"]  # numele e escapat


def test_lead_fara_consimtamant_respins(env):
    r = env.client.post("/api/public/lead-magnet", json=lead(consent=False))
    assert r.status_code == 400 and not env.coll.docs


def test_lead_rezultat_recalculat_pe_server(env, monkeypatch):
    use_synthetic(monkeypatch)
    expected = ee.estimate(ANSWERS)["class_estimated"]
    # clasa trimisă din browser e ignorată; răspunsurile necunoscute nu se salvează
    r = env.client.post("/api/public/lead-magnet", json=lead(
        class_estimated="A+", answers={**ANSWERS, "hack": "x"}))
    assert r.status_code == 200
    d = env.coll.docs[0]
    assert d["energy_estimate"]["class_estimated"] == expected and d["energy_pending"] is False
    assert "hack" not in d["answers"]
    assert expected in env.sent[0]["subject"]


def test_lead_input_invalid_400(env, monkeypatch):
    use_synthetic(monkeypatch)
    r = env.client.post("/api/public/lead-magnet", json=lead(answers={**ANSWERS, "heating": "nuclear"}))
    assert r.status_code == 400 and not env.coll.docs


def test_lead_deduplicat_pe_zi(env):
    env.client.post("/api/public/lead-magnet", json=lead())
    r = env.client.post("/api/public/lead-magnet", json=lead(email="ana@example.com"))
    assert r.json()["deduped"] is True and len(env.coll.docs) == 1


# ---------------------------------------------------------------- L4: precompletare din bloc
OID = "65a1b2c3d4e5f60718293a4b"
BLOC = {
    "_id": __import__("bson").ObjectId(OID), "name": "Bloc C3", "address": "Str. Exemplu 1", "city": "Cluj-Napoca",
    "context": {"lat": 46.77, "lng": 23.6, "external_sources": {"hartablocuri": {"raw": {
        "construction_year": 1982, "judet": "Cluj", "era": "comunistă", "structura": "panouri prefabricate",
        "regim_inaltime": "P+4", "lat": 46.77, "lng": 23.6}}}},
}


def test_prefill_din_bloc_fara_coordonate():
    out = energy_estimate_public.prefill_from_building(BLOC)
    assert out["answers"] == {"dwelling_type": "apartment", "year_band": "1978_1989", "county": "cluj",
                              "typology": "C1"}
    assert out["building"]["floors_above_ground"] == 4
    assert "neverificate" in out["source"]
    assert "46.77" not in str(out) and "lat" not in str(out)


def test_prefill_bloc_fara_date_harta():
    out = energy_estimate_public.prefill_from_building({"_id": BLOC["_id"], "name": "X", "context": {}})
    assert out["answers"] == {"dwelling_type": "apartment"}


def test_prefill_fara_an_foloseste_era_doar_daca_e_neambigua():
    def bloc(era, facts=None):
        return {"_id": BLOC["_id"], "name": "X", "context": {
            "community_facts": facts or [],
            "external_sources": {"hartablocuri": {"raw": {"an_finalizare_raw": "an necunoscut", "era": era}}}}}
    out = energy_estimate_public.prefill_from_building(bloc("comunist 1978-1989"))
    assert out["answers"]["year_band"] == "1978_1989" and out["building"]["year_source"] == "interval_era"
    assert "year_band" not in energy_estimate_public.prefill_from_building(bloc("comunist 1970-1990"))["answers"]
    facts = [{"field": "an_finalizare", "value": 1975, "user_id": u, "created_at": "1"} for u in ("a", "b")]
    out = energy_estimate_public.prefill_from_building(bloc("comunist 1970-1990", facts))
    assert out["answers"]["year_band"] == "1960_1977" and out["building"]["year_source"] == "confirmat_de_vecini"


def test_prefill_endpoint(env, monkeypatch):
    class Coll:
        async def find_one(self, q):
            return BLOC if str(q["_id"]) == OID else None
    monkeypatch.setattr(energy_estimate_public, "db", types.SimpleNamespace(buildings=Coll()))
    r = env.client.get(f"/api/public/energy-estimate/prefill?building_id={OID}")
    assert r.status_code == 200 and r.json()["answers"]["year_band"] == "1978_1989"
    assert env.client.get("/api/public/energy-estimate/prefill?building_id=nu-e-id").status_code == 404
    assert env.client.get("/api/public/energy-estimate/prefill?building_id=65a1b2c3d4e5f60718293a4c").status_code == 404


def test_options_are_pozitia(env):
    o = env.client.get("/api/public/energy-estimate/options").json()
    assert [x["value"] for x in o["apartment_position"]] == ["ground_floor", "middle", "top_floor"]
