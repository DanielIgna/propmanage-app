"""Pachetul de vânzare din Pașaportul digital PropManage al locuinței (funcții pure, fără DB).

Ce cere legea (Legea 372/2005, republicată):
- la vânzare, proprietarul pune la dispoziția cumpărătorului CPE-ul valabil și îi predă o copie;
- anunțurile de vânzare afișează clasa energetică și indicatorii din CPE (art. 24).
"""
from typing import Optional

GUIDE_CPE = "/ghiduri/certificat-energetic-vanzare-inchiriere"
GUIDE_DOCS = "/ghiduri/ce-documente-verifici-cumparare-apartament"
SELL_URL = "/imobile-verificate/sell"

STATUS_LABEL = {
    "valabil": "valabil",
    "expira_curand": "expiră curând",
    "expirat": "expirat",
    "necunoscut": "valabilitate necunoscută",
}

DOC_GROUPS = [
    ("act_proprietate", "Act de proprietate"),
    ("cadastru", "Cadastru / Carte funciară"),
    ("certificat_energetic", "Certificat energetic (PDF)"),
    ("plan_tehnic", "Planuri tehnice"),
    ("raport_inspectie", "Rapoarte de inspecție / audit"),
    ("garantie", "Garanții"),
    ("factura", "Facturi lucrări"),
]


def _num(v) -> Optional[str]:
    if not isinstance(v, (int, float)):
        return None
    return f"{v:g}".replace(".", ",")


def ad_text(cpe: dict) -> Optional[str]:
    """Textul pentru anunț (clasa + indicatorii din CPE). None dacă lipsește clasa."""
    if not cpe.get("present") or not cpe.get("energy_class"):
        return None
    parts = [f"Clasa energetică {cpe['energy_class']}"]
    if _num(cpe.get("primary_energy_kwh_m2y")):
        parts.append(f"energie primară {_num(cpe['primary_energy_kwh_m2y'])} kWh/m²·an")
    if _num(cpe.get("co2_kg_m2y")):
        parts.append(f"emisii CO₂ {_num(cpe['co2_kg_m2y'])} kg/m²·an")
    if cpe.get("valid_until") and cpe.get("status") in ("valabil", "expira_curand"):
        parts.append(f"CPE valabil până la {cpe['valid_until']}")
    return " · ".join(parts)


def checklist(cpe: dict, doc_counts: dict) -> list:
    """Lista de verificare înainte de vânzare. state: ok | warn | todo."""
    present = bool(cpe.get("present"))
    status = cpe.get("status") or "necunoscut"
    items = []

    items.append({
        "id": "cpe_present", "label": "Certificat de performanță energetică (CPE) în dosar",
        "state": "ok" if present else "todo",
        "hint": None if present else "Legea cere CPE la vânzare. Completează fișa CPE în Dosarul tehnic sau cere un audit energetic.",
        "link": GUIDE_CPE,
    })

    if not present:
        v_state, v_hint = "todo", "Fără CPE nu se poate verifica valabilitatea."
    elif status == "valabil":
        v_state, v_hint = "ok", None
    elif status == "expira_curand":
        v_state, v_hint = "warn", "CPE-ul expiră în mai puțin de 6 luni. Dacă vânzarea durează, programează din timp un audit nou."
    elif status == "expirat":
        v_state, v_hint = "todo", "CPE-ul a expirat (valabil 10 ani). Pentru vânzare ai nevoie de unul nou."
    else:
        v_state, v_hint = "warn", "Lipsește data emiterii din fișa CPE, deci nu putem calcula valabilitatea."
    items.append({
        "id": "cpe_valid", "label": "CPE valabil la data vânzării",
        "state": v_state, "hint": v_hint, "link": GUIDE_CPE,
        "detail": STATUS_LABEL.get(status) if present else None,
    })

    text = ad_text(cpe)
    has_indicators = bool(cpe.get("primary_energy_kwh_m2y")) and bool(cpe.get("co2_kg_m2y"))
    items.append({
        "id": "ad_ready", "label": "Clasa energetică și indicatorii gata de pus în anunț",
        "state": "ok" if text and has_indicators else ("warn" if text else "todo"),
        "hint": None if text and has_indicators else (
            "Adaugă în fișa CPE energia primară și emisiile CO₂: anunțul trebuie să le afișeze." if text
            else "Anunțul trebuie să afișeze clasa energetică din CPE."),
        "link": GUIDE_CPE,
    })

    has_copy = bool(cpe.get("document_id")) or doc_counts.get("certificat_energetic", 0) > 0
    items.append({
        "id": "buyer_copy", "label": "Copie a CPE-ului pentru cumpărător",
        "state": "ok" if has_copy else "todo",
        "hint": None if has_copy else "Încarcă PDF-ul CPE în Dosarul tehnic; îl predai cumpărătorului la semnare.",
        "link": GUIDE_CPE,
    })

    has_title = doc_counts.get("act_proprietate", 0) > 0
    has_cf = doc_counts.get("cadastru", 0) > 0
    items.append({
        "id": "property_docs", "label": "Act de proprietate și extras de carte funciară",
        "state": "ok" if has_title and has_cf else ("warn" if has_title or has_cf else "todo"),
        "hint": None if has_title and has_cf else
        "Cumpărătorul și notarul le cer primele. Extrasul CF se ia proaspăt, înainte de semnare.",
        "link": GUIDE_DOCS,
    })
    return items


def documents(doc_counts: dict) -> list:
    return [{"category": k, "label": lbl, "count": int(doc_counts.get(k, 0))} for k, lbl in DOC_GROUPS]


def building_info(card: Optional[dict], era_years: Optional[str], form_label: Optional[str]) -> Optional[dict]:
    if not card:
        return None
    return {
        "id": card.get("id"),
        "name": card.get("display_name"),
        "url": card.get("url"),
        "years": era_years or (str(card["construction_year"]) if card.get("construction_year") else None),
        "form": form_label,
        "floors": card.get("floors"),
    }


def prefill(prop: dict, cpe: dict, building: Optional[dict], page_url: Optional[str]) -> dict:
    """Datele precompletate pentru formularul „Vinde-ți imobilul”. Clientul le poate edita."""
    lines = []
    bits = [b for b in (prop.get("type"), f"{_num(prop.get('surface'))} m²" if _num(prop.get("surface")) else None,
                        f"{prop.get('rooms')} camere" if prop.get("rooms") else None) if b]
    if bits:
        lines.append(", ".join(str(b) for b in bits))
    if building:
        b = building.get("name") or "Bloc"
        extra = ", ".join(x for x in (building.get("years"), building.get("form")) if x)
        lines.append(f"{b}{f' ({extra})' if extra else ''}")
    text = ad_text(cpe)
    if text:
        lines.append(text)
    if page_url:
        lines.append(f"Pașaportul digital PropManage al locuinței: {page_url}")
    return {
        "property_address": prop.get("address") or "",
        "notes": "\n".join(lines),
        "source": "passport",
        "property_id": str(prop.get("_id") or prop.get("id") or ""),
    }


def build(prop: dict, cpe: dict, doc_counts: dict, milestones: list,
          building: Optional[dict], page_url: Optional[str]) -> dict:
    items = checklist(cpe, doc_counts)
    return {
        "title": "Pachet de vânzare",
        "energy": {**cpe, "status_label": STATUS_LABEL.get(cpe.get("status") or "necunoscut")},
        "ad_text": ad_text(cpe),
        "checklist": items,
        "ready": all(i["state"] == "ok" for i in items),
        "done": sum(1 for i in items if i["state"] == "ok"),
        "works": milestones,
        "documents": documents(doc_counts),
        "building": building,
        "guides": {"cpe": GUIDE_CPE, "documents": GUIDE_DOCS},
        "sell_url": SELL_URL,
        "prefill": prefill(prop, cpe, building, page_url),
    }
