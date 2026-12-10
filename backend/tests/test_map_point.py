"""Clădirea corectă pe hartă, aleasă de locatari (2 vecini = confirmat).
Rulare: ./venv/bin/python -m pytest tests/test_map_point.py -q --noconftest -p no:cacheprovider
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from building_profile import validate_proposal, community_layer, build_profile  # noqa: E402

A = [23.55031, 46.76712]
A_NEAR = [23.55033, 46.76714]   # ~3 m: alt clic pe aceeași clădire
B = [23.5510, 46.7680]          # altă clădire (~110 m)


def _f(uid, v, t="2026-01-01"):
    return {"field": "pozitie_cladire", "value": v, "user_id": uid, "created_at": t}


def test_point_is_validated_and_rounded():
    assert validate_proposal("pozitie_cladire", [23.123456789, 46.1]) == [23.123457, 46.1]
    for bad in ("x", [1], [500, 46], None):
        with pytest.raises(ValueError):
            validate_proposal("pozitie_cladire", bad)


def test_two_neighbours_on_same_building_confirm():
    c = community_layer([_f("u1", A), _f("u2", A_NEAR)])["pozitie_cladire"]
    assert c["count"] == 2 and c["status"] == "confirmat_de_vecini" and not c["disagreement"]


def test_map_point_in_profile():
    raw = {"era": "comunist 1977-1990"}
    assert build_profile(raw, [], [])["map_point"] is None
    one = build_profile(raw, [], [_f("u1", A)])["map_point"]
    assert one == {"value": A, "status": "propus"}
    # dezacord fără confirmare → nu mutăm volumul
    assert build_profile(raw, [], [_f("u1", A), _f("u2", B)])["map_point"] is None
    conf = build_profile(raw, [], [_f("u1", A), _f("u2", A_NEAR), _f("u3", B)])["map_point"]
    assert conf["status"] == "confirmat_de_vecini" and conf["value"] == A


def test_map_point_not_counted_as_profile_field():
    p = build_profile({"era": "comunist 1977-1990"}, [], [_f("u1", A)])
    assert all(f["key"] != "pozitie_cladire" for f in p["fields"])
