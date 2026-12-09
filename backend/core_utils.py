"""Pure utility helpers — JWT, password hashing, serialization. No DB."""
import os
import bcrypt
import jwt
from datetime import datetime, timezone, timedelta
from fastapi import Response

JWT_SECRET = os.environ.get("JWT_SECRET", "")
if not JWT_SECRET:
    raise RuntimeError("JWT_SECRET lipsește. Setează variabila de mediu JWT_SECRET (șir lung, aleatoriu, secret) înainte de pornire.")
JWT_ALGORITHM = "HS256"


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode(), hashed.encode())
    except Exception:
        return False


def create_access_token(user_id: str, email: str, role: str) -> str:
    return jwt.encode({
        "sub": user_id, "email": email, "role": role,
        "exp": datetime.now(timezone.utc) + timedelta(hours=24),
        "type": "access"
    }, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_impersonation_token(target_user_id: str, target_email: str, target_role: str,
                               admin_id: str, admin_email: str, log_id: str,
                               ttl_seconds: int = 7200) -> str:
    """Special access token signed for a target user, but tagged with the impersonating admin.
    TTL defaults to 2h (user choice 4.c). Cannot be refreshed."""
    return jwt.encode({
        "sub": target_user_id, "email": target_email, "role": target_role,
        "exp": datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds),
        "type": "access",
        "impersonation": {
            "admin_id": admin_id,
            "admin_email": admin_email,
            "log_id": log_id,
            "started_at": datetime.now(timezone.utc).isoformat(),
        }
    }, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_refresh_token(user_id: str) -> str:
    return jwt.encode({
        "sub": user_id,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
        "type": "refresh"
    }, JWT_SECRET, algorithm=JWT_ALGORITHM)


def serialize_doc(doc):
    if doc is None:
        return None
    doc = dict(doc)
    if "_id" in doc:
        doc["id"] = str(doc.pop("_id"))
    doc.pop("password_hash", None)
    # Dual-role state — uses the explicit `dual_role_enabled` flag set when a
    # client upgrades to specialist via /auth/become-specialist. Falls back to
    # legacy "verified specialist = automatically dual" rule for backwards-compat.
    if doc.get("role") in ("client", "specialist", "admin", "operator"):
        stored_dual = doc.get("dual_role_enabled")
        is_verified_spec = doc.get("role") == "specialist" and doc.get("verified") is True
        dual = bool(stored_dual) if stored_dual is not None else is_verified_spec
        doc["dual_role_enabled"] = dual
        stored_view = doc.get("active_view")
        # Honor stored active_view only when the user actually has dual access
        if dual and stored_view in ("client", "specialist"):
            doc["active_view"] = stored_view
        else:
            doc["active_view"] = doc.get("role")
    return doc


def cookie_domain():
    """COOKIE_DOMAIN (ex. `.propmanage.ro`) face sesiunea comună pentru propmanage.ro și radacini.propmanage.ro.
    Gol/nesetat = cookie host-only (comportamentul vechi). Citit la fiecare apel (testabil)."""
    return (os.environ.get("COOKIE_DOMAIN") or "").strip() or None


def clear_cookie(response: Response, name: str):
    """Șterge un cookie cu ACELAȘI domain cu care a fost setat (altfel browserul îl păstrează).
    Cu COOKIE_DOMAIN setat șterge și varianta host-only veche, rămasă din sesiuni dinainte de SSO."""
    dom = cookie_domain()
    if dom:
        response.delete_cookie(name, path="/", domain=dom)
    response.delete_cookie(name, path="/")


def set_auth_cookies(response: Response, access: str, refresh: str):
    """Set httpOnly auth cookies.

    `SameSite=lax + secure=false` works for same-origin dev/preview.
    `SameSite=none + secure=true` is REQUIRED when frontend (e.g. propmanage.ro)
    and backend (e.g. *.up.railway.app) are on DIFFERENT domains,
    because Chrome blocks AJAX cookies cross-site with SameSite=lax.

    Controlled via env: COOKIE_SAMESITE (implicit 'lax'; 'none' doar explicit, pentru front pe alt domeniu)
    and COOKIE_SECURE ('true' / 'false', defaults to 'true').
    """
    samesite = (os.environ.get("COOKIE_SAMESITE") or "lax").lower()
    if samesite not in ("lax", "strict", "none"):
        samesite = "lax"
    secure_env = (os.environ.get("COOKIE_SECURE") or "true").lower()
    secure = secure_env != "false" or samesite == "none"  # SameSite=None REQUIRES Secure
    response.set_cookie("access_token", access, httponly=True, secure=secure, samesite=samesite, max_age=86400, path="/", domain=cookie_domain())
    response.set_cookie("refresh_token", refresh, httponly=True, secure=secure, samesite=samesite, max_age=604800, path="/", domain=cookie_domain())


def effective_role(user: dict) -> str:
    """Returns active_view for dual-role specialists, otherwise the user's primary role."""
    if user.get("role") == "specialist" and user.get("dual_role_enabled") is True:
        return user.get("active_view") or "specialist"
    return user.get("role", "client")
