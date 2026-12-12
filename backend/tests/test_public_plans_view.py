"""Afișarea publică a planurilor: fără bullet-uri duplicate, termeni în română, descriere corectă (unitar)."""
from routes.house_health_plans import _public_plan_view


def test_dedupes_and_translates_features():
    p = {"slug": "pro", "name": "Pro", "features": ["Storage extins (5 GB)", "storage extins (5 GB) ", "Score & istoric", "4 evaluări/an"],
         "description": "Acces la modulul House Health pentru o singură proprietate.", "stripe_price_id": "x"}
    v = _public_plan_view(p)
    assert v["features"] == ["Spațiu de stocare extins (5 GB)", "Scorul casei și istoricul", "4 evaluări pe an"]
    assert "singură proprietate" not in v["description"]
    assert "stripe_price_id" not in v


def test_basic_keeps_single_property():
    v = _public_plan_view({"slug": "basic", "description": "Acces la modulul House Health pentru o singură proprietate.", "features": []})
    assert "o singură proprietate" in v["description"]


def test_no_ai_mention():
    v = _public_plan_view({"slug": "premium", "features": ["Twin Orchestrator AI inclus", "Suport telefon & dedicated CSM"]})
    assert all(" AI" not in f and "CSM" not in f for f in v["features"])
