"""P3: calculator public de clasă energetică (estimare orientativă, calcul doar pe server).

Cât timp configurația Mc 001 nu e completată și validată, POST întoarce 503 („în validare”),
iar /options raportează `ready: false` (pagina rămâne noindex și arată doar captarea emailului).
Limitarea cererilor: `rate_limit.py` (prefixul /api/public/).
"""
from bson import ObjectId
from fastapi import APIRouter, Body, HTTPException, Query

import energy_estimate as ee
from db import db
from building_profile import build_profile, community_layer
from hartablocuri_read_layer import build_truth_layer, derive_typology_profiles

router = APIRouter(prefix="/api/public/energy-estimate", tags=["energy-estimate"])

NOT_READY_MSG = "Calculator în validare de un auditor energetic atestat. Lasă emailul și te anunțăm."

LABELS = {
    "dwelling_type": {"apartment": "Apartament în bloc", "house": "Casă", "duplex": "Duplex"},
    "year_band": {"pre1960": "Înainte de 1960", "1960_1977": "1960–1977", "1978_1989": "1978–1989",
                  "1990_2005": "1990–2005", "2006_2015": "2006–2015", "post2015": "După 2015"},
    "wall_insulation": {"none": "Fără izolație", "partial": "Parțial izolat", "full": "Izolat complet"},
    "windows": {"old_wood": "Lemn vechi", "pvc_double": "PVC geam dublu", "pvc_triple": "PVC geam triplu"},
    "roof": {"not_applicable": "Nu se aplică (etaj intermediar)", "uninsulated": "Neizolat",
             "insulated": "Izolat"},
    "heating": {"district_heating": "Termoficare", "gas_boiler": "Centrală pe gaz",
                "gas_condensing": "Centrală în condensare", "heat_pump": "Pompă de căldură",
                "wood": "Lemne / peleți", "electric_direct": "Electric direct (calorifere, convectoare)"},
    "apartment_position": {"ground_floor": "Parter (deasupra subsolului)", "middle": "Etaj intermediar",
                           "top_floor": "Ultimul etaj (sub acoperiș/terasă)"},
    "dhw": {"same_as_heating": "Aceeași sursă ca încălzirea", "electric_boiler": "Boiler electric",
            "solar": "Panouri solare termice"},
}


def _opts(key: str, values) -> list[dict]:
    return [{"value": v, "label": LABELS[key].get(v, v)} for v in values]


@router.get("/options")
def options():
    cfg = ee.load_config()
    return {
        "ready": ee.is_ready(cfg),
        "method_version": cfg.get("method_version"),
        "disclaimer": ee.DISCLAIMER,
        "dwelling_type": _opts("dwelling_type", cfg["dwelling_types"]),
        "year_band": _opts("year_band", cfg["year_bands"]),
        "wall_insulation": _opts("wall_insulation", cfg["envelope_factors"]["wall_insulation"]),
        "windows": _opts("windows", cfg["envelope_factors"]["windows"]),
        "roof": _opts("roof", cfg["envelope_factors"]["roof"]),
        "heating": _opts("heating", cfg["heating_systems"]),
        "dhw": _opts("dhw", cfg["dhw_systems"]),
        "apartment_position": _opts("apartment_position", cfg.get("apartment_positions") or []),
        "county": [{"value": k, "label": v} for k, v in sorted(ee.COUNTIES.items(), key=lambda x: x[1])],
    }


@router.post("")
def estimate(payload: dict = Body(...)):
    try:
        return ee.estimate(payload)
    except ee.MethodologyNotReady:
        raise HTTPException(503, NOT_READY_MSG) from None
    except ee.InvalidInput as e:
        raise HTTPException(400, str(e)) from None


PREFILL_SOURCE = "Harta blocurilor (date publice, neverificate)"


def prefill_from_building(b: dict) -> dict:
    """Răspunsuri precompletate din fișa publică a blocului. Funcție pură, fără coordonate.

    Completează doar ce ține de bloc (tip, banda de an, județ, tipologie); ce ține de
    apartament (ferestre, izolație, încălzire, poziție) rămâne la utilizator.
    """
    ctx = b.get("context") or {}
    hb = ((ctx.get("external_sources") or {}).get("hartablocuri")) or {}
    raw = hb.get("raw") or {}
    tl = build_truth_layer(raw) if raw else None
    community = community_layer(ctx.get("community_facts") or [])

    def confirmed(key):
        c = community.get(key) or {}
        return c.get("value") if c.get("status") == "confirmat_de_vecini" else None

    year = ctx.get("construction_year") or raw.get("construction_year")
    year_source = "hartablocuri" if year else None
    if confirmed("an_finalizare"):
        year, year_source = confirmed("an_finalizare"), "confirmat_de_vecini"
    floors = confirmed("niveluri") or ctx.get("floors")
    if not isinstance(floors, int):
        floors = ((tl or {}).get("regime") or {}).get("derived_floors")
    county = ee.county_key(raw.get("judet") or b.get("county"))
    profiles = derive_typology_profiles(raw, tl) if raw else []
    typology = next((p["code"] for p in profiles if p.get("code") in ("C1", "C4")), None)
    answers = {"dwelling_type": "apartment"}
    band = ee.year_to_band(year)
    if not band and raw:
        # fără an: intervalul erei, doar dacă ambele capete cad în aceeași bandă (altfel nu ghicim)
        span = next((f["value"] for f in build_profile(raw)["fields"]
                     if f["key"] == "an_finalizare" and isinstance(f["value"], list)), None)
        if span and ee.year_to_band(span[0]) == ee.year_to_band(span[1]):
            band, year_source = ee.year_to_band(span[0]), "interval_era"
    if band:
        answers["year_band"] = band
    if county:
        answers["county"] = county
    if typology:
        answers["typology"] = typology
    return {
        "building": {
            "id": str(b["_id"]),
            "name": b.get("name"),
            "address": b.get("address"),
            "city": b.get("city") or raw.get("city"),
            "construction_year": year if isinstance(year, int) else None,
            "year_source": year_source if band else None,
            "floors_above_ground": floors if isinstance(floors, int) else None,
            "regime": raw.get("regim_inaltime"),
            "structure": raw.get("structura"),
            "typology_label": next((p["label"] for p in profiles if p.get("code") == typology), None),
        },
        "answers": answers,
        "prefilled": sorted(answers),
        "source": PREFILL_SOURCE,
    }


@router.get("/prefill")
async def prefill(building_id: str = Query(..., max_length=40)):
    """Precompletare calculator din bloc. Doar citire; nu expune coordonate."""
    if not ObjectId.is_valid(building_id):
        raise HTTPException(404, "Blocul nu există")
    b = await db.buildings.find_one({"_id": ObjectId(building_id)})
    if not b:
        raise HTTPException(404, "Blocul nu există")
    return prefill_from_building(b)
