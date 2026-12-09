"""„Blocul meu lipsește”: propuneri de blocuri noi de la locatari. Fără DB: colecții dublate în memorie.
Rulare: ./venv/bin/python -m pytest tests/test_blocuri_propuneri.py -q --noconftest -p no:cacheprovider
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
from routes import hartablocuri, blocuri_propuneri  # noqa: E402

HB_ID = ObjectId()
HB_POS = (46.77123, 23.59456)          # bloc existent (HartaBlocuri)
NEW_POS = (46.78000, 23.60000)         # ~1 km mai încolo: bloc lipsă


def _match(doc, q):
    if "$or" in q:  # interogarea hărții: toate blocurile
        return True
    for k, v in q.items():
        cur = doc
        for part in k.split("."):
            cur = cur.get(part) if isinstance(cur, dict) else None
        if cur != v:
            return False
    return True


class Coll:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def find(self, q=None, *a):
        docs = [d for d in self.docs if _match(d, q or {})]

        async def gen():
            for d in docs:
                yield d
        return gen()

    async def find_one(self, q, *a):
        return next((d for d in self.docs if _match(d, q)), None)

    async def insert_one(self, doc):
        doc = {**doc, "_id": doc.get("_id") or ObjectId()}
        self.docs.append(doc)
        return types.SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, flt, upd):
        d = await self.find_one(flt)
        for k, v in upd["$set"].items():
            cur = d
            *path, last = k.split(".")
            for part in path:
                cur = cur.setdefault(part, {})
            cur[last] = v

    async def count_documents(self, q):
        return sum(1 for d in self.docs if _match(d, q))


class Props:
    async def distinct(self, *a):
        return []


@pytest.fixture
def ctx(monkeypatch):
    hb_doc = {"_id": HB_ID, "name": "Bloc A1", "city": "Cluj-Napoca",
              "context": {"lat": HB_POS[0], "lng": HB_POS[1],
                          "external_sources": {"hartablocuri": {"raw": {"niveluri": 5, "scari": 2,
                                                                        "era": "comunist 1977-1990"}}}}}
    fake = types.SimpleNamespace(buildings=Coll([hb_doc]), block_proposals=Coll(), properties=Props())
    monkeypatch.setattr(hartablocuri, "db", fake)
    monkeypatch.setattr(blocuri_propuneri, "db", fake)
    hartablocuri._MAP_CACHE.clear()
    app = FastAPI()
    for r in (hartablocuri.router, hartablocuri.public_router, blocuri_propuneri.router, blocuri_propuneri.public_router):
        app.include_router(r)
    who = {"id": "u1", "role": "client"}
    app.dependency_overrides[deps.get_current_user] = lambda: dict(who)
    yield TestClient(app), fake, who
    hartablocuri._MAP_CACHE.clear()


def _new(c, pos=NEW_POS, **facts):
    return c.post("/api/blocuri/propuneri", json={"lat": pos[0], "lng": pos[1], "address": "Str. Lipsă 7",
                                                  "city": "Cluj-Napoca", "neighborhood": "Gheorgheni",
                                                  "facts": facts})


def test_two_residents_put_the_block_on_the_map(ctx):
    c, fake, who = ctx
    r = _new(c, niveluri=10, scari=3)
    assert r.status_code == 200 and r.json()["result"] == "propus"
    pid = r.json()["proposal"]["id"]
    # propunerea e publică, fără cine a propus-o
    pub = c.get("/api/public/blocuri/propuneri?city=cluj")
    assert pub.json()["proposals"][0]["confirmations"] == 1 and "u1" not in pub.text
    assert len(c.get("/api/public/blocuri/geo").json()["features"]) == 1  # încă nu e pe hartă
    # același locatar nu se poate confirma singur
    assert c.post(f"/api/blocuri/propuneri/{pid}/confirm", json={}).status_code == 409
    assert _new(c).json()["result"] == "deja_propus"
    # al doilea vecin confirmă → blocul intră pe hartă
    who["id"] = "u2"
    r = c.post(f"/api/blocuri/propuneri/{pid}/confirm", json={"facts": {"lift": "da"}})
    assert r.json()["result"] == "confirmat" and r.json()["building_id"]
    feats = c.get("/api/public/blocuri/geo").json()["features"]
    new = next(f for f in feats if f["properties"]["id"] == r.json()["building_id"])
    assert new["properties"]["source"] == "community"
    assert new["properties"]["levels"] == 10  # volumetria pornește din datele propuse
    assert "u1" not in str(feats) and "u2" not in str(feats)
    detail = c.get(f"/api/public/buildings/{r.json()['building_id']}")
    assert detail.status_code == 200 and "u1" not in detail.text
    assert c.get("/api/public/blocuri/propuneri").json()["proposals"] == []


def test_second_proposal_nearby_counts_as_confirmation(ctx):
    c, _, who = ctx
    _new(c)
    who["id"] = "u2"
    r = _new(c, pos=(NEW_POS[0] + 0.0001, NEW_POS[1]))  # ~11 m
    assert r.json()["result"] == "confirmat" and r.json()["building_id"]


def test_existing_block_is_not_duplicated(ctx):
    c, fake, _ = ctx
    r = _new(c, pos=(HB_POS[0] + 0.0001, HB_POS[1]))
    assert r.json()["result"] == "exista" and r.json()["building_id"] == str(HB_ID)
    assert fake.block_proposals.docs == []


def test_validation_and_limits(ctx):
    c, _, _ = ctx
    assert _new(c, pos=(48.85, 2.35)).status_code == 422          # Paris
    assert _new(c, niveluri=99).status_code == 422                 # valoare invalidă
    assert _new(c, culoare="roz").status_code == 422               # câmp necunoscut
    for i in range(blocuri_propuneri.MAX_OPEN_PER_USER):
        assert _new(c, pos=(NEW_POS[0] + 0.01 * i, NEW_POS[1])).status_code == 200
    assert _new(c, pos=(45.0, 25.0)).status_code == 429


def test_admin_approves_or_rejects(ctx):
    c, _, who = ctx
    p1 = _new(c).json()["proposal"]["id"]
    p2 = _new(c, pos=(45.0, 25.0)).json()["proposal"]["id"]
    assert c.post(f"/api/admin/blocuri/propuneri/{p1}", json={"action": "aproba"}).status_code == 403
    who["role"] = "admin"
    assert len(c.get("/api/admin/blocuri/propuneri").json()["proposals"]) == 2
    assert c.post(f"/api/admin/blocuri/propuneri/{p1}", json={"action": "aproba"}).json()["building_id"]
    assert c.post(f"/api/admin/blocuri/propuneri/{p2}", json={"action": "respinge", "reason": "nu e bloc"}).json()["status"] == "respins"
    assert c.post(f"/api/admin/blocuri/propuneri/{p2}", json={"action": "aproba"}).status_code == 409
    assert len(c.get("/api/public/blocuri/geo").json()["features"]) == 2
