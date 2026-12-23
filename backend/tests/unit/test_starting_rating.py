"""Starting rating: fair to small samples, monotonic, explainable, and always less certain than verified data."""

from app.modules.rating_engine.config import PROVISIONAL_MAX_RD
from app.modules.rating_engine.starting import BattingCareer, BowlingCareer, StartingRating, starting_rating


def bat(b: BattingCareer, matches: int = 60, years: int = 6) -> StartingRating:
    r = starting_rating("batsman", matches, years, b, None)
    assert r is not None
    return r


def bowl(b: BowlingCareer, matches: int = 60) -> StartingRating:
    r = starting_rating("bowler", matches, 6, None, b)
    assert r is not None
    return r


def test_typical_club_players_land_near_1500() -> None:
    assert abs(bat(BattingCareer(58, 42, 122, 85, 22)).overall.rating - 1500) < 40
    assert abs(bowl(BowlingCareer(4, 22, 7.8, 62)).overall.rating - 1500) < 40


def test_better_numbers_never_lower_the_rating() -> None:
    scores = [bat(BattingCareer(r, 40, 120, 80, 20)).overall.rating for r in (10, 30, 60, 100)]
    assert scores == sorted(scores) and scores[0] < scores[-1]
    rates = [bat(BattingCareer(50, 40, sr, 80, 20)).overall.rating for sr in (70, 100, 130, 150, 160, 250)]
    assert rates == sorted(rates)
    econ = [bowl(BowlingCareer(3, 20, e, 60)).overall.rating for e in (11, 9, 7, 5, 2)]
    assert econ == sorted(econ)
    hauls = [bowl(BowlingCareer(w, 20, 8, 60)).overall.rating for w in (0, 1, 3, 5, 7)]
    assert hauls == sorted(hauls)


def test_best_score_is_judged_against_matches_played() -> None:
    few, many = (bat(BattingCareer(best_runs=60), matches=m).overall.rating for m in (10, 300))
    assert few > many


def test_one_number_moves_less_than_a_full_record() -> None:
    one = bat(BattingCareer(best_runs=104), matches=150).overall
    full = bat(BattingCareer(104, 58, 155, 520, 210), matches=150).overall
    assert 1500 < one.rating < full.rating and one.rd > full.rd


def test_extreme_claims_stay_bounded_and_uncertain() -> None:
    r = bat(BattingCareer(300, 60, 400, 20_000, 20_000), matches=5).overall
    assert r.rating < 2000 and r.rd > PROVISIONAL_MAX_RD


def test_all_rounder_gets_both_and_a_combined_rating() -> None:
    r = starting_rating("all_rounder", 80, 8, BattingCareer(67, 41, 132, 140, 48), BowlingCareer(4, 18, 7.4, 90))
    assert r and r.batting and r.bowling and r.all_rounder
    lo, hi = sorted((r.batting.rating, r.bowling.rating))
    assert lo <= r.all_rounder <= hi and lo <= r.overall.rating <= hi
    assert len(r.reasons) == 3


def test_nothing_to_go_on_gives_no_rating() -> None:
    assert starting_rating("batsman", 10, 2, BattingCareer(), None) is None


def test_average_fifties_hundreds_and_catches_count() -> None:
    base = BattingCareer(110, 70, 125, 90, 20)
    avg = [bat(BattingCareer(110, 70, 125, 90, 20, average=a)).overall.rating for a in (6, 14, 22, 35, 50)]
    assert avg == sorted(avg) and avg[0] < avg[-1]
    fifties = [bat(BattingCareer(110, 70, 125, 90, 20, fifties=n)).overall.rating for n in (0, 2, 6, 15)]
    assert fifties == sorted(fifties) and fifties[0] < fifties[-1]
    hundreds = [bat(BattingCareer(110, 70, 125, 90, 20, fifties=4, hundreds=n)).overall.rating for n in (0, 1, 3)]
    assert hundreds == sorted(hundreds) and hundreds[0] < hundreds[-1]

    def with_catches(n: int | None, role: str = "batsman") -> StartingRating:
        r = starting_rating(role, 60, 6, base, None, n)
        assert r is not None
        return r

    assert with_catches(None).fielding is None
    catches = [with_catches(n).overall.rating for n in (0, 10, 25, 60)]
    assert catches == sorted(catches) and catches[0] < catches[-1]
    # a keeper is expected to take more, so the same count says less
    assert (with_catches(30, "wicketkeeper").fielding or 0) and with_catches(
        30, "wicketkeeper"
    ).fielding.rating < with_catches(30).fielding.rating  # type: ignore[union-attr]
    # catches alone are not a rating
    assert starting_rating("batsman", 60, 6, None, None, 40) is None


def test_milestones_and_average_the_best_score_cannot_support_do_not_pay() -> None:
    honest = bat(BattingCareer(45, 30, 120, 60, 10)).overall.rating
    # a best of 45 cannot have fifties or hundreds, and an average cannot beat it by much
    claimed = bat(BattingCareer(45, 30, 120, 60, 10, fifties=30, hundreds=10)).overall.rating
    assert claimed <= honest
    capped = bat(BattingCareer(45, 30, 120, 60, 10, average=45)).overall.rating
    assert bat(BattingCareer(45, 30, 120, 60, 10, average=150)).overall.rating == capped


def test_old_answers_rate_exactly_as_before_the_new_questions() -> None:
    # nobody's rating moves until they answer something new
    assert (
        bat(BattingCareer(58, 42, 122, 85, 22)).overall
        == bat(BattingCareer(58, 42, 122, 85, 22, None, None, None)).overall
    )
    assert bat(BattingCareer(58, 42, 122, 85, 22)).fielding is None
