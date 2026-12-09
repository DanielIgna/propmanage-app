"""pgmongo: index unic, index_information (backup) și agregări $group/$unwind/$count.

Rulează direct pe Postgres local (PG_SCHEMA=app_test), fără server HTTP.
"""
import asyncio

import pytest

from db import db
from backup_service import _index_metadata
from pgmongo import DuplicateKeyError

COL = "zz_pgmongo_idx_check"


@pytest.fixture
def col():
    c = db[COL]
    asyncio.run(c.drop())
    yield c
    asyncio.run(c.drop())


def test_unique_index_and_metadata(col):
    async def go():
        await col.create_index("normalized", unique=True)
        await col.create_index([("a", 1), ("b", 1)], unique=True, sparse=True, name="ab_u")
        await col.create_index("city")  # non-unique: nu se materializează
        await col.insert_one({"normalized": "x"})
        with pytest.raises(DuplicateKeyError):
            await col.insert_one({"normalized": "x"})
        return _index_metadata(await col.index_information())

    meta = {i["name"]: i for i in asyncio.run(go())["indexes"]}
    assert meta["normalized_1"]["unique"] is True
    assert meta["ab_u"]["key"] == {"a": 1, "b": 1}
    assert meta["ab_u"]["sparse"] is True
    assert "city_1" not in meta


def test_group_unwind_count(col):
    async def go():
        await col.insert_many([
            {"tags": ["p", "q"], "v": 1, "g": "A"},
            {"tags": ["p"], "v": 2, "g": "A"},
            {"tags": [], "v": 5, "g": "B"},
        ])
        grp = await col.aggregate([{"$group": {"_id": "$g", "n": {"$sum": 1}, "s": {"$sum": "$v"}}}, {"$sort": {"_id": 1}}]).to_list(10)
        unw = await col.aggregate([{"$unwind": "$tags"}, {"$group": {"_id": "$tags", "n": {"$sum": 1}}}, {"$sort": {"_id": 1}}]).to_list(10)
        cnt = await col.aggregate([{"$match": {"g": "A"}}, {"$count": "total"}]).to_list(10)
        return grp, unw, cnt

    grp, unw, cnt = asyncio.run(go())
    assert [(r["_id"], r["n"], r["s"]) for r in grp] == [("A", 2, 3), ("B", 1, 5)]
    assert [(r["_id"], r["n"]) for r in unw] == [("p", 2), ("q", 1)]
    assert cnt == [{"total": 2}]
