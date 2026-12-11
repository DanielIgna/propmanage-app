"""Public-facing privacy helpers.

Individuals (persoane fizice) must be shown with a partially anonymized name in
PUBLIC contexts (cards, public profiles, search, public APIs):
    "Lucian Faragau" -> "Lucian F.."
    "Călin Tulus"    -> "Călin T.."
Company accounts (account_type == "company" / is_company) keep their full name.

These helpers NEVER mutate stored data — they only transform the value returned
by public endpoints.
"""
from __future__ import annotations


def anonymize_person_name(name) -> str:
    """Return 'First L..' for an individual. Single-token names are returned as-is."""
    if not name:
        return name
    parts = [p for p in str(name).strip().split() if p]
    if len(parts) < 2:
        return parts[0] if parts else name
    first = parts[0]
    last_initial = parts[-1][0].upper()
    return f"{first} {last_initial}.."


def is_company_account(doc: dict) -> bool:
    if not doc:
        return False
    if doc.get("is_company") is True:
        return True
    return str(doc.get("account_type") or "").lower() == "company"


# Allowlist pentru specialiști în răspunsuri publice: doar aceste câmpuri se citesc din DB
# (email/flag-urile de test sunt citite DOAR pentru filtrare, nu ies în răspuns).
PUBLIC_SPECIALIST_PROJECTION = {
    "name": 1, "account_type": 1, "is_company": 1, "specialty": 1, "service_categories": 1,
    "coverage_zones": 1, "city": 1, "county": 1, "zone": 1, "rating": 1, "reviews_count": 1,
    "tier": 1, "verified": 1, "picture": 1, "avatar": 1, "avatar_url": 1, "availability_status": 1,
    "email": 1, "is_demo_account": 1, "_seed_tag": 1, "_tier_demo": 1, "deleted": 1,
}


def public_specialist(doc: dict) -> dict:
    """Card public de specialist: id, nume (anonimizat pt. persoane fizice), specialitate/categorii,
    oraș/zone, rating, nivel, verificat, avatar. Fără email, telefon, tokenuri, sold, consimțăminte."""
    return {
        "id": str(doc.get("_id") or doc.get("id")),
        "name": public_person_name(doc),
        "specialty": doc.get("specialty"),
        "service_categories": doc.get("service_categories") or [],
        "city": doc.get("city"),
        "county": doc.get("county"),
        "coverage_zones": doc.get("coverage_zones") or [],
        "rating": doc.get("rating"),
        "reviews_count": doc.get("reviews_count", 0),
        "tier": doc.get("tier"),
        "verified": bool(doc.get("verified")),
        "picture": doc.get("picture") or doc.get("avatar_url") or doc.get("avatar"),
    }


def public_person_name(doc: dict):
    """Full name for company accounts; anonymized for individuals."""
    if not doc:
        return None
    if is_company_account(doc):
        return doc.get("name")
    return anonymize_person_name(doc.get("name"))
