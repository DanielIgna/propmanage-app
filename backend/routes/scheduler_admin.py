"""Admin — Scheduler Control Center endpoints."""
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel

from deps import require_role
import scheduler_control as sc

router = APIRouter(prefix="/api/admin/scheduler", tags=["admin-scheduler"])


@router.get("/state")
async def scheduler_state(user=Depends(require_role("admin"))):
    return await sc.get_state()


@router.post("/pause-all")
async def pause_all(user=Depends(require_role("admin"))):
    return await sc.set_paused_all(True)


@router.post("/resume-all")
async def resume_all(user=Depends(require_role("admin"))):
    return await sc.set_paused_all(False)


class JobUpdate(BaseModel):
    paused: Optional[bool] = None
    cron: Optional[str] = None  # standard 5-field cron, e.g. "*/15 * * * *"


@router.post("/job/{job_id}")
async def update_job(job_id: str, payload: JobUpdate = Body(default=JobUpdate()),
                     user=Depends(require_role("admin"))):
    if not sc._scheduler or job_id not in {j.id for j in sc._scheduler.get_jobs()}:
        raise HTTPException(404, "Job inexistent.")
    try:
        return await sc.set_job(job_id, paused=payload.paused, cron=payload.cron)
    except ValueError:
        raise HTTPException(400, "Expresie cron invalidă (format: minut oră zi lună zi-săptămână).")
