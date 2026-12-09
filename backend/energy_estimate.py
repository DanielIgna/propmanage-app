"""Estimare ORIENTATIVĂ a clasei energetice (P3, pasul 2). Nu emite și nu înlocuiește certificatul energetic (CPE).

Motorul e pur (fără DB, fără rețea) și condus integral de configurație (`data/energy_mc001.json`).
Valorile din configurație se transcriu din Mc 001/2022 și se validează de un auditor atestat; cât timp
există valori lipsă (null), `estimate()` refuză calculul cu `MethodologyNotReady`.

Model simplificat:
  nevoie încălzire = referință[tip][perioadă][zonă] × factori anvelopă
                     (apartament: × factor poziție în bloc × factor colț, dacă poziția e cunoscută;
                      referința poate veni din tipologia blocului, doar dacă e completată și validată)
  energie finală   = nevoie / randament sistem (încălzire + apă caldă), pe vector energetic
  PV               = scade din electricitate (producție × autoconsum), fără export
  energie primară  = Σ finală × factor primar ;  CO2 = Σ finală × factor emisie
  interval         = ± uncertainty_pct ; clasa = pragurile pe energie primară din zona climatică
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

CONFIG_PATH = Path(__file__).resolve().parent / "data" / "energy_mc001.json"

DISCLAIMER = (
    "Estimare orientativă, calculată din răspunsurile tale. Nu înlocuiește certificatul de performanță "
    "energetică (CPE), care poate fi emis doar de un auditor energetic atestat."
)


class MethodologyNotReady(Exception):
    """Configurația are valori necompletate/nevalidate."""

    def __init__(self, missing: list[str]):
        self.missing = missing
        super().__init__(f"Metodologie incompletă: {len(missing)} valori lipsă")


class InvalidInput(ValueError):
    pass


def load_config(path: Path | str = CONFIG_PATH) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


COUNTIES = {
    "alba": "Alba", "arad": "Arad", "arges": "Argeș", "bacau": "Bacău", "bihor": "Bihor",
    "bistrita-nasaud": "Bistrița-Năsăud", "botosani": "Botoșani", "braila": "Brăila", "brasov": "Brașov",
    "bucuresti": "București", "buzau": "Buzău", "calarasi": "Călărași", "caras-severin": "Caraș-Severin",
    "cluj": "Cluj", "constanta": "Constanța", "covasna": "Covasna", "dambovita": "Dâmbovița", "dolj": "Dolj",
    "galati": "Galați", "giurgiu": "Giurgiu", "gorj": "Gorj", "harghita": "Harghita", "hunedoara": "Hunedoara",
    "ialomita": "Ialomița", "iasi": "Iași", "ilfov": "Ilfov", "maramures": "Maramureș", "mehedinti": "Mehedinți",
    "mures": "Mureș", "neamt": "Neamț", "olt": "Olt", "prahova": "Prahova", "salaj": "Sălaj",
    "satu-mare": "Satu Mare", "sibiu": "Sibiu", "suceava": "Suceava", "teleorman": "Teleorman", "timis": "Timiș",
    "tulcea": "Tulcea", "valcea": "Vâlcea", "vaslui": "Vaslui", "vrancea": "Vrancea",
}


def missing_values(cfg: dict) -> list[str]:
    """Căile (a.b.c) cu valoare null din secțiunile numerice + județele fără zonă climatică."""
    skip = {"_note", "validated_by", "validated_at", "source_refs", "county_zone", "measures",
            "typology_priors"}
    out: list[str] = []

    def walk(node: Any, path: str) -> None:
        if node is None:
            out.append(path)
        elif isinstance(node, dict):
            for k, v in node.items():
                walk(v, f"{path}.{k}" if path else k)

    for key, val in cfg.items():
        if key not in skip:
            walk(val, key)
    zones = cfg.get("county_zone") or {}
    out += [f"county_zone.{c}" for c in COUNTIES if zones.get(c) not in cfg["climate_zones"]]
    return out


def is_ready(cfg: dict | None = None) -> bool:
    return not missing_values(cfg or load_config())


# ------------------------------------------------------------------ intrări
_INPUT_KEYS = ("dwelling_type", "year_band", "area_m2", "climate_zone", "wall_insulation",
               "windows", "roof", "heating", "dhw", "pv_kwp", "apartment_position", "corner", "typology")


def year_to_band(year: Any) -> str | None:
    """Anul exact (ex. din harta blocurilor) → banda calculatorului. None dacă anul lipsește sau e absurd."""
    try:
        y = int(str(year).strip()[:4])
    except (TypeError, ValueError):
        return None
    if not 1800 <= y <= 2100:
        return None
    if y < 1960:
        return "pre1960"
    if y <= 1977:
        return "1960_1977"
    if y <= 1989:
        return "1978_1989"
    if y <= 2005:
        return "1990_2005"
    if y <= 2015:
        return "2006_2015"
    return "post2015"


def county_key(name: Any) -> str | None:
    """„Cluj”, „Bistrița-Năsăud”, „Municipiul București” → cheia din COUNTIES (sau None)."""
    if not name:
        return None
    s = str(name).strip().lower()
    for a, b in (("ă", "a"), ("â", "a"), ("î", "i"), ("ș", "s"), ("ş", "s"), ("ț", "t"), ("ţ", "t")):
        s = s.replace(a, b)
    s = s.replace("judetul ", "").replace("municipiul ", "").replace(" ", "-")
    return s if s in COUNTIES else None


def normalize_inputs(raw: dict, cfg: dict) -> dict:
    """Validează și normalizează răspunsurile. Ridică InvalidInput cu mesaj în română."""
    raw = dict(raw or {})
    zone = raw.get("climate_zone")
    if not zone and raw.get("county"):
        zone = cfg.get("county_zone", {}).get(str(raw["county"]).strip().lower())
    inp = {
        "dwelling_type": raw.get("dwelling_type"),
        "year_band": raw.get("year_band"),
        "climate_zone": zone,
        "wall_insulation": raw.get("wall_insulation"),
        "windows": raw.get("windows"),
        "roof": raw.get("roof") or "not_applicable",
        "heating": raw.get("heating"),
        "dhw": raw.get("dhw") or "same_as_heating",
    }
    choices = {
        "dwelling_type": cfg["dwelling_types"],
        "year_band": cfg["year_bands"],
        "climate_zone": cfg["climate_zones"],
        "wall_insulation": list(cfg["envelope_factors"]["wall_insulation"]),
        "windows": list(cfg["envelope_factors"]["windows"]),
        "roof": list(cfg["envelope_factors"]["roof"]),
        "heating": list(cfg["heating_systems"]),
        "dhw": list(cfg["dhw_systems"]),
    }
    if inp["dwelling_type"] == "apartment":
        pos = raw.get("apartment_position") or None
        if pos is not None and pos not in cfg["apartment_positions"]:
            raise InvalidInput(f"Valoare invalidă pentru apartment_position: alege una din {', '.join(cfg['apartment_positions'])}.")
        inp["apartment_position"] = pos
        inp["corner"] = bool(raw.get("corner"))
        if pos in ("ground_floor", "middle"):
            inp["roof"] = "not_applicable"  # acoperișul contează doar la ultimul etaj
        typ = raw.get("typology") or None
        inp["typology"] = typ if typ in (cfg.get("typology_priors") or {}) and typ != "_note" else None
    else:
        inp["apartment_position"], inp["corner"], inp["typology"] = None, False, None
    for key, allowed in choices.items():
        if inp[key] not in allowed:
            raise InvalidInput(f"Valoare invalidă pentru {key}: alege una din {', '.join(map(str, allowed))}.")
    try:
        area = float(raw.get("area_m2"))
    except (TypeError, ValueError):
        raise InvalidInput("Suprafața utilă trebuie să fie un număr (m²).") from None
    if not 10 <= area <= 2000:
        raise InvalidInput("Suprafața utilă trebuie să fie între 10 și 2000 m².")
    try:
        pv = float(raw.get("pv_kwp") or 0)
    except (TypeError, ValueError):
        raise InvalidInput("Puterea fotovoltaică trebuie să fie un număr (kWp).") from None
    if not 0 <= pv <= 50:
        raise InvalidInput("Puterea fotovoltaică trebuie să fie între 0 și 50 kWp.")
    inp["area_m2"] = area
    inp["pv_kwp"] = pv
    return inp


# ------------------------------------------------------------------ calcul
def _final_by_carrier(inp: dict, cfg: dict) -> dict[str, float]:
    env = cfg["envelope_factors"]
    ref = cfg["reference_heat_need_kwh_m2"][inp["dwelling_type"]][inp["year_band"]][inp["climate_zone"]]
    prior = (((cfg.get("typology_priors") or {}).get(inp.get("typology") or "") or {})
             .get("reference_heat_need_kwh_m2") or {}).get(inp["climate_zone"])
    if isinstance(prior, (int, float)) and prior > 0:
        ref = prior
    position = 1.0
    if inp.get("apartment_position"):
        position = cfg["apartment_position_factors"][inp["apartment_position"]]
    if inp.get("corner"):
        position *= cfg["corner_apartment_factor"]
    heat_need = (
        ref * position
        * env["wall_insulation"][inp["wall_insulation"]]
        * env["windows"][inp["windows"]]
        * env["roof"][inp["roof"]]
    )
    final: dict[str, float] = {}

    def add(carrier: str, kwh_m2: float) -> None:
        final[carrier] = final.get(carrier, 0.0) + kwh_m2

    hs = cfg["heating_systems"][inp["heating"]]
    add(hs["carrier"], heat_need / hs["efficiency"])

    dhw_need = cfg["reference_dhw_need_kwh_m2"][inp["dwelling_type"]]
    if inp["dhw"] == "same_as_heating":
        add(hs["carrier"], dhw_need / hs["efficiency"])
    else:
        ds = cfg["dhw_systems"][inp["dhw"]]
        need = dhw_need * (1 - ds.get("solar_fraction", 0))
        add(ds["carrier"], need / ds["efficiency"])

    if inp["pv_kwp"] > 0:
        pv_kwh_m2 = (inp["pv_kwp"] * cfg["pv_yield_kwh_per_kwp"][inp["climate_zone"]]
                     * cfg["pv_self_consumption_share"] / inp["area_m2"])
        elec = final.get("electricity", 0.0)
        final["electricity"] = max(0.0, elec - pv_kwh_m2)  # fără export în rețea
    return final


def _class_for(primary: float, zone: str, cfg: dict) -> str:
    bounds = cfg["class_upper_bounds_primary_kwh_m2"][zone]
    for cls in cfg["classes"][:-1]:
        if primary <= bounds[cls]:
            return cls
    return cfg["classes"][-1]


def _core(inp: dict, cfg: dict) -> dict:
    final = _final_by_carrier(inp, cfg)
    primary = sum(v * cfg["primary_energy_factor"][c] for c, v in final.items())
    co2 = sum(v * cfg["co2_factor_kg_per_kwh"][c] for c, v in final.items())
    area = inp["area_m2"]
    cost_now = sum(v * area * cfg["energy_price_eur_per_kwh"][c] for c, v in final.items())
    cost_carbon = cost_now + co2 * area / 1000 * cfg["carbon_price_scenario_eur_per_t"]
    return {"final": final, "primary": primary, "co2": co2, "cost_now": cost_now, "cost_carbon": cost_carbon}


def _rng(value: float, pct: float, digits: int = 0) -> list[float]:
    return [round(value * (1 - pct / 100), digits), round(value * (1 + pct / 100), digits)]


def estimate(raw_inputs: dict, cfg: dict | None = None) -> dict:
    """Rezultatul complet pentru calculator. Ridică MethodologyNotReady sau InvalidInput."""
    cfg = cfg or load_config()
    missing = missing_values(cfg)
    if missing:
        raise MethodologyNotReady(missing)
    inp = normalize_inputs(raw_inputs, cfg)
    base = _core(inp, cfg)
    pct = float(cfg["uncertainty_pct"])
    zone = inp["climate_zone"]
    p_lo, p_hi = _rng(base["primary"], pct)
    classes = [_class_for(p_lo, zone, cfg), _class_for(p_hi, zone, cfg)]

    measures = []
    for m in cfg.get("measures", []):
        if any(inp.get(k) != v for k, v in (m.get("only_if") or {}).items()):
            continue
        variant = {**inp, **m["set"]}
        if variant == inp:
            continue
        after = _core(variant, cfg)
        saved = base["primary"] - after["primary"]
        if saved <= 0:
            continue
        measures.append({
            "id": m["id"],
            "label": m["label"],
            "primary_saved_kwh_m2": round(saved),
            "co2_saved_t_year": round((base["co2"] - after["co2"]) * inp["area_m2"] / 1000, 2),
            "class_after": _class_for(after["primary"], zone, cfg),
            "cost_ref": m.get("cost_ref"),
        })
    measures.sort(key=lambda x: x["primary_saved_kwh_m2"], reverse=True)

    area = inp["area_m2"]
    return {
        "method_version": cfg["method_version"],
        "status": cfg["status"],
        "source": "ESTIMAT",
        "inputs": inp,
        "primary_kwh_m2_range": [p_lo, p_hi],
        "co2_kg_m2_range": _rng(base["co2"], pct, 1),
        "co2_t_year_range": _rng(base["co2"] * area / 1000, pct, 2),
        "class_range": classes,
        "class_estimated": classes[0] if classes[0] == classes[1] else f"{classes[0]}–{classes[1]}",
        "heating_cost_eur_year_range": _rng(base["cost_now"], pct),
        "heating_cost_with_carbon_eur_year_range": _rng(base["cost_carbon"], pct),
        "carbon_price_scenario_eur_per_t": cfg["carbon_price_scenario_eur_per_t"],
        "top_measures": measures[:3],
        "disclaimer": DISCLAIMER,
    }
