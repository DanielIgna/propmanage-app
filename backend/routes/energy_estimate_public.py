"""P3: calculator public de clasă energetică (estimare orientativă, calcul doar pe server).

Cât timp configurația Mc 001 nu e completată și validată, POST întoarce 503 („în validare”),
iar /options raportează `ready: false` (pagina rămâne noindex și arată doar captarea emailului).
Limitarea cererilor: `rate_limit.py` (prefixul /api/public/).
"""
from fastapi import APIRouter, Body, HTTPException

import energy_estimate as ee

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
