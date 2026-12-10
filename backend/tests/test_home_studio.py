"""Studio design interior: logica pură (model, poza planului, AI → model) și accesul la proiecte."""
import io
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import home_studio as hs  # noqa: E402


def test_clean_model_drops_garbage_and_clamps():
    raw = {
        "walls": [{"id": "a", "x1": 0, "y1": 0, "x2": 500, "y2": 0, "thickness": 999},
                  {"id": "b", "x1": 1, "y1": 1, "x2": 1, "y2": 1}, "junk"],
        "openings": [{"wall": "a", "kind": "window", "offset": 250, "width": 120},
                     {"wall": "nope", "kind": "door"}],
        "rooms": [{"name": "X", "type": "hacker", "points": [[0, 0], [1, 0]]},
                  {"name": "Living", "type": "living", "points": [[0, 0], [500, 0], [500, 400], [0, 400]]}],
        "items": [{"kind": "sofa", "x": "nan", "y": 10, "w": 5000}],
        "underlay": {"path": "studio/x/p.jpg", "opacity": 7},
    }
    m = hs.clean_model(raw)
    assert [w["id"] for w in m["walls"]] == ["a"]
    assert m["walls"][0]["thickness"] == 80
    assert len(m["openings"]) == 1 and m["openings"][0]["sill"] == 90
    assert len(m["rooms"]) == 1 and m["rooms"][0]["type"] == "living"
    assert m["items"][0]["x"] == 0 and m["items"][0]["w"] == 2000
    assert m["underlay"]["opacity"] == 1
    st = hs.model_stats(m)
    assert st["floor_m2"] == 20.0 and st["wall_length_m"] == 5.0


def test_clean_model_rejects_non_dict_and_too_many():
    with pytest.raises(hs.StudioError):
        hs.clean_model([])
    with pytest.raises(hs.StudioError):
        hs.clean_model({"walls": [{}] * (hs.MAX_WALLS + 1)})


def test_rect_template_is_valid():
    m = hs.clean_model(hs.rect_template())
    assert len(m["walls"]) == 4 and len(m["openings"]) == 2
    assert hs.model_stats(m)["floor_m2"] == 27.0


def _png(w, h, exif=False):
    im = Image.new("RGB", (w, h), (240, 240, 240))
    b = io.BytesIO()
    if exif:
        ex = Image.Exif()
        ex[0x010F] = "Camera"
        im.save(b, "JPEG", exif=ex)
    else:
        im.save(b, "PNG")
    return b.getvalue()


def test_sanitize_plan_image():
    out = hs.sanitize_plan_image(_png(3000, 1500, exif=True))
    im = Image.open(io.BytesIO(out["data"]))
    assert im.format == "JPEG" and max(im.size) == 2400
    assert not im.getexif()
    with pytest.raises(hs.StudioError):
        hs.sanitize_plan_image(_png(100, 100))
    with pytest.raises(hs.StudioError):
        hs.sanitize_plan_image(b"not an image")


def test_extract_json_tolerates_fences():
    assert hs.extract_json('Sure!\n```json\n{"walls": [{"x1": 1}]}\n```') == {"walls": [{"x1": 1}]}
    with pytest.raises(hs.StudioError):
        hs.extract_json("no json here")


def test_ai_to_model_scale_snap_merge_openings():
    # 1 px = 2 cm (cotele: 200 px = 400 cm, 150 px = 300 cm)
    ai = {
        "walls": [
            {"x1": 100, "y1": 100, "x2": 300, "y2": 103},  # aproape orizontal → îndreptat
            {"x1": 302, "y1": 101, "x2": 301, "y2": 250},  # capăt apropiat → unit în colț
            {"x1": 300, "y1": 250, "x2": 100, "y2": 250},
            {"x1": 100, "y1": 250, "x2": 100, "y2": 100},
        ],
        "openings": [{"kind": "window", "x": 200, "y": 101, "width_px": 60}, {"kind": "door", "x": 900, "y": 900}],
        "rooms": [{"name": "Living", "type": "living", "points": [[100, 100], [300, 100], [300, 250], [100, 250]]}],
        "dimensions": [{"x1": 100, "y1": 80, "x2": 300, "y2": 80, "value_cm": 400},
                       {"x1": 320, "y1": 100, "x2": 320, "y2": 250, "value_cm": 300}],
    }
    m, info = hs.ai_to_model(ai, 1000, 800)
    assert info["scale_source"] == "cote" and abs(info["scale_cm_per_px"] - 2) < 0.01
    w0, w1 = m["walls"][0], m["walls"][1]
    assert w0["y1"] == w0["y2"]  # îndreptat
    assert (w1["x1"], w1["y1"]) == (w0["x2"], w0["y2"])  # colț închis
    assert len(m["openings"]) == 1  # ușa de departe e ignorată
    o = m["openings"][0]
    assert o["kind"] == "window" and o["width"] == 120 and abs(o["offset"] - 200) < 5
    assert m["rooms"][0]["floor"] == "parchet_stejar"
    hs.clean_model(m)


def test_estimate_scale_fallbacks():
    s, src = hs.estimate_scale({"rooms": [{"area_m2": 16, "points": [[0, 0], [100, 0], [100, 100], [0, 100]]}]}, 1000, 800)
    assert src == "suprafete" and abs(s - 4) < 0.01
    s, src = hs.estimate_scale({}, 1200, 600)
    assert src == "ipoteza" and s == 1.0


def test_render_prompt_keeps_geometry():
    p = hs.render_prompt("scandinav", "Living", ["pereți: cărămidă"], ["canapea"], "lumină caldă")
    assert "same camera angle" in p and "Scandinavian" in p and "cărămidă" in p and "lumină caldă" in p


# ------------------------------------------------------------------ rute (DB fals)
class _Cur:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, *_a, **_k):
        return self

    def __aiter__(self):
        self._it = iter(list(self.docs))
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


def _match(d, q):
    for k, v in q.items():
        if k == "$or":
            if not any(_match(d, sub) for sub in v):
                return False
            continue
        dv = d.get(k)
        if isinstance(dv, list) and not isinstance(v, list):
            if v not in dv:
                return False
        elif dv != v:
            return False
    return True


class _Coll:
    def __init__(self):
        self.docs = []

    async def insert_one(self, doc):
        from bson import ObjectId
        doc.setdefault("_id", ObjectId())
        self.docs.append(doc)

        class R:
            inserted_id = doc["_id"]
        return R()

    async def find_one(self, q):
        return next((d for d in self.docs if _match(d, q)), None)

    def find(self, q=None):
        return _Cur([d for d in self.docs if _match(d, q or {})])

    async def count_documents(self, q):
        return len([d for d in self.docs if _match(d, q)])

    async def update_one(self, q, upd):
        d = await self.find_one(q)
        if d:
            d.update(upd.get("$set", {}))

    async def delete_one(self, q):
        self.docs = [d for d in self.docs if not _match(d, q)]


class _DB:
    def __init__(self):
        self.studio_projects, self.studio_usage, self.users, self.city_partner_products = _Coll(), _Coll(), _Coll(), _Coll()


@pytest.fixture
def client(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import routes.home_studio as rs
    from deps import get_current_user

    fake = _DB()
    monkeypatch.setattr(rs, "db", fake)
    store = {}
    monkeypatch.setattr(rs.storage_client, "put_object", lambda p, b, c=None: store.__setitem__(p, (b, c)))
    monkeypatch.setattr(rs.storage_client, "get_object", lambda p: store[p])
    monkeypatch.setattr(rs.storage_client, "delete_object", lambda p: store.pop(p, None))
    app = FastAPI()
    app.include_router(rs.router)
    who = {"u": {"id": "owner1", "role": "client", "email": "o@x.ro"}}
    app.dependency_overrides[get_current_user] = lambda: who["u"]
    c = TestClient(app)
    c.who, c.fake, c.store = who, fake, store
    return c


def test_project_lifecycle_and_access(client):
    r = client.post("/api/studio/projects", json={"name": "Apartament", "template": "apartment"})
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    assert r.json()["stats"]["rooms"] == 5
    assert client.get("/api/studio/projects").json()["projects"][0]["id"] == pid

    # străinul nu vede proiectul
    client.who["u"] = {"id": "stranger", "role": "client", "email": "s@x.ro"}
    assert client.get(f"/api/studio/projects/{pid}").status_code == 404

    # proprietarul invită un designer
    client.fake.users.docs.append({"id": "des1", "email": "d@x.ro", "name": "Dana"})
    client.who["u"] = {"id": "owner1", "role": "client", "email": "o@x.ro"}
    assert client.post(f"/api/studio/projects/{pid}/members", json={"email": "nimeni@x.ro"}).status_code == 404
    assert client.post(f"/api/studio/projects/{pid}/members", json={"email": "D@x.ro", "role": "designer"}).status_code == 200

    client.who["u"] = {"id": "des1", "role": "specialist", "email": "d@x.ro"}
    assert client.get("/api/studio/projects").json()["projects"][0]["role"] == "designer"
    model = client.get(f"/api/studio/projects/{pid}").json()["model"]
    model["items"].append({"kind": "armchair", "x": 50, "y": 50, "w": 80, "d": 80, "h": 90})
    r = client.put(f"/api/studio/projects/{pid}", json={"model": model})
    assert r.status_code == 200 and r.json()["stats"]["items"] == len(model["items"])
    assert client.delete(f"/api/studio/projects/{pid}").status_code == 403

    # vizualizatorul nu poate edita
    client.fake.users.docs.append({"id": "v1", "email": "v@x.ro"})
    client.who["u"] = {"id": "owner1", "role": "client", "email": "o@x.ro"}
    client.post(f"/api/studio/projects/{pid}/members", json={"email": "v@x.ro", "role": "viewer"})
    client.who["u"] = {"id": "v1", "role": "client", "email": "v@x.ro"}
    assert client.put(f"/api/studio/projects/{pid}", json={"name": "x"}).status_code == 403

    client.who["u"] = {"id": "owner1", "role": "client", "email": "o@x.ro"}
    assert client.delete(f"/api/studio/projects/{pid}").status_code == 200
    assert client.get("/api/studio/projects").json()["projects"] == []


def test_plan_upload_and_file_access(client):
    pid = client.post("/api/studio/projects", json={"name": "P"}).json()["id"]
    r = client.post(f"/api/studio/projects/{pid}/plan-image", files={"file": ("p.png", _png(800, 600), "image/png")})
    assert r.status_code == 200, r.text
    name = r.json()["plan_image"]["name"]
    assert r.json()["model"]["underlay"]["w"] == 800
    assert client.get(f"/api/studio/projects/{pid}/files/{name}").status_code == 200
    assert client.get(f"/api/studio/projects/{pid}/files/altceva.jpg").status_code == 404
    # underlay străin e eliminat la salvare
    m = client.get(f"/api/studio/projects/{pid}").json()["model"]
    m["underlay"]["path"] = "studio/alt/plan.jpg"
    client.put(f"/api/studio/projects/{pid}", json={"model": m})
    assert client.get(f"/api/studio/projects/{pid}").json()["model"]["underlay"] is None


def test_render_quota(client, monkeypatch):
    import routes.home_studio as rs
    monkeypatch.setenv("STUDIO_RENDER_LIMIT", "1")
    pid = client.post("/api/studio/projects", json={"name": "P", "template": "room"}).json()["id"]

    import base64

    async def fake_mm(self, msg):
        return "", [{"mime_type": "image/png", "data": base64.b64encode(_png(400, 300)).decode()}]
    import llm_chat
    monkeypatch.setattr(llm_chat.LlmChat, "send_message_multimodal_response", fake_mm)
    shot = "data:image/png;base64," + base64.b64encode(_png(400, 300)).decode()
    r = client.post(f"/api/studio/projects/{pid}/render", json={"image": shot, "style": "japandi"})
    assert r.status_code == 200, r.text
    assert r.json()["renders_used"] == 1
    assert client.post(f"/api/studio/projects/{pid}/render", json={"image": shot}).status_code == 429
    name = r.json()["render"]["name"]
    assert client.get(f"/api/studio/projects/{pid}/files/{name}").status_code == 200
    assert client.delete(f"/api/studio/projects/{pid}/renders/{name}").status_code == 200
    assert rs  # modul folosit
