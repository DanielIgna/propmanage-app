"""Poze ale blocului de la locatari: fără EXIF/GPS, doar locatari, verificare admin, public fără autor.
Fără DB și fără stocare reală: colecții și bucket dublate în memorie.
Rulare: ./venv/bin/python -m pytest tests/test_building_photos.py -q --noconftest -p no:cacheprovider
"""
import io
import os
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from bson import ObjectId  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

import deps  # noqa: E402
import building_photos as bp  # noqa: E402
from routes import building_photos as route  # noqa: E402

BID = str(ObjectId())


def _jpeg_with_gps(w=1200, h=800, orientation=None) -> bytes:
    img = Image.new("RGB", (w, h), (120, 140, 160))
    exif = Image.Exif()
    exif[0x0110] = "Telefonul lui Cineva"            # Model
    gps = {1: "N", 2: (46.0, 46.0, 30.0), 3: "E", 4: (23.0, 35.0, 10.0)}
    exif[0x8825] = gps                                # GPSInfo
    if orientation:
        exif[0x0112] = orientation
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif.tobytes())
    return out.getvalue()


def _match(doc, q):
    for k, v in q.items():
        cur = doc.get(k)
        if isinstance(v, dict) and "$ne" in v:
            if cur == v["$ne"]:
                return False
        elif cur != v:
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
        doc = {**doc, "_id": ObjectId()}
        self.docs.append(doc)
        return types.SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, flt, upd):
        d = await self.find_one(flt)
        d.update(upd["$set"])

    async def delete_one(self, flt):
        self.docs = [d for d in self.docs if not _match(d, flt)]

    async def count_documents(self, q):
        return sum(1 for d in self.docs if _match(d, q))


@pytest.fixture
def ctx(monkeypatch):
    store = {}
    fake_storage = types.SimpleNamespace(
        put_object=lambda p, data, ct: store.__setitem__(p, data) or {"path": p},
        get_object=lambda p: (store[p], "image/jpeg"),
        delete_object=lambda p: store.pop(p, None),
    )
    fake = types.SimpleNamespace(
        buildings=Coll([{"_id": ObjectId(BID), "name": "Bloc"}]),
        properties=Coll([{"_id": "p1", "building_id": BID, "owner_id": "u1"}]),
        building_photos=Coll(),
    )
    monkeypatch.setattr(route, "db", fake)
    monkeypatch.setattr(route, "storage_client", fake_storage)
    app = FastAPI()
    app.include_router(route.router)
    app.include_router(route.public_router)
    who = {"id": "u1", "role": "client"}
    app.dependency_overrides[deps.get_current_user] = lambda: dict(who)
    return TestClient(app), fake, store, who


def _up(c, data=None, kind="fatada", caption="Fațada dinspre stradă"):
    return c.post(f"/api/buildings/{BID}/photos", data={"kind": kind, "caption": caption},
                  files={"file": ("IMG_0001.jpg", data or _jpeg_with_gps(), "image/jpeg")})


def test_sanitize_strips_exif_and_applies_rotation():
    raw = _jpeg_with_gps(1200, 800, orientation=6)  # 6 = rotit 90°
    assert b"Telefonul" in raw
    out = bp.sanitize(raw)
    for k in ("full", "thumb"):
        im = Image.open(io.BytesIO(out[k]))
        assert not im.getexif() and "exif" not in im.info and "icc_profile" not in im.info
        assert b"Telefonul" not in out[k]
    assert (out["width"], out["height"]) == (800, 1200)  # rotația a trecut în pixeli
    assert max(Image.open(io.BytesIO(out["thumb"])).size) == bp.THUMB_EDGE


def test_sanitize_rejects_bad_files():
    for bad in (b"", b"%PDF-1.4 nu e poza", _jpeg_with_gps(150, 120)):
        with pytest.raises(bp.PhotoError):
            bp.sanitize(bad)
    gif = io.BytesIO()
    Image.new("RGB", (400, 400)).save(gif, "GIF")
    with pytest.raises(bp.PhotoError):
        bp.sanitize(gif.getvalue())


def test_flow_resident_upload_admin_approve_public(ctx):
    c, fake, store, who = ctx
    r = _up(c)
    assert r.status_code == 200, r.text
    ph = r.json()["photo"]
    assert ph["status"] == "pending" and ph["preview"].startswith("data:image/jpeg")
    assert all(b"Telefonul" not in v for v in store.values()) and len(store) == 2
    # încă nu e public
    assert c.get(f"/api/public/buildings/{BID}/photos").json()["photos"] == []
    assert c.get(f"/api/public/building-photos/{ph['id']}.jpg").status_code == 404
    assert c.get(f"/api/buildings/{BID}/photos/mine").json()["photos"][0]["preview"]
    # doar adminul aprobă
    assert c.post(f"/api/admin/building-photos/{ph['id']}", json={"action": "approve"}).status_code == 403
    who.update(id="a1", role="admin")
    pend = c.get("/api/admin/building-photos").json()["photos"]
    assert len(pend) == 1 and pend[0]["preview"]
    assert c.post(f"/api/admin/building-photos/{ph['id']}", json={"action": "approve"}).json()["status"] == "approved"
    pub = c.get(f"/api/public/buildings/{BID}/photos")
    assert pub.json()["photos"][0]["kind_label"] == "Fațadă" and "u1" not in pub.text and "user_id" not in pub.text
    img = c.get(f"/api/public/building-photos/{ph['id']}.jpg?size=thumb")
    assert img.status_code == 200 and "immutable" in img.headers["cache-control"]
    # adminul poate șterge
    assert c.delete(f"/api/buildings/{BID}/photos/{ph['id']}").status_code == 200
    assert store == {} and fake.building_photos.docs == []


def test_only_residents_and_limits(ctx):
    c, fake, store, who = ctx
    who["id"] = "u9"  # nu are locuința în bloc
    assert _up(c).status_code == 403
    who["id"] = "u1"
    assert _up(c, kind="selfie").status_code == 422
    assert _up(c, data=b"nu e poza").status_code == 422
    for _ in range(bp.MAX_PENDING_PER_USER):
        assert _up(c).status_code == 200
    assert _up(c).status_code == 429


def test_reject_deletes_files_and_owner_only_delete(ctx):
    c, fake, store, who = ctx
    pid = _up(c).json()["photo"]["id"]
    who["id"] = "u2"
    assert c.delete(f"/api/buildings/{BID}/photos/{pid}").status_code == 403
    who.update(id="a1", role="admin")
    c.post(f"/api/admin/building-photos/{pid}", json={"action": "reject"})
    assert store == {} and fake.building_photos.docs[0]["status"] == "rejected"
    assert c.get(f"/api/public/building-photos/{pid}.jpg").status_code == 404
