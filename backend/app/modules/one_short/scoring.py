"""How eligible players are ordered for "One Short?".

Eligibility (role, availability, distance, blocks, conflicts) is decided before this. Ranking only orders the
players who passed. Every signal is a number from 0 to 1 and the total is their weighted sum, so a total is a
*suitability* score from 0 to 1. It is not a prediction that the player will accept.

Signal                Weight  How it is worked out
role fit               25%    1.0 when the wanted role is the player's primary role, 0.6 when it is a secondary
                              role. If the captain asked for pace or spin and the player's stated bowling style is
                              the other kind, the fit is multiplied by 0.7. An unstated style is not penalised.
reliability            25%    The stored attendance score (0 to 100, from recorded attendance) divided by 100,
                              pulled toward 0.5 when there are few matches:
                              (score x n + 0.5 x 5) / (n + 5), n = matches played. No matches gives 0.5.
proximity              20%    max(0, 1 - distance / radius).
verified performance   15%    The verified skill rating (results confirmed by the opposing captain), mapped
                              linearly from 1000..2000 onto 0..1, so the starting rating of 1500 is 0.5.
                              No verified matches gives 0.5. Self-reported starting ratings are never used.
recent form            10%    Matches attended in the last 60 days, out of 4: min(1, n / 4).
                              A player with no match history at all gets 0.5.
captain feedback        5%    The average star rating captains gave (1 to 5), pulled toward 3.5 by three
                              pseudo-ratings, mapped onto 0..1. No ratings gives 0.5.

Sample thresholds: a primary-role player 3 km away inside a 10 km radius, with no history, scores
0.25 x 1 + 0.25 x 0.5 + 0.20 x 0.7 + 0.15 x 0.5 + 0.10 x 0.5 + 0.05 x 0.5 = 0.665. The same player at 9 km
scores 0.545; a secondary-role player at 3 km scores 0.565.

Ties are broken by distance (closer first), then by player id, so the order never depends on query order.
"""

WEIGHTS = {"role": 0.25, "reliability": 0.25, "proximity": 0.20, "performance": 0.15, "form": 0.10, "feedback": 0.05}
NEUTRAL = 0.5
RELIABILITY_PRIOR_MATCHES = 5
RECENT_DAYS = 60
RECENT_FULL = 4
RATING_FLOOR, RATING_CEIL = 1000.0, 2000.0
FEEDBACK_PRIOR, FEEDBACK_PRIOR_WEIGHT = 3.5, 3
FAST = {"right_arm_fast", "right_arm_medium", "left_arm_fast", "left_arm_medium"}
SPIN = {"off_spin", "leg_spin", "left_arm_orthodox", "left_arm_wrist_spin"}


def _clamp(x: float) -> float:
    return max(0.0, min(1.0, x))


def signals(
    *,
    role_fit: str,
    detail: str | None,
    bowling_style: str | None,
    reliability: float | None,
    matches_played: int,
    distance_m: float,
    radius_m: float,
    verified_rating: float | None,
    recent_attended: int | None,
    has_history: bool,
    feedback_avg: float | None,
    feedback_count: int,
) -> dict[str, float]:
    role = 1.0 if role_fit == "primary" else 0.6
    if detail == "fast" and bowling_style in SPIN or detail == "spin" and bowling_style in FAST:
        role *= 0.7
    n = max(0, matches_played)
    rel = NEUTRAL if reliability is None else _clamp(reliability / 100)
    reliability_s = (rel * n + NEUTRAL * RELIABILITY_PRIOR_MATCHES) / (n + RELIABILITY_PRIOR_MATCHES)
    performance = (
        NEUTRAL if verified_rating is None else _clamp((verified_rating - RATING_FLOOR) / (RATING_CEIL - RATING_FLOOR))
    )
    form = _clamp((recent_attended or 0) / RECENT_FULL) if has_history else NEUTRAL
    if feedback_avg and feedback_count > 0:
        stars = (feedback_avg * feedback_count + FEEDBACK_PRIOR * FEEDBACK_PRIOR_WEIGHT) / (
            feedback_count + FEEDBACK_PRIOR_WEIGHT
        )
        feedback = _clamp((stars - 1) / 4)
    else:
        feedback = NEUTRAL
    return {
        "role": role,
        "reliability": reliability_s,
        "proximity": _clamp(1 - distance_m / radius_m) if radius_m > 0 else 0.0,
        "performance": performance,
        "form": form,
        "feedback": feedback,
    }


def total(s: dict[str, float]) -> float:
    return round(sum(WEIGHTS[k] * s[k] for k in WEIGHTS), 6)
