"""Dispatcher de joburi pentru Vercel Cron (fara APScheduler pornit).

Vercel apeleaza `/api/internal/cron/tick` la fiecare 10 minute. Tick-ul:
  1. inregistreaza joburile in registrul din `job_control` (aceleasi functii pe care le ruleaza APScheduler local),
  2. calculeaza care joburi au o scadenta (CronTrigger) intre ultima rulare (`db.cron_state`) si acum,
  3. le ruleaza secvential, cu un buget de timp (implicit 50 s), si salveaza rezultatul per job.

Profilul (`SCHEDULER_PROFILE`, implicit `lite`), opririle/override-urile din `db.scheduler_settings` si joburile
custom sunt aplicate prin `job_control._plan` — la fel ca in /admin/scheduler.
"""
from __future__ import annotations

import asyncio
import inspect
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Callable

import job_control as jc
from db import db

log = logging.getLogger("propmanage.cron_dispatch")

# job_id -> functie. Completat din registrul `job_control._BASE` (aceeasi sursa din care APScheduler isi ia functiile).
JOB_FUNCS: dict[str, Callable] = {}

TICK_BUDGET_S = float(os.environ.get("CRON_TICK_BUDGET_S", "50"))
# Prima rulare (fara stare): consideram scadente joburile care trebuiau sa porneasca in ultima fereastra.
FIRST_WINDOW = timedelta(minutes=int(os.environ.get("CRON_FIRST_WINDOW_MIN", "11")))


def refresh_registry(scheduler) -> dict[str, Callable]:
    jc._capture(scheduler)
    JOB_FUNCS.clear()
    JOB_FUNCS.update({jid: b["func"] for jid, b in jc._BASE.items()})
    return JOB_FUNCS


def _due_at(trigger, last_run: datetime, now: datetime) -> datetime | None:
    """Momentul programat dupa `last_run` daca a trecut (<= now), altfel None."""
    try:
        nxt = trigger.get_next_fire_time(last_run, last_run)
    except Exception as e:  # noqa: BLE001
        log.warning(f"[cron] trigger invalid: {e}")
        return None
    return nxt if nxt is not None and nxt <= now else None


async def due_jobs(now: datetime | None = None) -> list[dict]:
    """Joburile active a caror scadenta a trecut de la ultima rulare, cele mai vechi primele."""
    now = now or datetime.now(timezone.utc)
    settings = await jc.load_settings()
    state = {d["_id"]: d async for d in db.cron_state.find({})}
    out = []
    for job_id in list(jc._BASE) + [c["id"] for c in settings["custom_jobs"]]:
        try:
            plan = jc._plan(job_id, settings)
        except ValueError:
            continue
        if plan["deleted"] or not plan["enabled"] or plan["trigger"] is None:
            continue
        if plan["task"] not in JOB_FUNCS:
            continue
        last = (state.get(job_id) or {}).get("last_run")
        last_dt = datetime.fromisoformat(last) if last else now - FIRST_WINDOW
        due = _due_at(plan["trigger"], last_dt, now)
        if due:
            out.append({"id": job_id, "task": plan["task"], "due": due})
    out.sort(key=lambda j: j["due"])
    return out


async def _run_one(job: dict, timeout: float) -> dict:
    fn = JOB_FUNCS[job["task"]]
    base = jc._BASE[job["task"]]
    start = time.monotonic()
    started = datetime.now(timezone.utc)
    res = {"id": job["id"], "ok": True, "error": None}
    try:
        if inspect.iscoroutinefunction(fn):
            await asyncio.wait_for(fn(*base["args"], **base["kwargs"]), timeout)
        else:
            await asyncio.wait_for(asyncio.to_thread(fn, *base["args"], **base["kwargs"]), timeout)
    except asyncio.TimeoutError:
        res.update(ok=False, error="timeout (buget tick epuizat)")
    except Exception as e:  # noqa: BLE001
        res.update(ok=False, error=str(e)[:300])
        log.warning(f"[cron] {job['id']} a esuat: {e}")
    res["duration_ms"] = int((time.monotonic() - start) * 1000)
    await db.cron_state.update_one(
        {"_id": job["id"]},
        {"$set": {"last_run": started.isoformat(), "ok": res["ok"], "error": res["error"],
                  "duration_ms": res["duration_ms"]}, "$inc": {"runs": 1}},
        upsert=True)
    try:  # jurnalul agentilor (agent_runs): pe Vercel nu exista listener APScheduler, scriem direct
        from agent_journal import _write
        await _write({"job_id": job["id"], "status": "ok" if res["ok"] else "error", "error": res["error"],
                      "scheduled_for": job["due"].isoformat(), "ts": datetime.now(timezone.utc).isoformat()})
    except Exception as e:  # noqa: BLE001
        log.warning(f"[cron] agent_runs: {e}")
    return res


async def run_tick(scheduler, budget_s: float | None = None) -> dict:
    budget = TICK_BUDGET_S if budget_s is None else budget_s
    t0 = time.monotonic()
    refresh_registry(scheduler)
    settings = await jc.load_settings()
    due = await due_jobs()
    ran, skipped = [], []
    for job in due:
        remaining = budget - (time.monotonic() - t0)
        if remaining < 1:
            skipped.append(job["id"])
            continue
        ran.append(await _run_one(job, remaining))
    return {"profile": settings["profile"], "due": len(due), "ran": ran, "skipped_budget": skipped,
            "duration_ms": int((time.monotonic() - t0) * 1000)}
