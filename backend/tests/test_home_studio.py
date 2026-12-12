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

    async def update_many(self, q, upd):
        for d in self.docs:
            if _match(d, q):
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


def test_local_render_free_and_faithful_ai(client, monkeypatch):
    import base64
    monkeypatch.setenv("STUDIO_RENDER_LIMIT", "1")
    pid = client.post("/api/studio/projects", json={"name": "P", "template": "room"}).json()["id"]
    shot = "data:image/png;base64," + base64.b64encode(_png(400, 300)).decode()
    # randarea foto din browser nu consumă randări AI, oricâte
    for _ in range(3):
        r = client.post(f"/api/studio/projects/{pid}/renders/local", json={"image": shot, "room": "Living", "light": "zi"})
        assert r.status_code == 200, r.text
    photo = r.json()["render"]
    assert photo["kind"] == "photo" and photo["light"] == "zi"
    assert client.get(f"/api/studio/projects/{pid}/files/{photo['name']}").status_code == 200
    bad = "data:image/gif;base64," + base64.b64encode(b"GIF89a" + b"0" * 2000).decode()
    assert client.post(f"/api/studio/projects/{pid}/renders/local", json={"image": bad}).status_code == 400

    seen = {}

    async def fake_mm(self, msg):
        seen["text"] = msg.text
        return "", [{"mime_type": "image/png", "data": base64.b64encode(_png(400, 300)).decode()}]
    import llm_chat
    monkeypatch.setattr(llm_chat.LlmChat, "send_message_multimodal_response", fake_mm)
    r = client.post(f"/api/studio/projects/{pid}/render",
                    json={"image": shot, "mode": "faithful", "source": photo["name"], "items": ["canapea"]})
    assert r.status_code == 200, r.text
    ai = r.json()["render"]
    assert ai["mode"] == "faithful" and ai["source"] == photo["name"] and ai["kind"] == "ai"
    assert "do NOT add, remove" in seen["text"]
    renders = client.get(f"/api/studio/projects/{pid}").json().get("renders") or []
    assert len(renders) == 4


# ------------------------------------------------------------------ modele 3D
def _glb(meta=None, pad_to=0):
    import json as _json
    import struct
    js = _json.dumps(meta or {"asset": {"version": "2.0"}, "scenes": [{"nodes": []}]}).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    body = struct.pack("<I4s", len(js), b"JSON") + js
    if pad_to:
        body += b"\0" * pad_to
    return struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body


def test_check_glb_and_model_url():
    hs.check_glb(_glb())
    for bad in (b"", b"PK\x03\x04" + b"\0" * 40, _glb()[:-4], _glb(pad_to=hs.MAX_MODEL_BYTES)):
        with pytest.raises(hs.StudioError):
            hs.check_glb(bad)
    with pytest.raises(hs.StudioError):
        hs.check_glb(_glb({"asset": {"version": "2.0"}, "images": [{"uri": "https://evil.example/x.png"}]}))
    assert hs.clean_model_url("/studio-models/kenney/sofa.glb") == "/studio-models/kenney/sofa.glb"
    assert hs.clean_model_url("/api/studio/models/" + "a" * 24 + "/" + "b" * 16 + ".glb")
    for bad in ("https://evil.example/a.glb", "/studio-models/../x.glb", "javascript:alert(1)", "/studio-models/a.obj", None):
        assert hs.clean_model_url(bad) is None
    m = hs.clean_model({"items": [{"kind": "sofa", "model": "https://x/y.glb"}, {"kind": "bed", "model": "/studio-models/bed.glb"}]})
    assert [i["model"] for i in m["items"]] == [None, "/studio-models/bed.glb"]


def test_product_model_upload_serve_and_catalog(client):
    from bson import ObjectId
    pid = ObjectId()
    client.fake.city_partner_products.docs.append({"_id": pid, "name": "Canapea", "active": True, "width_cm": 200,
                                                  "depth_cm": 90, "height_cm": 80, "studio_kind": "sofa"})
    url = f"/api/studio/products/{pid}/model"
    # doar super admin
    assert client.post(url, files={"file": ("m.glb", _glb(), "model/gltf-binary")}).status_code == 403
    client.who["u"] = {"id": "adm", "role": "admin", "email": "a@x.ro", "admin_scope": "general"}
    assert client.post(url, files={"file": ("m.obj", b"v 0 0 0\n", "text/plain")}).status_code == 400
    r = client.post(url, files={"file": ("m.glb", _glb(), "model/gltf-binary")})
    assert r.status_code == 200, r.text
    first = r.json()["model_url"]
    g = client.get(first)
    assert g.status_code == 200 and g.content[:4] == b"glTF" and "immutable" in g.headers["cache-control"]
    assert client.get(f"/api/studio/models/{pid}/nu-exista.glb").status_code == 404
    # înlocuirea șterge fișierul vechi
    second = client.post(url, files={"file": ("m.glb", _glb(), "model/gltf-binary")}).json()["model_url"]
    assert second != first and client.get(first).status_code == 404
    client.who["u"] = {"id": "owner1", "role": "client", "email": "o@x.ro"}
    prods = client.get("/api/studio/catalog").json()["products"]
    assert prods[0]["model_url"] == second
    client.who["u"] = {"id": "adm", "role": "admin", "email": "a@x.ro", "admin_scope": "general"}
    assert client.delete(url).status_code == 200
    assert client.get(second).status_code == 404


def test_project_model_upload_by_editor(client):
    pid = client.post("/api/studio/projects", json={"name": "P"}).json()["id"]
    url = f"/api/studio/projects/{pid}/models"
    assert client.post(url, files={"file": ("m.obj", b"v 0 0 0\n", "text/plain")}).status_code == 400
    r = client.post(url, files={"file": ("m.glb", _glb(), "model/gltf-binary")})
    assert r.status_code == 200, r.text
    mu = r.json()["model_url"]
    assert hs.clean_model_url(mu) == mu
    assert client.get(mu).content[:4] == b"glTF"
    client.who["u"] = {"id": "strain", "role": "client", "email": "s@x.ro"}
    assert client.post(url, files={"file": ("m.glb", _glb(), "model/gltf-binary")}).status_code == 404


def test_clean_model_v2_installations_layers_and_opening_styles():
    w = {"id": "w1", "x1": 0, "y1": 0, "x2": 500, "y2": 0}
    raw = {
        "walls": [w],
        "openings": [
            {"id": "o1", "wall": "w1", "kind": "door", "style": "dubla", "frame": "nuc", "leaf": "wenge"},
            {"id": "o2", "wall": "w1", "kind": "window", "style": "hacker", "frame": "<script>", "leaf": "alb"},
            {"id": "o3", "wall": "w1", "kind": "opening", "style": "dubla"},
        ],
        "fixtures": [
            {"id": "f1", "type": "priza", "x": 10, "y": 5, "z": 30, "circuit": "C1"},
            {"id": "f2", "type": "scurgere", "x": 1e12, "y": "x"},
            {"id": "bad", "type": "rachete"},
            "nu-e-obiect",
        ],
        "runs": [
            {"id": "r1", "type": "cablu", "points": [[0, 0], [10, 0, 250]], "from": "f1", "to": "fantoma", "section": 99},
            {"id": "r2", "type": "teava_rece", "points": [[0, 0]]},
            {"id": "r3", "type": "rachete", "points": [[0, 0], [1, 1]]},
        ],
        "layers": {"electric": False, "apa": "da", "necunoscut": False},
    }
    m = hs.clean_model(raw)
    assert m["version"] == 2
    o1, o2, o3 = m["openings"]
    assert (o1["style"], o1["frame"], o1["leaf"]) == ("dubla", "nuc", "wenge")
    assert (o2["style"], o2["frame"]) == ("c2", None) and "leaf" not in o2
    assert "style" not in o3
    assert [f["id"] for f in m["fixtures"]] == ["f1", "f2"]
    assert m["fixtures"][0]["circuit"] == "C1"
    assert m["fixtures"][1]["x"] == hs.COORD_LIMIT and m["fixtures"][1]["y"] == 0
    assert [r["id"] for r in m["runs"]] == ["r1"]
    r1 = m["runs"][0]
    assert r1["points"] == [[0, 0, 0], [10, 0, 250]]
    assert (r1["from"], r1["to"], r1["section"]) == ("f1", None, 50)
    assert m["layers"] == {"arhitectura": True, "mobilier": True, "apa": True, "canalizare": True, "electric": False, "hvac": True, "incalzire": True, "gaz": True}


def test_clean_model_v2_limits_and_v1_compat():
    with pytest.raises(hs.StudioError):
        hs.clean_model({"fixtures": [{"type": "priza"}] * (hs.MAX_FIXTURES + 1)})
    with pytest.raises(hs.StudioError):
        hs.clean_model({"runs": [{"type": "cablu", "points": [[0, 0]] * (hs.MAX_RUN_POINTS + 1)}]})
    # model v1 (fără colecțiile noi) trece și iese v2 complet
    m = hs.clean_model({"version": 1, "walls": [], "items": []})
    assert m["version"] == 2 and m["fixtures"] == [] and m["runs"] == []
    assert all(m["layers"].values())
    assert hs.clean_model(m) == m  # idempotent


def test_hvac_fixtures_and_runs_kept():
    m = hs.clean_model({
        "fixtures": [{"id": "a1", "type": "ac_interior", "x": 10, "y": 10, "z": 220, "w": 90, "d": 25, "h": 30}],
        "runs": [{"id": "t1", "type": "tubulatura", "points": [[0, 0], [100, 0]], "diameter": 12.5}],
        "layers": {"hvac": False},
    })
    assert [f["type"] for f in m["fixtures"]] == ["ac_interior"]
    assert m["runs"][0]["diameter"] == 12.5
    assert m["layers"]["hvac"] is False


def test_wall_attached_heating_gas():
    m = hs.clean_model({
        "walls": [{"id": "w1", "x1": 0, "y1": 0, "x2": 400, "y2": 0, "thickness": 20, "height": 260}],
        "fixtures": [
            {"id": "c1", "type": "calorifer", "wall": "w1", "offset": 120, "side": -1, "z": 15},
            {"id": "g1", "type": "robinet_gaz", "wall": "lipsa", "offset": 50, "side": 7},
        ],
        "runs": [{"id": "t1", "type": "teava_tur", "points": [[0, 5, 10], [100, 5, 10]], "wall": "w1"},
                 {"id": "g2", "type": "teava_gaz", "points": [[0, 0], [10, 0]]}],
        "layers": {"gaz": False},
    })
    c, g = m["fixtures"]
    assert (c["wall"], c["offset"], c["side"]) == ("w1", 120, -1)
    assert (g["wall"], g["side"]) == (None, 1)
    assert [r["wall"] for r in m["runs"]] == ["w1", None]
    assert m["layers"]["gaz"] is False and m["layers"]["incalzire"] is True


def test_locked_flag_kept():
    m = hs.clean_model({
        "walls": [{"id": "w1", "x1": 0, "y1": 0, "x2": 400, "y2": 0, "thickness": 20, "height": 260, "locked": True}],
        "openings": [{"id": "o1", "wall": "w1", "kind": "door", "offset": 100, "width": 90, "locked": 1}],
        "items": [{"id": "i1", "x": 10, "y": 10, "w": 50, "d": 50, "locked": "da"}, {"id": "i2", "x": 0, "y": 0}],
    })
    assert m["walls"][0]["locked"] is True and m["openings"][0]["locked"] is True
    assert [i["locked"] for i in m["items"]] == [True, False]


def test_levels_cleaned_and_stats_summed():
    w = {"x1": 0, "y1": 0, "x2": 400, "y2": 0}
    raw = {"walls": [w], "level": {"id": "L0", "name": "Parter", "elev": 0},
           "levels": [{"id": "L1", "name": "Etaj 1", "elev": 280, "walls": [w, w], "items": [{"kind": "bed", "x": 1, "y": 1}]},
                      {"id": "L1", "name": "Subsol", "elev": -260, "walls": [w]}] + [{"name": f"E{i}", "elev": 300 * i} for i in range(9)],
           "views": [{"x": 1, "y": 2, "level": "L1"}]}
    m = hs.clean_model(raw)
    assert m["level"]["id"] == "L0" and len(m["levels"]) == hs.MAX_LEVELS - 1
    ids = [lv["id"] for lv in m["levels"]]
    assert len(set(ids)) == len(ids) and "L0" not in ids
    assert m["levels"][0]["elev"] == 280 and len(m["levels"][0]["walls"]) == 2
    assert "levels" not in m["levels"][0]  # fără niveluri imbricate
    assert m["views"][0]["level"] == "L1"
    st = hs.model_stats(m)
    assert st["levels"] == hs.MAX_LEVELS and st["walls"] == 4


def test_duplicate_variants_and_chosen(client):
    pid = client.post("/api/studio/projects", json={"name": "Casa", "template": "apartment"}).json()["id"]
    r = client.post(f"/api/studio/projects/{pid}/duplicate", json={"variant": ""})
    assert r.status_code == 200, r.text
    v2 = r.json()
    assert v2["id"] != pid and v2["name"] == "Casa · Varianta B" and v2["stats"]["rooms"] == 5
    v3 = client.post(f"/api/studio/projects/{v2['id']}/duplicate", json={"variant": "Open space"}).json()
    lst = client.get(f"/api/studio/projects/{pid}/variants").json()
    assert [v["variant"] for v in lst["variants"]] == ["Varianta A", "Varianta B", "Open space"]
    assert {v["group_id"] for v in lst["variants"]} == {pid}

    assert client.put(f"/api/studio/projects/{v3['id']}", json={"chosen": True}).status_code == 200
    assert client.put(f"/api/studio/projects/{v2['id']}", json={"chosen": True}).status_code == 200
    chosen = [v["id"] for v in client.get(f"/api/studio/projects/{v3['id']}/variants").json()["variants"] if v["chosen"]]
    assert chosen == [v2["id"]]

    # străinul nu vede variantele și nu poate clona
    client.who["u"] = {"id": "stranger", "role": "client", "email": "s@x.ro"}
    assert client.get(f"/api/studio/projects/{pid}/variants").status_code == 404
    assert client.post(f"/api/studio/projects/{pid}/duplicate", json={}).status_code == 404
    # ștergerea unei variante nu le atinge pe celelalte
    client.who["u"] = {"id": "owner1", "role": "client", "email": "o@x.ro"}
    assert client.delete(f"/api/studio/projects/{pid}").status_code == 200
    assert len(client.get(f"/api/studio/projects/{v2['id']}/variants").json()["variants"]) == 2


def test_clean_model_keeps_product_spec():
    tex = "data:image/jpeg;base64," + "A" * 100
    raw = {"items": [
        {"kind": "custom", "spec": {"type": "dulap", "params": {"doors": 2, "x": "rau", "b": True}, "finish": "stejar", "evil": 1}},
        {"kind": "custom", "spec": {"type": "photo", "mode": "rotatie", "outline": [[0, 0], [2, 0], [1, 1], "x"],
                                    "profile": [[0.5, 0]], "tex": tex, "color": "#aabbcc", "name": "Vaza"}},
        {"kind": "custom", "spec": {"type": "photo", "outline": [[0, 0]], "tex": tex}},
        {"kind": "custom", "spec": {"type": "photo", "mode": "x", "outline": [[0, 0], [1, 0], [1, 1]], "tex": "javascript:1"}},
    ]}
    it = hs.clean_model(raw)["items"]
    assert it[0]["spec"] == {"type": "dulap", "params": {"doors": 2.0}, "finish": "stejar"}
    assert it[1]["spec"]["outline"] == [[0, 0], [1, 0], [1, 1]] and it[1]["spec"]["tex"] == tex
    assert "spec" not in it[2]
    assert it[3]["spec"]["mode"] == "frontal" and it[3]["spec"]["tex"] is None


def test_clean_room_scan_keeps_only_known_keys_and_clamps():
    ai = {"objects": [
        {"kind": "armchair", "label": "Fotoliu verde", "against": "left", "u": 1.7, "v": -2, "w": 9999, "d": 85, "h": 90, "color": "#3A5F3a"},
        {"kind": "rocket", "against": "ceiling", "w": 50},
        "gunoi",
    ], "finishes": {"floor": "parchet_stejar", "wall": "neon", "wall_color": "red", "floor_color": "#aabbcc"}}
    out = hs.clean_room_scan(ai, ["armchair", "box"], ["parchet_stejar"], ["vopsea_alb"])
    a, b = out["objects"]
    assert a["kind"] == "armchair" and a["against"] == "left" and a["u"] == 1 and a["v"] == 0 and a["w"] == 600
    assert a["color"] == "#3a5f3a"
    assert b["kind"] == "box" and b["against"] == "none" and b["color"] is None
    assert out["finishes"] == {"floor": "parchet_stejar", "wall": None, "wall_color": None, "floor_color": "#aabbcc"}


def test_clean_room_scan_rejects_non_dict_and_caps_count():
    with pytest.raises(hs.StudioError):
        hs.clean_room_scan([], ["box"], [], [])
    out = hs.clean_room_scan({"objects": [{"kind": "box"}] * 50}, ["box"], [], [])
    assert len(out["objects"]) == 30
