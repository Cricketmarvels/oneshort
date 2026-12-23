"""Starting rating: a Bayesian estimate from a player's own career numbers.

Pure and deterministic: the same answers always give the same rating, and every number can be explained.
It is an *estimate from self-reported data*. It is shown until verified matches exist, is always labelled,
and never feeds Glicko-2 ratings, ranks or leaderboards.

Method
------
Latent skill ``theta`` (in player standard deviations, 0 = typical club player) has a normal prior whose mean
rises gently with years played. Each answer becomes a noisy, normally distributed reading of ``theta`` on a log
scale; combining them is the closed-form precision-weighted posterior.

* A best score is the *maximum* of many innings, so it is judged against the maximum expected from that many
  matches (innings roughly exponential: E[max of n] = mean x H_n). 60 in 5 matches says more than 60 in 300.
* Best figures are treated the same way, as the maximum of Poisson wicket hauls.
* Rates (strike rate, economy, boundaries, wickets per match) count for more when they cover more matches.
* A batting average, fifties and hundreds per match, and catches per match are read the same way, each against
  a club par. Milestones the best score cannot support are not counted (a hundred needs a best of 100 or more),
  and an average is capped at the best score.
* Catches make a fielding estimate, which joins the overall rating with the same role weights as verified
  ratings (a keeper's catches are judged against a keeper's par).
* Implausible rates are capped (a career strike rate at 1.25x the best innings' one), so exaggerating stops
  paying off while a better number still never lowers a rating.
* Self-report error never averages away: it is added to the statistical error, so RD always stays above
  the provisional limit.

The club pars below are initial values, to be calibrated once enough players also have verified matches.
"""

import math
from dataclasses import dataclass, field
from typing import Final

from app.modules.rating_engine.composite import all_rounder_rating, composite
from app.modules.rating_engine.config import PROVISIONAL_MAX_RD
from app.modules.rating_engine.glicko2 import DEFAULT_RATING, Glicko

MODEL_VERSION: Final = "starting-2"
QUESTIONS_VERSION: Final = 2  # 2 added batting average, fifties, hundreds and catches
POINTS_PER_SD: Final = 170.0
SELF_REPORT_RD: Final = PROVISIONAL_MAX_RD + 5.0

CLUB_RUNS_PER_MATCH: Final = 14.0
CLUB_BIG_INNINGS_SR: Final = 135.0
CLUB_STRIKE_RATE: Final = 120.0
CLUB_BOUNDARY_RUNS_PER_MATCH: Final = 7.5
CLUB_WICKETS_PER_MATCH: Final = 1.1
CLUB_ECONOMY: Final = 8.0
CLUB_AVERAGE: Final = 16.0
CLUB_MILESTONES_PER_MATCH: Final = 0.05  # a fifty counts 1, a hundred 2.5
HUNDRED_WEIGHT: Final = 2.5
CLUB_CATCHES_PER_MATCH: Final = 0.3
KEEPER_CATCHES_PER_MATCH: Final = 0.8


@dataclass(frozen=True)
class BattingCareer:
    best_runs: int | None = None
    best_balls: int | None = None
    strike_rate: float | None = None
    fours: int | None = None
    sixes: int | None = None
    average: float | None = None
    fifties: int | None = None
    hundreds: int | None = None


@dataclass(frozen=True)
class BowlingCareer:
    best_wickets: int | None = None
    best_runs: int | None = None
    economy: float | None = None
    wickets: int | None = None


@dataclass(frozen=True)
class Estimate:
    rating: float
    rd: float


@dataclass(frozen=True)
class StartingRating:
    overall: Estimate
    batting: Estimate | None
    bowling: Estimate | None
    all_rounder: float | None
    reasons: list[str] = field(default_factory=list)
    fielding: Estimate | None = None


@dataclass(frozen=True)
class _Reading:
    z: float
    sd: float
    subject: str  # e.g. "Best of 87 (42)"


def _harmonic(n: int) -> float:
    return sum(1.0 / k for k in range(1, n + 1)) if n < 100 else math.log(n) + 0.5772156649 + 1.0 / (2 * n)


def _log_ratio(value: float, par: float, spread: float) -> float:
    return max(-3.0, min(3.0, math.log(max(value, 1e-6) / par) / spread))


def _few(matches: int, k: float) -> float:
    """Noise multiplier for a career rate: large after a handful of matches, near 1 after many."""
    return math.sqrt(1.0 + k / matches)


def _poisson_cdf(k: int, lam: float) -> float:
    return sum(math.exp(-lam) * lam**i / math.factorial(i) for i in range(k + 1)) if k >= 0 else 0.0


def _rate_from_best(wickets: int, matches: int) -> float:
    """Wickets per match for which ``wickets`` is the median best haul over ``matches`` matches."""

    def below(lam: float) -> float:
        mid = (_poisson_cdf(wickets, lam) + _poisson_cdf(wickets - 1, lam)) / 2
        return float(mid**matches)

    lo, hi = 0.02, 12.0
    for _ in range(50):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if below(m) > 0.5 else (lo, m)
    return lo


def _prior_mean(years: int) -> float:
    return 0.4 * (1.0 - math.exp(-years / 5.0)) - 0.2


def _posterior(readings: list[_Reading], years: int) -> Estimate:
    precision, total = 1.0, _prior_mean(years)
    for r in readings:
        w = 1.0 / r.sd**2
        precision += w
        total += w * r.z
    rd = math.hypot(SELF_REPORT_RD, POINTS_PER_SD / math.sqrt(precision))
    return Estimate(round(DEFAULT_RATING + POINTS_PER_SD * total / precision, 1), round(rd, 1))


def batting_readings(b: BattingCareer, matches: int) -> list[_Reading]:
    out: list[_Reading] = []
    best_sr: float | None = None
    if b.best_runs is not None:
        h = _harmonic(matches)
        label = f"Best of {b.best_runs}" + (f" ({b.best_balls})" if b.best_balls else "")
        # sd of a maximum shrinks relative to its mean as innings accumulate
        out.append(_Reading(_log_ratio(b.best_runs + 1, CLUB_RUNS_PER_MATCH * h + 1, 0.5), 0.6 + 1.0 / h, label))
        if b.best_balls and b.best_runs >= 15:
            best_sr = 100.0 * b.best_runs / b.best_balls
            out.append(
                _Reading(
                    _log_ratio(best_sr, CLUB_BIG_INNINGS_SR, 0.25), 1.6, f"A best-innings strike rate of {best_sr:.0f}"
                )
            )
    if b.strike_rate is not None:
        counted = min(b.strike_rate, 1.25 * best_sr) if best_sr else b.strike_rate
        z = _log_ratio(counted, CLUB_STRIKE_RATE, 0.22)
        out.append(_Reading(z, 0.8 * _few(matches, 10), f"A strike rate of {b.strike_rate:.0f}"))
    if b.fours is not None or b.sixes is not None:
        fours, sixes = b.fours or 0, b.sixes or 0
        per = (4 * fours + 6 * sixes + CLUB_BOUNDARY_RUNS_PER_MATCH) / (matches + 1)
        out.append(
            _Reading(
                _log_ratio(min(per, 36.0), CLUB_BOUNDARY_RUNS_PER_MATCH, 0.6),
                0.8 * _few(matches, 8),
                f"{fours} fours and {sixes} sixes in {matches} matches",
            )
        )
    if b.average is not None:
        counted = min(b.average, float(b.best_runs)) if b.best_runs else b.average
        z = _log_ratio(counted + 1, CLUB_AVERAGE + 1, 0.4)
        out.append(_Reading(z, 0.8 * _few(matches, 10), f"A batting average of {b.average:g}"))
    if b.fifties is not None or b.hundreds is not None:
        # a milestone the best score cannot support is not counted
        fifties = b.fifties or 0 if b.best_runs is None or b.best_runs >= 50 else 0
        hundreds = b.hundreds or 0 if b.best_runs is None or b.best_runs >= 100 else 0
        per = (fifties + HUNDRED_WEIGHT * hundreds + CLUB_MILESTONES_PER_MATCH) / (matches + 1)
        label = " and ".join(
            f"{n} {word}" for n, word in ((b.fifties, "fifties"), (b.hundreds, "hundreds")) if n is not None
        )
        out.append(
            _Reading(
                _log_ratio(min(per, 0.75), CLUB_MILESTONES_PER_MATCH, 0.9),
                0.9 * _few(matches, 15),
                f"{label} in {matches} matches",
            )
        )
    return out


def fielding_readings(catches: int | None, matches: int, role: str) -> list[_Reading]:
    if catches is None:
        return []
    par = KEEPER_CATCHES_PER_MATCH if role == "wicketkeeper" else CLUB_CATCHES_PER_MATCH
    per = (catches + par) / (matches + 1)
    return [
        _Reading(
            _log_ratio(min(per, 3.0), par, 0.6), 0.9 * _few(matches, 12), f"{catches} catches in {matches} matches"
        )
    ]


def bowling_readings(b: BowlingCareer, matches: int) -> list[_Reading]:
    out: list[_Reading] = []
    if b.best_wickets is not None:
        figures = f"{b.best_wickets}/{b.best_runs}" if b.best_runs is not None else f"{b.best_wickets} wickets"
        out.append(
            _Reading(
                _log_ratio(_rate_from_best(b.best_wickets, matches) + 0.1, CLUB_WICKETS_PER_MATCH + 0.1, 0.5),
                0.7 + 1.0 / _harmonic(matches),
                f"Best figures of {figures}",
            )
        )
        if b.best_runs is not None:
            z = _log_ratio(8.0, (b.best_runs + 2) / max(b.best_wickets, 0.5), 0.6)
            out.append(_Reading(z, 1.8, f"Runs per wicket in {figures}"))
    if b.economy is not None:
        out.append(
            _Reading(
                _log_ratio(CLUB_ECONOMY, max(b.economy, 3.0), 0.2),
                0.8 * _few(matches, 10),
                f"An economy of {b.economy:g}",
            )
        )
    if b.wickets is not None:
        per = (b.wickets + CLUB_WICKETS_PER_MATCH) / (matches + 1)
        out.append(
            _Reading(
                _log_ratio(min(per, 4.0), CLUB_WICKETS_PER_MATCH, 0.5),
                0.7 * _few(matches, 8),
                f"{b.wickets} wickets in {matches} matches",
            )
        )
    return out


def _reasons(readings: list[_Reading]) -> list[str]:
    """The three answers that moved the estimate most, in plain words."""
    top = sorted(readings, key=lambda r: abs(r.z) / r.sd**2, reverse=True)[:3]

    def verdict(z: float) -> str:
        if z >= 1.0:
            return "well above a typical club player"
        if z >= 0.25:
            return "above a typical club player"
        if z > -0.25:
            return "right on par for club cricket"
        return "room to grow"

    return [f"{r.subject}: {verdict(r.z)}." for r in top]


def starting_rating(
    role: str,
    matches: int,
    years: int,
    batting: BattingCareer | None,
    bowling: BowlingCareer | None,
    catches: int | None = None,
) -> StartingRating | None:
    """None when no batting or bowling number was given: there is nothing to estimate from.
    Catches alone do not make a rating; they add a fielding estimate to one."""
    matches = max(1, matches)
    bat_r = batting_readings(batting, matches) if batting else []
    bowl_r = bowling_readings(bowling, matches) if bowling else []
    if not bat_r and not bowl_r:
        return None
    bat = _posterior(bat_r, years) if bat_r else None
    bowl = _posterior(bowl_r, years) if bowl_r else None
    field_r = fielding_readings(catches, matches, role)
    fielding = _posterior(field_r, years) if field_r else None
    ratings = {k: Glicko(e.rating, e.rd) for k, e in (("bat", bat), ("bowl", bowl), ("field", fielding)) if e}
    mix = composite(ratings, dict.fromkeys(ratings, matches), role, 0)  # same role weights as verified ratings
    return StartingRating(
        overall=Estimate(mix.rating, mix.rd),
        batting=bat,
        bowling=bowl,
        all_rounder=round(all_rounder_rating(ratings["bat"], ratings["bowl"]), 1) if bat and bowl else None,
        reasons=_reasons(bat_r + bowl_r + field_r),
        fielding=fielding,
    )
