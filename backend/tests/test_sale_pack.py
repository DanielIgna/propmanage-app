"""Pachetul de vânzare din Pașaportul digital PropManage al locuinței.
Rulare: ./venv/bin/python -m pytest tests/test_sale_pack.py -q --noconftest -p no:cacheprovider
"""
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import energy_certificate as ec  # noqa: E402
import sale_pack as sp  # noqa: E402

TODAY = date(2026, 12, 10)
FULL = {"energy_class": "C", "primary_energy_kwh_m2y": 145.5, "co2_kg_m2y": 32,
        "issue_date": "2020-03-01", "document_id": "d1", "source": "cpe_document"}


def _state(items, key):
    return next(i["state"] for i in items if i["id"] == key)


def test_no_cpe_everything_todo():
    items = sp.checklist(ec.summary(None, today=TODAY), {})
    assert [i["state"] for i in items] == ["todo"] * 5
    assert sp.ad_text(ec.summary(None, today=TODAY)) is None


def test_full_valid_cpe_ready():
    cpe = ec.summary(FULL, today=TODAY)
    items = sp.checklist(cpe, {"act_proprietate": 1, "cadastru": 1})
    assert all(i["state"] == "ok" for i in items)
    t = sp.ad_text(cpe)
    assert t.startswith("Clasa energetică C") and "145,5 kWh/m²·an" in t and "32 kg" in t and "2030-03-01" in t


def test_expired_and_expiring():
    exp = ec.summary({**FULL, "issue_date": "2015-01-01"}, today=TODAY)
    assert _state(sp.checklist(exp, {}), "cpe_valid") == "todo"
    assert "valabil până" not in sp.ad_text(exp)
    soon = ec.summary({**FULL, "issue_date": "2017-03-01"}, today=TODAY)
    assert _state(sp.checklist(soon, {}), "cpe_valid") == "warn"


def test_class_without_indicators_is_warn_and_copy_from_docs():
    cpe = ec.summary({"energy_class": "D", "issue_date": "2022-01-01"}, today=TODAY)
    items = sp.checklist(cpe, {"certificat_energetic": 1, "act_proprietate": 1})
    assert _state(items, "ad_ready") == "warn"
    assert _state(items, "buyer_copy") == "ok"
    assert _state(items, "property_docs") == "warn"


def test_build_prefill_and_building():
    prop = {"_id": "p1", "address": "Str. Exemplu 1", "type": "apartament", "surface": 52, "rooms": 2}
    b = sp.building_info({"id": "b1", "display_name": "Str. Exemplu 1, Grigorescu", "url": "/blocuri/bloc/x-b1"},
                         "1977–1990", "bloc turn")
    pack = sp.build(prop, ec.summary(FULL, today=TODAY), {}, [], b, "https://x/p/abc")
    pf = pack["prefill"]
    assert pf["property_address"] == "Str. Exemplu 1" and pf["property_id"] == "p1"
    assert "apartament, 52 m², 2 camere" in pf["notes"] and "1977–1990" in pf["notes"]
    assert "Pașaportul digital PropManage al locuinței: https://x/p/abc" in pf["notes"]
    assert "renovare" not in pf["notes"].lower()
    assert pack["ready"] is False and pack["done"] == 4
    assert sp.building_info(None, None, None) is None
