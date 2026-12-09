"""P2 conversie: planuri publice fără ID-uri Stripe, linkuri de prețuri în meniu (migrare v4 doar în memorie)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_DB_URL", "postgresql://u:p@localhost:1/x")
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

import requests  # noqa: E402

from tests.conftest import API  # noqa: E402


def test_planuri_publice_fara_cont_si_fara_stripe():
    r = requests.get(f"{API}/house-health/plans/public", timeout=15)
    assert r.status_code == 200
    items = r.json()["items"]
    slugs = {p["slug"] for p in items}
    assert {"basic", "pro", "premium"} <= slugs
    for p in items:
        assert "stripe_price_id" not in p and "lead_commission_pct" not in p
    prices = {p["slug"]: p["price_eur"] for p in items}
    assert (prices["basic"], prices["pro"], prices["premium"]) == (9, 29, 79)


def test_planuri_vechi_cer_in_continuare_login():
    assert requests.get(f"{API}/house-health/plans", timeout=15).status_code == 401


def test_migrare_v4_adauga_linkuri_fara_dubluri():
    from routes.site_menu import _add_pricing_links_v4

    items = [{"id": "proprietari", "children": [
        {"id": "tarife", "label": "Tarife", "href": "/preturi"},
        {"id": "faq", "label": "FAQ", "href": "/#faq"},
    ]}]
    out = _add_pricing_links_v4(items)
    kids = out[0]["children"]
    assert [c["id"] for c in kids][:2] == ["abonamente", "scorul_casei"]
    assert next(c for c in kids if c["id"] == "tarife")["label"] == "Prețuri lucrări"
    again = _add_pricing_links_v4(out)
    assert len(again[0]["children"]) == 4


def test_migrare_v4_respecta_eticheta_editata():
    from routes.site_menu import _add_pricing_links_v4

    items = [{"id": "proprietari", "children": [{"id": "tarife", "label": "Costuri", "href": "/preturi"},
                                                {"id": "abonamente", "label": "X", "href": "/pricing"}]}]
    kids = _add_pricing_links_v4(items)[0]["children"]
    assert [c["id"] for c in kids] == ["scorul_casei", "tarife", "abonamente"]
    assert kids[1]["label"] == "Costuri"
