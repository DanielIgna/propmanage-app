"""Poză → model 3D complet, prin serviciu online (Meshy image-to-3D). Varianta plătită, doar pentru admin.

Cheia vine din `MESHY_API_KEY`; fără ea, funcțiile ridică Photo3DUnavailable și ruta răspunde 503.
Descărcarea rezultatului e permisă doar de pe domeniile serviciului (fără SSRF).
"""
from __future__ import annotations

import os
import re
from typing import Any
from urllib.parse import urlparse

import httpx

API = "https://api.meshy.ai/openapi/v2/image-to-3d"
TASKS_API = "https://api.meshy.ai/openapi/v2/tasks"
ASSET_HOSTS = ("meshy.ai",)
MAX_IMAGE_CHARS = 8 * 1024 * 1024
MAX_RESULT_BYTES = 20 * 1024 * 1024
TASK_ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
_IMAGE_RE = re.compile(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$")
DONE = ("SUCCEEDED", "FAILED", "CANCELED")


class Photo3DError(Exception):
    pass


class Photo3DUnavailable(Photo3DError):
    pass


def _key() -> str:
    k = os.environ.get("MESHY_API_KEY", "").strip()
    if not k:
        raise Photo3DUnavailable("Generarea online nu e configurată încă (lipsește cheia serviciului).")
    return k


def _headers() -> dict:
    return {"Authorization": f"Bearer {_key()}"}


def check_image(image: Any) -> str:
    if not isinstance(image, str) or len(image) > MAX_IMAGE_CHARS or not _IMAGE_RE.match(image):
        raise Photo3DError("Poza trebuie trimisă ca JPEG/PNG/WEBP, sub 6 MB.")
    return image


def check_task_id(task_id: str) -> str:
    if not TASK_ID_RE.match(task_id or ""):
        raise Photo3DError("ID de lucrare invalid.")
    return task_id


def asset_url_ok(url: Any) -> bool:
    if not isinstance(url, str):
        return False
    u = urlparse(url)
    host = (u.hostname or "").lower()
    return u.scheme == "https" and any(host == h or host.endswith("." + h) for h in ASSET_HOSTS)


async def create_task(image: str, client: httpx.AsyncClient | None = None) -> str:
    body = {"image_url": check_image(image), "should_texture": True, "texture_model": "meshy-7",
            "enable_pbr": True, "should_remesh": True, "target_polycount": 30000, "target_formats": ["glb"]}
    async with (client or httpx.AsyncClient(timeout=60)) as c:
        r = await c.post(API, json=body, headers=_headers())
    if r.status_code == 401:
        raise Photo3DUnavailable("Cheia serviciului online e invalidă.")
    if r.status_code == 402:
        raise Photo3DError("Creditele serviciului online s-au terminat.")
    if r.status_code == 403:
        raise Photo3DError("Serviciul online a respins poza (conținut sau acces nepermis).")
    if r.status_code == 429:
        raise Photo3DError("Serviciul online e ocupat; reîncearcă peste un minut.")
    if r.status_code >= 400:
        raise Photo3DError("Serviciul online a refuzat poza.")
    d = r.json() or {}
    tid = d.get("id") or d.get("result")
    if not isinstance(tid, str) or not TASK_ID_RE.match(tid):
        raise Photo3DError("Serviciul online a răspuns neașteptat.")
    return tid


async def get_task(task_id: str, client: httpx.AsyncClient | None = None) -> dict:
    check_task_id(task_id)
    async with (client or httpx.AsyncClient(timeout=30)) as c:
        r = await c.get(f"{TASKS_API}/{task_id}", headers=_headers())
    if r.status_code == 404:
        raise Photo3DError("Lucrare inexistentă.")
    if r.status_code >= 400:
        raise Photo3DError("Serviciul online nu răspunde.")
    d = r.json() or {}
    status = d.get("status") if d.get("status") in ("PENDING", "IN_PROGRESS") + DONE else "PENDING"
    urls = (d.get("output") or {}).get("model_urls") or d.get("model_urls") or {}
    glb = urls.get("glb") if isinstance(urls, dict) else None
    err = (d.get("task_error") or {}).get("message") if status == "FAILED" else None
    try:
        progress = max(0, min(100, int(d.get("progress") or 0)))
    except (TypeError, ValueError):
        progress = 0
    return {"status": status, "progress": progress, "glb_url": glb if asset_url_ok(glb) else None,
            "error": str(err)[:200] if err else None}


async def download(url: str, client: httpx.AsyncClient | None = None, max_bytes: int = MAX_RESULT_BYTES) -> bytes:
    if not asset_url_ok(url):
        raise Photo3DError("Adresa modelului nu e de la serviciul online.")
    buf = bytearray()
    async with (client or httpx.AsyncClient(timeout=120)) as c:
        async with c.stream("GET", url, follow_redirects=False) as r:
            if r.status_code != 200:
                raise Photo3DError("Nu am putut descărca modelul generat.")
            async for chunk in r.aiter_bytes():
                buf.extend(chunk)
                if len(buf) > max_bytes:
                    raise Photo3DError(f"Modelul generat depășește {max_bytes // (1024 * 1024)} MB.")
    return bytes(buf)
