"""Poze ale blocului trimise de locatari — prelucrare pură (fără DB, fără rețea).

Fiecare poză e decodată și re-encodată ca JPEG nou: metadatele (EXIF cu GPS, model de telefon,
dată, XMP, ICC) nu ajung niciodată în stocare. Orientarea din EXIF se aplică pe pixeli înainte.
Se păstrează două variante mici (egress mic): imaginea de afișat și miniatura pentru galerie.
"""
import io

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024   # fișierul trimis
MAX_PIXELS = 40_000_000               # protecție la imagini-bombă
FULL_EDGE = 1600
THUMB_EDGE = 480
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "MPO"}  # MPO = JPEG de pe unele telefoane

KINDS = {
    "fatada": "Fațadă",
    "intrare": "Intrare / scară",
    "casa_scarii": "Casa scării",
    "lift": "Lift",
    "subsol": "Subsol / instalații",
    "acoperis": "Acoperiș / terasă",
    "curte": "Curte / parcare",
    "lucrari": "Lucrări / renovare",
    "alt": "Altceva",
}

MAX_PER_USER_PER_BUILDING = 12
MAX_PENDING_PER_USER = 6
CAPTION_MAX = 140


class PhotoError(ValueError):
    pass


def _encode(img: Image.Image, edge: int, quality: int) -> tuple[bytes, int, int]:
    im = img.copy()
    im.thumbnail((edge, edge), Image.LANCZOS)
    out = io.BytesIO()
    # imagine nouă, fără exif/icc/xmp: Pillow scrie doar ce primește explicit
    im.save(out, "JPEG", quality=quality, optimize=True, progressive=True)
    return out.getvalue(), im.width, im.height


def sanitize(data: bytes) -> dict:
    """bytes trimiși → {full, thumb, width, height}. Ridică PhotoError cu mesaj pentru utilizator."""
    if not data:
        raise PhotoError("Fișierul e gol.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise PhotoError("Poza e prea mare (maxim 10 MB).")
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        probe = Image.open(io.BytesIO(data))
        fmt = probe.format
        probe.verify()
        img = Image.open(io.BytesIO(data))
        if img.width * img.height > MAX_PIXELS:
            raise PhotoError("Poza are prea mulți pixeli.")
        img.load()
    except PhotoError:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError, ValueError):
        raise PhotoError("Fișierul nu e o poză validă (JPG, PNG sau WEBP).") from None
    if fmt not in ALLOWED_FORMATS:
        raise PhotoError("Format neacceptat. Trimite JPG, PNG sau WEBP.")
    if min(img.width, img.height) < 200:
        raise PhotoError("Poza e prea mică (minim 200 px pe latura scurtă).")
    img = ImageOps.exif_transpose(img)  # rotația din EXIF trece în pixeli; EXIF-ul nu se mai scrie
    if img.mode not in ("RGB", "L"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        rgba = img.convert("RGBA")
        bg.paste(rgba, mask=rgba.split()[-1])
        img = bg
    elif img.mode == "L":
        img = img.convert("RGB")
    full, w, h = _encode(img, FULL_EDGE, 82)
    thumb, _, _ = _encode(img, THUMB_EDGE, 75)
    return {"full": full, "thumb": thumb, "width": w, "height": h}


def clean_meta(kind: str | None, caption: str | None) -> tuple[str, str | None]:
    k = (kind or "alt").strip()
    if k not in KINDS:
        raise PhotoError("Tip de poză necunoscut.")
    c = " ".join((caption or "").split())[:CAPTION_MAX] or None
    return k, c


def public_photo(p: dict) -> dict:
    """Ce se vede public: fără cine a trimis-o, fără ora exactă."""
    pid = str(p["_id"])
    return {
        "id": pid, "kind": p.get("kind"), "kind_label": KINDS.get(p.get("kind"), "Altceva"),
        "caption": p.get("caption"), "width": p.get("width"), "height": p.get("height"),
        "month": (p.get("created_at") or "")[:7] or None,
        "url": f"/api/public/building-photos/{pid}.jpg",
        "thumb_url": f"/api/public/building-photos/{pid}.jpg?size=thumb",
    }
