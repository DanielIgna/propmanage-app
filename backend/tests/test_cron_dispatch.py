"""Vercel Cron: /api/internal/cron/tick (auth) si dispecerul de joburi scadente. Fara server HTTP, pe app_test."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from apscheduler.triggers.cron import CronTrigger
from fastapi.testclient import TestClient

import cron_dispatch as cd
import job_control as jc
from db import db

TZ = jc.TZ


@pytest.fixture
def client():
    from server import app
    return TestClient(app)  # fara context manager: nu ruleaza startup


def test_tick_503_without_secret(client, monkeypatch):
    monkeypatch.delenv("CRON_SECRET", raising=False)
    assert client.get("/api/internal/cron/tick").status_code == 503


def test_tick_401_wrong_or_missing_token(client, monkeypatch):
    monkeypatch.setenv("CRON_SECRET", "s3cret-test")
    assert client.get("/api/internal/cron/tick").status_code == 401
    assert client.get("/api/internal/cron/tick", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.post("/api/internal/cron/tick", headers={"Authorization": "s3cret-test"}).status_code == 401


@pytest.fixture
def fake_registry(monkeypatch):
    calls = []

    async def a():
        calls.append("zz_a")

    async def b():
        calls.append("zz_b")

    async def boom():
        raise RuntimeError("pica")

    base = {
        "zz_every10": {"func": a, "args": (), "kwargs": {}, "trigger": CronTrigger(minute="*/10", timezone=TZ)},
        "zz_yearly": {"func": b, "args": (), "kwargs": {}, "trigger": CronTrigger(month=1, day=1, hour=0, minute=0, timezone=TZ)},
        "zz_boom": {"func": boom, "args": (), "kwargs": {}, "trigger": CronTrigger(minute="*/10", timezone=TZ)},
    }
    monkeypatch.setattr(jc, "_BASE", base)
    monkeypatch.setattr(cd, "JOB_FUNCS", {k: v["func"] for k, v in base.items()})
    state = {"profile": "full", "overrides": {}, "custom_jobs": []}

    async def fake_settings():
        return state

    monkeypatch.setattr(jc, "load_settings", fake_settings)
    asyncio.run(db.cron_state.delete_many({"_id": {"$regex": "^zz_"}}))
    yield calls, state
    asyncio.run(db.cron_state.delete_many({"_id": {"$regex": "^zz_"}}))


def test_only_due_jobs_run_and_state_saved(fake_registry):
    calls, _ = fake_registry

    class _S:  # scheduler fals: registrul e deja injectat
        running = False

        def get_jobs(self):
            return []

    out = asyncio.run(cd.run_tick(_S(), budget_s=20))
    ran = {r["id"]: r for r in out["ran"]}
    assert set(ran) == {"zz_every10", "zz_boom"}  # zz_yearly nu e scadent
    assert ran["zz_every10"]["ok"] is True
    assert ran["zz_boom"]["ok"] is False and "pica" in ran["zz_boom"]["error"]
    assert sorted(calls) == ["zz_a"]
    st = asyncio.run(db.cron_state.find_one({"_id": "zz_every10"}))
    assert st["ok"] is True and st["runs"] == 1 and st["last_run"]
    # imediat dupa: nimic scadent
    assert asyncio.run(cd.due_jobs()) == []


def test_lite_profile_disables_non_essential(fake_registry):
    _, state = fake_registry
    state["profile"] = "lite"  # joburile zz_* nu sunt in ESSENTIAL
    assert asyncio.run(cd.due_jobs()) == []
    state["overrides"] = {"zz_every10": {"enabled": True}}
    assert [j["id"] for j in asyncio.run(cd.due_jobs())] == ["zz_every10"]


def test_budget_skips_remaining(fake_registry):
    class _S:
        running = False

        def get_jobs(self):
            return []

    out = asyncio.run(cd.run_tick(_S(), budget_s=0))
    assert out["ran"] == [] and set(out["skipped_budget"]) == {"zz_every10", "zz_boom"}
