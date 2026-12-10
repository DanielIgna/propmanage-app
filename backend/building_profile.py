"""Profilul public al blocului: toate datele HartaBlocuri, cu starea fiecărei valori.

Funcții pure (nu ating DB). Nimic nu se șterge sau se „curăță”: valorile estimate rămân
estimate, cu textul original, ca locatarii să le poată confirma sau corecta.

Stări per câmp:
- "sursa"        valoare din HartaBlocuri, fără marcaj de estimare;
- "estimat"      valoare din HartaBlocuri marcată ca estimare / incertă („estimare”, „?”, „probabil”);
- "partial"      valoare incompletă (ex. distribuția camerelor nu acoperă toate apartamentele);
- "de_completat" lipsește sau e marcată „DE ADĂUGAT” / „necunoscut”.
Peste ele se pune stratul comunitar (propuneri ale locatarilor conectați la bloc).
"""
from __future__ import annotations

import html
import re
import unicodedata
from typing import Optional

PROFILE_VERSION = "1"

_UNKNOWN = {"", "-", "?", "??", "de adaugat", "necunoscut", "an necunoscut", "sterge", "#value!",
            "nu am, trimiteti-mi planuri", "fara nume"}
_ESTIMATE_HINTS = ("estim", "aprox", "probabil", "posibil", "?", "nu stiu", "cel putin", "sau ")


def _plain(v) -> str:
    s = unicodedata.normalize("NFKD", str(v))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s).strip().lower()


def regime_levels(regim) -> Optional[int]:
    """Niveluri supraterane din regim: „parter + 4 etaje”, „P+4”, „S+P+10+M”, „D+P+2E+M” → parter + etaje (+ mansardă)."""
    s = _plain(regim or "")
    m = re.match(r"^parter\s*\+\s*(\d+)", s)
    if m:
        return int(m.group(1)) + 1
    s = s.replace(" ", "")
    m = re.search(r"(?:^|\+)(?:p|parter)\+(\d+)e?(\+m)?", s)
    if not m:
        return 1 if re.search(r"(?:^|\+)p(?:\+m)?$", s) else None
    return int(m.group(1)) + 1 + (1 if m.group(2) else 0)


def _is_unknown(v) -> bool:
    return v is None or _plain(v) in _UNKNOWN


def _looks_estimated(v) -> bool:
    p = _plain(v)
    return any(h in p for h in _ESTIMATE_HINTS)


def _strip_html(v) -> Optional[str]:
    if v in (None, ""):
        return None
    s = re.sub(r"<[^>]+>", " ", str(v))
    s = re.sub(r"\s+", " ", html.unescape(s)).strip()
    return s or None


def _field(key, label, group, value, status, raw=None, hint=None, display=None):
    return {"key": key, "label": label, "group": group, "value": value,
            "display": display if display is not None else value,
            "status": status, "raw": raw, "hint": hint}


# ───────────────────────── câmpuri individuale ─────────────────────────

def _year(raw: dict) -> dict:
    r = raw.get("an_finalizare_raw")
    y = raw.get("construction_year")
    hint = "Știi anul exact? Îl găsești în actele apartamentului sau la asociație."
    if not isinstance(y, int) or _is_unknown(r):
        # Anul lipsește la ~2/3 din blocuri, dar perioada e aproape mereu știută: o arătăm ca estimare.
        m = re.search(r"(1[89]\d\d|20\d\d)\s*-\s*(1[89]\d\d|20\d\d)", _plain(raw.get("era") or ""))
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            return _field("an_finalizare", "Anul finalizării", "istoric", [a, b], "estimat", r, hint,
                          f"între {a} și {b} (din perioadă)")
        return _field("an_finalizare", "Anul finalizării", "istoric", None, "de_completat", r, hint)
    status = "estimat" if _looks_estimated(r) else "sursa"
    disp = f"{y} (estimare)" if status == "estimat" else str(y)
    return _field("an_finalizare", "Anul finalizării", "istoric", y, status, r, hint, disp)


def _text(raw, src, key, label, group, hint=None):
    r = raw.get(src)
    if _is_unknown(r):
        return _field(key, label, group, None, "de_completat", r, hint)
    val = _strip_html(r)
    disp = None
    if key == "era":
        from block_naming import era_years
        disp = era_years(val)
    return _field(key, label, group, val, "estimat" if _looks_estimated(val) else "sursa", r, hint, disp)


def _int(raw, src, key, label, group, hint=None, unit=""):
    v = raw.get(src)
    if not isinstance(v, int) or v <= 0:
        return _field(key, label, group, None, "de_completat", v, hint)
    return _field(key, label, group, v, "sursa", v, hint, f"{v}{unit}")


def _lift(raw: dict) -> dict:
    r = raw.get("lift")
    hint = "Câte lifturi are fiecare scară?"
    if _is_unknown(r):
        return _field("lift", "Lift", "dotari", None, "de_completat", r, hint)
    p = _plain(r)
    if p.startswith("nu"):
        return _field("lift", "Lift", "dotari", False, "sursa", r, hint, "Nu")
    if p.startswith("da"):
        m = re.search(r"\d+", p)
        if m:
            return _field("lift", "Lift", "dotari", True, "sursa", r, hint, f"Da ({m.group(0)})")
        return _field("lift", "Lift", "dotari", True, "partial", r, hint, "Da (număr necunoscut)")
    return _field("lift", "Lift", "dotari", None, "estimat", r, hint, _strip_html(r))


_ROOM_LABELS = [("camere_comune", "camere cămin"), ("garsoniere", "garsoniere"),
                ("doua_camere", "2 camere"), ("trei_camere", "3 camere"),
                ("patru_camere", "4 camere"), ("cinci_camere", "5 camere"), ("sase_camere", "6 camere")]


def _rooms(raw: dict, total: Optional[int]) -> dict:
    rb = raw.get("rooms_breakdown") or {}
    items = [{"key": k, "label": lbl, "count": rb.get(k)} for k, lbl in _ROOM_LABELS
             if isinstance(rb.get(k), int) and rb.get(k) > 0]
    hint = "Câte apartamente de fiecare tip sunt pe scara ta?"
    if not items:
        return _field("camere", "Tipuri de apartamente", "apartamente", None, "de_completat", rb, hint)
    s = sum(i["count"] for i in items)
    status = "partial" if isinstance(total, int) and s < total else "sursa"
    disp = ", ".join(f"{i['count']} × {i['label']}" for i in items)
    return _field("camere", "Tipuri de apartamente", "apartamente", items, status, rb, hint, disp)


def _structure(raw: dict) -> dict:
    r = raw.get("structura")
    hint = "Panouri prefabricate, cărămidă sau cadre din beton? Se vede la renovări sau în cartea tehnică."
    if _is_unknown(r):
        return _field("structura", "Structură", "constructie", None, "de_completat", r, hint)
    return _field("structura", "Structură", "constructie", _strip_html(r),
                  "estimat" if _looks_estimated(r) else "sursa", r, hint)


_DIM_RX = re.compile(r"(\d{1,3}(?:[.,]\d)?)\s*x\s*(\d{1,3}(?:[.,]\d)?)\s*m\b")


def project_dimensions(proiect) -> Optional[tuple[float, float]]:
    """Dimensiunile în plan din numele proiectului (ex. „19x10m”), dacă sunt scrise acolo."""
    if not proiect:
        return None
    m = _DIM_RX.search(_plain(proiect))
    if not m:
        return None
    a, b = (float(x.replace(",", ".")) for x in m.groups())
    if not (4 <= a <= 200 and 4 <= b <= 200):
        return None
    return (max(a, b), min(a, b))


def _plans(raw: dict, plan_urls: list) -> dict:
    urls = [u for u in (plan_urls or []) if isinstance(u, str)]
    hint = "Ai planul apartamentului? Ajută-i pe vecini să-și compare locuința."
    if not urls:
        return _field("planuri", "Planuri", "apartamente", None, "de_completat", None, hint)
    kind = _plain(raw.get("planuri_raw") or "")
    status = "estimat" if ("provizori" in kind or "diferente" in kind) else "sursa"
    return _field("planuri", "Planuri", "apartamente", urls, status, None, hint,
                  f"{len(urls)} plan{'uri' if len(urls) > 1 else ''}")


# ───────────────────── câmpuri pe care le pot aduce doar locatarii ─────────────────────
# Nu există în HartaBlocuri; contează pentru estimarea energetică, renovare și modelul 3D.

RESIDENT_ONLY = [
    ("izolatie_fatada", "Fațadă izolată termic", "energie",
     "Blocul are izolație pe fațadă? Total, parțial sau deloc."),
    ("acoperis", "Tip acoperiș", "constructie", "Terasă sau acoperiș în pantă (șarpantă)?"),
    ("incalzire", "Încălzire", "energie", "Termoficare, centrale de apartament sau mixt?"),
    ("an_renovare", "Ultima renovare a blocului", "istoric", "În ce an s-a renovat ultima dată blocul?"),
]


# ───────────────────── propuneri ale locatarilor ─────────────────────

# Câmpuri pe care un locatar le poate propune + validare.
PROPOSABLE = {
    "an_finalizare": {"type": "int", "min": 1850, "max": 2030},
    "niveluri": {"type": "int", "min": 1, "max": 40},
    "scari": {"type": "int", "min": 1, "max": 30},
    "apartamente": {"type": "int", "min": 1, "max": 2000},
    "lift": {"type": "enum", "values": ["nu", "da"]},
    "structura": {"type": "enum", "values": ["panouri prefabricate", "cărămidă", "cadre din beton armat",
                                              "diafragme din beton armat", "mixtă"]},
    "risc_seismic": {"type": "enum", "values": ["neexpertizat", "RsI", "RsII", "RsIII", "RsIV", "consolidat"]},
    "izolatie_fatada": {"type": "enum", "values": ["deloc", "parțial", "total"]},
    "acoperis": {"type": "enum", "values": ["terasă", "șarpantă"]},
    "incalzire": {"type": "enum", "values": ["termoficare", "centrale de apartament", "mixt"]},
    "an_renovare": {"type": "int", "min": 1950, "max": 2030},
    # clădirea corectă de pe hartă: un punct [lng, lat] în interiorul conturului ales de locatar
    "pozitie_cladire": {"type": "point"},
}
POINT_SAME_M = 6  # două puncte mai apropiate de atât = aceeași clădire aleasă


def _dist_m(a, b) -> float:
    import math
    kx = 111320 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * 111320)

CONFIRM_THRESHOLD = 2  # câți locatari diferiți trebuie să spună același lucru


def validate_proposal(field: str, value):
    """Întoarce valoarea normalizată sau ridică ValueError cu mesaj în română."""
    spec = PROPOSABLE.get(field)
    if not spec:
        raise ValueError("Câmpul nu poate fi completat de locatari.")
    if spec["type"] == "point":
        try:
            lng, lat = (float(x) for x in value)
        except (TypeError, ValueError):
            raise ValueError("Alege clădirea pe hartă.") from None
        if not (-180 <= lng <= 180 and -90 <= lat <= 90):
            raise ValueError("Alege clădirea pe hartă.")
        return [round(lng, 6), round(lat, 6)]
    if spec["type"] == "int":
        try:
            v = int(str(value).strip())
        except (TypeError, ValueError):
            raise ValueError("Valoarea trebuie să fie un număr.") from None
        if not spec["min"] <= v <= spec["max"]:
            raise ValueError(f"Valoarea trebuie să fie între {spec['min']} și {spec['max']}.")
        return v
    v = str(value or "").strip()
    for opt in spec["values"]:
        if _plain(opt) == _plain(v):
            return opt
    raise ValueError("Alege una dintre variantele propuse.")


def community_layer(proposals: list) -> dict:
    """Agregă propunerile: ultima propunere a fiecărui locatar contează o dată."""
    latest: dict = {}
    for p in sorted(proposals or [], key=lambda x: str(x.get("created_at") or "")):
        if p.get("field") in PROPOSABLE and p.get("user_id"):
            latest[(p["field"], p["user_id"])] = p.get("value")
    by_field: dict = {}
    for (field, _uid), val in latest.items():
        key = str(val)
        if PROPOSABLE[field]["type"] == "point":  # clicuri diferite pe aceeași clădire contează împreună
            key = next((k for k, o in by_field.get(field, {}).items()
                        if _dist_m(o["value"], val) <= POINT_SAME_M), key)
        by_field.setdefault(field, {}).setdefault(key, {"value": val, "count": 0})["count"] += 1
    out = {}
    for field, opts in by_field.items():
        ranked = sorted(opts.values(), key=lambda o: -o["count"])
        top = ranked[0]
        out[field] = {
            "value": top["value"], "count": top["count"],
            "residents": sum(o["count"] for o in ranked),
            "status": "confirmat_de_vecini" if top["count"] >= CONFIRM_THRESHOLD else "propus",
            "disagreement": len(ranked) > 1,
        }
    return out


# ───────────────────── volumetrie pentru 3D ─────────────────────

_STOREY_M = 2.8          # înălțime etaj tipic bloc de locuințe (orientativ)
_DEPTH_M = 11.0          # adâncime tipică bloc bară
_SECTION_M = 21.0        # lungime tipică a unei secțiuni (o scară) la bloc bară


def build_massing(raw: dict, form: Optional[str], floors_override: Optional[int] = None) -> Optional[dict]:
    """Parametri pentru o schiță volumetrică (3D) — orientativi, cu proveniența fiecăruia."""
    levels = floors_override or raw.get("niveluri")
    regime_floors = regime_levels(raw.get("regim_inaltime"))
    levels = levels if isinstance(levels, int) and levels > 0 else regime_floors
    if not levels:
        return None
    entrances = raw.get("scari") if isinstance(raw.get("scari"), int) and raw.get("scari") > 0 else None
    dims = project_dimensions(raw.get("proiect"))
    form = form if form in ("bara", "turn", "cub") else None
    assumptions = []
    if dims:
        # dimensiunile din proiect sunt de regulă pe o secțiune (o scară)
        length, depth = dims
        if entrances and entrances > 1 and form != "turn":
            length = round(length * entrances, 1)
            assumptions.append(f"lungime = {dims[0]:g} m × {entrances} scări (din proiect)")
        footprint_src = "proiect"
    elif form in ("turn", "cub"):
        side = 20.0 if form == "turn" else 18.0
        length, depth = side, side
        footprint_src = "estimat"
        assumptions.append(f"amprentă tipică {form}: {side:g} × {side:g} m")
    else:
        n = entrances or 1
        length, depth = round(_SECTION_M * n, 1), _DEPTH_M
        footprint_src = "estimat"
        assumptions.append(f"amprentă estimată: {n} scări × {_SECTION_M:g} m, adâncime {_DEPTH_M:g} m")
    assumptions.append(f"înălțime = {levels} niveluri × {_STOREY_M:g} m")
    units = raw.get("apartamente") if isinstance(raw.get("apartamente"), int) else None
    lived = raw.get("niveluri_locuite") if isinstance(raw.get("niveluri_locuite"), int) else None
    per_floor = round(units / lived) if units and lived else None
    return {
        "form": form or "bara",
        "levels": levels,
        "entrances": entrances or 1,
        "length_m": length,
        "depth_m": depth,
        "height_m": round(levels * _STOREY_M, 1),
        "units_per_floor": per_floor,
        "footprint_source": footprint_src,
        "assumptions": assumptions,
        "disclaimer": "Schiță volumetrică orientativă, nu releveu. Dimensiunile reale pot diferi.",
    }


# ───────────────────── profilul complet ─────────────────────

def build_profile(raw: Optional[dict], plan_urls: Optional[list] = None,
                  proposals: Optional[list] = None, form: Optional[str] = None) -> Optional[dict]:
    if not raw:
        return None
    total = raw.get("apartamente") if isinstance(raw.get("apartamente"), int) else None
    post90 = "post" in _plain(raw.get("era") or "")
    fields = [
        _year(raw),
        _text(raw, "era", "era", "Perioada", "istoric"),
        _text(raw, "proiect", "proiect", "Proiect tip", "constructie",
              "Știi codul proiectului? Apare uneori în cartea tehnică a blocului."),
        _structure(raw),
        _text(raw, "regim_inaltime", "regim", "Regim de înălțime", "constructie",
              "Câte etaje are blocul (ex. P+4, S+P+10)?"),
        _int(raw, "niveluri", "niveluri", "Niveluri", "constructie", "Câte niveluri are blocul, cu parterul?"),
        _int(raw, "niveluri_locuite", "niveluri_locuite", "Niveluri locuite", "constructie"),
        _int(raw, "scari", "scari", "Scări", "constructie", "Câte scări (intrări) are blocul?"),
        _lift(raw),
        _int(raw, "apartamente", "apartamente", "Apartamente", "apartamente",
             "Câte apartamente sunt în tot blocul?"),
        _rooms(raw, total),
        _plans(raw, plan_urls or raw.get("plan_urls") or []),
        _text(raw, "risc_seismic", "risc_seismic", "Risc seismic", "siguranta",
              "Blocul a fost expertizat seismic? În ce clasă de risc e încadrat?"),
    ]
    dims = project_dimensions(raw.get("proiect"))
    if dims:
        fields.append(_field("dimensiuni", "Dimensiuni în plan (proiect)", "constructie",
                             list(dims), "estimat", raw.get("proiect"), None,
                             f"{dims[0]:g} × {dims[1]:g} m pe secțiune"))
    if post90 or raw.get("dezvoltator") or raw.get("finisaje"):
        fields.append(_text(raw, "dezvoltator", "dezvoltator", "Dezvoltator", "istoric"))
        fields.append(_text(raw, "finisaje", "finisaje", "Finisaje la predare", "istoric"))
    details = _strip_html(raw.get("alte_detalii"))
    if details:
        fields.append(_field("alte_detalii", "Alte detalii", "istoric", details,
                             "estimat" if _looks_estimated(details) else "sursa", raw.get("alte_detalii")))
    for key, label, group, hint in RESIDENT_ONLY:
        fields.append(_field(key, label, group, None, "de_completat", None, hint))

    community = community_layer(proposals or [])
    for f in fields:
        c = community.get(f["key"])
        if c:
            f["community"] = c
        f["proposable"] = f["key"] in PROPOSABLE
        if f["proposable"]:
            spec = PROPOSABLE[f["key"]]
            f["input"] = ({"type": "int", "min": spec["min"], "max": spec["max"]} if spec["type"] == "int"
                          else {"type": "enum", "values": spec["values"]})

    counted = [f for f in fields if f["key"] not in ("alte_detalii", "niveluri_locuite")]
    def _done(f):
        return f["status"] in ("sursa", "estimat", "partial") or \
            (f.get("community") or {}).get("status") == "confirmat_de_vecini"
    done = sum(1 for f in counted if _done(f))
    certain = sum(1 for f in counted if f["status"] == "sursa" or
                  (f.get("community") or {}).get("status") == "confirmat_de_vecini")
    to_help = [f["key"] for f in counted
               if f.get("proposable") and (f["status"] in ("de_completat", "estimat", "partial"))
               and (f.get("community") or {}).get("status") != "confirmat_de_vecini"]
    floors_override = None
    cn = (community.get("niveluri") or {})
    if cn.get("status") == "confirmat_de_vecini":
        floors_override = cn.get("value")
    # Bloc fără date de sursă (ex. adăugat de locatari): volumetria pornește și din propuneri neconfirmate.
    mraw = dict(raw)
    if cn and not floors_override and not isinstance(raw.get("niveluri"), int) \
            and not regime_levels(raw.get("regim_inaltime")):
        floors_override = cn.get("value")
    # clădirea de pe hartă: confirmată de vecini sau propusă fără dezacord
    cp = community.get("pozitie_cladire") or {}
    map_point = ({"value": cp["value"], "status": cp["status"]}
                 if cp and (cp["status"] == "confirmat_de_vecini" or not cp["disagreement"]) else None)
    cs = community.get("scari") or {}
    if cs and (cs.get("status") == "confirmat_de_vecini" or not isinstance(raw.get("scari"), int)):
        mraw["scari"] = cs.get("value")
    return {
        "version": PROFILE_VERSION,
        "fields": fields,
        "completeness": {"filled": done, "certain": certain, "total": len(counted),
                         "percent": round(100 * done / len(counted)) if counted else 0},
        "help_wanted": to_help,
        "massing": build_massing(mraw, form, floors_override),
        "map_point": map_point,
        "attribution": "Date de bază: baza de referință PropManage. Completări: locatarii blocului.",
    }
