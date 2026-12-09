from building_profile import (build_profile, build_massing, community_layer, project_dimensions,
                              validate_proposal)
import pytest

RAW = {
    "an_finalizare_raw": "1987 estimare Andrei", "construction_year": 1987,
    "era": "comunist 1977-1990", "proiect": "1963-1972 bloc bară prefabricate cf1d/sd logii 19x10m (34 34)",
    "structura": "panouri prefabricate", "regim_inaltime": "parter + 4 etaje",
    "niveluri": 5, "niveluri_locuite": 5, "scari": 3, "lift": "da (câte?)", "apartamente": 60,
    "rooms_breakdown": {"doua_camere": 20, "trei_camere": 20, "garsoniere": None},
    "planuri_raw": "desenat (schiță provizorie)", "plan_urls": ["https://x/p1.png"],
    "risc_seismic": None, "alte_detalii": "<span>renovat 2010</span>",
}


def _f(p, key):
    return next(f for f in p["fields"] if f["key"] == key)


def test_estimates_kept_and_marked():
    p = build_profile(RAW)
    y = _f(p, "an_finalizare")
    assert y["value"] == 1987 and y["status"] == "estimat" and y["raw"] == "1987 estimare Andrei"
    assert _f(p, "lift")["status"] == "partial" and _f(p, "lift")["value"] is True
    assert _f(p, "camere")["status"] == "partial"  # 40 din 60
    assert _f(p, "planuri")["status"] == "estimat"
    assert _f(p, "alte_detalii")["value"] == "renovat 2010"
    assert _f(p, "risc_seismic")["status"] == "de_completat"


def test_unknown_values_become_to_complete():
    p = build_profile({"an_finalizare_raw": "an necunoscut", "apartamente": None, "lift": "DE ADĂUGAT",
                       "structura": "necunoscut"})
    for k in ("an_finalizare", "apartamente", "lift", "structura"):
        assert _f(p, k)["status"] == "de_completat"
    assert "an_finalizare" in p["help_wanted"]


def test_missing_year_falls_back_to_era_range():
    p = build_profile({"an_finalizare_raw": "an necunoscut", "era": "comunist 1977-1990"})
    y = _f(p, "an_finalizare")
    assert y["status"] == "estimat" and y["value"] == [1977, 1990]
    assert "an_finalizare" in p["help_wanted"]


def test_dimensions_and_massing():
    assert project_dimensions(RAW["proiect"]) == (19.0, 10.0)
    m = build_massing(RAW, "bara")
    assert m["length_m"] == 57.0 and m["depth_m"] == 10.0 and m["levels"] == 5
    assert m["footprint_source"] == "proiect" and m["units_per_floor"] == 12
    m2 = build_massing({"regim_inaltime": "parter + 10 etaje"}, "turn")
    assert m2["levels"] == 11 and m2["footprint_source"] == "estimat"
    assert build_massing({}, None) is None


def test_regime_levels_formats():
    from building_profile import regime_levels
    assert regime_levels("parter + 4 etaje") == 5
    assert regime_levels("P+2") == 3
    assert regime_levels("S+P+10+M") == 12
    assert regime_levels("D+P+2E+M") == 4
    assert regime_levels("necunoscut") is None
    m = build_massing({"regim_inaltime": "P+2"}, None)
    assert m["levels"] == 3 and m["footprint_source"] == "estimat"


def test_community_layer_confirms_after_two_residents():
    props = [
        {"field": "niveluri", "value": 10, "user_id": "a", "created_at": "1"},
        {"field": "niveluri", "value": 9, "user_id": "a", "created_at": "0"},  # înlocuită de propunerea nouă
        {"field": "niveluri", "value": 10, "user_id": "b", "created_at": "2"},
        {"field": "lift", "value": "da", "user_id": "c", "created_at": "3"},
    ]
    c = community_layer(props)
    assert c["niveluri"]["status"] == "confirmat_de_vecini" and c["niveluri"]["count"] == 2
    assert c["lift"]["status"] == "propus"
    p = build_profile(RAW, proposals=props, form="bara")
    assert p["massing"]["levels"] == 10  # volumetria folosește valoarea confirmată
    assert _f(p, "niveluri")["value"] == 5  # sursa nu se suprascrie


def test_validate_proposal():
    assert validate_proposal("an_finalizare", "1985") == 1985
    assert validate_proposal("structura", "caramida") == "cărămidă"
    with pytest.raises(ValueError):
        validate_proposal("an_finalizare", 1700)
    with pytest.raises(ValueError):
        validate_proposal("nume", "x")
