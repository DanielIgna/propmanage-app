"""Nume pe înțeles pentru blocuri + URL-uri citibile (SEO).

Numele din baza de referință („Bloc număr necunoscut”, „Fără nume”, „Bloc A1”) nu spun nimic
unui om. Afișăm adresa (stradă + număr), eticheta blocului doar când e reală (A1, M3)
și cartierul + orașul. Fără scară / apartament (date private).
"""
import re
import unicodedata

# etichete de epocă / formă / tipologie pe limba oamenilor
ERA_PHRASE = {
    "comunist 1950-1969": "construit între 1950 și 1969",
    "comunist 1968-1979": "construit între 1968 și 1979",
    "comunist 1977-1990": "construit între 1977 și 1990",
    "post-1990": "construit după 1990",
    "interbelic/antebelic": "construit înainte de 1945",
}
ERA_YEARS = {
    "comunist 1950-1969": "1950–1969", "comunist 1968-1979": "1968–1979",
    "comunist 1977-1990": "1977–1990", "post-1990": "după 1990",
    "interbelic/antebelic": "înainte de 1945",
}
FORM_PHRASE = {
    "bara": "bloc lung, cu mai multe scări",
    "turn": "bloc-turn, cu o singură scară",
    "drept": "bloc dreptunghiular",
    "cruce": "bloc în formă de cruce",
    "mixt": "bloc cu formă combinată",
}
TYP_PHRASE = {
    "C1": "bloc din panouri prefabricate, P+4",
    "C4": "bloc înalt, P+10 sau mai mult",
}

_GENERIC = {"", "-", "bloc", "fara nume", "bloc numar necunoscut", "bloc fara numar", "necunoscut"}
_LABEL_RX = re.compile(r"^bloc\s+([a-z]{0,3}\s?-?\s?\d{0,3}[a-z]?)$", re.I)
_NR_RX = re.compile(r"^(?P<street>.+?)[\s,]+(?:nr\.?|numărul|numarul)\s*(?P<nr>\d+\s?[a-z]?)?\b", re.I)
_TRAIL_NR_RX = re.compile(r"^(?P<street>\D+?)\s+(?P<nr>\d+\s?[a-z]?)\b", re.I)


def _plain(s) -> str:
    s = unicodedata.normalize("NFKD", str(s or ""))
    return "".join(c for c in s if not unicodedata.combining(c)).lower().strip()


def slugify(s) -> str:
    return re.sub(r"[^a-z0-9]+", "-", _plain(s)).strip("-")


def era_phrase(era) -> str | None:
    return ERA_PHRASE.get(_plain(era)) if era else None


def era_years(era) -> str | None:
    return ERA_YEARS.get(_plain(era)) if era else None


def block_label(name) -> str | None:
    """„Bloc A1” → „A1”; nume generice → None."""
    n = (name or "").strip()
    if _plain(n) in _GENERIC:
        return None
    m = _LABEL_RX.match(n)
    if m and re.search(r"[A-Za-z0-9]", m.group(1)):
        return m.group(1).replace(" ", "").upper()
    return None


def street_and_number(address) -> tuple[str | None, str | None]:
    """„Aleea Muscel nr. 19, Cluj-Napoca, Cluj” → („Aleea Muscel”, „19”). Scara/apartamentul se ignoră."""
    first = (address or "").split(",")[0].strip()
    if not first:
        return None, None
    m = _NR_RX.match(first) or _TRAIL_NR_RX.match(first)
    street, nr = (m.group("street"), m.group("nr")) if m else (first, None)
    street = re.sub(r"\s+", " ", street or "").strip(" .,-")
    if not street or "?" in street or len(street) < 3 or re.search(r"\b(sc|ap)\b", street, re.I):
        street = None
    nr = re.sub(r"\s+", "", nr).upper() if nr else None
    return street, nr


def display_name(b: dict, raw: dict | None = None, floors=None) -> dict:
    """{short, full, place} — ex. short „Aleea Muscel 19, bloc A1”, place „Andrei Mureșanu, Cluj-Napoca”."""
    raw = raw or {}
    ctx = b.get("context") or {}
    city = b.get("city") or raw.get("city")
    nbh = ctx.get("neighborhood") or raw.get("neighborhood")
    street, nr = street_and_number(b.get("address") or raw.get("adresa"))
    label = block_label(b.get("name"))
    if street:
        short = f"{street} {nr}" if nr else street
        if label:
            short += f", bloc {label}"
    else:
        where = nbh or city
        kind = f"Bloc {label}" if label else (f"Bloc P+{floors}" if isinstance(floors, int) and floors > 0 else "Bloc")
        short = f"{kind} din {where}" if where else kind
    place = ", ".join(x for x in (nbh, city) if x and x not in short)
    full = f"{short} · {place}" if place else short
    return {"short": short, "full": full, "place": place or None}


def block_path(b: dict, raw: dict | None = None, names: dict | None = None) -> str:
    """URL public citibil: /blocuri/bloc/aleea-muscel-19-bloc-a1-andrei-muresanu-cluj-napoca-<id>."""
    names = names or display_name(b, raw)
    words = slugify(f"{names['short']} {names['place'] or ''}")[:90].strip("-")
    return f"/blocuri/bloc/{words + '-' if words else ''}{b['_id']}"


def id_from_path_slug(slug: str) -> str | None:
    m = re.search(r"([0-9a-f]{24})$", slug or "")
    return m.group(1) if m else None
