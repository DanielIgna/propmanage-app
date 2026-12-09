"""P3: motorul de estimare a clasei energetice. Teste unitare, fără DB și fără rețea.

Valorile numerice de aici sunt SINTETICE (rotunde, doar pentru mecanică), nu provin din Mc 001/2022.
"""
import copy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402

import energy_estimate as ee  # noqa: E402


def synthetic_config():
    cfg = copy.deepcopy(ee.load_config())
    zones = cfg["climate_zones"]
    base = {"pre1960": 220, "1960_1977": 200, "1978_1989": 180, "1990_2005": 150, "2006_2015": 110, "post2015": 70}
    dw = {"apartment": 0.8, "house": 1.2, "duplex": 1.0}
    for d, by_band in cfg["reference_heat_need_kwh_m2"].items():
        for b, by_zone in by_band.items():
            for i, z in enumerate(zones):
                by_zone[z] = base[b] * dw[d] * (1 + 0.1 * i)
    cfg["reference_dhw_need_kwh_m2"] = {d: 25 for d in cfg["dwelling_types"]}
    cfg["envelope_factors"] = {
        "wall_insulation": {"none": 1.0, "partial": 0.85, "full": 0.65},
        "windows": {"old_wood": 1.0, "pvc_double": 0.9, "pvc_triple": 0.85},
        "roof": {"not_applicable": 1.0, "uninsulated": 1.1, "insulated": 0.95},
    }
    eff = {"district_heating": 0.8, "gas_boiler": 0.8, "gas_condensing": 0.95, "heat_pump": 3.0,
           "wood": 0.7, "electric_direct": 1.0}
    for k, v in cfg["heating_systems"].items():
        v["efficiency"] = eff[k]
    cfg["dhw_systems"]["electric_boiler"]["efficiency"] = 0.95
    cfg["dhw_systems"]["solar"].update({"efficiency": 0.95, "solar_fraction": 0.6})
    cfg["primary_energy_factor"] = {"electricity": 2.5, "natural_gas": 1.1, "district_heating": 1.3, "biomass": 1.0}
    cfg["co2_factor_kg_per_kwh"] = {"electricity": 0.3, "natural_gas": 0.2, "district_heating": 0.25, "biomass": 0.04}
    cfg["pv_yield_kwh_per_kwp"] = {z: 1200 for z in zones}
    cfg["pv_self_consumption_share"] = 0.5
    cfg["uncertainty_pct"] = 15
    bounds = [50, 90, 130, 180, 240, 320, 420]
    cfg["class_upper_bounds_primary_kwh_m2"] = {
        z: dict(zip(cfg["classes"][:-1], bounds)) for z in zones
    }
    cfg["energy_price_eur_per_kwh"] = {"electricity": 0.25, "natural_gas": 0.08, "district_heating": 0.09, "biomass": 0.05}
    cfg["carbon_price_scenario_eur_per_t"] = 45
    cfg["county_zone"] = {c: zones[i % len(zones)] for i, c in enumerate(ee.COUNTIES)}
    cfg["apartment_position_factors"].update({"ground_floor": 1.15, "middle": 0.9, "top_floor": 1.1})
    cfg["corner_apartment_factor"] = 1.1
    return cfg


BASE = {
    "dwelling_type": "apartment", "year_band": "1978_1989", "area_m2": 60, "climate_zone": "III",
    "wall_insulation": "none", "windows": "pvc_double", "roof": "not_applicable",
    "heating": "gas_boiler", "dhw": "same_as_heating", "pv_kwp": 0,
}


def test_configuratia_reala_nu_e_completata_si_motorul_refuza():
    cfg = ee.load_config()
    assert cfg["status"] == "draft_unvalidated"
    missing = ee.missing_values(cfg)
    assert "uncertainty_pct" in missing and len(missing) > 100
    with pytest.raises(ee.MethodologyNotReady):
        ee.estimate(BASE, cfg)


def test_configuratia_sintetica_e_completa():
    assert ee.missing_values(synthetic_config()) == []


def test_judet_fara_zona_e_valoare_lipsa():
    cfg = synthetic_config()
    cfg["county_zone"].pop("cluj")
    assert ee.missing_values(cfg) == ["county_zone.cluj"]


def test_zona_dedusa_din_judet():
    cfg = synthetic_config()
    raw = {k: v for k, v in BASE.items() if k != "climate_zone"}
    r = ee.estimate({**raw, "county": " Cluj "}, cfg)
    assert r["inputs"]["climate_zone"] == cfg["county_zone"]["cluj"]


def test_rezultat_cu_interval_clasa_si_disclaimer():
    r = ee.estimate(BASE, synthetic_config())
    lo, hi = r["primary_kwh_m2_range"]
    assert 0 < lo < hi
    assert r["source"] == "ESTIMAT"
    assert r["class_range"][0] in r["class_estimated"] and r["class_range"][1] in r["class_estimated"]
    assert "auditor" in r["disclaimer"]
    assert r["heating_cost_with_carbon_eur_year_range"][0] > r["heating_cost_eur_year_range"][0]


def test_izolatia_scade_consumul():
    cfg = synthetic_config()
    fara = ee.estimate(BASE, cfg)["primary_kwh_m2_range"][0]
    cu = ee.estimate({**BASE, "wall_insulation": "full"}, cfg)["primary_kwh_m2_range"][0]
    assert cu < fara


def test_fotovoltaice_nu_scad_sub_zero():
    cfg = synthetic_config()
    r = ee.estimate({**BASE, "heating": "heat_pump", "dhw": "electric_boiler", "pv_kwp": 50}, cfg)
    assert r["primary_kwh_m2_range"] == [0, 0]


def test_masuri_ordonate_si_doar_cele_aplicabile():
    r = ee.estimate(BASE, synthetic_config())
    ids = [m["id"] for m in r["top_measures"]]
    assert len(ids) == 3 and "roof" not in ids  # apartament fără acoperiș
    saved = [m["primary_saved_kwh_m2"] for m in r["top_measures"]]
    assert saved == sorted(saved, reverse=True)


def test_clasa_g_peste_ultimul_prag():
    cfg = synthetic_config()
    r = ee.estimate({**BASE, "dwelling_type": "house", "year_band": "pre1960", "climate_zone": "V",
                     "windows": "old_wood", "roof": "uninsulated", "heating": "electric_direct"}, cfg)
    assert r["class_range"][1] == "G"


@pytest.mark.parametrize("patch", [
    {"dwelling_type": "castel"}, {"climate_zone": "VI"}, {"area_m2": 5}, {"area_m2": "abc"},
    {"pv_kwp": -1}, {"heating": None},
])
def test_intrari_invalide(patch):
    with pytest.raises(ee.InvalidInput):
        ee.estimate({**BASE, **patch}, synthetic_config())


# ---------------------------------------------------------------- L4: bloc, poziție, tipologie
@pytest.mark.parametrize("year,band", [
    (1955, "pre1960"), (1960, "1960_1977"), (1977, "1960_1977"), (1978, "1978_1989"), ("1985", "1978_1989"),
    (1990, "1990_2005"), (2005, "1990_2005"), (2006, "2006_2015"), (2016, "post2015"),
    (None, None), ("necunoscut", None), (1500, None),
])
def test_an_exact_pe_banda_calculatorului(year, band):
    assert ee.year_to_band(year) == band


@pytest.mark.parametrize("name,key", [
    ("Cluj", "cluj"), ("Bistrița-Năsăud", "bistrita-nasaud"), ("Municipiul București", "bucuresti"),
    ("Județul Argeș", "arges"), ("Atlantida", None), (None, None),
])
def test_judet_pe_cheia_calculatorului(name, key):
    assert ee.county_key(name) == key


def test_configuratia_reala_are_pozitia_necompletata():
    missing = ee.missing_values(ee.load_config())
    assert {"apartment_position_factors.ground_floor", "apartment_position_factors.middle",
            "apartment_position_factors.top_floor", "corner_apartment_factor"} <= set(missing)
    assert not any(m.startswith("typology_priors") for m in missing)  # opționale, nu blochează


def test_pozitia_schimba_consumul_apartamentului():
    cfg = synthetic_config()
    mid = ee.estimate({**BASE, "apartment_position": "middle"}, cfg)["primary_kwh_m2_range"][0]
    gnd = ee.estimate({**BASE, "apartment_position": "ground_floor"}, cfg)["primary_kwh_m2_range"][0]
    corner = ee.estimate({**BASE, "apartment_position": "middle", "corner": True}, cfg)["primary_kwh_m2_range"][0]
    unknown = ee.estimate(BASE, cfg)["primary_kwh_m2_range"][0]
    assert mid < unknown < gnd
    assert corner > mid


def test_acoperisul_conteaza_doar_la_ultimul_etaj():
    cfg = synthetic_config()
    r = ee.estimate({**BASE, "apartment_position": "middle", "roof": "uninsulated"}, cfg)
    assert r["inputs"]["roof"] == "not_applicable"
    r = ee.estimate({**BASE, "apartment_position": "top_floor", "roof": "uninsulated"}, cfg)
    assert r["inputs"]["roof"] == "uninsulated"


def test_pozitia_ignorata_la_casa_si_validata_la_apartament():
    cfg = synthetic_config()
    r = ee.estimate({**BASE, "dwelling_type": "house", "apartment_position": "parter"}, cfg)
    assert r["inputs"]["apartment_position"] is None and r["inputs"]["corner"] is False
    with pytest.raises(ee.InvalidInput):
        ee.estimate({**BASE, "apartment_position": "subsol"}, cfg)


def test_tipologia_se_foloseste_doar_daca_e_completata():
    cfg = synthetic_config()
    base = ee.estimate({**BASE, "typology": "C1"}, cfg)["primary_kwh_m2_range"][0]
    assert base == ee.estimate(BASE, cfg)["primary_kwh_m2_range"][0]  # null → referința generală
    cfg["typology_priors"]["C1"]["reference_heat_need_kwh_m2"]["III"] = 400
    assert ee.estimate({**BASE, "typology": "C1"}, cfg)["primary_kwh_m2_range"][0] > base
    assert ee.estimate({**BASE, "typology": "_note"}, cfg)["inputs"]["typology"] is None
