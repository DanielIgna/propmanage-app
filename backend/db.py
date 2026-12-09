"""Database handle (single source of truth): Supabase Postgres via the pgmongo facade.

The codebase keeps its Motor-style API (db.<collection>.find/update_one/...); pgmongo stores
each collection as a JSONB table in schema PG_SCHEMA (default `app`).
"""
import os
from pathlib import Path

from dotenv import load_dotenv

from media_store import externalize_doc
from pgmongo import PgDatabase

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# PG_POOL_MAX: conexiuni în pool per instanță (implicit 5 local, 2 pe Vercel: fiecare instanță de funcție are pool-ul ei).
# Pe Vercel folosește pooler-ul Supabase în modul tranzacție (port 6543); pgmongo e compatibil (fără prepared statements,
# doar tranzacții și pg_advisory_xact_lock). Local / proces de lungă durată: 5432 (sesiune) sau direct.
_default_pool = '2' if os.environ.get('VERCEL') else '5'
db = PgDatabase(os.environ['SUPABASE_DB_URL'], schema=os.environ.get('PG_SCHEMA', 'app'),
                max_size=max(1, int(os.environ.get('PG_POOL_MAX', _default_pool) or _default_pool)))
db.before_write = externalize_doc  # base64 media -> Storage links (media_store.MEDIA_FIELDS)
client = db.client
