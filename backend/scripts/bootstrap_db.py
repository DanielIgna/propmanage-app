"""Initializare unica a bazei: seed, backfill, indexuri (idempotent).

Rulare locala / dintr-un shell cu variabilele de mediu setate:
    cd backend && python scripts/bootstrap_db.py
Nu porneste scheduler-ul. Pe Vercel nu rula la fiecare cold start.
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SCHEDULER_ENABLED", "false")


async def _main():
    from server import run_bootstrap
    print(await run_bootstrap())


if __name__ == "__main__":
    asyncio.run(_main())
