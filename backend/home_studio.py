"""Studio de design interior — logică pură (fără DB): modelul locuinței, poza planului, citirea AI.

Modelul locuinței (unități: centimetri, axa y în jos ca în desen):
    {
      "version": 2,
      "walls":    [{"id", "x1", "y1", "x2", "y2", "thickness", "height", "finish": {"a": mat, "b": mat}}],
      "openings": [{"id", "wall", "kind": "door"|"window"|"opening", "offset", "width", "height", "sill"}],
      "rooms":    [{"id", "name", "type", "points": [[x, y], ...], "floor": mat}],
      "items":    [{"id", "kind", "x", "y", "rot", "w", "d", "h", "color", "product_id"?}],
      "fixtures": [{"id", "type", "x", "y", "z", "rot", "w", "d", "h", "room"?, "circuit"?, "label"?}],
      "runs":     [{"id", "type", "points": [[x, y, z], ...], "from"?, "to"?, "diameter", "section"?, "circuit"?}],
      "layers":   {"arhitectura": bool, "mobilier": bool, "apa": bool, "canalizare": bool, "electric": bool, "hvac": bool},
      "underlay": {"path", "x", "y", "scale", "opacity"} | null,
      "settings": {"wall_height": 260}
    }
`offset` = distanța de la capătul (x1, y1) al peretelui la centrul golului.
"""
from __future__ import annotations

import io
import json
import math
import re
import uuid
from typing import Any

from PIL import Image, ImageOps

PLAN_MAX_EDGE = 2400
MIN_EDGE = 300
MAX_WALLS = 400
MAX_ITEMS = 600
MAX_ROOMS = 80
MAX_OPENINGS = 300
MAX_FIXTURES = 600
MAX_RUNS = 600
MAX_RUN_POINTS = 200
MODEL_VERSION = 2
MAX_LEVELS = 6  # etajul activ + încă 5 (subsol, etaje)
LEVEL_KEYS = ("walls", "openings", "rooms", "items", "fixtures", "runs")

# Oglinda lui frontend/src/views/studio/model/schema.js (ELEMENT_TYPES) — țineți-le sincron.
DISCIPLINES = ("arhitectura", "mobilier", "apa", "canalizare", "electric", "hvac", "incalzire", "gaz")
FIXTURE_TYPES = {
    "apa_rece", "apa_calda", "robinet_trecere", "contor_apa", "centrala",
    "scurgere", "sifon_pardoseala", "coloana",
    "priza", "priza_dubla", "intrerupator", "lampa", "tablou", "doza",
    "gura_refulare", "gura_absorbtie", "ventilator", "hota", "ac_interior", "ac_exterior",
    "recuperator", "termostat",
    "calorifer", "distribuitor", "robinet_calorifer",
    "contor_gaz", "robinet_gaz", "racord_aragaz",
}
RUN_TYPES = {"teava_rece", "teava_calda", "teava_canal", "cablu", "tubulatura", "traseu_freon", "condens",
             "teava_tur", "teava_retur", "incalzire_pardoseala", "teava_gaz"}
# Oglinda lui OPENING_STYLES / FRAME_COLORS / LEAF_COLORS din studioLib.js.
OPENING_STYLES = {
    "door": {"plina", "geam", "panouri", "dubla", "glisanta", "intrare"},
    "window": {"c1", "c2", "c3", "fix", "balcon", "mansarda"},
}
FRAME_COLORS = {"alb", "antracit", "stejar", "nuc", "negru"}
LEAF_COLORS = {"stejar", "alb", "nuc", "gri", "wenge", "antracit"}
COORD_LIMIT = 100_000  # 1 km în cm — orice depășește e eroare

ROOM_TYPES = {
    "living": "Living", "dormitor": "Dormitor", "bucatarie": "Bucătărie", "baie": "Baie",
    "hol": "Hol", "birou": "Birou", "camera_copii": "Cameră copii", "dressing": "Dressing",
    "balcon": "Balcon", "debara": "Debara", "sufragerie": "Sufragerie", "alta": "Altă cameră",
}


class StudioError(ValueError):
    pass


def new_id() -> str:
    return uuid.uuid4().hex[:10]


def empty_model() -> dict:
    return {"version": MODEL_VERSION, "walls": [], "openings": [], "rooms": [], "items": [],
            "fixtures": [], "runs": [], "layers": {d: True for d in DISCIPLINES},
            "underlay": None, "settings": {"wall_height": 260}, "views": [],
            "level": {"id": "L0", "name": "Parter", "elev": 0}, "levels": []}


def rect_template(w: float = 600, h: float = 450, name: str = "Living", rtype: str = "living") -> dict:
    """O cameră dreptunghiulară cu ușă și fereastră — pornire rapidă."""
    m = empty_model()
    pts = [(0, 0), (w, 0), (w, h), (0, h)]
    for i in range(4):
        (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % 4]
        m["walls"].append({"id": new_id(), "x1": x1, "y1": y1, "x2": x2, "y2": y2, "thickness": 20, "height": 260})
    m["openings"].append({"id": new_id(), "wall": m["walls"][0]["id"], "kind": "window", "offset": w / 2,
                          "width": 150, "height": 140, "sill": 90})
    m["openings"].append({"id": new_id(), "wall": m["walls"][3]["id"], "kind": "door", "offset": h - 80,
                          "width": 90, "height": 210, "sill": 0})
    m["rooms"].append({"id": new_id(), "name": name, "type": rtype, "points": [list(p) for p in pts], "floor": "parchet_stejar"})
    return m


# ------------------------------------------------------------------ validare model
def _num(v: Any, lo: float, hi: float, default: float | None = None) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        if default is None:
            raise StudioError("valoare numerică invalidă")
        return default
    if math.isnan(f) or math.isinf(f):
        if default is None:
            raise StudioError("valoare numerică invalidă")
        return default
    return max(lo, min(hi, f))


def _str(v: Any, n: int = 60) -> str:
    return str(v or "")[:n]


# Modele 3D: doar biblioteca proprie (servită static) sau modelele urcate la produsele partenerilor.
MAX_MODEL_BYTES = 4 * 1024 * 1024  # sub limita de corp a funcțiilor serverless
_MODEL_URL_RE = re.compile(r"^(/studio-models/[a-z0-9][a-z0-9_\-/]{0,120}\.glb|/api/studio/models/[a-f0-9]{24}/[a-f0-9]{16}\.glb)$")
MODEL_NAME_RE = re.compile(r"^[a-f0-9]{16}\.glb$")


def clean_model_url(v: Any) -> str | None:
    s = str(v or "")
    return s if s and ".." not in s and _MODEL_URL_RE.match(s) else None


def check_glb(data: bytes, max_bytes: int = MAX_MODEL_BYTES) -> None:
    """GLB 2.0 valid: antet `glTF`, versiunea 2, lungime corectă, primul bloc JSON cu `asset`."""
    if not data or len(data) < 20:
        raise StudioError("Fișierul nu e un model GLB.")
    if len(data) > max_bytes:
        raise StudioError(f"Modelul depășește {max_bytes // (1024 * 1024)} MB. Micșorează texturile.")
    magic, version, length = data[:4], int.from_bytes(data[4:8], "little"), int.from_bytes(data[8:12], "little")
    if magic != b"glTF" or version != 2 or length != len(data):
        raise StudioError("Fișierul nu e un model GLB 2.0 valid.")
    clen, ctype = int.from_bytes(data[12:16], "little"), data[16:20]
    if ctype != b"JSON" or 20 + clen > len(data):
        raise StudioError("Fișierul nu e un model GLB 2.0 valid.")
    try:
        meta = json.loads(data[20:20 + clen].decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as ex:
        raise StudioError("Fișierul nu e un model GLB 2.0 valid.") from ex
    if not isinstance(meta, dict) or "asset" not in meta:
        raise StudioError("Fișierul nu e un model GLB 2.0 valid.")
    if any("uri" in b and not str(b["uri"]).startswith("data:") for b in (meta.get("buffers") or []) + (meta.get("images") or [])
           if isinstance(b, dict)):
        raise StudioError("Modelul trimite la fișiere externe. Exportă-l ca GLB cu totul inclus.")


# Produse modelate (kind "custom"): parametrice sau din poză. Textura din poză e mică (JPEG inline).
PHOTO_MODES = ("frontal", "profil", "rotatie")
MAX_SPEC_TEX = 80_000


def _pairs(v: Any, n: int) -> list:
    if not isinstance(v, list):
        return []
    return [[round(_num(p[0], 0, 1, 0), 3), round(_num(p[1], 0, 1, 0), 3)] for p in v[:n]
            if isinstance(p, (list, tuple)) and len(p) >= 2]


def clean_spec(v: Any) -> dict | None:
    if not isinstance(v, dict):
        return None
    t = _str(v.get("type"), 20)
    if not t:
        return None
    if t == "photo":
        outline = _pairs(v.get("outline"), 400)
        if len(outline) < 3:
            return None
        tex = v.get("tex")
        tex = tex if isinstance(tex, str) and tex.startswith("data:image/jpeg;base64,") and len(tex) <= MAX_SPEC_TEX else None
        return {"type": "photo", "mode": v.get("mode") if v.get("mode") in PHOTO_MODES else "frontal",
                "outline": outline, "profile": _pairs(v.get("profile"), 200), "tex": tex,
                "color": _str(v.get("color"), 20) or None, "name": _str(v.get("name"), 80)}
    params = v.get("params") if isinstance(v.get("params"), dict) else {}
    out = {"type": t, "params": {_str(k, 30): _num(x, -10000, 10000, 0) for k, x in list(params.items())[:20]
                                 if isinstance(x, (int, float)) and not isinstance(x, bool)}}
    for k in ("finish", "front", "fabric", "metal"):
        if isinstance(v.get(k), str):
            out[k] = _str(v[k], 20)
    return out


def clean_model(raw: Any, _nested: bool = False) -> dict:
    """Validează și normalizează un model trimis de client (nu are încredere în nimic)."""
    if not isinstance(raw, dict):
        raise StudioError("Modelul trebuie să fie un obiect.")
    L = COORD_LIMIT
    m = empty_model()
    s = raw.get("settings") or {}
    m["settings"] = {"wall_height": _num(s.get("wall_height"), 200, 600, 260)}
    walls = raw.get("walls") or []
    if len(walls) > MAX_WALLS:
        raise StudioError("Prea mulți pereți.")
    ids = set()
    for w in walls:
        if not isinstance(w, dict):
            continue
        wid = _str(w.get("id"), 40) or new_id()
        x1, y1, x2, y2 = (_num(w.get(k), -L, L) for k in ("x1", "y1", "x2", "y2"))
        if math.hypot(x2 - x1, y2 - y1) < 1:
            continue
        fin = w.get("finish") if isinstance(w.get("finish"), dict) else {}
        m["walls"].append({
            "id": wid, "x1": x1, "y1": y1, "x2": x2, "y2": y2,
            "thickness": _num(w.get("thickness"), 5, 80, 20),
            "height": _num(w.get("height"), 100, 600, m["settings"]["wall_height"]),
            "finish": {"a": _str(fin.get("a"), 40) or None, "b": _str(fin.get("b"), 40) or None},
            "locked": bool(w.get("locked")),
        })
        ids.add(wid)
    ops = raw.get("openings") or []
    if len(ops) > MAX_OPENINGS:
        raise StudioError("Prea multe goluri.")
    for o in ops:
        if not isinstance(o, dict) or o.get("wall") not in ids:
            continue
        kind = o.get("kind") if o.get("kind") in ("door", "window", "opening") else "door"
        op = {
            "id": _str(o.get("id"), 40) or new_id(), "wall": o["wall"], "kind": kind,
            "offset": _num(o.get("offset"), 0, L, 0), "width": _num(o.get("width"), 30, 600, 90),
            "height": _num(o.get("height"), 30, 400, 210 if kind == "door" else 140),
            "sill": _num(o.get("sill"), 0, 300, 0 if kind != "window" else 90),
            "flip": bool(o.get("flip")), "locked": bool(o.get("locked")),
        }
        if kind in OPENING_STYLES:
            op["style"] = o.get("style") if o.get("style") in OPENING_STYLES[kind] else ("plina" if kind == "door" else "c2")
            op["frame"] = o.get("frame") if o.get("frame") in FRAME_COLORS else None
            if kind == "door":
                op["leaf"] = o.get("leaf") if o.get("leaf") in LEAF_COLORS else None
        m["openings"].append(op)
    rooms = raw.get("rooms") or []
    if len(rooms) > MAX_ROOMS:
        raise StudioError("Prea multe camere.")
    for r in rooms:
        if not isinstance(r, dict):
            continue
        pts = [[_num(p[0], -L, L), _num(p[1], -L, L)] for p in (r.get("points") or [])
               if isinstance(p, (list, tuple)) and len(p) >= 2][:64]
        if len(pts) < 3:
            continue
        rtype = r.get("type") if r.get("type") in ROOM_TYPES else "alta"
        m["rooms"].append({"id": _str(r.get("id"), 40) or new_id(), "name": _str(r.get("name"), 60) or ROOM_TYPES[rtype],
                           "type": rtype, "points": pts, "floor": _str(r.get("floor"), 40) or None,
                           "locked": bool(r.get("locked"))})
    items = raw.get("items") or []
    if len(items) > MAX_ITEMS:
        raise StudioError("Prea multe obiecte.")
    for it in items:
        if not isinstance(it, dict):
            continue
        m["items"].append({
            "id": _str(it.get("id"), 40) or new_id(), "kind": _str(it.get("kind"), 40) or "box",
            "x": _num(it.get("x"), -L, L, 0), "y": _num(it.get("y"), -L, L, 0),
            "z": _num(it.get("z"), 0, 500, 0), "rot": _num(it.get("rot"), -360, 360, 0),
            "w": _num(it.get("w"), 1, 2000, 60), "d": _num(it.get("d"), 1, 2000, 60), "h": _num(it.get("h"), 1, 600, 80),
            "color": _str(it.get("color"), 20) or None, "material": _str(it.get("material"), 40) or None,
            "label": _str(it.get("label"), 80) or None, "product_id": _str(it.get("product_id"), 40) or None,
            "model": clean_model_url(it.get("model")), "locked": bool(it.get("locked")),
            **({"spec": sp} if (sp := clean_spec(it.get("spec"))) else {}),
        })
    fixtures = raw.get("fixtures") or []
    if not isinstance(fixtures, list) or len(fixtures) > MAX_FIXTURES:
        raise StudioError("Prea multe puncte de instalații.")
    fids = set()
    for f in fixtures:
        if not isinstance(f, dict) or f.get("type") not in FIXTURE_TYPES:
            continue
        fid = _str(f.get("id"), 40) or new_id()
        fids.add(fid)
        m["fixtures"].append({
            "id": fid, "type": f["type"],
            "x": _num(f.get("x"), -L, L, 0), "y": _num(f.get("y"), -L, L, 0), "z": _num(f.get("z"), 0, 600, 0),
            "rot": _num(f.get("rot"), -360, 360, 0),
            "w": _num(f.get("w"), 1, 300, 10), "d": _num(f.get("d"), 1, 300, 10), "h": _num(f.get("h"), 1, 600, 10),
            "room": _str(f.get("room"), 40) or None, "circuit": _str(f.get("circuit"), 40) or None,
            "label": _str(f.get("label"), 80) or None,
            # prins de perete: poziția se calculează din perete + offset + fața peretelui
            "wall": f.get("wall") if f.get("wall") in ids else None,
            "offset": _num(f.get("offset"), 0, L, 0),
            "side": -1 if f.get("side") == -1 else 1,
            "locked": bool(f.get("locked")),
        })
    runs = raw.get("runs") or []
    if not isinstance(runs, list) or len(runs) > MAX_RUNS:
        raise StudioError("Prea multe trasee.")
    for r in runs:
        if not isinstance(r, dict) or r.get("type") not in RUN_TYPES:
            continue
        pts = r.get("points") or []
        if not isinstance(pts, list) or len(pts) > MAX_RUN_POINTS:
            raise StudioError("Traseu cu prea multe puncte.")
        pts = [[_num(p[0], -L, L), _num(p[1], -L, L), _num(p[2] if len(p) > 2 else 0, -100, 600, 0)]
               for p in pts if isinstance(p, (list, tuple)) and len(p) >= 2]
        if len(pts) < 2:
            continue
        run = {"id": _str(r.get("id"), 40) or new_id(), "type": r["type"], "points": pts,
               "from": r.get("from") if r.get("from") in fids else None,
               "to": r.get("to") if r.get("to") in fids else None,
               "diameter": _num(r.get("diameter"), 0.5, 30, 2),
               "circuit": _str(r.get("circuit"), 40) or None,
               "wall": r.get("wall") if r.get("wall") in ids else None, "locked": bool(r.get("locked"))}
        if r["type"] == "cablu":
            run["section"] = _num(r.get("section"), 0.5, 50, 2.5)
        m["runs"].append(run)
    lay = raw.get("layers") if isinstance(raw.get("layers"), dict) else {}
    m["layers"] = {d: lay.get(d) is not False for d in DISCIPLINES}
    u = raw.get("underlay")
    if isinstance(u, dict) and u.get("path"):
        m["underlay"] = {"path": _str(u.get("path"), 200), "x": _num(u.get("x"), -L, L, 0), "y": _num(u.get("y"), -L, L, 0),
                         "scale": _num(u.get("scale"), 0.001, 1000, 1), "opacity": _num(u.get("opacity"), 0, 1, 0.5),
                         "w": _num(u.get("w"), 1, 20000, 1000), "h": _num(u.get("h"), 1, 20000, 1000),
                         "locked": bool(u.get("locked"))}
    views = raw.get("views") if isinstance(raw.get("views"), list) else []
    for v in views[:40]:
        if not isinstance(v, dict):
            continue
        m["views"].append({
            "id": _str(v.get("id"), 40) or new_id(), "name": _str(v.get("name"), 60) or "Vedere",
            "x": _num(v.get("x"), -L, L, 0), "y": _num(v.get("y"), -L, L, 0), "z": _num(v.get("z"), 20, 3000, 160),
            "yaw": _num(v.get("yaw"), -100, 100, 0), "pitch": _num(v.get("pitch"), -1.4, 1.4, 0),
        })
        lvl = _str(v.get("level"), 40)
        if lvl:
            m["views"][-1]["level"] = lvl
    # etaje: cel activ e în colecțiile de sus; celelalte stau în `levels` cu aceleași colecții
    lv = raw.get("level") if isinstance(raw.get("level"), dict) else {}
    m["level"] = {"id": _str(lv.get("id"), 40) or "L0", "name": _str(lv.get("name"), 40) or "Parter",
                  "elev": _num(lv.get("elev"), -3000, 10000, 0)}
    if _nested:
        return m
    seen = {m["level"]["id"]}
    levels = raw.get("levels") if isinstance(raw.get("levels"), list) else []
    for lraw in levels:
        if len(m["levels"]) >= MAX_LEVELS - 1:
            break
        if not isinstance(lraw, dict):
            continue
        sub = clean_model({**{k: lraw.get(k) for k in LEVEL_KEYS}, "settings": raw.get("settings"), "level": lraw}, _nested=True)
        lid = sub["level"]["id"]
        if lid in seen:
            lid = new_id()
        seen.add(lid)
        m["levels"].append({**sub["level"], "id": lid, **{k: sub[k] for k in LEVEL_KEYS}})
    return m


def model_stats(m: dict) -> dict:
    """Suprafețe utile pentru listă și cantități (m²)."""
    def area(pts):
        a = 0.0
        for i in range(len(pts)):
            x1, y1 = pts[i]
            x2, y2 = pts[(i + 1) % len(pts)]
            a += x1 * y2 - x2 * y1
        return abs(a) / 2 / 10_000
    lv = [m] + [x for x in m.get("levels") or [] if isinstance(x, dict)]
    rooms = [r for x in lv for r in x.get("rooms") or []]
    walls = [w for x in lv for w in x.get("walls") or []]
    floor = sum(area(r["points"]) for r in rooms)
    wall_len = sum(math.hypot(w["x2"] - w["x1"], w["y2"] - w["y1"]) for w in walls) / 100
    return {"floor_m2": round(floor, 2), "rooms": len(rooms), "walls": len(walls), "levels": len(lv),
            "wall_length_m": round(wall_len, 2), "items": sum(len(x.get("items") or []) for x in lv)}


# ------------------------------------------------------------------ poza planului
def sanitize_plan_image(raw: bytes) -> dict:
    """Re-encodează poza planului: fără EXIF/GPS, rotație aplicată, max 2400 px, JPEG."""
    if not raw or len(raw) > 25 * 1024 * 1024:
        raise StudioError("Fișier gol sau prea mare (max 25 MB).")
    try:
        im = Image.open(io.BytesIO(raw))
        fmt = (im.format or "").upper()
        im.load()
    except Exception as ex:  # noqa: BLE001
        raise StudioError("Fișierul nu este o imagine validă.") from ex
    if fmt not in ("JPEG", "PNG", "WEBP"):
        raise StudioError("Acceptăm JPG, PNG sau WEBP. Pentru PDF fă o captură a paginii.")
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA", "P"):
        bg = Image.new("RGB", im.size, (255, 255, 255))
        im = im.convert("RGBA")
        bg.paste(im, mask=im.split()[-1])
        im = bg
    else:
        im = im.convert("RGB")
    if min(im.size) < MIN_EDGE:
        raise StudioError("Imaginea e prea mică pentru a citi planul.")
    im.thumbnail((PLAN_MAX_EDGE, PLAN_MAX_EDGE), Image.LANCZOS)
    out = io.BytesIO()
    im.save(out, "JPEG", quality=88, optimize=True)
    return {"data": out.getvalue(), "width": im.width, "height": im.height}


# ------------------------------------------------------------------ citirea AI a planului
RECOGNIZE_PROMPT = """You are an expert architectural floor-plan digitizer.
The image is a 2D floor plan (survey / "releveu") of an apartment or house. Image size: {w}x{h} pixels.
Extract the geometry in IMAGE PIXEL coordinates (origin top-left, x right, y down).

Return ONLY a JSON object, no prose, no markdown:
{{
  "walls": [{{"x1":0,"y1":0,"x2":0,"y2":0,"thickness_px":0,"exterior":true}}],
  "openings": [{{"kind":"door|window|opening","x":0,"y":0,"width_px":0}}],
  "rooms": [{{"name":"Living","type":"living|dormitor|bucatarie|baie|hol|birou|camera_copii|dressing|balcon|debara|sufragerie|alta","points":[[0,0],[0,0],[0,0]],"area_m2":null}}],
  "dimensions": [{{"x1":0,"y1":0,"x2":0,"y2":0,"value_cm":0}}]
}}
Rules:
- walls: wall CENTER-lines; one segment per straight wall run; connect corners exactly (share endpoints).
- openings: center point of each door/window ON a wall, and its width in pixels.
- rooms: polygon following the inner face of the walls; use the label written in the room when present (Romanian names).
- dimensions: every readable dimension line / number (in cm; convert m to cm, e.g. 3.60 -> 360) with the pixel endpoints it measures.
- If a room label includes an area (e.g. "S=14.20 mp") put it in area_m2.
- Be precise; prefer fewer, correct walls over many noisy ones."""


ROOM_SCAN_PROMPT = """You are an interior survey assistant. The image is a photo taken INSIDE a room ({room}).
List the furniture and large equipment you can see and estimate where each piece stands on the floor.

Allowed kinds (use exactly one of these keys per object; pick the closest; "box" if nothing fits):
{kinds}

Frame of reference: the camera looks at the BACK wall (the wall facing the camera).
- "against": "back" | "left" | "right" | "none" — the wall the object's back touches ("none" = free-standing).
- "u": 0..1 horizontal position across the room as seen in the photo (0 = left edge, 1 = right edge).
- "v": 0..1 depth (0 = next to the camera, 1 = at the back wall).
- "w", "d", "h": real size in cm (width, depth, height), estimated from standard furniture sizes and the room.
- "color": dominant color of the object as #rrggbb.
- "label": short Romanian name, e.g. "Fotoliu catifea verde".

Finishes: choose the closest key or null.
- floor from: {floors}
- wall from: {walls}

Return ONLY a JSON object, no prose:
{{"objects":[{{"kind":"","label":"","against":"back","u":0.5,"v":0.9,"w":0,"d":0,"h":0,"color":"#000000","confidence":0.0}}],
 "finishes":{{"floor":null,"wall":null,"wall_color":"#ffffff","floor_color":"#000000"}}}}
Rules: max 30 objects; skip small decor (vases, books, pillows), people and pets; one entry per physical piece
(two identical chairs = two entries); do not invent objects you cannot see."""

SCAN_SIDES = ("back", "left", "right", "none")
_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _hex(v: Any) -> str | None:
    return v.lower() if isinstance(v, str) and _HEX_RE.match(v) else None


def clean_room_scan(ai: Any, kinds: list[str], floors: list[str], walls: list[str]) -> dict:
    """Validează răspunsul AI la poza unei camere: doar tipuri/finisaje din listele trimise, numere în limite."""
    if not isinstance(ai, dict):
        raise StudioError("Răspuns AI invalid.")
    ks, fs, ws = set(kinds), set(floors), set(walls)
    out = []
    for o in (ai.get("objects") or [])[:30]:
        if not isinstance(o, dict):
            continue
        kind = o.get("kind") if o.get("kind") in ks else ("box" if "box" in ks else None)
        if not kind:
            continue
        side = o.get("against") if o.get("against") in SCAN_SIDES else "none"
        out.append({
            "kind": kind, "label": _str(o.get("label"), 60) or None, "against": side,
            "u": _num(o.get("u"), 0, 1, 0.5), "v": _num(o.get("v"), 0, 1, 0.5),
            "w": round(_num(o.get("w"), 10, 600, 80)), "d": round(_num(o.get("d"), 1, 400, 60)),
            "h": round(_num(o.get("h"), 1, 300, 80)), "color": _hex(o.get("color")),
            "confidence": round(_num(o.get("confidence"), 0, 1, 0.6), 2),
        })
    f = ai.get("finishes") if isinstance(ai.get("finishes"), dict) else {}
    finishes = {
        "floor": f.get("floor") if f.get("floor") in fs else None,
        "wall": f.get("wall") if f.get("wall") in ws else None,
        "wall_color": _hex(f.get("wall_color")), "floor_color": _hex(f.get("floor_color")),
    }
    return {"objects": out, "finishes": finishes}


def extract_json(text: str) -> dict:
    """Scoate primul obiect JSON dintr-un răspuns LLM (tolerează ```json ... ```)."""
    if not text:
        raise StudioError("Răspuns AI gol.")
    t = re.sub(r"```(?:json)?", "", text).strip()
    start = t.find("{")
    if start < 0:
        raise StudioError("Răspunsul AI nu conține JSON.")
    depth = 0
    for i in range(start, len(t)):
        if t[i] == "{":
            depth += 1
        elif t[i] == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(t[start:i + 1])
                except json.JSONDecodeError as ex:
                    raise StudioError("JSON AI invalid.") from ex
    raise StudioError("JSON AI incomplet.")


def _snap_axis(x1, y1, x2, y2, tol_deg=6.0):
    ang = math.degrees(math.atan2(y2 - y1, x2 - x1)) % 180
    if ang < tol_deg or ang > 180 - tol_deg:
        my = (y1 + y2) / 2
        return x1, my, x2, my
    if abs(ang - 90) < tol_deg:
        mx = (x1 + x2) / 2
        return mx, y1, mx, y2
    return x1, y1, x2, y2


def _merge_points(walls: list[dict], tol: float) -> None:
    """Unește capetele apropiate (colțuri) ca pereții să se închidă."""
    pts = []
    for w in walls:
        pts.append([w, "1"])
        pts.append([w, "2"])
    for i in range(len(pts)):
        wi, ei = pts[i]
        xi, yi = wi["x" + ei], wi["y" + ei]
        for j in range(i + 1, len(pts)):
            wj, ej = pts[j]
            if wj is wi:
                continue
            if math.hypot(wj["x" + ej] - xi, wj["y" + ej] - yi) <= tol:
                wj["x" + ej], wj["y" + ej] = xi, yi


def _proj_on_segment(px, py, w):
    dx, dy = w["x2"] - w["x1"], w["y2"] - w["y1"]
    L2 = dx * dx + dy * dy or 1
    t = max(0.0, min(1.0, ((px - w["x1"]) * dx + (py - w["y1"]) * dy) / L2))
    qx, qy = w["x1"] + t * dx, w["y1"] + t * dy
    return t, math.hypot(px - qx, py - qy)


def estimate_scale(ai: dict, img_w: int, img_h: int) -> tuple[float, str]:
    """cm per pixel: din cotele citite (mediana), altfel din suprafețele camerelor, altfel ipoteză."""
    ratios = []
    for d in ai.get("dimensions") or []:
        try:
            px = math.hypot(float(d["x2"]) - float(d["x1"]), float(d["y2"]) - float(d["y1"]))
            cm = float(d["value_cm"])
        except (KeyError, TypeError, ValueError):
            continue
        if px > 15 and 30 <= cm <= 5000:
            ratios.append(cm / px)
    if len(ratios) >= 2:
        ratios.sort()
        return ratios[len(ratios) // 2], "cote"
    areas = []
    for r in ai.get("rooms") or []:
        a = r.get("area_m2")
        pts = r.get("points") or []
        if a and len(pts) >= 3:
            try:
                px2 = abs(sum(float(pts[i][0]) * float(pts[(i + 1) % len(pts)][1]) - float(pts[(i + 1) % len(pts)][0]) * float(pts[i][1])
                              for i in range(len(pts)))) / 2
                if px2 > 100 and 1 <= float(a) <= 200:
                    areas.append(math.sqrt(float(a) * 10_000 / px2))
            except (TypeError, ValueError, IndexError):
                continue
    if areas:
        areas.sort()
        return areas[len(areas) // 2], "suprafete"
    if len(ratios) == 1:
        return ratios[0], "cota"
    # ipoteză: planul unui apartament are ~12 m pe latura lungă
    return 1200.0 / max(img_w, img_h), "ipoteza"


def ai_to_model(ai: dict, img_w: int, img_h: int, wall_height: float = 260) -> tuple[dict, dict]:
    """Transformă răspunsul AI (pixeli) într-un model în cm. Întoarce (model, info)."""
    scale, source = estimate_scale(ai, img_w, img_h)
    m = empty_model()
    m["settings"]["wall_height"] = wall_height
    raw_walls = []
    for w in (ai.get("walls") or [])[:MAX_WALLS]:
        try:
            x1, y1, x2, y2 = (float(w[k]) for k in ("x1", "y1", "x2", "y2"))
        except (KeyError, TypeError, ValueError):
            continue
        if not all(-img_w <= v <= 2 * max(img_w, img_h) for v in (x1, y1, x2, y2)):
            continue
        x1, y1, x2, y2 = _snap_axis(x1, y1, x2, y2)
        if math.hypot(x2 - x1, y2 - y1) < 8:
            continue
        th = w.get("thickness_px")
        try:
            th_cm = float(th) * scale if th else (30 if w.get("exterior") else 12)
        except (TypeError, ValueError):
            th_cm = 20
        raw_walls.append({"x1": x1, "y1": y1, "x2": x2, "y2": y2, "th": max(8, min(60, th_cm))})
    _merge_points(raw_walls, tol=max(6.0, 25 / scale))
    for w in raw_walls:
        m["walls"].append({"id": new_id(), "x1": round(w["x1"] * scale, 1), "y1": round(w["y1"] * scale, 1),
                           "x2": round(w["x2"] * scale, 1), "y2": round(w["y2"] * scale, 1),
                           "thickness": round(w["th"], 1), "height": wall_height, "finish": {"a": None, "b": None}})
    # goluri: atașate de cel mai apropiat perete
    for o in (ai.get("openings") or [])[:MAX_OPENINGS]:
        try:
            px, py = float(o["x"]) * scale, float(o["y"]) * scale
            wpx = float(o.get("width_px") or 0) * scale
        except (KeyError, TypeError, ValueError):
            continue
        best = None
        for w in m["walls"]:
            t, dist = _proj_on_segment(px, py, w)
            if best is None or dist < best[2]:
                best = (w, t, dist)
        if not best or best[2] > 60:
            continue
        w, t, _ = best
        L = math.hypot(w["x2"] - w["x1"], w["y2"] - w["y1"])
        kind = o.get("kind") if o.get("kind") in ("door", "window", "opening") else "door"
        width = wpx if 50 <= wpx <= 400 else (90 if kind == "door" else 120)
        width = min(width, L - 10)
        if width < 30:
            continue
        m["openings"].append({"id": new_id(), "wall": w["id"], "kind": kind,
                              "offset": round(max(width / 2, min(L - width / 2, t * L)), 1), "width": round(width, 1),
                              "height": 210 if kind != "window" else 140, "sill": 0 if kind != "window" else 90, "flip": False})
    for r in (ai.get("rooms") or [])[:MAX_ROOMS]:
        pts = []
        for p in (r.get("points") or [])[:64]:
            try:
                pts.append([round(float(p[0]) * scale, 1), round(float(p[1]) * scale, 1)])
            except (TypeError, ValueError, IndexError):
                continue
        if len(pts) < 3:
            continue
        rtype = r.get("type") if r.get("type") in ROOM_TYPES else "alta"
        m["rooms"].append({"id": new_id(), "name": _str(r.get("name"), 60) or ROOM_TYPES[rtype], "type": rtype,
                           "points": pts, "floor": _default_floor(rtype)})
    info = {"scale_cm_per_px": round(scale, 4), "scale_source": source, "image_w": img_w, "image_h": img_h,
            "walls": len(m["walls"]), "openings": len(m["openings"]), "rooms": len(m["rooms"])}
    return m, info


def _default_floor(rtype: str) -> str:
    return {"baie": "gresie_alba", "bucatarie": "gresie_gri", "balcon": "gresie_gri", "hol": "gresie_gri"}.get(rtype, "parchet_stejar")


# ------------------------------------------------------------------ randare AI
STYLES = {
    "modern": "modern contemporary", "scandinav": "Scandinavian, light oak, white, linen",
    "industrial": "industrial loft, exposed brick, black metal, concrete",
    "clasic": "classic elegant, mouldings, warm tones", "minimalist": "minimalist, clean lines, neutral palette",
    "japandi": "japandi, natural wood, beige, calm", "boho": "boho, rattan, plants, warm textiles",
    "luxury": "luxury, marble, brass accents, velvet", "rustic": "rustic farmhouse, reclaimed wood, stone",
    "mediteranean": "mediterranean, white plaster, terracotta, arches",
}


def faithful_prompt(room: str, materials: list[str], items: list[str], extra: str = "") -> str:
    """Mod fidel: imaginea e deja o randare fizică; AI doar o face să arate ca o fotografie."""
    parts = [
        "This image is a physically based render of a real interior design. Make it look like a real photograph.",
        "STRICT RULES: do NOT add, remove, move, resize or replace any object, wall, window, door, lamp or decoration.",
        "Keep the exact camera, framing, perspective, room geometry, furniture models, colors and materials.",
        "Only improve realism: material micro-detail and texture, natural light falloff, soft shadows, subtle reflections,",
        "remove render noise and aliasing, natural white balance. Do not change the time of day or the lighting mood.",
        f"Room: {room or 'interior'}.",
    ]
    if materials:
        parts.append("Materials (keep exactly): " + "; ".join(materials[:20]) + ".")
    if items:
        parts.append("Objects present (keep exactly, no others): " + ", ".join(items[:30]) + ".")
    if extra:
        parts.append("Designer notes (only if they do not break the rules above): " + extra[:300])
    parts.append("Professional interior photography, no text, no watermark, no people.")
    return " ".join(parts)


def render_prompt(style: str, room: str, materials: list[str], items: list[str], extra: str = "") -> str:
    st = STYLES.get(style, style or "modern")
    parts = [
        "Turn this 3D interior design viewport screenshot into a PHOTOREALISTIC interior photograph.",
        "STRICT: keep the exact same camera angle, room geometry, wall positions, windows, doors and furniture layout and sizes.",
        "Do not add or remove walls, windows or doors. Replace flat colors with realistic materials, soft natural daylight, global illumination, realistic shadows and reflections.",
        f"Room: {room or 'living room'}. Style: {st}.",
    ]
    if materials:
        parts.append("Materials to respect: " + "; ".join(materials[:20]) + ".")
    if items:
        parts.append("Furniture present (keep it): " + ", ".join(items[:30]) + ".")
    if extra:
        parts.append("Designer notes: " + extra[:500])
    parts.append("High-end architectural photography, 24mm lens, sharp, no text, no watermark.")
    return " ".join(parts)
