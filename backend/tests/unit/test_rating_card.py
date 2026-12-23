"""Out-of-10 card: scale, trust weights and limits on what friends can do."""

import pytest

from app.modules.rating_engine.card import Sources, Vote, all_rounder, blend, overall, to_ten
from app.modules.rating_engine.explain import plain_reason


def cap(n: float) -> Vote:
    return Vote(n, captain=True)


def mate(n: float) -> Vote:
    return Vote(n, captain=False)


def test_scale() -> None:
    assert to_ten(1500) == 5.5
    values = [to_ten(p) for p in (0, 1000, 1300, 1500, 1700, 2000, 3000)]
    assert values == sorted(values) and 1 <= values[0] and values[-1] <= 10


def test_nothing_known_is_no_rating() -> None:
    assert blend(Sources()) is None and overall({"bat": None}, "batsman") is None


def test_captain_moves_it_towards_their_score_and_counts_double() -> None:
    own = blend(Sources(own=1500))
    captain, friend = blend(Sources(own=1500, votes=(cap(9),))), blend(Sources(own=1500, votes=(mate(9),)))
    assert own == 5.5 and captain == 7.8 and friend == 7.2
    assert blend(Sources(own=1500, votes=(cap(2),))) == 3.2
    assert blend(Sources(own=1500, votes=(cap(9), cap(9), cap(9)))) > captain


def test_one_vote_is_never_the_whole_rating() -> None:
    assert blend(Sources(votes=(cap(10),))) == 8.5


def test_many_friends_are_capped() -> None:
    few = blend(Sources(own=1500, votes=tuple(mate(10) for _ in range(4))))
    assert few == blend(Sources(own=1500, votes=tuple(mate(10) for _ in range(50))))


def test_proven_verified_rating_outweighs_one_captain() -> None:
    proven = blend(Sources(own=1500, verified=(1700, 50), votes=(cap(1),)))
    assert proven is not None and proven > 5.5


def test_overall_leans_on_role_and_all_rounder_on_both() -> None:
    s = {"bat": 8.0, "bowl": 3.0, "field": None}
    bat, bowl = overall(s, "batsman"), overall(s, "bowler")
    assert bat is not None and bowl is not None and bat > 7 and bowl < 4
    assert all_rounder(8.0, 8.0) == 8.0 and (all_rounder(9.0, 3.0) or 0) < 6 and all_rounder(8.0, None) is None


@pytest.mark.parametrize(
    ("old", "new"), [("Batting +18: 54 off 38", "Batting up: 54 off 38"), ("Bowling −6: 0/13", "Bowling down: 0/13")]
)
def test_old_point_reasons_are_reworded(old: str, new: str) -> None:
    assert plain_reason(old) == new and plain_reason(new) == new
