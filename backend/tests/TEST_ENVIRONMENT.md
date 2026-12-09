# Backend test environment

pytest must fail closed if the explicit test environment is not configured.

The test process does not load `backend/.env` or `frontend/.env`. Export the
variables in the shell before pytest. Do not point pytest at production.

Isolated test environment (Postgres, since the Supabase migration):

- `REACT_APP_BACKEND_URL=http://localhost:8002`
- `SUPABASE_DB_URL` pointing ONLY at `localhost:54329` (Docker container `pm-test-pg`)
- `PG_SCHEMA=app_test`

Any other database host/port or schema is refused by `tests/isolation_gate.py`.

Production, including `propmanage.ro`, is never a pytest target.
Remote preview hosts are never a pytest target.

`backend/db.py` remains the only database client. Pytest does not create a
second client. The three variables must be exported before pytest imports that
module. Application startup still reads `backend/.env` for the development
process; that load does not override variables already set in the environment.

A directory-wide pytest run stays refused while some test files still bypass
this contract. Those files are listed by the gate and are not imported.
