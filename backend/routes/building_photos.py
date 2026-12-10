"""Poze ale blocului de la locatari (L5c, rest): fațadă, scară, lift, subsol, lucrări.

- Trimite doar un locatar cu locuința conectată la bloc; poza e re-encodată fără EXIF/GPS.
- Intră „în verificare”; devine publică după aprobarea unui admin (oameni, numere de mașini,
  interioare de apartament nu trebuie să ajungă pe pagina publică fără o privire umană).
- Public: poza, tipul, descrierea și luna — niciodată cine a trimis-o.
- Fișierele stau în bucketul privat; se servesc prin backend cu cache lung (egress mic).
"""
import asyncio
import base64
import uuid
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel

from db import db
from deps import require_role
import building_photos as bp
import storage_client

router = APIRouter(prefix="/api", tags=["building-photos"])
public_router = APIRouter(prefix="/api/public", tags=["building-photos-public"])

STATUSES = ("pending", "approved", "rejected")


def _now():
    return datetime.now(timezone.utc).isoformat()


def _paths(building_id: str, key: str) -> tuple[str, str]:
    base = f"building-photos/{building_id}/{key}"
    return f"{base}.jpg", f"{base}_t.jpg"


async def _building(building_id: str) -> dict:
    if not ObjectId.is_valid(building_id):
        raise HTTPException(404, "Blocul nu există")
    b = await db.buildings.find_one({"_id": ObjectId(building_id)})
    if not b:
        raise HTTPException(404, "Blocul nu există")
    return b


async def _photo(pid: str) -> dict:
    if not ObjectId.is_valid(pid):
        raise HTTPException(404, "Poza nu există")
    p = await db.building_photos.find_one({"_id": ObjectId(pid)})
    if not p:
        raise HTTPException(404, "Poza nu există")
    return p


async def _thumb_data_url(p: dict) -> str | None:
    try:
        data, _ = await asyncio.to_thread(storage_client.get_object, p["thumb_path"])
    except Exception:
        return None
    return "data:image/jpeg;base64," + base64.b64encode(data).decode()


async def _delete_files(p: dict) -> None:
    for k in ("path", "thumb_path"):
        if p.get(k):
            try:
                await asyncio.to_thread(storage_client.delete_object, p[k])
            except Exception:
                pass


def _own(p: dict) -> dict:
    return {**bp.public_photo(p), "status": p.get("status")}


@router.post("/buildings/{building_id}/photos")
async def upload_photo(building_id: str, file: UploadFile = File(...), kind: str = Form("alt"),
                       caption: str = Form(""), user: dict = Depends(require_role("client"))):
    await _building(building_id)
    if not await db.properties.find_one({"building_id": building_id, "owner_id": user["id"]}, {"_id": 1}):
        raise HTTPException(403, "Doar locatarii care și-au conectat locuința la acest bloc pot adăuga poze.")
    try:
        kind, caption = bp.clean_meta(kind, caption)
    except bp.PhotoError as e:
        raise HTTPException(422, str(e)) from None
    if await db.building_photos.count_documents(
            {"building_id": building_id, "user_id": user["id"], "status": {"$ne": "rejected"}}) >= bp.MAX_PER_USER_PER_BUILDING:
        raise HTTPException(429, f"Ai trimis deja {bp.MAX_PER_USER_PER_BUILDING} poze pentru acest bloc.")
    if await db.building_photos.count_documents({"user_id": user["id"], "status": "pending"}) >= bp.MAX_PENDING_PER_USER:
        raise HTTPException(429, "Ai deja mai multe poze în verificare. Revino după ce sunt verificate.")
    raw = await file.read(bp.MAX_UPLOAD_BYTES + 1)
    try:
        img = await asyncio.to_thread(bp.sanitize, raw)
    except bp.PhotoError as e:
        raise HTTPException(422, str(e)) from None
    full_path, thumb_path = _paths(building_id, uuid.uuid4().hex)
    try:
        await asyncio.to_thread(storage_client.put_object, full_path, img["full"], "image/jpeg")
        await asyncio.to_thread(storage_client.put_object, thumb_path, img["thumb"], "image/jpeg")
    except Exception:
        raise HTTPException(502, "Poza nu a putut fi salvată. Încearcă din nou.") from None
    doc = {"building_id": building_id, "user_id": user["id"], "kind": kind, "caption": caption,
           "status": "pending", "width": img["width"], "height": img["height"],
           "path": full_path, "thumb_path": thumb_path, "size": len(img["full"]), "created_at": _now()}
    res = await db.building_photos.insert_one(doc)
    doc["_id"] = res.inserted_id
    return {"ok": True, "photo": {**_own(doc), "preview": "data:image/jpeg;base64," + base64.b64encode(img["thumb"]).decode()}}


@router.get("/buildings/{building_id}/photos/mine")
async def my_photos(building_id: str, user: dict = Depends(require_role("client"))):
    out = []
    async for p in db.building_photos.find({"building_id": building_id, "user_id": user["id"]}):
        item = _own(p)
        if p.get("status") != "approved":  # aprobatele au URL public; restul doar o miniatură pentru autor
            item["preview"] = await _thumb_data_url(p) if p.get("status") == "pending" else None
        out.append(item)
    out.sort(key=lambda x: x.get("month") or "", reverse=True)
    return {"photos": out, "kinds": bp.KINDS}


@router.delete("/buildings/{building_id}/photos/{pid}")
async def delete_photo(building_id: str, pid: str, user: dict = Depends(require_role("client", "admin"))):
    p = await _photo(pid)
    if p.get("building_id") != building_id:
        raise HTTPException(404, "Poza nu există")
    if p.get("user_id") != user["id"] and user.get("role") != "admin":
        raise HTTPException(403, "Poți șterge doar pozele trimise de tine.")
    await _delete_files(p)
    await db.building_photos.delete_one({"_id": p["_id"]})
    return {"ok": True}


@public_router.get("/buildings/{building_id}/photos")
async def public_photos(building_id: str):
    out = [p async for p in db.building_photos.find({"building_id": building_id, "status": "approved"})]
    out.sort(key=lambda p: p.get("approved_at") or p.get("created_at") or "", reverse=True)
    return {"photos": [bp.public_photo(p) for p in out[:60]], "kinds": bp.KINDS}


@public_router.get("/building-photos/{pid}.jpg")
async def serve_photo(pid: str, size: str = Query("full", pattern="^(full|thumb)$")):
    p = await _photo(pid)
    if p.get("status") != "approved":
        raise HTTPException(404, "Poza nu există")
    try:
        data, _ = await asyncio.to_thread(storage_client.get_object, p["thumb_path" if size == "thumb" else "path"])
    except Exception:
        raise HTTPException(404, "Poza nu există") from None
    # conținutul unui id nu se schimbă niciodată → cache lung pe CDN și în browser
    return Response(data, media_type="image/jpeg",
                    headers={"Cache-Control": "public, max-age=31536000, immutable"})


# ── admin: verificare ────────────────────────────────────────────────────────
class Decision(BaseModel):
    action: str  # approve | reject


@router.get("/admin/building-photos")
async def admin_list(status: str = Query("pending", max_length=20), user: dict = Depends(require_role("admin"))):
    if status not in STATUSES:
        raise HTTPException(422, "Status necunoscut")
    items = [p async for p in db.building_photos.find({"status": status})]
    items.sort(key=lambda p: p.get("created_at") or "")
    out = []
    for p in items[:50]:
        out.append({**_own(p), "building_id": p.get("building_id"), "created_at": p.get("created_at"),
                    "preview": await _thumb_data_url(p)})
    return {"photos": out}


@router.post("/admin/building-photos/{pid}")
async def admin_decide(pid: str, body: Decision, user: dict = Depends(require_role("admin"))):
    p = await _photo(pid)
    if body.action == "approve":
        await db.building_photos.update_one({"_id": p["_id"]}, {"$set": {
            "status": "approved", "approved_at": _now(), "reviewed_by": user["id"]}})
    elif body.action == "reject":
        await _delete_files(p)  # nu păstrăm poze respinse
        await db.building_photos.update_one({"_id": p["_id"]}, {"$set": {
            "status": "rejected", "reviewed_at": _now(), "reviewed_by": user["id"],
            "path": None, "thumb_path": None}})
    else:
        raise HTTPException(422, "Acțiune necunoscută")
    return {"ok": True, "status": "approved" if body.action == "approve" else "rejected"}
