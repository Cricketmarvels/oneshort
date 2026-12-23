"""The player rating people see, out of 10: own numbers, captains, teammates and verified matches in one figure.

Every source gives a score out of 10 and a weight (how much it is trusted, in units of one self-report).
A discipline is the weighted mean of its sources; the overall uses the same role weights as verified ratings.
Leaderboards do not use this: they rank verified matches only.
"""

import math
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Final

from app.modules.rating_engine.composite import weights_for
from app.modules.rating_engine.glicko2 import DEFAULT_RATING

POINTS_PER_STEP: Final = 200.0
TYPICAL: Final = 5.5  # a typical club player, halfway between 1 and 10
SELF_WEIGHT: Final = 1.0
CAPTAIN_WEIGHT: Final = 2.0
TEAMMATE_WEIGHT: Final = 1.0
TEAMMATES_CAP: Final = 4.0  # friends rating each other can't drown out everything else
PRIOR_WEIGHT: Final = 1.0  # stands in for a missing self-report, so one vote is never the whole rating
VERIFIED_RD: Final = 160.0  # a verified rating this uncertain counts the same as a self-report
VERIFIED_CAP: Final = 10.0


def to_ten(points: float) -> float:
    """Glicko-scale points to 1-10. 1500 is 5.5; very high and low ratings flatten out. Mirrored in web `toTen`."""
    return 1.0 + 9.0 / (1.0 + math.exp(-(points - DEFAULT_RATING) / POINTS_PER_STEP))


@dataclass(frozen=True)
class Vote:
    score: float
    captain: bool


@dataclass(frozen=True)
class Sources:
    own: float | None = None  # points
    verified: tuple[float, float] | None = None  # points, RD
    votes: tuple[Vote, ...] = ()


def blend(s: Sources) -> float | None:
    """Weighted mean out of 10, or None when nobody has said anything about this discipline."""
    if s.own is None and s.verified is None and not s.votes:
        return None
    parts: list[tuple[float, float]] = []
    if s.own is not None:
        parts.append((to_ten(s.own), SELF_WEIGHT))
    elif s.verified is None:
        parts.append((TYPICAL, PRIOR_WEIGHT))
    if s.verified is not None:
        points, rd = s.verified
        parts.append((to_ten(points), min(VERIFIED_CAP, (VERIFIED_RD / rd) ** 2)))
    parts += [(v.score, CAPTAIN_WEIGHT) for v in s.votes if v.captain]
    mates = [v.score for v in s.votes if not v.captain]
    if mates:
        parts.append((sum(mates) / len(mates), min(TEAMMATES_CAP, TEAMMATE_WEIGHT * len(mates))))
    return round(sum(x * w for x, w in parts) / sum(w for _, w in parts), 1)


def overall(scores: dict[str, float | None], role: str | None) -> float | None:
    w = weights_for(role)
    used: Iterable[tuple[float, float]] = [(v, w[k]) for k, v in scores.items() if v is not None and w[k] > 0]
    total = sum(x for _, x in used)
    return round(sum(v * x for v, x in used) / total, 1) if total else None


def all_rounder(bat: float | None, bowl: float | None) -> float | None:
    """Harmonic mean, as for verified ratings: rewards being good at both."""
    return round(2.0 / (1.0 / bat + 1.0 / bowl), 1) if bat and bowl else None
