"""The request parser and the ranking maths: pure functions, no database."""

from datetime import date, datetime, time
from zoneinfo import ZoneInfo

import pytest

from app.modules.one_short import scoring
from app.modules.one_short.parser import parse

IST = ZoneInfo("Asia/Kolkata")
NOW = datetime(2026, 12, 21, 18, 0, tzinfo=IST)  # Monday 21 Dec 2026, 6 PM IST


def test_the_sample_sentence() -> None:
    d = parse("Need 1 fast bowler tomorrow at 7 AM, Sector 150 Noida, ₹650 per player.", NOW)
    assert (d.count, d.role, d.role_detail, d.role_label) == (1, "bowler", "fast", "Fast bowler")
    assert d.start_at == datetime(2026, 12, 22, 7, 0, tzinfo=IST)
    assert (d.fee_paise, d.fee_basis) == (65000, "per_player")
    assert (d.place, d.city) == ("Sector 150", "Noida")  # 150 is part of the place, never a count
    assert d.unclear == []


@pytest.mark.parametrize(
    ("text", "role", "detail"),
    [
        ("need a pacer", "bowler", "fast"),
        ("1 seamer please", "bowler", "fast"),
        ("looking for a spinner", "bowler", "spin"),
        ("one leg spinner", "bowler", "spin"),
        ("need a keeper", "wicketkeeper", None),
        ("wicket keeper needed", "wicketkeeper", None),
        ("2 batters", "batsman", None),
        ("a batsman", "batsman", None),
        ("need an all-rounder", "all_rounder", None),
        ("allrounder wanted", "all_rounder", None),
        ("one bowler", "bowler", None),
    ],
)
def test_role_words(text: str, role: str, detail: str | None) -> None:
    d = parse(text, NOW)
    assert (d.role, d.role_detail) == (role, detail)


def test_counts_are_only_read_next_to_a_role_or_players() -> None:
    assert parse("2 spinners at Sector 62", NOW).count == 2
    assert parse("want two more players in Sector 18", NOW).count == 2
    assert parse("one short for Sunday", NOW).count == 1
    assert parse("bowler at Sector 150 Noida", NOW).count is None
    assert parse("keeper, Block 22, 7 pm", NOW).count is None


def test_dates_and_times_in_the_match_timezone() -> None:
    assert parse("bowler today 9pm", NOW).start_at == datetime(2026, 12, 21, 21, 0, tzinfo=IST)
    assert parse("bowler day after tomorrow 6:30 am", NOW).start_at == datetime(2026, 12, 23, 6, 30, tzinfo=IST)
    assert parse("bowler saturday 4.30pm", NOW).start_at == datetime(2026, 12, 26, 16, 30, tzinfo=IST)
    assert parse("bowler 2 Jan 07:00", NOW).start_at == datetime(2027, 1, 2, 7, 0, tzinfo=IST)  # next year
    assert parse("bowler 7 am", NOW).start_at == datetime(2026, 12, 22, 7, 0, tzinfo=IST)  # next 7 AM
    late = datetime(2026, 12, 21, 23, 30, tzinfo=ZoneInfo("UTC"))  # already 22 Dec, 5 AM in India
    assert parse("bowler tomorrow 7 am", late).on == date(2026, 12, 23)


def test_unclear_things_are_reported_not_guessed() -> None:
    d = parse("need a keeper at 7 in Indirapuram", NOW)
    assert d.at is None and d.start_at is None and "time_am_pm" in d.unclear
    d = parse("one short for sunday morning", NOW)
    assert d.on == date(2026, 12, 27) and d.at is None and "time_exact" in d.unclear and d.place is None


def test_unknown_fee_is_not_free() -> None:
    assert parse("need a bowler tomorrow 7 am", NOW).fee_paise is None
    assert parse("need a bowler tomorrow 7 am, free", NOW).fee_paise == 0
    assert parse("bowler Rs 500 each", NOW).fee_paise == 50000
    assert parse("two players 22 Dec 19:00 near DLF Phase 3 Gurugram 400/- per head", NOW).fee_paise == 40000
    assert parse("bowler ₹1,200 total", NOW).fee_basis == "total"


def test_nonsense_still_gives_a_draft() -> None:
    d = parse("asdf ??? !!!", NOW)
    assert d.role is None and d.count is None and d.start_at is None and d.fee_paise is None
    assert parse("", NOW).role is None
    assert parse("x" * 5000, NOW).text == "x" * 300
    assert parse("bowler 31 feb 7 am", NOW).at == time(7, 0)  # an impossible date is flagged, not a crash


def _s(**kw: object) -> dict[str, float]:
    base: dict[str, object] = {
        "role_fit": "primary",
        "detail": None,
        "bowling_style": None,
        "reliability": None,
        "matches_played": 0,
        "distance_m": 3000.0,
        "radius_m": 10000.0,
        "verified_rating": None,
        "recent_attended": None,
        "has_history": False,
        "feedback_avg": None,
        "feedback_count": 0,
    }
    return scoring.signals(**{**base, **kw})  # type: ignore[arg-type]


def test_weights_and_neutral_values() -> None:
    assert sum(scoring.WEIGHTS.values()) == pytest.approx(1.0)
    s = _s()
    assert s == {"role": 1.0, "reliability": 0.5, "proximity": 0.7, "performance": 0.5, "form": 0.5, "feedback": 0.5}
    assert scoring.total(s) == pytest.approx(0.665)  # the worked example in the module's notes
    assert scoring.total(_s(distance_m=9000.0)) == pytest.approx(0.545)
    assert scoring.total(_s(role_fit="secondary")) == pytest.approx(0.565)


def test_signals_stay_between_zero_and_one() -> None:
    s = _s(
        reliability=250,
        matches_played=40,
        distance_m=50000.0,
        verified_rating=9999,
        recent_attended=40,
        has_history=True,
        feedback_avg=5,
        feedback_count=100,
    )
    assert all(0 <= v <= 1 for v in s.values())
    assert s["proximity"] == 0.0 and s["performance"] == 1.0 and s["form"] == 1.0


def test_sparse_history_is_pulled_to_the_middle() -> None:
    assert _s(reliability=100, matches_played=1)["reliability"] == pytest.approx((1 + 2.5) / 6)
    assert _s(reliability=100, matches_played=45)["reliability"] == pytest.approx(0.95)
    assert _s(detail="fast", bowling_style="off_spin")["role"] == pytest.approx(0.7)
    assert _s(detail="fast", bowling_style="right_arm_fast")["role"] == 1.0
    assert _s(detail="fast", bowling_style=None)["role"] == 1.0  # an unstated style is not penalised
