"""Studio de design interior — logică pură (fără DB): modelul locuinței, poza planului, citirea AI.

Modelul locuinței (unități: centimetri, axa y în jos ca în desen):
    {
      "version": 1,
      "walls":    [{"id", "x1", "y1", "x2", "y2", "thickness", "height", "finish": {"a": mat, "b": mat}}],
      "openings": [{"id", "wall", "kind": "door"|"window"|"opening", "offset", "width", "height", "sill"}],
      "rooms":    [{"id", "name", "type", "points": [[x, y], ...], "floor": mat}],
      "items":    [{"id", "kind", "x", "y", "rot", "w", "d", "h", "color", "product_id"?}],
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
    return {"version": 1, "walls": [], "openings": [], "rooms": [], "items": [],
            "underlay": None, "settings": {"wall_height": 260}}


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


def clean_model(raw: Any) -> dict:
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
        })
        ids.add(wid)
    ops = raw.get("openings") or []
    if len(ops) > MAX_OPENINGS:
        raise StudioError("Prea multe goluri.")
    for o in ops:
        if not isinstance(o, dict) or o.get("wall") not in ids:
            continue
        kind = o.get("kind") if o.get("kind") in ("door", "window", "opening") else "door"
        m["openings"].append({
            "id": _str(o.get("id"), 40) or new_id(), "wall": o["wall"], "kind": kind,
            "offset": _num(o.get("offset"), 0, L, 0), "width": _num(o.get("width"), 30, 600, 90),
            "height": _num(o.get("height"), 30, 400, 210 if kind == "door" else 140),
            "sill": _num(o.get("sill"), 0, 300, 0 if kind != "window" else 90),
            "flip": bool(o.get("flip")),
        })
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
                           "type": rtype, "points": pts, "floor": _str(r.get("floor"), 40) or None})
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
        })
    u = raw.get("underlay")
    if isinstance(u, dict) and u.get("path"):
        m["underlay"] = {"path": _str(u.get("path"), 200), "x": _num(u.get("x"), -L, L, 0), "y": _num(u.get("y"), -L, L, 0),
                         "scale": _num(u.get("scale"), 0.001, 1000, 1), "opacity": _num(u.get("opacity"), 0, 1, 0.5),
                         "w": _num(u.get("w"), 1, 20000, 1000), "h": _num(u.get("h"), 1, 20000, 1000)}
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
    floor = sum(area(r["points"]) for r in m.get("rooms", []))
    wall_len = sum(math.hypot(w["x2"] - w["x1"], w["y2"] - w["y1"]) for w in m.get("walls", [])) / 100
    return {"floor_m2": round(floor, 2), "rooms": len(m.get("rooms", [])), "walls": len(m.get("walls", [])),
            "wall_length_m": round(wall_len, 2), "items": len(m.get("items", []))}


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
