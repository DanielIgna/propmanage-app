"""Fișa certificatului de performanță energetică (CPE) a unei proprietăți.

Logică pură (fără DB): normalizare + validare a câmpurilor, calculul valabilității
(Legea 372/2005 art. 21: CPE valabil 10 ani de la emitere) și precompletarea din
faptele extrase automat dintr-un document CPE încărcat.

Clasa oficială vine DOAR de aici (sursă `cpe_document` sau `declarat`).
Estimarea din calculator nu ajunge niciodată în această fișă.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timezone
from typing import Any, Optional

ENERGY_CLASSES = ("A+", "A", "B", "C", "D", "E", "F", "G")
SOURCES = ("cpe_document", "declarat")
VALIDITY_YEARS = 10
EXPIRING_SOON_DAYS = 183  # ~6 luni

STATUS_VALID = "valabil"
STATUS_EXPIRING = "expira_curand"
STATUS_EXPIRED = "expirat"
STATUS_UNKNOWN = "necunoscut"

_MAX_TEXT = 80


class CertificateError(ValueError):
    """Eroare de validare cu mesaj în română, afișabil clientului."""


def _clean_text(v: Any, field: str) -> Optional[str]:
    if v is None:
        return None
    s = re.sub(r"\s+", " ", str(v)).strip()
    if not s:
        return None
    if len(s) > _MAX_TEXT:
        raise CertificateError(f"Câmpul {field} e prea lung (max. {_MAX_TEXT} caractere).")
    return s


def _clean_number(v: Any, field: str, lo: float, hi: float) -> Optional[float]:
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    try:
        n = float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        raise CertificateError(f"Câmpul {field} trebuie să fie un număr.")
    if not (lo <= n <= hi):
        raise CertificateError(f"Câmpul {field} trebuie să fie între {lo:g} și {hi:g}.")
    return round(n, 1)


def normalize_class(v: Any) -> Optional[str]:
    if v is None:
        return None
    s = str(v).strip().upper().replace("PLUS", "+").replace(" ", "")
    if not s:
        return None
    if s not in ENERGY_CLASSES:
        raise CertificateError("Clasa energetică trebuie să fie una dintre: " + ", ".join(ENERGY_CLASSES) + ".")
    return s


def parse_date(v: Any) -> Optional[date]:
    """Acceptă ISO (2024-05-31) sau formatul din CPE (31.05.2024, 31/05/2024, 31-05-2024)."""
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    s = str(v).strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    raise CertificateError("Data emiterii nu e validă (folosește ZZ.LL.AAAA).")


def _add_years(d: date, years: int) -> date:
    try:
        return d.replace(year=d.year + years)
    except ValueError:  # 29 februarie
        return d.replace(year=d.year + years, day=28)


def normalize(payload: dict, *, today: Optional[date] = None) -> dict:
    """Validează intrarea clientului și întoarce câmpurile stocate (fără cele calculate)."""
    if not isinstance(payload, dict):
        raise CertificateError("Date invalide.")
    today = today or datetime.now(timezone.utc).date()
    source = payload.get("source") or "declarat"
    if source not in SOURCES:
        raise CertificateError("Sursa trebuie să fie documentul CPE sau declarația ta.")
    issued = parse_date(payload.get("issue_date"))
    if issued and issued > today:
        raise CertificateError("Data emiterii nu poate fi în viitor.")
    if issued and issued.year < 2007:
        raise CertificateError("CPE-urile se emit din 2007; verifică data.")
    out = {
        "energy_class": normalize_class(payload.get("energy_class")),
        "primary_energy_kwh_m2y": _clean_number(payload.get("primary_energy_kwh_m2y"), "energie primară", 0, 2000),
        "co2_kg_m2y": _clean_number(payload.get("co2_kg_m2y"), "emisii CO2", 0, 500),
        "issue_date": issued.isoformat() if issued else None,
        "unique_code": _clean_text(payload.get("unique_code"), "cod unic"),
        "certificate_number": _clean_text(payload.get("certificate_number"), "număr certificat"),
        "auditor_name": _clean_text(payload.get("auditor_name"), "auditor"),
        "document_id": _clean_text(payload.get("document_id"), "document"),
        "source": source,
    }
    if source == "cpe_document" and not out["document_id"]:
        raise CertificateError("Alege documentul CPE încărcat sau marchează datele ca declarate.")
    if not out["energy_class"] and not out["issue_date"]:
        raise CertificateError("Completează cel puțin clasa energetică sau data emiterii.")
    return out


def validity(cert: Optional[dict], *, today: Optional[date] = None) -> dict:
    """Valabilitatea calculată (nu se stochează: se schimbă cu timpul)."""
    today = today or datetime.now(timezone.utc).date()
    try:
        issued = parse_date((cert or {}).get("issue_date"))
    except CertificateError:
        issued = None
    if not issued:
        return {"status": STATUS_UNKNOWN, "valid_until": None, "days_left": None}
    until = _add_years(issued, VALIDITY_YEARS)
    left = (until - today).days
    if left < 0:
        status = STATUS_EXPIRED
    elif left <= EXPIRING_SOON_DAYS:
        status = STATUS_EXPIRING
    else:
        status = STATUS_VALID
    return {"status": status, "valid_until": until.isoformat(), "days_left": left}


def summary(cert: Optional[dict], *, today: Optional[date] = None) -> dict:
    """Ce trimitem clientului (fișă + valabilitate). `present=False` dacă nu există fișă."""
    if not cert:
        return {"present": False, "energy_class": None, "source": None,
                **validity(None, today=today)}
    keys = ("energy_class", "primary_energy_kwh_m2y", "co2_kg_m2y", "issue_date", "unique_code",
            "certificate_number", "auditor_name", "document_id", "source", "updated_at")
    return {"present": True, **{k: cert.get(k) for k in keys}, **validity(cert, today=today)}


def prefill_from_documents(docs: list[dict]) -> Optional[dict]:
    """Propunere din cel mai recent document `certificat_energetic` cu fapte extrase.

    Valorile rămân propuneri: clientul confirmă sau corectează înainte de salvare.
    """
    cands = [d for d in docs or []
             if (d.get("declared_category") or d.get("category")) == "certificat_energetic"
             and not d.get("deleted") and not d.get("superseded")]
    if not cands:
        return None
    cands.sort(key=lambda d: str(d.get("uploaded_at") or ""), reverse=True)
    doc = cands[0]
    out = {"document_id": str(doc.get("_id") or doc.get("id") or ""), "document_title": doc.get("title"),
           "source": "cpe_document", "energy_class": None, "issue_date": None, "certificate_number": None}
    for f in doc.get("extracted_facts") or []:
        ft = f.get("fact_type")
        val = f.get("normalized_value") or f.get("value")
        if ft not in ("energy_class", "issue_date", "certificate_number") or not val or out.get(ft):
            continue
        try:
            if ft == "energy_class":
                val = normalize_class(val)
            elif ft == "issue_date":
                val = parse_date(val).isoformat()
        except CertificateError:
            continue
        out[ft] = val
    return out
