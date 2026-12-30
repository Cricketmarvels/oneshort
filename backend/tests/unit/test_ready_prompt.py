"""The "Ready to play?" question: every rule is a pure function of its inputs."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import ReadyWeights
from app.modules.availability import prompt as engine
from app.modules.availability.overlap import merge_spans, subtract_spans
from app.modules.discovery.ranking import Candidate, WeightedRanker, reason_for

IST = ZoneInfo("Asia/Kolkata")


def at(y: int, m: int, d: int, h: int = 10, tz: ZoneInfo = IST) -> datetime:
    return datetime(y, m, d, h, tzinfo=tz)


def ask(now: datetime, **kw: object) -> engine.Prompt | None:
    return engine.decide(engine.Context(now=now, tz=kw.pop("tz", IST), **kw))  # type: ignore[arg-type]


# 2027-01-06 is a Wednesday; the weekend is Sat 9 and Sun 10 January.
def test_midweek_asks_about_the_weekend_with_three_choices() -> None:
    q = ask(at(2027, 1, 6))
    assert q and q.kind == "weekend" and q.title == "Up for a game this weekend?"
    assert [(o.label, o.dates) for o in q.options] == [
        ("Sat", [date(2027, 1, 9)]),
        ("Sun", [date(2027, 1, 10)]),
        ("Both days", [date(2027, 1, 9), date(2027, 1, 10)]),
    ]
    assert q.body == "Let nearby captains know you're available." and q.demand_count is None


def test_friday_labels_saturday_as_tomorrow() -> None:
    q = ask(at(2027, 1, 8))
    assert q and [o.label for o in q.options] == ["Tomorrow", "Sun", "Both days"]


def test_saturday_morning_offers_today_and_tomorrow_and_evening_only_tomorrow() -> None:
    q = ask(at(2027, 1, 9, 9))
    assert q and [o.label for o in q.options] == ["Today", "Tomorrow", "Both days"]
    late = ask(at(2027, 1, 9, 20))
    assert late and late.kind == "day" and late.title == "Up for a game tomorrow?"
    assert late.options[0].dates == [date(2027, 1, 10)]


def test_sunday_asks_about_today_only_and_goes_quiet_in_the_evening() -> None:
    q = ask(at(2027, 1, 10, 8))
    assert q and q.title == "Free to play today?" and q.options[0].dates == [date(2027, 1, 10)]
    assert ask(at(2027, 1, 10, 19)) is None  # never offers a day that is over, and not next weekend yet


def test_days_already_covered_are_not_asked_again() -> None:
    q = ask(at(2027, 1, 6), busy_days={date(2027, 1, 9)})
    assert q and q.kind == "day" and q.title == "Up for a game this Sunday?"
    assert ask(at(2027, 1, 6), busy_days={date(2027, 1, 9), date(2027, 1, 10)}) is None


def test_snooze_silences_the_card_until_it_ends() -> None:
    now = at(2027, 1, 6)
    assert ask(now, snooze_until=now + timedelta(minutes=1)) is None
    assert ask(now, snooze_until=now - timedelta(minutes=1)) is not None


def test_real_demand_today_comes_first_and_is_counted_exactly() -> None:
    now = at(2027, 1, 6)
    q = ask(now, demand={date(2027, 1, 6): 2, date(2027, 1, 7): 1, date(2027, 1, 9): 5})
    assert q and q.kind == "demand" and q.demand_count == 3
    assert q.title == "3 teams near you need a player today or tomorrow"
    assert [o.dates for o in q.options] == [[date(2027, 1, 6)], [date(2027, 1, 7)]]
    one = ask(now, demand={date(2027, 1, 7): 1})
    assert one and one.title == "1 team near you needs a player tomorrow"


def test_demand_is_never_claimed_when_there_is_none_or_it_is_unknown() -> None:
    now = at(2027, 1, 6)
    zero = ask(now, demand={})
    assert zero and zero.kind == "weekend" and zero.demand_count == 0 and "looking" not in zero.body
    unknown = ask(now, demand=None)
    assert unknown and unknown.demand_count is None and "looking" not in unknown.body
    some = ask(now, demand={date(2027, 1, 10): 2})
    assert some and some.demand_count == 2 and some.body == "2 teams near you are looking for players."


def test_demand_on_a_busy_day_does_not_trigger_the_question() -> None:
    q = ask(at(2027, 1, 6), demand={date(2027, 1, 6): 4}, busy_days={date(2027, 1, 6)})
    assert q and q.kind == "weekend"


def test_a_long_gap_changes_the_wording_only_past_the_limit() -> None:
    now = at(2027, 1, 6)
    assert "been a while" in ask(now, inactive_days=21).body  # type: ignore[union-attr]
    assert "been a while" not in ask(now, inactive_days=20).body  # type: ignore[union-attr]
    assert "been a while" not in ask(now, inactive_days=None).body  # type: ignore[union-attr]


def test_called_off_match_asks_before_anything_else_and_never_about_the_past() -> None:
    now = at(2027, 1, 6)
    q = ask(now, released=[date(2027, 1, 9)], demand={date(2027, 1, 6): 3})
    assert q and q.kind == "released" and q.title == "Still free on Saturday?"
    assert "stays off" in q.body
    assert ask(now, released=[date(2027, 1, 5)]).kind == "weekend"  # type: ignore[union-attr]


def test_the_day_is_the_players_own_not_the_servers() -> None:
    # 20:30 UTC on Friday is already Saturday 02:00 in India, but still Friday afternoon in New York.
    now = datetime(2027, 1, 8, 20, 30, tzinfo=UTC)
    india = ask(now, tz=IST)
    assert india and [o.label for o in india.options] == ["Today", "Tomorrow", "Both days"]
    ny = ask(now, tz=ZoneInfo("America/New_York"))
    assert ny and [o.label for o in ny.options] == ["Tomorrow", "Sun", "Both days"]


def test_unknown_timezone_falls_back_to_india() -> None:
    assert engine.zone("Mars/Olympus").key == "Asia/Kolkata"
    assert engine.zone(None).key == "Asia/Kolkata"
    assert engine.zone("Europe/London").key == "Europe/London"


def test_dismissal_lengths() -> None:
    now = at(2027, 1, 6, 15)  # Wednesday 3 PM
    assert engine.snooze_until("later", now, IST) == now + timedelta(hours=24)
    assert engine.snooze_until("close", now, IST) == now + timedelta(hours=72)
    assert engine.snooze_until("not_this_week", now, IST) == at(2027, 1, 11, 0)  # Monday morning
    sunday = at(2027, 1, 10, 23)
    assert engine.snooze_until("not_this_week", sunday, IST) == at(2027, 1, 11, 0)
    cfg = engine.PromptConfig(later_hours=6)
    assert engine.snooze_until("later", now, IST, cfg) == now + timedelta(hours=6)


def test_cutoff_hour_is_configurable() -> None:
    now = at(2027, 1, 10, 17)
    assert ask(now) is not None
    assert engine.decide(engine.Context(now=now, tz=IST), engine.PromptConfig(same_day_cutoff_hour=16)) is None


def test_merge_and_subtract_spans() -> None:
    t = lambda h: at(2027, 1, 9, h)  # noqa: E731
    assert merge_spans([(t(8), t(12)), (t(5), t(8)), (t(16), t(20))]) == [(t(5), t(12)), (t(16), t(20))]
    assert subtract_spans((t(8), t(16)), [(t(9), t(12))]) == [(t(8), t(9)), (t(12), t(16))]
    assert subtract_spans((t(8), t(16)), [(t(9), t(12))], min_seconds=2 * 3600) == [(t(12), t(16))]
    assert subtract_spans((t(8), t(12)), [(t(7), t(13))]) == []
    assert subtract_spans((t(8), t(12)), []) == [(t(8), t(12))]
    assert subtract_spans((t(8), t(12)), [(t(8), t(9)), (t(11), t(12))]) == [(t(9), t(11))]


def _cand(pid: str, **kw: object) -> Candidate:
    base: dict[str, object] = {"distance_m": 5000, "radius_m": 10000, "coverage": 1.0, "role_match": "primary"}
    return Candidate(player_id=pid, **{**base, **kw})  # type: ignore[arg-type]


def test_ready_ranking_follows_the_configured_weights() -> None:
    ranker = WeightedRanker(ReadyWeights(), name="ready-v1")
    assert ranker.name == "ready-v1"
    assert {k: round(v, 2) for k, v in ranker.weights.items()} == {
        "role": 0.30,
        "proximity": 0.25,
        "availability": 0.20,
        "freshness": 0.15,
        "reliability": 0.10,
    }
    role = _cand("role", role_match="primary", distance_m=6000, freshness=0.0)
    near = _cand("near", role_match="secondary", distance_m=3000, freshness=0.0)
    order = [s.candidate.player_id for s in ranker.rank([near, role])]
    assert order == ["role", "near"]  # the role the captain needs outweighs a shorter trip
    fresh = _cand("fresh", freshness=1.0)
    stale = _cand("stale", freshness=0.0)
    assert [s.candidate.player_id for s in ranker.rank([stale, fresh])] == ["fresh", "stale"]
    only_role = WeightedRanker(ReadyWeights(role=1, proximity=0, availability=0, freshness=0, reliability=0))
    assert only_role.rank([role])[0].score == 100.0


def test_new_players_get_neutral_scores_not_zero() -> None:
    ranker = WeightedRanker(ReadyWeights())
    new = ranker.rank([_cand("new")])[0]  # no freshness known, default reliability
    assert new.factors["freshness"] == 0.5 and new.factors["reliability"] == 0.7
    poor = ranker.rank([_cand("poor", reliability=20.0, freshness=0.5)])[0]
    assert new.score > poor.score


def test_reason_text_says_only_what_the_data_says() -> None:
    c = _cand("a", matches_played=0)
    text = reason_for(c, role="bowler", km=3.0, whole_match=True, shared_hours=2)
    assert text == "Plays as bowler · about 3 km away · free for the whole match · said so today · new to OneShort"
    regular = _cand("b", role_match="secondary", matches_played=12, reliability=92.0)
    text = reason_for(regular, role="wicketkeeper", km=7.5, whole_match=False, shared_hours=60)
    assert text == "Can also play as wicketkeeper · about 7.5 km away · free for part of the match · turns up reliably"
    plain = _cand("c", role_match="any", matches_played=2, reliability=95.0)
    assert reason_for(plain, role=None, km=1.0, whole_match=None, shared_hours=None) == "About 1 km away"
