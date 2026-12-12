"""Mod Stripe, fail-closed.

- cheie reala (sk_live_ / sk_test_ valida, nu placeholder) -> plati reale;
- fara cheie reala, DEMO doar cu ALLOW_DEMO_STRIPE=true (doar mediul local/de test);
- altfel plățile sunt indisponibile (503), nimic nu se creditează și nu se marchează „paid".

Scope-uri: cu cheie reală, doar fluxurile din STRIPE_ENABLED_SCOPES (listă separată prin
virgulă; implicit doar `house_health`) primesc plăți. Celelalte (wallet, escrow,
verified_estate) rămân pe 503 / listă de așteptare până se activează explicit.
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

SCOPES = ("house_health", "wallet", "escrow", "verified_estate")
DEFAULT_ENABLED_SCOPES = "house_health"


def enabled_scopes() -> frozenset:
    """Citit la fiecare apel (nu la import), ca schimbarea variabilei să nu ceară reîncărcare."""
    raw = os.environ.get("STRIPE_ENABLED_SCOPES")
    if raw is None or not raw.strip():
        raw = DEFAULT_ENABLED_SCOPES
    return frozenset(s.strip().lower() for s in raw.split(",") if s.strip())


def scope_enabled(scope: str) -> bool:
    """Demo-ul local nu atinge Stripe, deci nu e limitat de scope; cheia reală da."""
    if DEMO_STRIPE:
        return True
    return HAS_REAL_KEY and scope in enabled_scopes()


def require_payments(scope: str) -> None:
    """503 fără cheie reală (și fără demo explicit) sau când fluxul `scope` nu e activat."""
    if scope not in SCOPES:
        raise ValueError(f"scope Stripe necunoscut: {scope}")
    if not PAYMENTS_AVAILABLE or not scope_enabled(scope):
        raise HTTPException(503, UNAVAILABLE_MSG)
