"""Feature flags pentru capabilitati care nu merg (sau nu se justifica) pe Vercel.

Toate sunt implicit OFF; se activeaza cu variabila de mediu `ENABLE_<NUME>=true`
(ex. pe un host cu Blender / Chromium / WebSocket). Cand sunt OFF, rutele
raspund 503 cu mesaj clar ("indisponibil temporar"), nu 500.
"""
import os

_TRUE = {"1", "true", "yes", "on"}


def enabled(name: str, default: bool = False) -> bool:
    v = os.environ.get(name)
    if v is None or v == "":
        return default
    return v.strip().lower() in _TRUE


def blender() -> bool:
    return enabled("ENABLE_BLENDER")


def playwright_qa() -> bool:
    return enabled("ENABLE_PLAYWRIGHT_QA")


def resource_monitor() -> bool:
    return enabled("ENABLE_RESOURCE_MONITOR")


def websocket_chat() -> bool:
    return enabled("ENABLE_WEBSOCKET_CHAT")


def snapshot() -> dict:
    return {
        "ENABLE_BLENDER": blender(),
        "ENABLE_PLAYWRIGHT_QA": playwright_qa(),
        "ENABLE_RESOURCE_MONITOR": resource_monitor(),
        "ENABLE_WEBSOCKET_CHAT": websocket_chat(),
    }


# ── Fluxuri de plată puse deoparte (escrow, Wallet / tokeni) ─────────────────
# Implicit OFF. Citite la fiecare apel (ca STRIPE_ENABLED_SCOPES), fără reîncărcare.
# Chiar și pornite, plata Stripe pe acel flux rămâne închisă dacă scope-ul nu e
# în STRIPE_ENABLED_SCOPES (vezi stripe_mode.require_payments).
# Detalii și pașii de reactivare: docs/pus-deoparte-escrow.md
FEATURE_UNAVAILABLE_MSG = "Funcție indisponibilă momentan."


def escrow() -> bool:
    """Escrow pe cereri, pe tranșe (milestones), pe fazele de design + garanția de 30 de zile."""
    return enabled("FEATURE_ESCROW")


def wallet() -> bool:
    """Portofel (alimentare, sold, plată din sold) și tokeni ca plată / recompensă."""
    return enabled("FEATURE_WALLET")


def require_feature(name: str) -> None:
    """404 cu mesaj neutru când fluxul e oprit; se apelează înainte de orice scriere."""
    from fastapi import HTTPException
    checks = {"escrow": escrow, "wallet": wallet}
    if not checks[name]():
        raise HTTPException(404, FEATURE_UNAVAILABLE_MSG)


def public_features() -> dict:
    """Ce poate afișa frontend-ul (fără detalii de configurare)."""
    return {"escrow": escrow(), "wallet": wallet()}
