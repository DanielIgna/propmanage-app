"""Fișa CPE a proprietății: citire (+ precompletare din documentul CPE) și salvare.

Acces: proprietarul sau admin/operator (aceeași regulă ca `_load_property_for`).
Stocare: câmpul JSONB `energy_certificate` pe proprietate (fără migrare de schemă).
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException

import energy_certificate as ec
from db import db
from deps import get_current_user
from routes.property_dna import _load_property_for

router = APIRouter(prefix="/api", tags=["energy_certificate"])


async def _cpe_docs(prop_id: str) -> list:
    return await db.property_documents.find(
        {"property_id": prop_id, "deleted": {"$ne": True}, "superseded": {"$ne": True}}
    ).to_list(200)


@router.get("/properties/{prop_id}/energy-certificate")
async def get_energy_certificate(prop_id: str, user: dict = Depends(get_current_user)):
    prop = await _load_property_for(user, prop_id)
    cert = prop.get("energy_certificate")
    prefill = None if cert else ec.prefill_from_documents(await _cpe_docs(prop_id))
    return {"certificate": ec.summary(cert), "prefill": prefill, "classes": list(ec.ENERGY_CLASSES)}


@router.put("/properties/{prop_id}/energy-certificate")
async def put_energy_certificate(prop_id: str, payload: dict = Body(...), user: dict = Depends(get_current_user)):
    prop = await _load_property_for(user, prop_id)
    try:
        cert = ec.normalize(payload)
    except ec.CertificateError as e:
        raise HTTPException(422, str(e))
    if cert["document_id"]:
        ids = {str(d.get("_id")) for d in await _cpe_docs(prop_id)}
        if cert["document_id"] not in ids:
            raise HTTPException(422, "Documentul ales nu aparține acestei proprietăți.")
    cert["updated_at"] = datetime.now(timezone.utc).isoformat()
    cert["updated_by"] = str(user.get("id") or "")
    await db.properties.update_one({"_id": prop["_id"]}, {"$set": {"energy_certificate": cert}})
    return {"certificate": ec.summary(cert)}


@router.delete("/properties/{prop_id}/energy-certificate")
async def delete_energy_certificate(prop_id: str, user: dict = Depends(get_current_user)):
    prop = await _load_property_for(user, prop_id)
    await db.properties.update_one({"_id": prop["_id"]}, {"$unset": {"energy_certificate": ""}})
    return {"certificate": ec.summary(None)}
