"""Nume pe înțeles + URL citibil pentru blocuri.
Rulare: ./venv/bin/python -m pytest tests/test_block_naming.py -q --noconftest -p no:cacheprovider
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from block_naming import display_name, block_path, block_label, street_and_number, id_from_path_slug, era_phrase  # noqa: E402

ID = "65a1b2c3d4e5f60718293a4b"


def _b(name, address, nbh="Gheorgheni", city="Cluj-Napoca"):
    return {"_id": ID, "name": name, "address": address, "city": city, "context": {"neighborhood": nbh}}


def test_address_and_real_label():
    n = display_name(_b("Bloc A1", "Aleea Muscel nr. 19, Cluj-Napoca, Cluj"))
    assert n["short"] == "Aleea Muscel 19, bloc A1"
    assert n["full"] == "Aleea Muscel 19, bloc A1 · Gheorgheni, Cluj-Napoca"


def test_generic_names_are_dropped():
    for name in ("Bloc număr necunoscut", "Fără nume", "Bloc fără număr", None):
        assert block_label(name) is None
    assert display_name(_b("Fără nume", "Calea Florești nr. 2, Cluj-Napoca"))["short"] == "Calea Florești 2"


def test_unknown_street_falls_back_to_neighborhood():
    assert display_name(_b("Bloc A2", "Strada ?? nr. 10, Cluj-Napoca"))["short"] == "Bloc A2 din Gheorgheni"
    assert display_name(_b("Fără nume", None, nbh=None))["short"] == "Bloc din Cluj-Napoca"
    assert street_and_number("Aleea Muscel nr. ?, Cluj")[1] is None


def test_staircase_and_apartment_are_not_published():
    street, nr = street_and_number("Aleea Negoiu nr 8D sc 2 ap 25")
    assert (street, nr) == ("Aleea Negoiu", "8D")
    assert "ap" not in display_name(_b("Negoiu 8 D sc 2", "Aleea Negoiu nr 8D sc 2 ap 25"))["short"]


def test_readable_url_round_trips_to_id():
    p = block_path(_b("Bloc A1", "Aleea Muscel nr. 19, Cluj-Napoca"))
    assert p == f"/blocuri/bloc/aleea-muscel-19-bloc-a1-gheorgheni-cluj-napoca-{ID}"
    assert id_from_path_slug(p.rsplit("/", 1)[1]) == ID


def test_era_in_plain_words():
    assert era_phrase("comunist 1977-1990") == "construit între 1977 și 1990"
    assert era_phrase("Post-1990") == "construit după 1990"
