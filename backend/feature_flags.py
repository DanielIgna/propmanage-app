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
