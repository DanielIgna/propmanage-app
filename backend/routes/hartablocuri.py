"""HartaBlocuri — discovery public „Găsește-ți blocul" + control import admin.

Public (fără auth): căutare blocuri după nume/adresă/localitate/cartier → funnel /register.
Admin: rulare import (idempotent), listă loturi (batches), raport, filtre sursă/status.
Refolosește colecția `buildings` existentă. NU creează sistem paralel.
"""
import logging
import re
import asyncio
import time as _time

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from typing import Optional

from db import db
from deps import require_role
from hartablocuri_read_layer import build_truth_layer
from block_naming import display_name, block_path, era_phrase, era_years, FORM_PHRASE

logger = logging.getLogger("propmanage.hartablocuri")
router = APIRouter(prefix="/api", tags=["hartablocuri"])
public_router = APIRouter(prefix="/api/public", tags=["hartablocuri-public"])

# ── In-process TTL cache for the heavy public map aggregation ───────────────
# The /blocuri map scans the whole buildings collection and runs build_truth_layer
# per doc. Building data only changes on admin import, so we cache the aggregated
# result (keyed by filter combo) for an hour. Bounded size to avoid unbounded growth.
_MAP_CACHE: dict = {}
_MAP_TTL = 3600  # seconds
# Single-flight: only ONE full-collection scan runs at a time (evită thundering herd
# la expirarea cache-ului sub flux de boți — „limitează câte randări rulează simultan").
_MAP_LOCK = asyncio.Lock()


def _map_cache_get(key):
    e = _MAP_CACHE.get(key)
    if e and (_time.time() - e[0]) < _MAP_TTL:
        return e[1]
    return None


def _map_cache_set(key, val):
    if len(_MAP_CACHE) > 200:
        _MAP_CACHE.clear()
    _MAP_CACHE[key] = (_time.time(), val)


def _invalidate_building_caches():
    """Called after an admin import so public caches reflect new data immediately."""
    _MAP_CACHE.clear()
    _CITIES_CACHE["data"] = None

HB_FILE_DEFAULT = "/app/backend/data/hartablocuri_cluj.xlsx"
HB_DATA_DIR = "/app/backend/data"


def _hb(b: dict) -> Optional[dict]:
    return ((b.get("context") or {}).get("external_sources") or {}).get("hartablocuri")


COMMUNITY_SOURCE = "community"  # bloc adăugat de locatari („Blocul meu lipsește”)
MAP_POINT_MAX_M = 150  # clădirea aleasă de locatari pe hartă trebuie să fie lângă poziția blocului
COMMUNITY_RAW = {"origine": "locatari"}  # fără date de sursă: totul vine din propunerile locatarilor


def _profile_raw(b: dict) -> tuple[Optional[dict], list]:
    """Datele de bază pentru profil: HartaBlocuri sau, pentru blocurile adăugate de locatari, un profil gol."""
    hb = _hb(b)
    if hb:
        return hb.get("raw") or {}, hb.get("plan_urls") or []
    if b.get("source") == COMMUNITY_SOURCE:
        return dict(COMMUNITY_RAW), []
    return None, []


def _source_of(b: dict) -> str:
    if b.get("source") == COMMUNITY_SOURCE:
        return COMMUNITY_SOURCE
    ctx = b.get("context") or {}
    has_hb = bool((ctx.get("external_sources") or {}).get("hartablocuri"))
    is_import = b.get("source") == "hartablocuri_import"
    if has_hb and not is_import:
        return "both"
    if has_hb:
        return "hartablocuri"
    return "propmanage"


def _public_card(b: dict) -> dict:
    ctx = b.get("context") or {}
    hb = _hb(b) or {}
    raw = hb.get("raw") or {}
    _lat = ctx.get("lat") if isinstance(ctx.get("lat"), (int, float)) else raw.get("lat")
    _lng = ctx.get("lng") if isinstance(ctx.get("lng"), (int, float)) else raw.get("lng")
    names = display_name(b, raw, ctx.get("floors"))
    return {
        "id": str(b["_id"]),
        "name": b.get("name"),
        "display_name": names["short"],
        "title": names["full"],
        "place": names["place"],
        "url": block_path(b, raw, names),
        "address": b.get("address"),
        "city": b.get("city") or raw.get("city"),
        "neighborhood": ctx.get("neighborhood") or raw.get("neighborhood"),
        "construction_year": ctx.get("construction_year"),
        "floors": ctx.get("floors"),
        "units": ctx.get("number_of_units"),
        # GRANIȚĂ PUBLIC/PRIVAT: doar coordonate APROXIMATE (~1km, rotunjite la 2 zecimale)
        # pentru discovery pe hartă. Coordonatele exacte rămân private (doar în GIS autentificat).
        "lat_approx": round(_lat, 2) if isinstance(_lat, (int, float)) else None,
        "lng_approx": round(_lng, 2) if isinstance(_lng, (int, float)) else None,
        "source": _source_of(b),
        "source_label": {"both": "PropManage + referință", "hartablocuri": "Bază de referință",
                         "propmanage": "PropManage", COMMUNITY_SOURCE: "Adăugat de locatari"}[_source_of(b)],
        "verified": ctx.get("verification_status", "unverified") in ("verified", "documented"),
        "verification_note": ("Bloc adăugat de locatari — datele sunt propuse de ei" if _source_of(b) == COMMUNITY_SOURCE
                              else "Date externe — neverificate de PropManage" if _source_of(b) != "propmanage"
                              and ctx.get("verification_status", "unverified") == "unverified" else None),
    }


# ============= PUBLIC DISCOVERY =============

@public_router.get("/buildings/search")
async def public_search_buildings(
    q: str = Query("", max_length=160),
    city: Optional[str] = Query(None, max_length=80),
    limit: int = Query(12, ge=1, le=30),
):
    """Căutare publică (fără auth) — discovery „Găsește-ți blocul". Nu expune date sensibile."""
    ql = q.strip()
    if len(ql) < 2 and not city:
        return {"buildings": [], "total": 0}
    conds = []
    if ql:
        rx = {"$regex": re.escape(ql), "$options": "i"}
        conds.append({"$or": [
            {"name": rx}, {"address": rx}, {"city": rx},
            {"context.neighborhood": rx},
            {"context.external_sources.hartablocuri.raw.adresa": rx},
        ]})
    if city:
        conds.append({"$or": [
            {"city": {"$regex": re.escape(city), "$options": "i"}},
            {"context.external_sources.hartablocuri.raw.city": {"$regex": re.escape(city), "$options": "i"}},
        ]})
    query = {"$and": conds} if len(conds) > 1 else (conds[0] if conds else {})
    out = [_public_card(b) async for b in db.buildings.find(query).limit(limit)]
    total = await db.buildings.count_documents(query)
    return {"buildings": out, "total": total}


_CITIES_CACHE = {"data": None, "ts": 0.0}
_CITIES_TTL = 300  # secunde


@public_router.get("/buildings/cities")
async def public_cities(response: Response):
    """Localități disponibile pentru filtre discovery. Aggregation + cache (evită scan complet repetat)."""
    import time
    response.headers["Cache-Control"] = "public, max-age=300, s-maxage=300"
    now = time.time()
    if _CITIES_CACHE["data"] is not None and (now - _CITIES_CACHE["ts"]) < _CITIES_TTL:
        return {"cities": _CITIES_CACHE["data"]}
    pipeline = [
        {"$project": {"city": {"$ifNull": ["$city", "$context.external_sources.hartablocuri.raw.city"]}}},
        {"$match": {"city": {"$nin": [None, ""]}}},
        {"$group": {"_id": "$city", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 100},
    ]
    result = [{"name": d["_id"], "count": d["count"]} async for d in db.buildings.aggregate(pipeline)]
    _CITIES_CACHE["data"] = result
    _CITIES_CACHE["ts"] = now
    return {"cities": result}


def _public(profile):
    """Fără textul brut din baza de referință (poate conține nume de persoane)."""
    for f in (profile or {}).get("fields", []):
        f.pop("raw", None)
    return profile


@public_router.get("/buildings/{building_id}")
async def public_building_detail(building_id: str):
    if not ObjectId.is_valid(building_id):
        raise HTTPException(404, "Blocul nu există")
    b = await db.buildings.find_one({"_id": ObjectId(building_id)})
    if not b:
        raise HTTPException(404, "Blocul nu există")
    card = _public_card(b)
    hb = _hb(b) or {}
    hb_raw = hb.get("raw") or {}
    card["hartablocuri"] = {
        "era": hb_raw.get("era"),
        "structura": hb_raw.get("structura"),
        "regim_inaltime": hb_raw.get("regim_inaltime"),
        "lift": hb_raw.get("lift"),
        "scari": hb_raw.get("scari"),
        "reference_url": None,  # sursa bazei de referință nu se publică
        "verification_status": hb.get("verification_status"),
        "era_label": era_phrase(hb_raw.get("era")),
        "era_years": era_years(hb_raw.get("era")),
    } if hb else None
    # Truth Layer READ MODEL — derivat pur la citire (nu se salvează în DB)
    card["truth_layer"] = build_truth_layer(hb_raw) if hb else None
    if hb:
        card["county"] = hb_raw.get("judet")
        card["plan_urls"] = hb.get("plan_urls") or []
        from seo_clusters import MONETIZATION
        card["monetization"] = MONETIZATION
        # GRANIȚĂ PUBLIC/PRIVAT: NU expunem lat/lng exact, google_maps_url sau building_id-based access.
        # Discovery public → identificare → login → asociere → Private Property GIS (coordonate exacte).
        card["cta"] = {"identify": f"/register?binvite={card['id']}", "cartea_casei": "/cartea-casei"}
        card["private_note"] = "Coordonatele exacte și contextul complet sunt disponibile după conectarea proprietății."
    # Profil complet: toate câmpurile sursă + starea lor (sursă / estimat / de completat) + propunerile
    # agregate ale locatarilor + parametri volumetrici. Propunerile individuale (cine a spus ce) nu se expun.
    from building_profile import build_profile
    form = ((card.get("truth_layer") or {}).get("form") or {}).get("value")
    card["form_label"] = FORM_PHRASE.get(form) if form else None
    proposals = ((b.get("context") or {}).get("community_facts") or [])
    p_raw, p_plans = _profile_raw(b)
    card["profile"] = _public(build_profile(p_raw, p_plans, proposals, form)) if p_raw is not None else None
    if card["profile"] and not hb:
        card["profile"]["attribution"] = "Bloc adăugat și completat de locatari PropManage."
    card["residents_count"] = len(await db.properties.distinct("owner_id", {"building_id": card["id"]}))
    card["cta"] = {**(card.get("cta") or {}), "facts": f"/api/buildings/{card['id']}/facts"}
    return {"building": card}


class FactIn(BaseModel):
    field: str = Field(..., max_length=40)
    value: str | int | list[float] = Field(...)


@router.post("/buildings/{building_id}/facts")
async def propose_building_fact(building_id: str, body: FactIn, user: dict = Depends(require_role("client"))):
    """Un locatar (proprietate conectată la bloc) propune o valoare. Sursa HartaBlocuri nu se suprascrie:
    propunerea intră în stratul comunitar; de la 2 locatari care spun același lucru devine „confirmat de vecini”."""
    from datetime import datetime, timezone
    from building_profile import validate_proposal, build_profile, community_layer
    if not ObjectId.is_valid(building_id):
        raise HTTPException(404, "Blocul nu există")
    b = await db.buildings.find_one({"_id": ObjectId(building_id)})
    if not b:
        raise HTTPException(404, "Blocul nu există")
    if not await db.properties.find_one({"building_id": building_id, "owner_id": user["id"]}, {"_id": 1}):
        raise HTTPException(403, "Doar locatarii care și-au conectat locuința la acest bloc pot completa datele.")
    try:
        value = validate_proposal(body.field, body.value)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    if body.field == "pozitie_cladire":  # clădirea aleasă trebuie să fie lângă poziția blocului
        ctx0, raw0 = b.get("context") or {}, ((_hb(b) or {}).get("raw") or {})
        lat0 = ctx0.get("lat") if isinstance(ctx0.get("lat"), (int, float)) else raw0.get("lat")
        lng0 = ctx0.get("lng") if isinstance(ctx0.get("lng"), (int, float)) else raw0.get("lng")
        from building_profile import _dist_m
        if not isinstance(lat0, (int, float)) or _dist_m([lng0, lat0], value) > MAP_POINT_MAX_M:
            raise HTTPException(422, f"Clădirea aleasă e prea departe de bloc (peste {MAP_POINT_MAX_M} m).")
    facts = [f for f in ((b.get("context") or {}).get("community_facts") or [])
             if not (f.get("field") == body.field and f.get("user_id") == user["id"])]
    facts.append({"field": body.field, "value": value, "user_id": user["id"],
                  "created_at": datetime.now(timezone.utc).isoformat()})
    await db.buildings.update_one({"_id": ObjectId(building_id)}, {"$set": {"context.community_facts": facts}})
    invalidate_geo_cache()  # completarea se vede pe hartă
    p_raw, p_plans = _profile_raw(b)
    profile = _public(build_profile(p_raw or {}, p_plans, facts))
    field = next((f for f in (profile or {}).get("fields", []) if f["key"] == body.field), None)
    return {"ok": True, "field": field, "completeness": (profile or {}).get("completeness"),
            "map_point": (profile or {}).get("map_point"),
            "community": (community_layer(facts).get(body.field))}


# ============= PUBLIC MAP + SEO CLUSTERS =============

@public_router.get("/maps/config")
async def public_maps_config():
    """Config strat de cartografiere (abstraction). Cheia din env; feature flag + fallback.
    NOTĂ: cheia server-side (GOOGLE_MAPS_SERVER_API_KEY) NU se expune niciodată clientului."""
    import os
    from geocoding import server_key_configured
    enabled = os.environ.get("GOOGLE_MAPS_ENABLED", "").strip().lower() in ("1", "true", "yes")
    key = os.environ.get("GOOGLE_MAPS_API_KEY", "").strip()
    active = bool(enabled and key)
    return {
        "provider": "google" if active else "fallback",
        "enabled": active,
        "api_key": key if active else None,
        "fallback": not active,
        "attribution": "Google Maps (cartografiere)",
        # Presence flag only — never the server secret, never the raw env name value.
        "geocoding_configured": server_key_configured(),
    }


@public_router.get("/blocuri/map")
async def public_map_markers(
    response: Response,
    city: Optional[str] = Query(None, max_length=80),
    era: Optional[str] = Query(None, max_length=60),
    typology: Optional[str] = Query(None, max_length=8),
):
    """Hartă PUBLICĂ contextuală — AGREGATĂ pe cartier/localitate (centroid rotunjit ~1km).
    NU expune coordonate exacte sau date individuale ale clădirilor (granița public/privat)."""
    from collections import defaultdict
    # CDN + browser cache: datele de clădiri se schimbă rar (doar la import admin).
    response.headers["Cache-Control"] = "public, max-age=3600, s-maxage=3600"
    cache_key = f"{(city or '').lower()}|{(era or '').lower()}|{(typology or '').lower()}"
    cached = _map_cache_get(cache_key)
    if cached is not None:
        return {**cached, "cached": True}
    # Single-flight: serialize cold scans; waiters reuse the freshly-built cache.
    async with _MAP_LOCK:
        cached = _map_cache_get(cache_key)
        if cached is not None:
            return {**cached, "cached": True}
        q = {"context.external_sources.hartablocuri": {"$exists": True}}
        if city:
            q["city"] = {"$regex": re.escape(city), "$options": "i"}
        groups = defaultdict(lambda: {"count": 0, "lat_sum": 0.0, "lng_sum": 0.0})
        async for b in db.buildings.find(q, {"city": 1, "context": 1}):
            ctx = b.get("context") or {}
            raw = (ctx.get("external_sources") or {}).get("hartablocuri", {}).get("raw") or {}
            lat = ctx.get("lat") if isinstance(ctx.get("lat"), (int, float)) else raw.get("lat")
            lng = ctx.get("lng") if isinstance(ctx.get("lng"), (int, float)) else raw.get("lng")
            if not (isinstance(lat, (int, float)) and isinstance(lng, (int, float))):
                continue
            tl = build_truth_layer(raw) or {}
            if era and (raw.get("era") or "").strip().lower() != era.strip().lower():
                continue
            if typology and not any(p["code"] == typology.upper() for p in (tl.get("typology_profiles") or [])):
                continue
            key = (b.get("city") or "?", (ctx.get("neighborhood") or raw.get("neighborhood") or "—"))
            g = groups[key]
            g["count"] += 1
            g["lat_sum"] += lat
            g["lng_sum"] += lng
        out = []
        for (loc, nbh), g in groups.items():
            n = g["count"]
            out.append({
                "city": loc, "neighborhood": nbh, "count": n,
                # centroid rotunjit la ~1km (2 zecimale) — contextual, NU precis
                "lat": round(g["lat_sum"] / n, 2), "lng": round(g["lng_sum"] / n, 2),
                "approximate": True,
            })
        out.sort(key=lambda x: -x["count"])
        result = {"areas": out, "total_buildings": sum(a["count"] for a in out),
                  "note": "Zone agregate (centroid aproximativ). Coordonatele exacte sunt private."}
        _map_cache_set(cache_key, result)
        return result


def block_feature(b: dict) -> Optional[dict]:
    """Un bloc ca punct GeoJSON pentru harta 3D publică: poziția exactă a CLĂDIRII (informație publică)
    + volumetria și cât e completat profilul. Fără nimic despre locatari sau proprietăți."""
    from building_profile import build_profile
    ctx = b.get("context") or {}
    hb = _hb(b) or {}
    raw = hb.get("raw") or {}
    lat = ctx.get("lat") if isinstance(ctx.get("lat"), (int, float)) else raw.get("lat")
    lng = ctx.get("lng") if isinstance(ctx.get("lng"), (int, float)) else raw.get("lng")
    if not (isinstance(lat, (int, float)) and isinstance(lng, (int, float))):
        return None
    tl = build_truth_layer(raw) if raw else None
    form = ((tl or {}).get("form") or {}).get("value")
    p_raw, p_plans = _profile_raw(b)
    p = build_profile(p_raw, p_plans, ctx.get("community_facts") or [], form) if p_raw else None
    m = (p or {}).get("massing") or {}
    names = display_name(b, raw, ctx.get("floors"))
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]},
        "properties": {
            "id": str(b["_id"]),
            "name": names["short"],
            "place": names["place"],
            "url": block_path(b, raw, names),
            "city": b.get("city") or raw.get("city"),
            "era": raw.get("era"),
            "era_label": era_years(raw.get("era")),
            "levels": m.get("levels"),
            "height_m": m.get("height_m"),
            "length_m": m.get("length_m"),
            "depth_m": m.get("depth_m"),
            "footprint_source": m.get("footprint_source"),
            "map_point": ((p or {}).get("map_point") or {}).get("value"),
            "completeness": ((p or {}).get("completeness") or {}).get("percent", 0),
            "source": _source_of(b),
        },
    }


GEO_ATTRIBUTION = "Date clădiri: PropManage + locatari"
# blocurile de pe harta 3D: cele din HartaBlocuri + cele adăugate de locatari
GEO_QUERY = {"$or": [{"context.external_sources.hartablocuri": {"$exists": True}}, {"source": COMMUNITY_SOURCE}]}


def invalidate_geo_cache():
    for k in [k for k in _MAP_CACHE if k.startswith("geo|")]:
        _MAP_CACHE.pop(k, None)


async def all_block_features(city: Optional[str] = None) -> list:
    """Toate blocurile cu poziție (cache 1h, single-flight). Folosit de hartă și de verificarea duplicatelor."""
    cache_key = f"geo|{(city or '').lower()}"
    cached = _map_cache_get(cache_key)
    if cached is not None:
        return cached
    async with _MAP_LOCK:
        cached = _map_cache_get(cache_key)
        if cached is not None:
            return cached
        q = dict(GEO_QUERY)
        if city:
            q["city"] = {"$regex": re.escape(city), "$options": "i"}
        feats = []
        async for b in db.buildings.find(q, {"name": 1, "address": 1, "city": 1, "context": 1, "source": 1}):
            f = block_feature(b)
            if f:
                feats.append(f)
        _map_cache_set(cache_key, feats)
        return feats


@public_router.get("/blocuri/geo")
async def public_blocks_geo(
    response: Response,
    city: Optional[str] = Query(None, max_length=80),
    building_id: Optional[str] = Query(None, max_length=40),
):
    """Blocurile ca GeoJSON (poziție exactă + volumetrie + completare) pentru harta 3D.
    Poziția unei clădiri e publică; datele despre locatari/proprietăți rămân private."""
    response.headers["Cache-Control"] = "public, max-age=600, s-maxage=3600"
    if building_id:
        if not ObjectId.is_valid(building_id):
            raise HTTPException(404, "Blocul nu există")
        b = await db.buildings.find_one({"_id": ObjectId(building_id)})
        f = block_feature(b) if b else None
        return {"type": "FeatureCollection", "features": [f] if f else [], "attribution": GEO_ATTRIBUTION}
    feats = await all_block_features(city)
    return {"type": "FeatureCollection", "features": feats, "attribution": GEO_ATTRIBUTION}


@public_router.get("/blocuri/clusters")
async def public_clusters(county: Optional[str] = Query(None, max_length=60)):
    """Clustere SEO publice — DOAR cele INDEX (publicate)."""
    from seo_clusters import list_clusters
    rows = await list_clusters(state="INDEX", county=county)
    slim = [{"slug": c["slug"], "value_label": c["value_label"], "dimension": c["dimension"],
             "county": c["county"], "locality": c["locality"], "building_count": c["building_count"]}
            for c in rows]
    return {"clusters": slim, "total": len(slim)}


@public_router.get("/blocuri/cluster")
async def public_cluster_detail(slug: str = Query(..., max_length=300)):
    """Detaliu cluster public — doar dacă este INDEX (publicat)."""
    from seo_clusters import get_cluster_by_slug
    c = await get_cluster_by_slug(slug)
    if not c or c["state"] != "INDEX":
        raise HTTPException(404, "Cluster indisponibil")
    return {"cluster": c}


# ============= ADMIN IMPORT CONTROL =============

class ImportRequest(BaseModel):
    file_path: Optional[str] = Field(default=None, max_length=500)
    limit: Optional[int] = Field(default=None, ge=1, le=100000)
    dry_run: bool = False


@router.post("/admin/hartablocuri/import")
async def admin_run_import(body: ImportRequest, user: dict = Depends(require_role("admin"))):
    from hartablocuri_import import run_import
    import os
    path = os.path.realpath(body.file_path or HB_FILE_DEFAULT)
    # Constrânge la directorul de date (previne path traversal / citire arbitrară)
    if os.path.commonpath([path, HB_DATA_DIR]) != HB_DATA_DIR or not path.endswith((".xlsx", ".xls")):
        raise HTTPException(400, "Fișier invalid. Sunt permise doar fișiere .xlsx din directorul de date.")
    if not os.path.exists(path):
        raise HTTPException(400, "Fișierul de import nu a fost găsit în directorul de date.")
    result = await run_import(path, limit=body.limit, dry_run=body.dry_run, triggered_by=user["id"])
    if not body.dry_run:
        _invalidate_building_caches()
    return result


@router.get("/admin/hartablocuri/batches")
async def admin_list_batches(user: dict = Depends(require_role("admin"))):
    batches = [{k: v for k, v in doc.items() if k != "_id"}
               async for doc in db.import_batches.find({}).sort("started_at", -1).limit(50)]
    return {"batches": batches}


@router.get("/admin/hartablocuri/stats")
async def admin_stats(user: dict = Depends(require_role("admin"))):
    total = await db.buildings.count_documents({})
    hb = await db.buildings.count_documents({"context.external_sources.hartablocuri": {"$exists": True}})
    imported = await db.buildings.count_documents({"source": "hartablocuri_import"})
    both = await db.buildings.count_documents({
        "context.external_sources.hartablocuri": {"$exists": True},
        "source": {"$ne": "hartablocuri_import"}})
    conflicts = await db.buildings.count_documents(
        {"context.conflicts": {"$elemMatch": {"status": "review"}}})
    # Overview read-only — doar indicatori calculabili sigur din datele existente
    with_year = await db.buildings.count_documents({"context.construction_year": {"$nin": [None, ""]}})
    with_floors = await db.buildings.count_documents({"context.floors": {"$nin": [None, ""]}})
    with_units = await db.buildings.count_documents({"context.number_of_units": {"$nin": [None, ""]}})
    incomplete = await db.buildings.count_documents({"$or": [
        {"context.construction_year": {"$in": [None, ""]}},
        {"context.floors": {"$in": [None, ""]}},
        {"context.number_of_units": {"$in": [None, ""]}},
    ]})
    loc_agg = await db.buildings.aggregate([
        {"$match": {"city": {"$nin": [None, ""]}}},
        {"$group": {"_id": "$city"}}, {"$count": "n"}]).to_list(1)
    nbh_agg = await db.buildings.aggregate([
        {"$match": {"context.neighborhood": {"$nin": [None, ""]}}},
        {"$group": {"_id": "$context.neighborhood"}}, {"$count": "n"}]).to_list(1)
    return {
        "total_buildings": total,
        "with_hartablocuri": hb,
        "hartablocuri_only": imported,
        "matched_both_sources": both,
        "propmanage_only": total - hb,
        "with_conflicts": conflicts,
        "localities": (loc_agg[0]["n"] if loc_agg else 0),
        "neighborhoods": (nbh_agg[0]["n"] if nbh_agg else 0),
        "with_construction_year": with_year,
        "with_floors": with_floors,
        "with_units": with_units,
        "incomplete": incomplete,
    }


class ConflictResolve(BaseModel):
    field: str = Field(max_length=80)
    action: str = Field(pattern="^(confirm|reject)$")  # confirm=acceptă HartaBlocuri, reject=păstrează PropManage


# Câmpuri de context permise pentru rezolvare (allowlist — previne injecție de path în $set)
RESOLVABLE_FIELDS = {"construction_year", "floors", "number_of_units", "neighborhood"}


@router.get("/admin/hartablocuri/buildings/{building_id}")
async def admin_building_detail(building_id: str, user: dict = Depends(require_role("admin"))):
    """Detaliu complet bloc pentru Admin: context, proveniență HartaBlocuri, conflicte, typology."""
    if not ObjectId.is_valid(building_id):
        raise HTTPException(404, "Blocul nu există")
    b = await db.buildings.find_one({"_id": ObjectId(building_id)})
    if not b:
        raise HTTPException(404, "Blocul nu există")
    ctx = b.get("context") or {}
    hb = _hb(b)
    return {
        "id": str(b["_id"]),
        "name": b.get("name"), "address": b.get("address"), "city": b.get("city"),
        "source": _source_of(b),
        "verification_status": ctx.get("verification_status", "unverified"),
        "context": {k: v for k, v in ctx.items() if k not in ("external_sources", "norm_address")},
        "conflicts": ctx.get("conflicts") or [],
        "typology": ctx.get("typology"),
        "hartablocuri": hb,
        "truth_layer": build_truth_layer((hb or {}).get("raw")) if hb else None,
        "residents_count": await db.properties.count_documents({"building_id": str(b["_id"])}),
    }


@router.post("/admin/hartablocuri/buildings/{building_id}/conflicts/resolve")
async def admin_resolve_conflict(building_id: str, body: ConflictResolve,
                                 user: dict = Depends(require_role("admin"))):
    """Rezolvă un conflict per câmp. confirm=valoarea HartaBlocuri devine activă; reject=rămâne PropManage.
    NU șterge valoarea originală HartaBlocuri; păstrează ambele valori + istoric.
    """
    if not ObjectId.is_valid(building_id):
        raise HTTPException(404, "Blocul nu există")
    if body.field not in RESOLVABLE_FIELDS:
        raise HTTPException(400, "Câmp de conflict invalid")
    b = await db.buildings.find_one({"_id": ObjectId(building_id)})
    if not b:
        raise HTTPException(404, "Blocul nu există")
    ctx = b.get("context") or {}
    conflicts = ctx.get("conflicts") or []
    target = next((c for c in conflicts if c.get("field") == body.field and c.get("status") == "review"), None)
    if not target:
        raise HTTPException(404, "Conflict nerezolvat inexistent pentru acest câmp")
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()
    chosen = target["hartablocuri_value"] if body.action == "confirm" else target["propmanage_value"]
    set_ops = {}
    if body.action == "confirm":
        set_ops[f"context.{body.field}"] = target["hartablocuri_value"]
    target.update({
        "status": "confirmed" if body.action == "confirm" else "rejected",
        "chosen_value": chosen, "chosen_source": "HartaBlocuri" if body.action == "confirm" else "PropManage",
        "resolved_by": user["id"], "resolved_by_name": user.get("name"), "resolved_at": now,
    })
    history = ctx.get("conflict_history") or []
    history.append({**{k: target[k] for k in ("field", "propmanage_value", "hartablocuri_value",
                                              "status", "chosen_value", "chosen_source")},
                    "resolved_by_name": user.get("name"), "resolved_at": now})
    set_ops["context.conflicts"] = conflicts
    set_ops["context.conflict_history"] = history
    set_ops["context.updated_at"] = now
    await db.buildings.update_one({"_id": b["_id"]}, {"$set": set_ops})
    return {"ok": True, "field": body.field, "action": body.action, "chosen_value": chosen}


@router.get("/admin/hartablocuri/conflicts")
async def admin_list_conflicts(page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
                               unresolved_only: bool = Query(True),
                               user: dict = Depends(require_role("admin"))):
    """Listă blocuri cu conflicte + detaliile fiecărui conflict pentru review."""
    q = {"context.conflicts.0": {"$exists": True}}
    if unresolved_only:
        q = {"context.conflicts": {"$elemMatch": {"status": "review"}}}
    total = await db.buildings.count_documents(q)
    skip = (page - 1) * page_size
    out = []
    async for b in db.buildings.find(q).skip(skip).limit(page_size):
        ctx = b.get("context") or {}
        conflicts = ctx.get("conflicts") or []
        if unresolved_only:
            conflicts = [c for c in conflicts if c.get("status") == "review"]
        out.append({
            "id": str(b["_id"]), "name": b.get("name"), "address": b.get("address"),
            "city": b.get("city"), "conflicts": conflicts,
        })
    return {"buildings": out, "total": total, "page": page, "page_size": page_size}


@router.get("/admin/hartablocuri/buildings")
async def admin_list_buildings(
    q: str = Query("", max_length=160),
    source: str = Query("all", pattern="^(all|propmanage|hartablocuri|both)$"),
    status: str = Query("all", pattern="^(all|unverified|declared|documented|verified|conflict)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    user: dict = Depends(require_role("admin")),
):
    conds = []
    if q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        conds.append({"$or": [{"name": rx}, {"address": rx}, {"city": rx},
                              {"context.neighborhood": rx}]})
    if source == "hartablocuri":
        conds.append({"source": "hartablocuri_import"})
    elif source == "both":
        conds.append({"context.external_sources.hartablocuri": {"$exists": True},
                      "source": {"$ne": "hartablocuri_import"}})
    elif source == "propmanage":
        conds.append({"context.external_sources.hartablocuri": {"$exists": False}})
    if status == "conflict":
        conds.append({"context.conflicts": {"$elemMatch": {"status": "review"}}})
    elif status != "all":
        conds.append({"context.verification_status": status})
    query = {"$and": conds} if conds else {}
    total = await db.buildings.count_documents(query)
    skip = (page - 1) * page_size
    out = []
    async for b in db.buildings.find(query).skip(skip).limit(page_size):
        ctx = b.get("context") or {}
        open_conflicts = [c for c in (ctx.get("conflicts") or []) if c.get("status") == "review"]
        out.append({
            "id": str(b["_id"]), "name": b.get("name"), "address": b.get("address"),
            "city": b.get("city"), "neighborhood": ctx.get("neighborhood"),
            "construction_year": ctx.get("construction_year"),
            "floors": ctx.get("floors"), "units": ctx.get("number_of_units"),
            "source": _source_of(b),
            "verification_status": ctx.get("verification_status", "unverified"),
            "conflicts_count": len(open_conflicts),
            "residents_count": await db.properties.count_documents({"building_id": str(b["_id"])}),
        })
    return {"buildings": out, "total": total, "page": page, "page_size": page_size}
