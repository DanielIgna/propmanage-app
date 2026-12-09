"""Faza 5: cookie-uri de sesiune comune pe .propmanage.ro (COOKIE_DOMAIN). Teste unitare, fără DB."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_DB_URL", "postgresql://u:p@localhost:1/x")
os.environ.setdefault("JWT_SECRET", "test-secret-not-real-0123456789abcdef")

from fastapi import Response  # noqa: E402

from core_utils import clear_cookie, cookie_domain, set_auth_cookies  # noqa: E402


def _headers(resp):
    return [v.decode().lower() for k, v in resp.raw_headers if k == b"set-cookie"]


def test_domain_nesetat_cookie_host_only(monkeypatch):
    monkeypatch.delenv("COOKIE_DOMAIN", raising=False)
    r = Response()
    set_auth_cookies(r, "a", "b")
    hs = _headers(r)
    assert len(hs) == 2 and all("domain=" not in h for h in hs)
    assert cookie_domain() is None


def test_domain_setat_pe_ambele_cookie(monkeypatch):
    monkeypatch.setenv("COOKIE_DOMAIN", ".propmanage.ro")
    monkeypatch.setenv("COOKIE_SAMESITE", "lax")
    monkeypatch.setenv("COOKIE_SECURE", "true")
    r = Response()
    set_auth_cookies(r, "a", "b")
    hs = _headers(r)
    assert len(hs) == 2
    assert all("domain=.propmanage.ro" in h and "httponly" in h and "samesite=lax" in h and "secure" in h for h in hs)


def test_stergere_cu_acelasi_domain(monkeypatch):
    monkeypatch.setenv("COOKIE_DOMAIN", ".propmanage.ro")
    r = Response()
    clear_cookie(r, "access_token")
    hs = _headers(r)
    assert any("domain=.propmanage.ro" in h for h in hs)  # cookie-ul comun
    assert any("domain=" not in h for h in hs)  # și varianta host-only veche
    assert all(h.startswith("access_token=") and "max-age=0" in h for h in hs)


def test_stergere_fara_domain(monkeypatch):
    monkeypatch.delenv("COOKIE_DOMAIN", raising=False)
    r = Response()
    clear_cookie(r, "refresh_token")
    hs = _headers(r)
    assert len(hs) == 1 and "domain=" not in hs[0]
