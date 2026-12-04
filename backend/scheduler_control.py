"""Scheduler Control Center — pause/resume and reschedule the in-process APScheduler
jobs at runtime, persisted in MongoDB so the state survives restarts/redeploys.

- A single control doc `db.scheduler_control` (_id="singleton") holds:
    { paused_all: bool, overrides: { job_id: { paused: bool, cron: "m h dom mon dow" } } }
- Essential jobs (backups, the resource monitor) keep running even when "pause all"
  is active, so safety nets are never silenced.
- First boot defaults to paused_all=True on request of the owner ("stop jobs for now,
  I'll reactivate them"). Once resumed from the admin panel it stays resumed.
"""
import logging
from datetime import datetime, timezone

import pytz
from apscheduler.triggers.cron import CronTrigger

from db import db

logger = logging.getLogger("propmanage.scheduler_control")

TZ = pytz.timezone("Europe/Bucharest")
DOC_ID = "singleton"

# Jobs that must keep running even when everything else is paused.
ESSENTIAL_JOB_IDS = {"daily_mongodb_backup", "resource_monitor"}

_scheduler = None
_paused_all_cache = True


def _on_job_added(event):
    """Auto-pause dynamically-added non-essential jobs while global pause is active."""
    if not (_paused_all_cache and _scheduler):
        return
    jid = getattr(event, "job_id", None)
    if jid and jid not in ESSENTIAL_JOB_IDS:
        try:
            _scheduler.pause_job(jid)
        except Exception:  # noqa: BLE001
            pass


def set_scheduler(s):
    global _scheduler
    _scheduler = s
    try:
        from apscheduler.events import EVENT_JOB_ADDED
        s.add_listener(_on_job_added, EVENT_JOB_ADDED)
    except Exception as e:  # noqa: BLE001
        logger.warning("[scheduler_control] listener attach failed: %s", e)


async def _get_doc() -> dict:
    doc = await db.scheduler_control.find_one({"_id": DOC_ID})
    if not doc:
        # Default on first boot: paused (owner asked to stop jobs until they re-enable).
        doc = {"_id": DOC_ID, "paused_all": True, "overrides": {},
               "updated_at": datetime.now(timezone.utc).isoformat()}
        await db.scheduler_control.insert_one(doc)
        logger.info("[scheduler_control] created default control doc (paused_all=True)")
    return doc


def _label(job_id: str) -> str:
    return job_id.replace("_", " ").strip().capitalize()


async def load_and_apply():
    """Apply the persisted control state to the live scheduler (called at startup)."""
    if not _scheduler:
        return
    doc = await _get_doc()
    paused_all = bool(doc.get("paused_all"))
    global _paused_all_cache
    _paused_all_cache = paused_all
    overrides = doc.get("overrides") or {}
    for job in _scheduler.get_jobs():
        jid = job.id
        ov = overrides.get(jid) or {}
        # Reschedule if a cron override is set.
        cron = ov.get("cron")
        if cron:
            try:
                _scheduler.reschedule_job(jid, trigger=CronTrigger.from_crontab(cron, timezone=TZ))
            except Exception as e:  # noqa: BLE001
                logger.warning("[scheduler_control] reschedule %s failed: %s", jid, e)
        # Decide paused state: explicit per-job override wins; else global pause (non-essential).
        should_pause = ov.get("paused")
        if should_pause is None:
            should_pause = paused_all and jid not in ESSENTIAL_JOB_IDS
        try:
            if should_pause:
                _scheduler.pause_job(jid)
            else:
                _scheduler.resume_job(jid)
        except Exception as e:  # noqa: BLE001
            logger.warning("[scheduler_control] pause/resume %s failed: %s", jid, e)
    logger.info("[scheduler_control] applied state: paused_all=%s, overrides=%d", paused_all, len(overrides))


async def get_state() -> dict:
    doc = await _get_doc()
    overrides = doc.get("overrides") or {}
    jobs = []
    if _scheduler:
        for job in sorted(_scheduler.get_jobs(), key=lambda j: j.id):
            ov = overrides.get(job.id) or {}
            jobs.append({
                "id": job.id,
                "label": _label(job.id),
                "trigger": str(job.trigger),
                "next_run": job.next_run_time.isoformat() if job.next_run_time else None,
                "paused": job.next_run_time is None,
                "essential": job.id in ESSENTIAL_JOB_IDS,
                "cron_override": ov.get("cron"),
            })
    return {"paused_all": bool(doc.get("paused_all")), "jobs": jobs,
            "updated_at": doc.get("updated_at")}


async def _save(update: dict):
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.scheduler_control.update_one({"_id": DOC_ID}, {"$set": update}, upsert=True)


async def set_paused_all(paused: bool) -> dict:
    await _save({"paused_all": bool(paused)})
    # Clear per-job paused overrides so a global toggle behaves predictably.
    doc = await _get_doc()
    overrides = doc.get("overrides") or {}
    for jid in list(overrides.keys()):
        if "paused" in overrides[jid]:
            overrides[jid].pop("paused", None)
    await _save({"overrides": overrides})
    await load_and_apply()
    return await get_state()


async def set_job(job_id: str, *, paused=None, cron=None) -> dict:
    doc = await _get_doc()
    overrides = doc.get("overrides") or {}
    ov = overrides.get(job_id) or {}
    if paused is not None:
        ov["paused"] = bool(paused)
    if cron is not None:
        cron = (cron or "").strip()
        if cron:
            # Validate before persisting.
            CronTrigger.from_crontab(cron, timezone=TZ)
            ov["cron"] = cron
        else:
            ov.pop("cron", None)
    overrides[job_id] = ov
    await _save({"overrides": overrides})
    await load_and_apply()
    return await get_state()
