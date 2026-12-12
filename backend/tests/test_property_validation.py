"""Validarea PropertyIn: fără nume/adresă goale (test unitar, fără bază de date)."""
import pytest
from pydantic import ValidationError

from models import PropertyIn, PropertyUpdateIn


def _ok(**kw):
    base = dict(name="Apartament Cluj", address="Cluj-Napoca", type="apartment", surface=50, rooms=2)
    base.update(kw)
    return PropertyIn(**base)


def test_valid_property_is_trimmed():
    p = _ok(name="  Apartament   Cluj ", address=" Cluj ")
    assert p.name == "Apartament Cluj"
    assert p.address == "Cluj"


@pytest.mark.parametrize("field,value", [("name", ""), ("name", "   "), ("address", ""), ("address", "ab"), ("type", " ")])
def test_empty_text_rejected(field, value):
    with pytest.raises(ValidationError):
        _ok(**{field: value})


@pytest.mark.parametrize("field,value", [("surface", 0), ("surface", -5), ("rooms", -1)])
def test_bad_numbers_rejected(field, value):
    with pytest.raises(ValidationError):
        _ok(**{field: value})


def test_update_allows_partial_but_not_empty():
    assert PropertyUpdateIn(surface=60).name is None
    with pytest.raises(ValidationError):
        PropertyUpdateIn(name=" ")
