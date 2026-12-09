"""/api/internal/cron/tick — apelat de Vercel Cron (GET + `Authorization: Bearer $CRON_SECRET`)."""
import hmac
import os

from fastapi import APIRouter, HTTPException, Request

router = APIRouter(prefix="/api/internal/cron", tags=["internal-cron"])


def _check(request: Request) -> None:
    secret = os.environ.get("CRON_SECRET") or ""
    if not secret:
        raise HTTPException(503, "CRON_SECRET nu este configurat")
    supplied = request.headers.get("authorization") or ""
    if not hmac.compare_digest(supplied.encode(), f"Bearer {secret}".encode()):
        raise HTTPException(401, "Neautorizat")


async def _tick(request: Request) -> dict:
    _check(request)
    import server
    import cron_dispatch
    await server.register_jobs()
    return await cron_dispatch.run_tick(server.scheduler)


@router.get("/tick")
async def tick_get(request: Request):
    return await _tick(request)


@router.post("/tick")
async def tick_post(request: Request):
    return await _tick(request)
