"""Mod Stripe, fail-closed.

- cheie reala (sk_live_ / sk_test_ valida, nu placeholder) -> plati reale;
- fara cheie reala, DEMO doar cu ALLOW_DEMO_STRIPE=true (doar mediul local/de test);
- altfel plățile sunt indisponibile (503), nimic nu se creditează și nu se marchează „paid".
"""
import os

from fastapi import HTTPException

_PLACEHOLDERS = ("sk_test_demo", "sk_test_emergent")
STRIPE_KEY = os.environ.get("STRIPE_API_KEY", "")
HAS_REAL_KEY = STRIPE_KEY.startswith(("sk_test_", "sk_live_")) and STRIPE_KEY not in _PLACEHOLDERS
ALLOW_DEMO = (os.environ.get("ALLOW_DEMO_STRIPE") or "").strip().lower() == "true"
DEMO_STRIPE = (not HAS_REAL_KEY) and ALLOW_DEMO
PAYMENTS_AVAILABLE = HAS_REAL_KEY or DEMO_STRIPE

UNAVAILABLE_MSG = "Plățile nu sunt disponibile momentan. Revino în curând."


def require_payments() -> None:
    """Ridică 503 când nu există cheie reală și demo-ul nu e permis explicit."""
    if not PAYMENTS_AVAILABLE:
        raise HTTPException(503, UNAVAILABLE_MSG)
