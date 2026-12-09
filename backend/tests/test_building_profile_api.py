"""Profilul public al blocului + propunerile locatarilor. Fără DB: colecții dublate în memorie.
Rulare: ./venv/bin/python -m pytest tests/test_building_profile_api.py -q --noconftest -p no:cacheprovider
"""
import os
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from bson import ObjectId  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import deps  # noqa: E402
from routes import hartablocuri  # noqa: E402

BID = ObjectId()
RAW = {"an_finalizare_raw": "an necunoscut", "era": "comunist 1977-1990", "regim_inaltime": "parter + 4 etaje",
       "niveluri": 5, "scari": 2, "lift": "nu", "apartamente": None, "proiect": "bloc bară 19x10m",
       "lat": 46.77123, "lng": 23.59456}


class Buildings:
    def __init__(self):
        self.doc = {"_id": BID, "name": "Bloc A1", "city": "Cluj-Napoca",
                    "context": {"lat": 46.77123, "lng": 23.59456,
                                "external_sources": {"hartablocuri": {"raw": RAW, "plan_urls": []}}}}

    async def find_one(self, q, *a):
        return self.doc if q.get("_id") == BID else None

    def find(self, q, *a):
        docs = [self.doc, {"_id": ObjectId(), "name": "Fără coordonate", "context": {
            "external_sources": {"hartablocuri": {"raw": {"era": "post-1990"}}}}}]

        async def gen():
            for d in docs:
                yield d
        return gen()

    async def update_one(self, flt, upd):
        for k, v in upd["$set"].items():
            assert k == "context.community_facts"
            self.doc["context"]["community_facts"] = v


class Properties:
    links = {("a", str(BID)), ("b", str(BID))}

    async def find_one(self, q, *a):
        return {"_id": 1} if (q["owner_id"], q["building_id"]) in self.links else None

    async def distinct(self, field, q):
        return sorted({u for u, b in self.links if b == q["building_id"]})


@pytest.fixture
def ctx(monkeypatch):
    fake = types.SimpleNamespace(buildings=Buildings(), properties=Properties())
    monkeypatch.setattr(hartablocuri, "db", fake)
    app = FastAPI()
    app.include_router(hartablocuri.router)
    app.include_router(hartablocuri.public_router)
    who = {"id": "a"}
    app.dependency_overrides[deps.get_current_user] = lambda: {"id": who["id"], "role": "client"}
    return TestClient(app), fake, who


def _field(profile, key):
    return next(f for f in profile["fields"] if f["key"] == key)


def test_public_detail_has_profile_massing_and_no_exact_coords(ctx):
    c, _, _ = ctx
    r = c.get(f"/api/public/buildings/{BID}")
    assert r.status_code == 200
    b = r.json()["building"]
    assert b["residents_count"] == 2
    p = b["profile"]
    assert _field(p, "an_finalizare")["status"] == "estimat"
    assert _field(p, "apartamente")["status"] == "de_completat"
    assert p["massing"]["length_m"] == 38.0 and p["massing"]["levels"] == 5
    assert "46.77123" not in r.text and "23.59456" not in r.text


def test_resident_proposals_confirm_without_overwriting_source(ctx):
    c, fake, who = ctx
    assert c.post(f"/api/buildings/{BID}/facts", json={"field": "apartamente", "value": 40}).status_code == 200
    who["id"] = "b"
    r = c.post(f"/api/buildings/{BID}/facts", json={"field": "apartamente", "value": "40"})
    assert r.json()["field"]["community"]["status"] == "confirmat_de_vecini"
    assert RAW["apartamente"] is None  # sursa rămâne neatinsă
    facts = fake.buildings.doc["context"]["community_facts"]
    assert len(facts) == 2
    pub = c.get(f"/api/public/buildings/{BID}").text
    assert '"user_id"' not in pub  # cine a propus nu se expune


def test_resubmission_replaces_own_proposal(ctx):
    c, fake, _ = ctx
    c.post(f"/api/buildings/{BID}/facts", json={"field": "scari", "value": 2})
    c.post(f"/api/buildings/{BID}/facts", json={"field": "scari", "value": 3})
    facts = fake.buildings.doc["context"]["community_facts"]
    assert [f["value"] for f in facts] == [3]


def test_only_linked_residents_and_valid_values(ctx):
    c, _, who = ctx
    assert c.post(f"/api/buildings/{BID}/facts", json={"field": "scari", "value": 99}).status_code == 422
    assert c.post(f"/api/buildings/{BID}/facts", json={"field": "nume", "value": "x"}).status_code == 422
    who["id"] = "z"
    assert c.post(f"/api/buildings/{BID}/facts", json={"field": "scari", "value": 2}).status_code == 403


def test_geo_exact_block_position_with_massing_and_no_people(ctx):
    c, _, who = ctx
    hartablocuri._MAP_CACHE.clear()
    r = c.get("/api/public/blocuri/geo")
    assert r.status_code == 200
    feats = r.json()["features"]
    assert len(feats) == 1  # blocul fără coordonate nu apare
    f = feats[0]
    assert f["geometry"]["coordinates"] == [23.59456, 46.77123]
    p = f["properties"]
    assert p["id"] == str(BID) and p["levels"] == 5 and p["length_m"] == 38.0
    assert 0 < p["completeness"] < 100
    assert "user_id" not in r.text and "owner" not in r.text
    # o propunere confirmată schimbă completarea de pe hartă (cache invalidat)
    before = p["completeness"]
    for u in ("a", "b"):
        who["id"] = u
        c.post(f"/api/buildings/{BID}/facts", json={"field": "apartamente", "value": 40})
    after = c.get("/api/public/blocuri/geo").json()["features"][0]["properties"]["completeness"]
    assert after > before
    one = c.get(f"/api/public/blocuri/geo?building_id={BID}").json()["features"]
    assert one[0]["properties"]["id"] == str(BID)
    assert c.get("/api/public/blocuri/geo?building_id=x").status_code == 404
