"""Player ranking engine (FR-FP-4).

Eligibility (distance radius, availability overlap, role) is decided BEFORE ranking.
Ranking only orders eligible candidates. It is deterministic, explainable (every result
carries a per-factor breakdown) and configurable via ``RANK_W_*`` env weights.

``Ranker`` is a protocol so a learned model (e.g. learning-to-rank trained on
invitation-accept outcomes) can replace ``WeightedRanker`` without API changes.
"""

from dataclasses import dataclass, field
from typing import Literal, Protocol

from pydantic_settings import BaseSettings

RoleMatch = Literal["primary", "secondary", "any", "none"]

ROLE_SCORES: dict[RoleMatch, float] = {"primary": 1.0, "secondary": 0.6, "any": 0.8, "none": 0.0}
RATING_PRIOR = 3.5  # stars
RATING_PRIOR_WEIGHT = 3  # pseudo-reviews
PARTICIPATION_SATURATION = 20  # matches
NEUTRAL_RESPONSE_RATE = 0.5
NEUTRAL_FRESHNESS = 0.5  # a slot with no known age is neither fresh nor stale


@dataclass(frozen=True)
class Candidate:
    player_id: str
    distance_m: float
    radius_m: float
    coverage: float  # 0..1 share of the match window covered by availability
    role_match: RoleMatch
    avg_rating: float | None = None
    rating_count: int = 0
    reliability: float = 70.0  # 0..100
    matches_played: int = 0
    played_with_team: int = 0
    response_rate: float | None = None
    tentative: bool = False
    freshness: float | None = None  # 1.0 = said so just now, 0.0 = said so long ago; None = not known


@dataclass(frozen=True)
class Scored:
    candidate: Candidate
    score: float
    factors: dict[str, float] = field(default_factory=dict)


class Ranker(Protocol):
    name: str

    def rank(self, candidates: list[Candidate]) -> list[Scored]: ...


def bayesian_rating(avg: float | None, n: int) -> float:
    if not avg or n <= 0:
        return RATING_PRIOR
    return (avg * n + RATING_PRIOR * RATING_PRIOR_WEIGHT) / (n + RATING_PRIOR_WEIGHT)


def factor_values(c: Candidate) -> dict[str, float]:
    proximity = max(0.0, 1.0 - c.distance_m / c.radius_m) if c.radius_m > 0 else 0.0
    availability = c.coverage * (0.85 if c.tentative else 1.0)
    participation = 0.7 * min(1.0, c.matches_played / PARTICIPATION_SATURATION) + 0.3 * min(1.0, c.played_with_team / 3)
    return {
        "proximity": proximity,
        "availability": availability,
        "role": ROLE_SCORES[c.role_match],
        "rating": (bayesian_rating(c.avg_rating, c.rating_count) - 1) / 4,
        "reliability": max(0.0, min(1.0, c.reliability / 100)),
        "participation": participation,
        "response_rate": c.response_rate if c.response_rate is not None else NEUTRAL_RESPONSE_RATE,
        "freshness": c.freshness if c.freshness is not None else NEUTRAL_FRESHNESS,
    }


class WeightedRanker:
    name = "weighted-v1"

    def __init__(self, weights: BaseSettings, name: str | None = None) -> None:
        if name:
            self.name = name
        raw = weights.model_dump()
        total = sum(v for v in raw.values() if v > 0) or 1.0
        self.weights = {k: max(0.0, v) / total for k, v in raw.items()}

    def rank(self, candidates: list[Candidate]) -> list[Scored]:
        scored = []
        for c in candidates:
            f = factor_values(c)
            score = sum(self.weights[k] * f[k] for k in self.weights)
            # the breakdown lists exactly the parts this ranker weighs
            scored.append(Scored(c, round(score * 100, 2), {k: round(f[k], 3) for k in self.weights}))
        # Deterministic tie-breaks: closer first, then id.
        scored.sort(key=lambda s: (-s.score, s.candidate.distance_m, s.candidate.player_id))
        return scored


ROLE_WORDS = {"batsman": "batter", "bowler": "bowler", "wicketkeeper": "wicketkeeper", "all_rounder": "all-rounder"}


def reason_for(
    c: Candidate, *, role: str | None, km: float, whole_match: bool | None, shared_hours: float | None
) -> str:
    """Why this player is on the list, in plain words, from the same facts the score uses. Nothing is implied
    that the data does not say: a new player is called new, not reliable."""
    parts: list[str] = []
    word = ROLE_WORDS.get(role or "", None)
    if word and c.role_match == "primary":
        parts.append(f"Plays as {word}")
    elif word and c.role_match == "secondary":
        parts.append(f"Can also play as {word}")
    parts.append(f"about {km:g} km away")
    if whole_match is True:
        parts.append("free for the whole match")
    elif whole_match is False:
        parts.append("free for part of the match")
    if shared_hours is not None and shared_hours < 24:
        parts.append("said so today")
    if c.matches_played == 0:
        parts.append("new to OneShort")
    elif c.reliability >= 85 and c.matches_played >= 3:
        parts.append("turns up reliably")
    text = " · ".join(parts)
    return text[:1].upper() + text[1:]
