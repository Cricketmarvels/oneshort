"""Password rule: 8+ characters with an uppercase letter, a lowercase letter, a digit and a special character."""

import pytest
from pydantic import BaseModel, ValidationError

from app.common.validators import Password, StrongPassword


class _M(BaseModel):
    a: Password
    b: StrongPassword


@pytest.mark.parametrize("pw", ["Abcdef1!", "Str0ngPassw0rd!", "Xy9#abcd", "Correct-Horse-9"])
def test_accepts_passwords_with_all_four_kinds(pw: str) -> None:
    assert _M(a=pw, b=pw).a == pw


@pytest.mark.parametrize(
    "pw",
    ["Ab1!xyz", "abcdef1!", "ABCDEF1!", "Abcdefg!", "Abcdefg1", "Abcdef1 ", "password", "12345678"],
    ids=["too-short", "no-upper", "no-lower", "no-digit", "no-special", "space-is-not-special", "word", "digits"],
)
def test_rejects_passwords_missing_a_kind(pw: str) -> None:
    with pytest.raises(ValidationError):
        _M(a=pw, b="Abcdef1!")
    with pytest.raises(ValidationError):
        _M(a="Abcdef1!", b=pw)
