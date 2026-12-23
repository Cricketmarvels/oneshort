# OneShort rating methodology

Code: `backend/app/modules/rating_engine/` (pure, no database) and `backend/app/modules/competition/skill.py` (applies it).

## What counts
Only results with status **confirmed** count. A result is confirmed when the opposing team's captain or vice-captain verifies it, or when an admin resolves a dispute. Submitted, disputed and voided results never touch ratings. CricHeroes and other imported stats are labelled "provided by the team" and are never ranked. Applying a result is idempotent (the `ratings_applied` flag is set in the same transaction). Voiding an already-applied result triggers `rebuild_all()`, which replays every confirmed fixture in chronological order.

## Model
| Layer | Method |
|---|---|
| Team rating | Glicko-2 (Glickman 2012). One match is one rating period. Win = 1, tie = ½, loss = 0; no-result is ignored. |
| Player disciplines | Separate Glicko-2 ratings for batting, bowling, fielding and match impact, overall and per format. Each match's cricket performance score in [0, 1] (0.5 = par) is played against an opposition strength of `1500 + 0.5 × (opponent team rating − own team rating)` with RD 80. |
| Inactivity | RD grows by `sqrt(φ² + periods·σ²)`, with one period per 30 days. |
| Composite | Role-weighted mean of the disciplines the player has data for (weights renormalised). The composite RD is the weighted mean RD (conservative). |
| Ranking | rating − 2 × RD, so limited history ranks lower until proven. |
| Provisional | Fewer than 5 verified matches, or composite RD above 140. Teams: fewer than 5 matches, or RD above 160. |
| Confidence | (350 − RD) / (350 − 30), clipped to [0, 1]. |

**Why the opposition is relative.** The first version used the raw opposing team rating. Against a side rated 400 points lower, the expected performance score was about 0.9, which is nearly impossible in cricket. As a result, a good 27 off 17 lost a player 45 points. The relative, damped strength keeps "beat a stronger side, gain more" without punishing good innings against weak sides.

### Performance scores (format-aware; pars scale with overs)
- **Batting:** 50% runs vs par (12 + 0.6 × overs), 25% strike rate vs format par (squared ratio, damped below 12 balls), 15% share of the team total, 10% boundary runs; +0.03 for a not-out half-par innings. A player who didn't bat gets no score.
- **Bowling:** 55% wickets vs expected (format wicket rate × overs), 45% economy vs format par (ratio^1.5, damped below 2 overs), plus up to +0.06 for maidens.
- **Fielding:** (d + 0.3) / (d + 0.7), where d = catches + 1.5 × run-outs + stumpings. Zero contributions score about 0.43, so the average fielder sits near par.
- **Impact:** role-weighted blend of the above ± 0.04 for a team win or loss.

### Initial weights (configurable in `config.py`; must be calibrated on real data)
| Role | Bat | Bowl | Field | Impact |
|---|---|---|---|---|
| All-rounder | 35% | 35% | 15% | 15% |
| Batter | 55% | 10% | 15% | 20% |
| Bowler | 10% | 55% | 15% | 20% |
| Wicketkeeper | 50% | 5% | 25% | 20% |

### Leaderboard categories
- Overall, Batter, Bowler and Fielder use the conservative discipline score.
- All-rounder uses the harmonic mean of the conservative batting and bowling scores, and needs at least 3 matches with each.
- Most Consistent uses 1 − stdev(last 10 impact scores) / 0.25, and needs at least 5 matches.
- Rising Stars ranks the overall gain over 30 days, among players with at least 3 matches and a positive gain.
- Format boards need at least 3 verified matches in that format.

Rank movement compares the current order with the order using each player's score before their last match.

## Explanations
`explain.py` fills fixed templates from the stored scorecard and the actual before/after ratings. For example: "Batting +10: 42 off 26 against Mayur Vihar Mavericks, a higher-rated side". No language model is involved.

## Starting rating (self-reported)
Code: `rating_engine/starting.py` (pure), `PUT/DELETE /players/me/career`, web screen `/career`.

A player can give their own career numbers (best knock, strike rate, fours and sixes, best figures, economy, wickets, years, matches) and gets a batting, bowling, all-rounder and overall **estimate** on the same 1500-centred scale. It is stored on `player_profiles.career`, always labelled self-reported, and **never** written to `player_ratings`, ranked, or used to seed Glicko-2. Once verified matches exist, the verified rating leads everywhere.

- **Model:** Bayesian. Skill has a normal prior (mean rises slightly with years played); each answer is a noisy log-scale reading of it; the posterior is the precision-weighted mean. 170 points = 1 player standard deviation.
- **Best score and best figures** are judged as the maximum of many matches (exponential innings, Poisson wickets), so 60 in 5 matches says more than 60 in 300.
- **Rates** count for more over more matches. Implausible rates are capped; impossible ones are refused by the API.
- **Uncertainty:** self-report error (RD 145) is added to the statistical error, so RD always stays above the provisional limit.
- **Overall** uses the same role weights as verified ratings; all-rounder is the same harmonic mean.
- The club pars (14 runs a match, strike rate 120, economy 8.0, 1.1 wickets a match) are initial values, **not fitted to data**. Calibrate them once enough players have both a starting and a verified rating.
- No language model is used: results must be repeatable, explainable and free to compute.

Tests: `tests/unit/test_starting_rating.py`, `tests/api/test_career_rating.py`, `web-next/e2e/career.spec.ts`.

## Phase 2 (not active)
`model.py` defines a `PerformanceModel` protocol (predict + explain/SHAP); `NoModel` is the only implementation. A CatBoost or LightGBM model may be added only after training on real, verified, time-ordered data with temporal validation (train on earlier seasons, validate on later ones, no leakage). Official ratings never depend on it.

## Tests
- `tests/unit/test_rating_engine.py` (12 tests):
  - reproduces Glickman's reference example (1464.06 / 151.52 / 0.05999)
  - a par score against an equal opponent leaves the rating unchanged
  - a stronger opponent rewards the same performance more
  - RD inflation is capped
  - performance scores are format-aware and monotonic
  - the composite is role-aware and drops unused disciplines
  - the conservative score ranks a proven player above a lucky newcomer
  - consistency needs history
  - explanations quote the real numbers
- `tests/api/test_competition.py`: disputed results leave ratings untouched; verified results move winners up and losers down; admin void recomputes ratings; admin confirm applies them.

## The rating card (out of 10)

Players see one rating out of 10 instead of points. Points convert with
`to_ten(points) = 1 + 9 / (1 + exp(-(points - 1500) / 200))`, so 1500 points is 5.5, a typical club player.
The web app mirrors this in `toTen` (`web-next/src/lib/format.ts`).

Batting, bowling and fielding are each a weighted average of whatever sources exist:

| Source | Weight |
|---|---|
| The player's own career numbers (starting rating) | 1 |
| Each captain's vote | 2 |
| Each teammate's vote | 1, capped at 4 for all teammates together |
| Verified matches | `(160 / RD)^2`, capped at 10 |
| Neutral 5.5 | 1, only when there are no own numbers and no verified matches |

The overall figure weights the skills by the player's role; the all-rounder figure is the harmonic mean of batting
and bowling. Code: `rating_engine/card.py`, `ratings/player_card.py`.

**Who can vote.** A captain who manages a team the player is in, or who captained a started match the player was on.
A teammate who shares a team or such a match. Nobody else; never yourself; not across a block. One vote per rater
per player (`skill_votes`, unique on player and reviewer), scores 1–10 for any of batting, bowling, fielding; it can
be changed or removed. The player is told they were rated, not by whom or what the scores were.

**What votes do not touch.** The verified Glicko-2 ratings and the leaderboards, which still come from
captain-verified fixtures only. Team member rows and leaderboards show the verified rating on the out-of-10 scale.
