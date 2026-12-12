"""/trust public: statusul QA intern (release gate, backup) doar pentru admin; texte în română.

Nu atinge baza de date: colecțiile folosite sunt înlocuite cu obiecte false.
Rulează cu contractul de izolare (tests/TEST_ENVIRONMENT.md).
"""
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

from tests.isolation_gate import enforce_test_environment  # noqa: E402

enforce_test_environment()

import pytest  # noqa: E402

from routes import public_trust as pt  # noqa: E402

GATE = {"summary": {"verdict": "BLOCKED", "blocked": True, "pass": 11, "fail": 94, "total": 105, "p0_fail": 47},
        "started_at": "2026-12-01T10:00:00+00:00"}


class FakeColl:
    def __init__(self, doc=None, count=3):
        self.doc, self.count = doc, count

    async def find_one(self, *a, **k):
        return self.doc

    async def count_documents(self, *a, **k):
        return self.count


class FakeDB:
    release_gates = FakeColl(GATE)
    backup_runs = FakeColl({"status": "ok", "size_mb": 1, "collections": 2, "started_at": "2026-11-01T00:00:00+00:00"})
    users = FakeColl(count=6)
    requests = FakeColl(count=2)


@pytest.fixture
def fake_db(monkeypatch):
    monkeypatch.setattr(pt, "db", FakeDB())


def _stats(monkeypatch, admin):
    async def is_admin(_req):
        return admin
    monkeypatch.setattr(pt, "_is_admin", is_admin)
    return asyncio.run(pt.trust_stats(object()))


def test_public_has_no_internal_qa(fake_db, monkeypatch):
    out = _stats(monkeypatch, admin=False)
    assert "release_gate" not in out and "last_backup" not in out
    assert out["platform"]["verified_specialists"] == 6


def test_admin_sees_internal_qa(fake_db, monkeypatch):
    out = _stats(monkeypatch, admin=True)
    assert out["release_gate"]["verdict"] == "BLOCKED"
    assert "last_backup" in out


def test_age_is_romanian():
    assert pt._fmt_age(time.time() - 34 * 86400) == "acum 34 zile"
    assert "ago" not in pt._fmt_age(time.time() - 7200)
    assert pt._fmt_age(time.time() - 86400) == "acum o zi"


def test_badges_never_show_blocked(fake_db):
    for fn in (pt.trust_badge_svg, pt.trust_og_svg, pt.trust_badge_embed):
        body = asyncio.run(fn()).body.decode()
        assert "BLOCKED" not in body and "11/105" not in body and "tests" not in body
