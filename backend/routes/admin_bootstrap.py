"""Bootstrap manual al bazei de date (seed, backfill, indexuri) — inlocuieste startup-ul greu pe Vercel."""
import logging

from fastapi import APIRouter, Depends

from deps import require_role

logger = logging.getLogger("propmanage.admin_bootstrap")
router = APIRouter(prefix="/api/admin", tags=["admin-bootstrap"])


@router.post("/bootstrap")
async def bootstrap(user: dict = Depends(require_role("admin"))):
    """Ruleaza initializarea grea o singura data (idempotent). Doar admin."""
    from server import run_bootstrap
    logger.info(f"[bootstrap] declansat de {user.get('email')}")
    return await run_bootstrap()
