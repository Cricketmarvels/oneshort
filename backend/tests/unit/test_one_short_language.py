"""Reading requests that name several kinds of player, Hinglish, parts of the day and a search distance."""

from datetime import date, datetime, time
from zoneinfo import ZoneInfo

import pytest

from app.modules.one_short.parser import parse, phrase, rewrite

IST = ZoneInfo("Asia/Kolkata")
NOW = datetime(2026, 12, 24, 11, 30, tzinfo=IST)  # Thursday 24 Dec 2026, 11:30 AM IST


def needs(text: str) -> list[tuple[str, str | None, int]]:
    return [(n.role, n.detail, n.count) for n in parse(text, NOW).needs]


@pytest.mark.parametrize(
    ("text", "want"),
    [
        ("I need 1 fast bowler and 1 keeper.", [("bowler", "fast", 1), ("wicketkeeper", None, 1)]),
        ("Need 2 batters and 1 wicketkeeper.", [("batsman", None, 2), ("wicketkeeper", None, 1)]),
        (
            "need 3 bowlers, 1 wk, an allrounder",
            [("bowler", None, 3), ("wicketkeeper", None, 1), ("all_rounder", None, 1)],
        ),
        ("need a keeper batsman and two pacers", [("wicketkeeper", None, 1), ("bowler", "fast", 2)]),  # one keeper
        ("1 bowler and 1 more bowler", [("bowler", None, 2)]),  # the same kind twice is added up
        ("Need 1 batter", [("batsman", None, 1)]),
        ("Looking for a left-arm spinner for tomorrow.", [("bowler", "spin", 1)]),
        ("Need 2 players within 15 km for a 7 AM match.", []),  # no role named: the captain is asked
    ],
)
def test_several_kinds_of_player_are_all_kept(text: str, want: list[tuple[str, str | None, int]]) -> None:
    assert needs(text) == want


def test_the_brief_sentence() -> None:
    d = parse("Need 1 fast bowler and 1 keeper for Sunday morning at Sector 150 Noida, ₹650 per player.", NOW)
    assert needs(d.text) == [("bowler", "fast", 1), ("wicketkeeper", None, 1)]
    assert d.count == 2
    assert d.on == date(2026, 12, 27) and d.at is None and d.day_part == "morning"
    assert d.unclear == ["time_exact"]  # "morning" names no hour: nothing is made up
    assert (d.place, d.city) == ("Sector 150", "Noida")
    assert (d.fee_paise, d.fee_basis) == (65_000, "per_player")
    # a city after a comma is still the city
    d = parse("Need 1 all-rounder at Sector 150, Noida, ₹650", NOW)
    assert (d.place, d.city, d.fee_paise, d.fee_basis) == ("Sector 150", "Noida", 65_000, None)


def test_counts_distance_and_money_never_swap() -> None:
    d = parse("Need 2 players within 15 km for a 7 AM match.", NOW)
    assert (d.count, d.radius_km, d.at) == (2, 15, time(7, 0))
    d = parse("Need 1 batter after 7 AM, fee ₹600.", NOW)
    assert (needs(d.text), d.at, d.fee_paise, d.radius_km) == ([("batsman", None, 1)], time(7, 0), 60_000, None)
    assert parse("need a bowler", NOW).radius_km is None and parse("need a bowler", NOW).day_part is None


def test_part_of_the_day_settles_a_bare_hour_only_when_it_can() -> None:
    assert parse("keeper tomorrow morning at 7", NOW).at == time(7, 0)
    assert parse("keeper tomorrow evening at 5", NOW).at == time(17, 0)
    assert parse("keeper tomorrow afternoon at 2", NOW).at == time(14, 0)
    assert parse("keeper tonight at 8", NOW).at == time(20, 0)
    d = parse("keeper tomorrow at 7", NOW)  # no part of the day: still asked, never guessed
    assert d.at is None and d.unclear == ["time_am_pm"]
    d = parse("keeper tomorrow night at 2", NOW)  # 2 at night could be either side of midnight
    assert d.at is None and "time_am_pm" in d.unclear


@pytest.mark.parametrize(
    ("text", "want", "on", "at"),
    [
        ("Kal subah 7 baje ek fast bowler chahiye.", [("bowler", "fast", 1)], date(2026, 12, 25), time(7, 0)),
        ("Sunday ke liye 2 batsman chahiye.", [("batsman", None, 2)], date(2026, 12, 27), None),
        ("Ek wicketkeeper aur ek spinner chahiye.", [("wicketkeeper", None, 1), ("bowler", "spin", 1)], None, None),
        ("Ek left arm spinner chahiye.", [("bowler", "spin", 1)], None, None),
        ("aaj shaam 5 baje do bowler chahiye", [("bowler", None, 2)], date(2026, 12, 24), time(17, 0)),
        ("teen batsman aur ek keeper chahiye", [("batsman", None, 3), ("wicketkeeper", None, 1)], None, None),
    ],
)
def test_hinglish_requests(
    text: str, want: list[tuple[str, str | None, int]], on: date | None, at: time | None
) -> None:
    d = parse(text, NOW)
    assert needs(text) == want
    assert (d.on, d.at) == (on, at)
    assert d.place is None  # "chahiye", "ke liye", "aur" are not a ground


def test_hinglish_that_needs_the_captain_to_confirm() -> None:
    d = parse("Kal subah 7 baje ek fast bowler chahiye.", NOW)
    assert d.unclear == ["kal"]  # "kal" is also yesterday: read as tomorrow, and said so
    d = parse("Kal ke match ke liye 2 player short hain.", NOW)
    assert (d.count, d.role, d.on, d.unclear) == (2, None, date(2026, 12, 25), ["kal"])
    d = parse("Sector 150 Noida mein ₹650 ka match hai.", NOW)
    assert (d.place, d.city, d.fee_paise, d.role) == ("Sector 150", "Noida", 65_000, None)
    d = parse("7 baje ek keeper", NOW)
    assert d.at is None and d.unclear == ["time_am_pm"]
    assert parse("Ek left arm spinner chahiye.", NOW).unclear == ["bowling_arm"]  # read, not used to choose
    # "do" is two only right before a player; in an English sentence it is just a word
    assert needs("what do we need, a bowler") == [("bowler", None, 1)]


def test_phrase() -> None:
    assert phrase([("bowler", "fast", 1)]) == "1 fast bowler"
    assert phrase([("batsman", None, 1), ("bowler", None, 2)]) == "1 batter and 2 bowlers"
    assert (
        phrase([("wicketkeeper", None, 1), ("all_rounder", None, 2), ("bowler", "spin", 1)])
        == "1 keeper, 2 all-rounders and 1 spinner"
    )
    assert phrase([]) == ""


def test_rewrite_changes_the_players_and_nothing_else() -> None:
    one, two = ("batsman", None, 1), ("bowler", None, 1)
    assert rewrite("", [one], NOW) == "Need 1 batter."
    assert rewrite("Need 1 batter.", [one, two], NOW) == "Need 1 batter and 1 bowler."
    assert rewrite("Need 1 batter and 1 bowler.", [one, ("bowler", None, 2)], NOW) == "Need 1 batter and 2 bowlers."
    # the time and the fee the captain typed stay exactly as typed
    assert rewrite("Need 1 batter after 7 AM, fee ₹600.", [one, two], NOW) == (
        "Need 1 batter and 1 bowler after 7 AM, fee ₹600."
    )
    assert rewrite("Ek wicketkeeper aur ek spinner chahiye", [("wicketkeeper", None, 2)], NOW) == "2 keepers chahiye"
    # the result reads back as what was asked for
    assert needs(rewrite("Need 1 batter after 7 AM, fee ₹600.", [one, ("bowler", "fast", 2)], NOW) or "") == [
        one,
        ("bowler", "fast", 2),
    ]
    # no player named, or named in two separate places: the sentence is left alone
    assert rewrite("someone tomorrow at 7 pm", [one], NOW) is None
    assert rewrite("a keeper for sunday, also bring a bowler", [one], NOW) is None
    # taking the last player away empties a sentence that said nothing else, and keeps one that did
    assert rewrite("Need 1 batter.", [], NOW) == ""
    assert rewrite("Need 1 batter tomorrow at 7 pm", [], NOW) is None


def test_number_words_up_to_a_full_side_and_fees_need_a_currency() -> None:
    d = parse("need seven bowlers and eleven batters, 500 rupees total", NOW)
    assert [(n.role, n.count) for n in d.needs] == [("bowler", 7), ("batsman", 11)]
    assert (d.fee_paise, d.fee_basis) == (50000, "total")
    # a bare number is not taken for a fee, and an unknown number word is not taken for a count
    bare = parse("need a bowler, fee 500 per head", NOW)
    assert bare.fee_paise is None and [(n.role, n.count) for n in bare.needs] == [("bowler", 1)]


@pytest.mark.parametrize(
    ("text", "want", "day", "part"),
    [
        ("कल सुबह एक फास्ट बॉलर चाहिए", [("bowler", "fast", 1)], date(2026, 12, 25), "morning"),
        ("आज शाम दो बल्लेबाज चाहिए", [("batsman", None, 2)], date(2026, 12, 24), "evening"),
        ("मुझे एक कीपर और एक ऑलराउंडर चाहिए", [("wicketkeeper", None, 1), ("all_rounder", None, 1)], None, None),
        ("रविवार को १ तेज गेंदबाज चाहिए 10 किलोमीटर के अंदर", [("bowler", "fast", 1)], date(2026, 12, 27), None),
    ],
)
def test_spoken_hindi_in_hindi_script(
    text: str, want: list[tuple[str, str | None, int]], day: date | None, part: str | None
) -> None:
    d = parse(text, NOW)
    assert [(n.role, n.detail, n.count) for n in d.needs] == want
    assert d.on == day and d.day_part == part
    assert d.text == text  # what was said is kept as said
    assert rewrite(text, [("bowler", None, 2)], NOW) is None  # and never rewritten in English words


def test_hindi_script_the_reader_does_not_know_is_not_guessed() -> None:
    d = parse("मैदान पर कोई अच्छा आदमी भेजो", NOW)
    assert d.needs == [] and d.on is None and d.count is None
    assert parse("रविवार को १ तेज गेंदबाज चाहिए 10 किलोमीटर के अंदर", NOW).radius_km == 10
