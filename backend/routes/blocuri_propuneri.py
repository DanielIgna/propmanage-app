"""„Blocul meu lipsește” — locatarii adaugă pe hartă blocuri care nu există în baza de referință.

Flux: un locatar pune pinul + adresa (+ ce știe despre bloc) → propunere „propus”.
Un al doilea locatar care confirmă (sau propune același bloc în ~30 m) ori un admin → blocul intră
în `buildings` cu `source = "community"` și apare pe harta 3D; datele lui rămân propuneri ale
locatarilor (confirmate de la 2 vecini), ca la orice bloc.
Public: doar pinul, adresa și câți l-au confirmat — niciodată cine.
"""
import math
from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from db import db
from deps import require_role
from building_profile import validate_proposal, CONFIRM_THRESHOLD
from routes import hartablocuri as hb
from block_naming import block_path

router = APIRouter(prefix="/api", tags=["blocuri-propuneri"])
public_router = APIRouter(prefix="/api/public", tags=["blocuri-propuneri-public"])

DUPLICATE_M = 30          # un bloc existent / o propunere la mai puțin de atât = același bloc
MAX_OPEN_PER_USER = 5     # propuneri deschise per cont (anti-spam)
# România (cu margine) — pinurile din afară sunt aproape sigur greșeli
RO_BOUNDS = (43.5, 48.4, 20.2, 30.0)


def distance_m(lat1, lng1, lat2, lng2) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def clean_facts(facts: dict) -> dict:
    out = {}
    for k, v in (facts or {}).items():
        if v in (None, ""):
            continue
        try:
            out[k] = validate_proposal(k, v)
        except ValueError as e:
            raise HTTPException(422, f"{k}: {e}") from None
    return out


def _now():
    return datetime.now(timezone.utc).isoformat()


def public_proposal(p: dict) -> dict:
    return {
        "id": str(p["_id"]), "address": p.get("address"), "city": p.get("city"),
        "neighborhood": p.get("neighborhood"), "lat": p.get("lat"), "lng": p.get("lng"),
        "status": p.get("status"), "confirmations": len(p.get("supporters") or []),
        "needed": CONFIRM_THRESHOLD, "building_id": p.get("building_id"),
        "building_url": p.get("building_url"),
        "facts": {k: v for s in (p.get("supporters") or []) for k, v in (s.get("facts") or {}).items()},
    }


async def _promote(p: dict, approved_by: str) -> str:
    """Propunerea devine bloc. Datele fiecărui locatar intră ca propuneri (community_facts)."""
    facts = [{"field": k, "value": v, "user_id": s["user_id"], "created_at": s.get("at") or _now()}
             for s in (p.get("supporters") or []) for k, v in (s.get("facts") or {}).items()]
    doc = {
        "name": p.get("address") or "Bloc", "address": p.get("address"), "city": p.get("city"),
        "source": hb.COMMUNITY_SOURCE, "created_at": _now(),
        "context": {"lat": p["lat"], "lng": p["lng"], "neighborhood": p.get("neighborhood"),
                    "community_facts": facts, "verification_status": "unverified",
                    "added_by": {"proposal_id": str(p["_id"]), "approved_by": approved_by}},
    }
    res = await db.buildings.insert_one(doc)
    bid = str(res.inserted_id)
    url = block_path({**doc, "_id": bid})
    await db.block_proposals.update_one({"_id": p["_id"]}, {"$set": {
        "status": "aprobat", "building_id": bid, "building_url": url, "approved_by": approved_by, "approved_at": _now()}})
    hb.invalidate_geo_cache()
    return bid


async def _support(p: dict, user_id: str, facts: dict) -> dict:
    sup = [s for s in (p.get("supporters") or []) if s.get("user_id") != user_id]
    sup.append({"user_id": user_id, "facts": facts, "at": _now()})
    await db.block_proposals.update_one({"_id": p["_id"]}, {"$set": {"supporters": sup}})
    p = {**p, "supporters": sup}
    if len(sup) >= CONFIRM_THRESHOLD and p.get("status") == "propus":
        await _promote(p, "vecini")
        p = await db.block_proposals.find_one({"_id": p["_id"]})
    return p


class ProposalIn(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    address: str = Field(..., min_length=3, max_length=160)
    city: str = Field(..., min_length=2, max_length=80)
    neighborhood: Optional[str] = Field(None, max_length=80)
    facts: dict = Field(default_factory=dict)


class ConfirmIn(BaseModel):
    facts: dict = Field(default_factory=dict)


@router.post("/blocuri/propuneri")
async def propose_block(body: ProposalIn, user: dict = Depends(require_role("client"))):
    lat_min, lat_max, lng_min, lng_max = RO_BOUNDS
    if not (lat_min <= body.lat <= lat_max and lng_min <= body.lng <= lng_max):
        raise HTTPException(422, "Pinul trebuie să fie în România.")
    facts = clean_facts(body.facts)
    # 1) blocul există deja pe hartă → trimitem la el
    for f in await hb.all_block_features():
        lng, lat = f["geometry"]["coordinates"]
        if distance_m(body.lat, body.lng, lat, lng) <= DUPLICATE_M:
            return {"ok": True, "result": "exista", "building_id": f["properties"]["id"],
                    "building_url": f["properties"].get("url"), "message": "Blocul există deja pe hartă — îl poți completa de pe pagina lui."}
    # 2) altcineva l-a propus deja → contează ca a doua confirmare
    async for p in db.block_proposals.find({"status": "propus"}):
        if distance_m(body.lat, body.lng, p["lat"], p["lng"]) <= DUPLICATE_M:
            if any(s.get("user_id") == user["id"] for s in p.get("supporters") or []):
                return {"ok": True, "result": "deja_propus", "proposal": public_proposal(p)}
            p = await _support(p, user["id"], facts)
            return {"ok": True, "result": "confirmat" if p.get("building_id") else "sustinut",
                    "proposal": public_proposal(p), "building_id": p.get("building_id"),
                    "building_url": p.get("building_url")}
    if await db.block_proposals.count_documents({"proposer_id": user["id"], "status": "propus"}) >= MAX_OPEN_PER_USER:
        raise HTTPException(429, f"Ai deja {MAX_OPEN_PER_USER} propuneri în așteptare. Așteaptă confirmarea lor.")
    doc = {"lat": round(body.lat, 6), "lng": round(body.lng, 6), "address": body.address.strip(),
           "city": body.city.strip(), "neighborhood": (body.neighborhood or "").strip() or None,
           "proposer_id": user["id"], "supporters": [{"user_id": user["id"], "facts": facts, "at": _now()}],
           "status": "propus", "created_at": _now()}
    res = await db.block_proposals.insert_one(doc)
    doc["_id"] = res.inserted_id
    return {"ok": True, "result": "propus", "proposal": public_proposal(doc)}


@router.post("/blocuri/propuneri/{pid}/confirm")
async def confirm_block(pid: str, body: ConfirmIn, user: dict = Depends(require_role("client"))):
    if not ObjectId.is_valid(pid):
        raise HTTPException(404, "Propunerea nu există")
    p = await db.block_proposals.find_one({"_id": ObjectId(pid)})
    if not p:
        raise HTTPException(404, "Propunerea nu există")
    if p.get("status") != "propus":
        return {"ok": True, "result": p.get("status"), "proposal": public_proposal(p),
                "building_id": p.get("building_id"), "building_url": p.get("building_url")}
    if any(s.get("user_id") == user["id"] for s in p.get("supporters") or []):
        raise HTTPException(409, "Ai susținut deja această propunere — e nevoie de un alt vecin.")
    p = await _support(p, user["id"], clean_facts(body.facts))
    return {"ok": True, "result": "confirmat" if p.get("building_id") else "sustinut",
            "proposal": public_proposal(p), "building_id": p.get("building_id"),
                    "building_url": p.get("building_url")}


@public_router.get("/blocuri/propuneri")
async def public_proposals(city: Optional[str] = Query(None, max_length=80)):
    """Propunerile în așteptare (pin + adresă + câte confirmări), ca vecinii să le poată confirma."""
    out = []
    async for p in db.block_proposals.find({"status": "propus"}):
        if city and city.strip().lower() not in (p.get("city") or "").lower():
            continue
        out.append(public_proposal(p))
    return {"proposals": out[:500], "needed": CONFIRM_THRESHOLD}


# ── admin ──
class Decision(BaseModel):
    action: str = Field(..., pattern="^(aproba|respinge)$")
    reason: Optional[str] = Field(None, max_length=300)


@router.get("/admin/blocuri/propuneri")
async def admin_list(status: str = Query("propus", max_length=20), user: dict = Depends(require_role("admin"))):
    out = []
    async for p in db.block_proposals.find({"status": status}):
        out.append({**public_proposal(p), "created_at": p.get("created_at"), "reason": p.get("reason")})
    return {"proposals": out}


@router.post("/admin/blocuri/propuneri/{pid}")
async def admin_decide(pid: str, body: Decision, user: dict = Depends(require_role("admin"))):
    if not ObjectId.is_valid(pid):
        raise HTTPException(404, "Propunerea nu există")
    p = await db.block_proposals.find_one({"_id": ObjectId(pid)})
    if not p:
        raise HTTPException(404, "Propunerea nu există")
    if p.get("status") != "propus":
        raise HTTPException(409, "Propunerea a fost deja decisă.")
    if body.action == "aproba":
        return {"ok": True, "building_id": await _promote(p, f"admin:{user['id']}")}
    await db.block_proposals.update_one({"_id": p["_id"]}, {"$set": {
        "status": "respins", "reason": body.reason, "decided_by": user["id"], "decided_at": _now()}})
    return {"ok": True, "status": "respins"}
