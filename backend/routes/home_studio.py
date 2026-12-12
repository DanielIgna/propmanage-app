"""Studio de design interior (tip HomePlanner): proiecte, plan din poză cu AI, colaborare, randare AI.

- Proiectul aparține proprietarului; poate invita designeri (editează) sau vizualizatori (doar văd).
- Modelul locuinței (pereți, goluri, camere, mobilier) e JSON în cm — vezi `home_studio.py`.
- Poza planului: re-encodată fără EXIF, în bucketul privat; se servește doar membrilor.
- Citirea planului: Claude vision → pereți/goluri/camere în pixeli → model în cm (scara din cote).
- Randarea: captura vederii 3D → Nano Banana (img2img) → poză fotorealistă; cotă lunară per utilizator.
"""
import asyncio
import base64
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field

from db import db
from deps import get_current_user
import home_studio as hs
import photo3d
import storage_client

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/studio", tags=["home-studio"])

VISION_MODEL = os.environ.get("STUDIO_VISION_MODEL", "claude-sonnet-4-5-20250929")
IMAGE_MODEL = os.environ.get("STUDIO_IMAGE_MODEL", "gemini-3.1-flash-image-preview")
MAX_PROJECTS = 50
MAX_RENDERS_KEPT = 40


def _render_limit() -> int:
    try:
        return int(os.environ.get("STUDIO_RENDER_LIMIT", "20"))
    except ValueError:
        return 20


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid(user: dict) -> str:
    return str(user.get("id") or user.get("_id"))


def _role_in(p: dict, user: dict) -> Optional[str]:
    uid = _uid(user)
    if p.get("owner_id") == uid:
        return "owner"
    for m in p.get("members") or []:
        if m.get("user_id") == uid:
            return m.get("role") or "viewer"
    if user.get("role") == "admin":
        return "admin"
    return None


async def _project(pid: str, user: dict, write: bool = False) -> tuple[dict, str]:
    if not ObjectId.is_valid(pid):
        raise HTTPException(404, "Proiectul nu există")
    p = await db.studio_projects.find_one({"_id": ObjectId(pid)})
    if not p:
        raise HTTPException(404, "Proiectul nu există")
    role = _role_in(p, user)
    if not role:
        raise HTTPException(404, "Proiectul nu există")
    if write and role not in ("owner", "designer", "admin"):
        raise HTTPException(403, "Ai doar drept de vizualizare")
    return p, role


def _summary(p: dict, role: str) -> dict:
    return {
        "id": str(p["_id"]), "name": p.get("name"), "role": role,
        "stats": hs.model_stats(p.get("model") or {}),
        "has_plan_image": bool(p.get("plan_image")),
        "cover": (p.get("renders") or [{}])[-1].get("name") if p.get("renders") else None,
        "updated_at": p.get("updated_at"), "created_at": p.get("created_at"),
        "owner_email": p.get("owner_email"),
        "group_id": p.get("group_id") or str(p["_id"]), "variant": p.get("variant") or "",
        "chosen": bool(p.get("chosen")),
    }


def _full(p: dict, role: str) -> dict:
    out = _summary(p, role)
    out.update({
        "model": p.get("model") or hs.empty_model(),
        "plan_image": p.get("plan_image"),
        "renders": list(reversed(p.get("renders") or [])),
        "members": p.get("members") or [],
        "recognize_info": p.get("recognize_info"),
        "can_edit": role in ("owner", "designer", "admin"),
        "is_owner": role in ("owner", "admin"),
    })
    return out


# ------------------------------------------------------------------ proiecte
class ProjectIn(BaseModel):
    name: str = Field("Designul meu", min_length=1, max_length=120)
    template: str = Field("blank", pattern="^(blank|room|apartment)$")


class ProjectPut(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    model: Optional[dict[str, Any]] = None
    variant: Optional[str] = Field(None, max_length=40)
    chosen: Optional[bool] = None


class VariantIn(BaseModel):
    variant: str = Field("", max_length=40)


def _apartment_template() -> dict:
    """Apartament 2 camere ~52 m² — exemplu complet."""
    m = hs.empty_model()
    W = lambda x1, y1, x2, y2, t=25: {"id": hs.new_id(), "x1": x1, "y1": y1, "x2": x2, "y2": y2, "thickness": t, "height": 260}  # noqa: E731
    ext = [W(0, 0, 900, 0), W(900, 0, 900, 620), W(900, 620, 0, 620), W(0, 620, 0, 0)]
    inner = [W(500, 0, 500, 620, 12), W(0, 380, 500, 380, 12), W(250, 380, 250, 620, 12), W(500, 300, 900, 300, 12)]
    m["walls"] = ext + inner
    o = lambda w, kind, off, width: {"id": hs.new_id(), "wall": w["id"], "kind": kind, "offset": off, "width": width,  # noqa: E731
                                     "height": 210 if kind != "window" else 140, "sill": 0 if kind != "window" else 90}
    m["openings"] = [o(ext[0], "window", 250, 180), o(ext[0], "window", 700, 150), o(ext[1], "window", 460, 120),
                     o(ext[2], "door", 120, 95), o(inner[0], "door", 200, 90), o(inner[1], "door", 380, 80),
                     o(inner[2], "door", 120, 80), o(inner[3], "door", 80, 90), o(inner[0], "opening", 520, 90)]
    R = lambda name, t, pts, fl: {"id": hs.new_id(), "name": name, "type": t, "points": pts, "floor": fl}  # noqa: E731
    m["rooms"] = [R("Living", "living", [[0, 0], [500, 0], [500, 380], [0, 380]], "parchet_stejar"),
                  R("Dormitor", "dormitor", [[500, 0], [900, 0], [900, 300], [500, 300]], "parchet_stejar"),
                  R("Baie", "baie", [[0, 380], [250, 380], [250, 620], [0, 620]], "gresie_alba"),
                  R("Hol", "hol", [[250, 380], [500, 380], [500, 620], [250, 620]], "gresie_gri"),
                  R("Bucătărie", "bucatarie", [[500, 300], [900, 300], [900, 620], [500, 620]], "gresie_gri")]
    I = lambda kind, x, y, w, d, h, rot=0, color=None: {"id": hs.new_id(), "kind": kind, "x": x, "y": y, "rot": rot,  # noqa: E731
                                                        "w": w, "d": d, "h": h, "color": color}
    m["items"] = [I("sofa", 200, 300, 220, 95, 85, 180, "#6b7280"), I("table", 200, 190, 110, 60, 45),
                  I("tv", 200, 30, 180, 45, 55), I("rug", 200, 220, 240, 170, 1, 0, "#d6c7b0"),
                  I("plant", 450, 50, 45, 45, 120), I("bed", 700, 140, 160, 205, 50, 0, "#e5e7eb"),
                  I("wardrobe", 620, 270, 200, 60, 230, 180), I("kitchen", 700, 590, 300, 60, 90, 180),
                  I("fridge", 875, 400, 60, 65, 200, 270), I("table", 650, 430, 120, 80, 75), I("toilet", 40, 580, 40, 65, 40, 0),
                  I("sink", 130, 600, 60, 45, 85, 180), I("bathtub", 40, 450, 75, 170, 58, 90)]
    return m


@router.get("/projects")
async def list_projects(user: dict = Depends(get_current_user)):
    uid = _uid(user)
    out = []
    async for p in db.studio_projects.find({"$or": [{"owner_id": uid}, {"member_ids": uid}]}).sort("updated_at", -1):
        out.append(_summary(p, _role_in(p, user) or "viewer"))
    return {"projects": out, "render_limit": _render_limit(), "renders_used": await _renders_used(uid)}


@router.post("/projects")
async def create_project(payload: ProjectIn, user: dict = Depends(get_current_user)):
    uid = _uid(user)
    if await db.studio_projects.count_documents({"owner_id": uid}) >= MAX_PROJECTS:
        raise HTTPException(400, f"Maxim {MAX_PROJECTS} proiecte.")
    model = {"blank": hs.empty_model, "room": hs.rect_template, "apartment": _apartment_template}[payload.template]()
    doc = {"owner_id": uid, "owner_email": user.get("email"), "name": payload.name.strip(), "model": model,
           "members": [], "member_ids": [], "renders": [], "plan_image": None,
           "created_at": _now(), "updated_at": _now()}
    res = await db.studio_projects.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _full(doc, "owner")


@router.get("/projects/{pid}")
async def get_project(pid: str, user: dict = Depends(get_current_user)):
    p, role = await _project(pid, user)
    return _full(p, role)


@router.put("/projects/{pid}")
async def update_project(pid: str, payload: ProjectPut, user: dict = Depends(get_current_user)):
    p, role = await _project(pid, user, write=True)
    upd: dict[str, Any] = {"updated_at": _now()}
    if payload.name is not None:
        upd["name"] = payload.name.strip()
    if payload.variant is not None:
        upd["variant"] = payload.variant.strip()
    if payload.chosen is not None:
        if role not in ("owner", "admin"):
            raise HTTPException(403, "Doar proprietarul alege varianta finală")
        gid = p.get("group_id") or str(p["_id"])
        if payload.chosen:  # o singură variantă aleasă pe grup
            await db.studio_projects.update_many({"$or": [{"group_id": gid}, {"_id": ObjectId(gid)}]}, {"$set": {"chosen": False}})
        upd["chosen"] = payload.chosen
    if payload.model is not None:
        try:
            upd["model"] = hs.clean_model(payload.model)
        except hs.StudioError as ex:
            raise HTTPException(400, str(ex)) from ex
        # underlay-ul poate indica doar poza acestui proiect
        u = upd["model"].get("underlay")
        if u and u["path"] != (p.get("plan_image") or {}).get("path"):
            upd["model"]["underlay"] = None
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": upd})
    p.update(upd)
    return {"ok": True, "updated_at": upd["updated_at"], "stats": hs.model_stats(p.get("model") or {})}


@router.get("/projects/{pid}/variants")
async def list_variants(pid: str, user: dict = Depends(get_current_user)):
    """Variantele aceluiași proiect (clone) la care utilizatorul are acces."""
    p, _ = await _project(pid, user)
    gid = p.get("group_id") or str(p["_id"])
    q: dict[str, Any] = {"group_id": gid}
    if ObjectId.is_valid(gid):
        q = {"$or": [q, {"_id": ObjectId(gid)}]}
    out = []
    async for v in db.studio_projects.find(q).sort("created_at", 1):
        role = _role_in(v, user)
        if role:
            out.append(_summary(v, role))
    return {"group_id": gid, "variants": out}


@router.post("/projects/{pid}/duplicate")
async def duplicate_project(pid: str, payload: VariantIn, user: dict = Depends(get_current_user)):
    """Clonează proiectul ca variantă nouă (același grup, aceiași membri). Randările nu se copiază."""
    p, _ = await _project(pid, user, write=True)
    uid = _uid(user)
    if await db.studio_projects.count_documents({"owner_id": uid}) >= MAX_PROJECTS:
        raise HTTPException(400, f"Maxim {MAX_PROJECTS} proiecte.")
    gid = p.get("group_id") or str(p["_id"])
    n = await db.studio_projects.count_documents({"group_id": gid}) + 1
    label = payload.variant.strip() or f"Varianta {chr(64 + min(n + 1, 26))}"
    model = hs.clean_model(p.get("model") or hs.empty_model())
    model["underlay"] = None  # poza planului rămâne la proiectul sursă
    owner_id = p.get("owner_id")
    members = list(p.get("members") or [])
    if owner_id != uid:  # cine clonează devine proprietar; fostul proprietar rămâne designer
        members = [m for m in members if m.get("user_id") != uid]
        members.append({"user_id": owner_id, "email": p.get("owner_email"), "role": "designer"})
    if not p.get("group_id"):
        await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"group_id": gid, "variant": p.get("variant") or "Varianta A"}})
    base = (p.get("name") or "Proiect").split(" · ")[0]
    doc = {"owner_id": uid, "owner_email": user.get("email"), "name": f"{base} · {label}"[:120], "model": model,
           "members": members, "member_ids": [m.get("user_id") for m in members], "renders": [], "plan_image": None,
           "group_id": gid, "variant": label, "chosen": False, "created_at": _now(), "updated_at": _now()}
    res = await db.studio_projects.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _full(doc, "owner")


@router.delete("/projects/{pid}")
async def delete_project(pid: str, user: dict = Depends(get_current_user)):
    p, role = await _project(pid, user)
    if role not in ("owner", "admin"):
        raise HTTPException(403, "Doar proprietarul poate șterge proiectul")
    paths = [r.get("path") for r in p.get("renders") or []] + [(p.get("plan_image") or {}).get("path")]
    for path in filter(None, paths):
        try:
            await asyncio.to_thread(storage_client.delete_object, path)
        except Exception:  # noqa: BLE001
            pass
    await db.studio_projects.delete_one({"_id": p["_id"]})
    return {"ok": True}


# ------------------------------------------------------------------ poza planului + AI
@router.post("/projects/{pid}/plan-image")
async def upload_plan(pid: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    p, _ = await _project(pid, user, write=True)
    raw = await file.read()
    try:
        img = await asyncio.to_thread(hs.sanitize_plan_image, raw)
    except hs.StudioError as ex:
        raise HTTPException(400, str(ex)) from ex
    name = f"plan_{uuid.uuid4().hex[:10]}.jpg"
    path = f"studio/{pid}/{name}"
    await asyncio.to_thread(storage_client.put_object, path, img["data"], "image/jpeg")
    old = (p.get("plan_image") or {}).get("path")
    if old:
        try:
            await asyncio.to_thread(storage_client.delete_object, old)
        except Exception:  # noqa: BLE001
            pass
    plan_image = {"name": name, "path": path, "width": img["width"], "height": img["height"], "uploaded_at": _now()}
    model = p.get("model") or hs.empty_model()
    # implicit: 1 px = 1 cm până la calibrare/citire AI
    model["underlay"] = {"path": path, "x": 0, "y": 0, "scale": 1, "opacity": 0.5, "w": img["width"], "h": img["height"]}
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"plan_image": plan_image, "model": model, "updated_at": _now()}})
    return {"plan_image": plan_image, "model": model}


@router.get("/projects/{pid}/files/{name}")
async def get_file(pid: str, name: str, user: dict = Depends(get_current_user)):
    p, _ = await _project(pid, user)
    allowed = {(p.get("plan_image") or {}).get("name")} | {r.get("name") for r in p.get("renders") or []}
    if not name or name not in allowed or "/" in name:
        raise HTTPException(404, "Fișierul nu există")
    try:
        data, ctype = await asyncio.to_thread(storage_client.get_object, f"studio/{pid}/{name}")
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(404, "Fișierul nu există") from ex
    return Response(content=data, media_type=ctype or "image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


@router.post("/projects/{pid}/recognize")
async def recognize_plan(pid: str, user: dict = Depends(get_current_user)):
    """Citește planul din poză cu AI și înlocuiește pereții/golurile/camerele (mobilierul rămâne)."""
    p, _ = await _project(pid, user, write=True)
    pi = p.get("plan_image")
    if not pi:
        raise HTTPException(400, "Încarcă întâi poza planului")
    try:
        data, _ct = await asyncio.to_thread(storage_client.get_object, pi["path"])
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(500, "Poza planului nu poate fi citită") from ex
    try:
        from llm_chat import ImageContent, LlmChat, UserMessage
        chat = LlmChat(session_id=f"studio-rec-{pid}", system_message="You output strict JSON only.") \
            .with_model("anthropic", VISION_MODEL).with_params(max_tokens=12000, temperature=0)
        text = await chat.send_message(UserMessage(
            text=hs.RECOGNIZE_PROMPT.format(w=pi["width"], h=pi["height"]),
            file_contents=[ImageContent(image_base64=base64.b64encode(data).decode(), media_type="image/jpeg")]))
        ai = hs.extract_json(text)
    except hs.StudioError as ex:
        raise HTTPException(502, f"AI nu a putut citi planul: {ex}") from ex
    except Exception as ex:  # noqa: BLE001
        logger.warning("[studio] recognize failed: %s", ex)
        raise HTTPException(502, "Serviciul AI nu este disponibil acum. Poți desena pereții manual peste poză.") from ex
    model, info = hs.ai_to_model(ai, pi["width"], pi["height"], (p.get("model") or {}).get("settings", {}).get("wall_height", 260))
    if not model["walls"]:
        raise HTTPException(422, "AI nu a găsit pereți în imagine. Încearcă o poză mai clară sau desenează manual.")
    old = p.get("model") or {}
    model["items"] = old.get("items") or []
    s = info["scale_cm_per_px"]
    model["underlay"] = {"path": pi["path"], "x": 0, "y": 0, "scale": s, "opacity": 0.35, "w": pi["width"], "h": pi["height"]}
    model = hs.clean_model(model)
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"model": model, "recognize_info": info, "updated_at": _now()}})
    return {"model": model, "info": info}


# ------------------------------------------------------------------ randare AI
class RenderIn(BaseModel):
    image: str = Field(..., min_length=100, max_length=12_000_000)  # data URL / base64 din canvas
    style: str = Field("modern", max_length=40)
    room: Optional[str] = Field(None, max_length=60)
    notes: Optional[str] = Field(None, max_length=500)
    materials: list[str] = Field(default_factory=list, max_length=20)
    items: list[str] = Field(default_factory=list, max_length=40)
    mode: str = Field("free", pattern="^(free|faithful)$")  # faithful = doar realism, fără obiecte noi
    source: Optional[str] = Field(None, max_length=80)  # randarea foto de plecare (pentru înainte/după)


class LocalRenderIn(BaseModel):
    image: str = Field(..., min_length=100, max_length=16_000_000)  # randare foto din browser (PNG/JPEG)
    room: Optional[str] = Field(None, max_length=60)
    light: Optional[str] = Field(None, max_length=20)
    quality: Optional[str] = Field(None, max_length=20)


def _decode_image(data: str) -> bytes:
    b64 = data.split(",", 1)[1] if data.startswith("data:") else data
    try:
        raw = base64.b64decode(b64, validate=False)
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(400, "Imaginea nu este validă") from ex
    if len(raw) < 1000:
        raise HTTPException(400, "Imaginea nu este validă")
    return raw


async def _store_render(p: dict, raw: bytes, mime: str, entry: dict) -> dict:
    """Salvează imaginea în galerie (păstrează ultimele MAX_RENDERS_KEPT)."""
    pid = str(p["_id"])
    name = f"render_{uuid.uuid4().hex[:10]}{'.jpg' if 'jpe' in mime else '.png'}"
    path = f"studio/{pid}/{name}"
    await asyncio.to_thread(storage_client.put_object, path, raw, mime)
    entry = {"name": name, "path": path, **entry, "created_at": _now()}
    renders = (p.get("renders") or []) + [entry]
    for old in renders[:-MAX_RENDERS_KEPT]:
        try:
            await asyncio.to_thread(storage_client.delete_object, old["path"])
        except Exception:  # noqa: BLE001
            pass
    renders = renders[-MAX_RENDERS_KEPT:]
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"renders": renders, "updated_at": _now()}})
    return entry


@router.post("/projects/{pid}/renders/local")
async def save_local_render(pid: str, payload: LocalRenderIn, user: dict = Depends(get_current_user)):
    """Randarea foto calculată în browser: se salvează în galerie, fără să consume randări AI."""
    p, _ = await _project(pid, user, write=True)
    raw = _decode_image(payload.image)
    if len(raw) > 12 * 1024 * 1024:
        raise HTTPException(413, "Imaginea e prea mare (max 12 MB).")
    mime = "image/png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg" if raw[:3] == b"\xff\xd8\xff" else ""
    if not mime:
        raise HTTPException(400, "Acceptăm doar PNG sau JPEG.")
    entry = await _store_render(p, raw, mime, {"kind": "photo", "style": "foto", "room": payload.room,
                                               "light": payload.light, "quality": payload.quality, "by": _uid(user)})
    return {"render": entry}


def _month() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


async def _renders_used(uid: str) -> int:
    u = await db.studio_usage.find_one({"user_id": uid, "month": _month()})
    return int((u or {}).get("renders") or 0)


@router.post("/projects/{pid}/render")
async def render(pid: str, payload: RenderIn, user: dict = Depends(get_current_user)):
    p, _ = await _project(pid, user, write=True)
    uid = _uid(user)
    used = await _renders_used(uid)
    if user.get("role") != "admin" and used >= _render_limit():
        raise HTTPException(429, f"Ai folosit toate cele {_render_limit()} randări AI din luna aceasta.")
    _decode_image(payload.image)
    b64 = payload.image.split(",", 1)[1] if payload.image.startswith("data:") else payload.image
    source = None
    if payload.source:
        source = next((r for r in (p.get("renders") or []) if r.get("name") == payload.source), None)
    if payload.mode == "faithful":
        prompt = hs.faithful_prompt(payload.room or "", payload.materials, payload.items, payload.notes or "")
    else:
        prompt = hs.render_prompt(payload.style, payload.room or "", payload.materials, payload.items, payload.notes or "")
    try:
        from llm_chat import ImageContent, LlmChat, UserMessage
        chat = LlmChat(session_id=f"studio-render-{pid}",
                       system_message="You are a photorealistic interior visualization engine. Output only the image.") \
            .with_model("gemini", IMAGE_MODEL).with_params(modalities=["image", "text"])
        _t, images = await chat.send_message_multimodal_response(
            UserMessage(text=prompt, file_contents=[ImageContent(image_base64=b64)]))
    except Exception as ex:  # noqa: BLE001
        logger.warning("[studio] render failed: %s", ex)
        raise HTTPException(502, "Serviciul de randare AI nu este disponibil acum.") from ex
    if not images:
        raise HTTPException(502, "Modelul nu a returnat nicio imagine. Încearcă din nou.")
    img = images[0]
    mime = img.get("mime_type") or "image/png"
    meta = {"kind": "ai", "mode": payload.mode, "style": payload.style, "room": payload.room, "by": uid}
    if source:
        meta["source"] = source["name"]
    entry = await _store_render(p, base64.b64decode(img["data"]), mime, meta)
    if await db.studio_usage.find_one({"user_id": uid, "month": _month()}):
        await db.studio_usage.update_one({"user_id": uid, "month": _month()}, {"$set": {"renders": used + 1}})
    else:
        await db.studio_usage.insert_one({"user_id": uid, "month": _month(), "renders": 1})
    return {"render": entry, "renders_used": used + 1, "render_limit": _render_limit()}


# ------------------------------------------------------------------ poza camerei → obiecte
def _scan_limit() -> int:
    try:
        return int(os.environ.get("STUDIO_SCAN_LIMIT", "40"))
    except ValueError:
        return 40


_KEY = r"^[a-z0-9_]{1,40}$"


class RoomScanIn(BaseModel):
    image: str = Field(..., min_length=100, max_length=8_000_000)  # data URL JPEG, micșorată în browser
    room_name: str = Field("", max_length=60)
    room_type: str = Field("", max_length=30)
    kinds: list[str] = Field(..., min_length=1, max_length=80)
    floors: list[str] = Field(default_factory=list, max_length=120)
    walls: list[str] = Field(default_factory=list, max_length=120)


@router.post("/projects/{pid}/room-scan")
async def room_scan(pid: str, payload: RoomScanIn, user: dict = Depends(get_current_user)):
    """Poza unei camere → mobilierul și finisajele recunoscute. Poza nu se salvează."""
    await _project(pid, user, write=True)
    keys = [*payload.kinds, *payload.floors, *payload.walls]
    if any(not isinstance(k, str) or not re.match(_KEY, k) for k in keys):
        raise HTTPException(400, "Listă de tipuri invalidă")
    uid = _uid(user)
    u = await db.studio_usage.find_one({"user_id": uid, "month": _month()})
    used = int((u or {}).get("scans") or 0)
    if user.get("role") != "admin" and used >= _scan_limit():
        raise HTTPException(429, f"Ai folosit toate cele {_scan_limit()} citiri de poze din luna aceasta.")
    b64 = payload.image.split(",", 1)[1] if payload.image.startswith("data:") else payload.image
    try:
        img = await asyncio.to_thread(hs.sanitize_plan_image, base64.b64decode(b64, validate=False))
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(400, "Poza nu este validă") from ex
    room = " ".join(x for x in (payload.room_name, payload.room_type) if x) or "room"
    prompt = hs.ROOM_SCAN_PROMPT.format(room=room, kinds=", ".join(payload.kinds),
                                        floors=", ".join(payload.floors) or "-", walls=", ".join(payload.walls) or "-")
    try:
        from llm_chat import ImageContent, LlmChat, UserMessage
        chat = LlmChat(session_id=f"studio-scan-{pid}", system_message="You output strict JSON only.") \
            .with_model("anthropic", VISION_MODEL).with_params(max_tokens=4000, temperature=0)
        text = await chat.send_message(UserMessage(
            text=prompt, file_contents=[ImageContent(image_base64=base64.b64encode(img["data"]).decode(), media_type="image/jpeg")]))
        scan = hs.clean_room_scan(hs.extract_json(text), payload.kinds, payload.floors, payload.walls)
    except hs.StudioError as ex:
        raise HTTPException(502, f"AI nu a putut citi poza: {ex}") from ex
    except Exception as ex:  # noqa: BLE001
        logger.warning("[studio] room-scan failed: %s", type(ex).__name__)
        raise HTTPException(502, "Serviciul AI nu este disponibil acum. Încearcă din nou puțin mai târziu.") from ex
    if u:
        await db.studio_usage.update_one({"user_id": uid, "month": _month()}, {"$set": {"scans": used + 1}})
    else:
        await db.studio_usage.insert_one({"user_id": uid, "month": _month(), "renders": 0, "scans": 1})
    return {**scan, "scans_used": used + 1, "scan_limit": _scan_limit()}


@router.delete("/projects/{pid}/renders/{name}")
async def delete_render(pid: str, name: str, user: dict = Depends(get_current_user)):
    p, _ = await _project(pid, user, write=True)
    renders = p.get("renders") or []
    keep = [r for r in renders if r.get("name") != name]
    gone = next((r for r in renders if r.get("name") == name), None)
    if not gone:
        raise HTTPException(404, "Randarea nu există")
    try:
        await asyncio.to_thread(storage_client.delete_object, gone["path"])
    except Exception:  # noqa: BLE001
        pass
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"renders": keep, "updated_at": _now()}})
    return {"ok": True}


# ------------------------------------------------------------------ colaborare
class MemberIn(BaseModel):
    email: str = Field(..., min_length=3, max_length=200)
    role: str = Field("designer", pattern="^(designer|viewer)$")


@router.post("/projects/{pid}/members")
async def add_member(pid: str, payload: MemberIn, user: dict = Depends(get_current_user)):
    p, role = await _project(pid, user)
    if role not in ("owner", "admin"):
        raise HTTPException(403, "Doar proprietarul invită colaboratori")
    email = payload.email.strip().lower()
    u = await db.users.find_one({"email": email})
    if not u:
        raise HTTPException(404, "Nu există un cont PropManage cu acest email. Persoana trebuie să își facă întâi cont.")
    mid = str(u.get("id") or u.get("_id"))
    if mid == p.get("owner_id"):
        raise HTTPException(400, "Proprietarul are deja acces")
    members = [m for m in p.get("members") or [] if m.get("user_id") != mid]
    members.append({"user_id": mid, "email": email, "name": u.get("name") or u.get("full_name"), "role": payload.role, "added_at": _now()})
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"members": members, "member_ids": [m["user_id"] for m in members]}})
    return {"members": members}


@router.delete("/projects/{pid}/members/{member_id}")
async def remove_member(pid: str, member_id: str, user: dict = Depends(get_current_user)):
    p, role = await _project(pid, user)
    if role not in ("owner", "admin") and member_id != _uid(user):
        raise HTTPException(403, "Doar proprietarul scoate colaboratori")
    members = [m for m in p.get("members") or [] if m.get("user_id") != member_id]
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"members": members, "member_ids": [m["user_id"] for m in members]}})
    return {"members": members}


# ------------------------------------------------------------------ catalog parteneri
@router.get("/catalog")
async def catalog(user: dict = Depends(get_current_user)):  # noqa: ARG001
    """Produse ale partenerilor cu dimensiuni — se pot pune direct în 3D."""
    out = []
    async for d in db.city_partner_products.find({"active": True}).sort("created_at", -1):
        if not (d.get("width_cm") and d.get("depth_cm") and d.get("height_cm")):
            continue
        out.append({"id": str(d["_id"]), "name": d.get("name"), "brand": d.get("brand"), "category": d.get("category"),
                    "partner_name": d.get("partner_name"), "price_min": d.get("price_min"), "currency": d.get("currency") or "RON",
                    "image_url": d.get("image_url"), "url": d.get("url"), "kind": d.get("studio_kind") or "box",
                    "model_url": hs.clean_model_url(d.get("model_url")),
                    "w": d["width_cm"], "d": d["depth_cm"], "h": d["height_cm"]})
        if len(out) >= 300:
            break
    return {"products": out}


# ------------------------------------------------------------------ modele 3D ale produselor
def _product_oid(product_id: str) -> ObjectId:
    try:
        return ObjectId(product_id)
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(400, "ID invalid.") from ex


@router.post("/products/{product_id}/model")
async def upload_product_model(product_id: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    """Super admin urcă modelul GLB al unui produs (OBJ/FBX se convertesc în browser înainte)."""
    from sub_admin_deps import is_super_admin
    if not is_super_admin(user):
        raise HTTPException(403, "Doar super admin poate urca modele.")
    oid = _product_oid(product_id)
    doc = await db.city_partner_products.find_one({"_id": oid})
    if not doc:
        raise HTTPException(404, "Produs inexistent.")
    data = await file.read(hs.MAX_MODEL_BYTES + 1)
    try:
        hs.check_glb(data)
    except hs.StudioError as ex:
        raise HTTPException(400, str(ex)) from ex
    name = f"{uuid.uuid4().hex[:16]}.glb"
    await asyncio.to_thread(storage_client.put_object, f"studio/models/{product_id}/{name}", data, "model/gltf-binary")
    old = hs.clean_model_url(doc.get("model_url")) or ""
    if old.startswith(f"/api/studio/models/{product_id}/"):
        try:
            await asyncio.to_thread(storage_client.delete_object, f"studio/models/{product_id}/{old.rsplit('/', 1)[-1]}")
        except Exception:  # noqa: BLE001
            logger.warning("studio: nu am putut șterge modelul vechi %s", old)
    url = f"/api/studio/models/{product_id}/{name}"
    await db.city_partner_products.update_one({"_id": oid}, {"$set": {"model_url": url, "updated_at": _now()}})
    return {"model_url": url, "bytes": len(data)}


class Photo3DIn(BaseModel):
    image: str
    name: Optional[str] = None


def _photo3d_admin(user: dict) -> None:
    from sub_admin_deps import is_super_admin
    if not is_super_admin(user):
        raise HTTPException(403, "Generarea online e disponibilă doar pentru administrator.")


def _photo3d_http(ex: photo3d.Photo3DError) -> HTTPException:
    return HTTPException(503 if isinstance(ex, photo3d.Photo3DUnavailable) else 400, str(ex))


@router.post("/photo3d")
async def photo3d_start(payload: Photo3DIn, user: dict = Depends(get_current_user)):
    """Pornește generarea online a unui model 3D complet dintr-o poză (cost per generare, doar admin)."""
    _photo3d_admin(user)
    try:
        return {"task_id": await photo3d.create_task(payload.image)}
    except photo3d.Photo3DError as ex:
        raise _photo3d_http(ex) from ex
    except Exception as ex:  # noqa: BLE001
        logger.warning("photo3d: pornire eșuată: %s", type(ex).__name__)
        raise HTTPException(502, "Serviciul online nu răspunde.") from ex


@router.get("/photo3d/{task_id}")
async def photo3d_status(task_id: str, product_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Starea lucrării; la final descarcă GLB-ul, îl verifică și îl păstrează la noi (și la produs, dacă e dat)."""
    _photo3d_admin(user)
    oid = _product_oid(product_id) if product_id else ObjectId()
    if product_id and not await db.city_partner_products.find_one({"_id": oid}):
        raise HTTPException(404, "Produs inexistent.")
    try:
        t = await photo3d.get_task(task_id)
        if t["status"] != "SUCCEEDED":
            return {"status": t["status"], "progress": t["progress"], "error": t["error"]}
        if not t["glb_url"]:
            return {"status": "FAILED", "progress": 100, "error": "Serviciul nu a dat un model GLB."}
        data = await photo3d.download(t["glb_url"])
        hs.check_glb(data, photo3d.MAX_RESULT_BYTES)
    except (photo3d.Photo3DError, hs.StudioError) as ex:
        raise (_photo3d_http(ex) if isinstance(ex, photo3d.Photo3DError) else HTTPException(400, str(ex))) from ex
    except Exception as ex:  # noqa: BLE001
        logger.warning("photo3d: verificare eșuată: %s", type(ex).__name__)
        raise HTTPException(502, "Serviciul online nu răspunde.") from ex
    folder = str(oid)
    name = f"{uuid.uuid4().hex[:16]}.glb"
    await asyncio.to_thread(storage_client.put_object, f"studio/models/{folder}/{name}", data, "model/gltf-binary")
    url = f"/api/studio/models/{folder}/{name}"
    if product_id:
        await db.city_partner_products.update_one({"_id": oid}, {"$set": {"model_url": url, "updated_at": _now()}})
    return {"status": "SUCCEEDED", "progress": 100, "model_url": url, "bytes": len(data)}


@router.delete("/products/{product_id}/model")
async def delete_product_model(product_id: str, user: dict = Depends(get_current_user)):
    from sub_admin_deps import is_super_admin
    if not is_super_admin(user):
        raise HTTPException(403, "Doar super admin poate șterge modele.")
    oid = _product_oid(product_id)
    doc = await db.city_partner_products.find_one({"_id": oid})
    if not doc:
        raise HTTPException(404, "Produs inexistent.")
    old = hs.clean_model_url(doc.get("model_url")) or ""
    if old.startswith(f"/api/studio/models/{product_id}/"):
        try:
            await asyncio.to_thread(storage_client.delete_object, f"studio/models/{product_id}/{old.rsplit('/', 1)[-1]}")
        except Exception:  # noqa: BLE001
            logger.warning("studio: nu am putut șterge modelul %s", old)
    await db.city_partner_products.update_one({"_id": oid}, {"$set": {"model_url": None, "updated_at": _now()}})
    return {"ok": True}


PROJECT_MODELS_MAX = 40


@router.post("/projects/{pid}/models")
async def upload_project_model(pid: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    """Modelul GLB propriu al clientului pentru un obiect din proiect (servit pe aceeași rută ca modelele de catalog)."""
    p, _ = await _project(pid, user, write=True)
    if int(p.get("own_models") or 0) >= PROJECT_MODELS_MAX:
        raise HTTPException(429, f"Proiectul are deja {PROJECT_MODELS_MAX} modele proprii.")
    data = await file.read(hs.MAX_MODEL_BYTES + 1)
    try:
        hs.check_glb(data)
    except hs.StudioError as ex:
        raise HTTPException(400, str(ex)) from ex
    name = f"{uuid.uuid4().hex[:16]}.glb"
    await asyncio.to_thread(storage_client.put_object, f"studio/models/{pid}/{name}", data, "model/gltf-binary")
    await db.studio_projects.update_one({"_id": p["_id"]}, {"$set": {"own_models": int(p.get("own_models") or 0) + 1}})
    return {"model_url": f"/api/studio/models/{pid}/{name}", "bytes": len(data)}


@router.get("/models/{product_id}/{name}")
async def get_product_model(product_id: str, name: str):
    """Public (modelele produselor din catalog), nume unic per versiune → cache permanent în browser și CDN."""
    _product_oid(product_id)
    if not hs.MODEL_NAME_RE.match(name):
        raise HTTPException(404, "Modelul nu există")
    try:
        data, _ct = await asyncio.to_thread(storage_client.get_object, f"studio/models/{product_id}/{name}")
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(404, "Modelul nu există") from ex
    return Response(content=data, media_type="model/gltf-binary",
                    headers={"Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable"})
