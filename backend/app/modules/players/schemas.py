from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field, StringConstraints, model_validator

from app.common.enums import (
    BattingStyle,
    BowlingStyle,
    MatchFormat,
    PlayingRole,
    TimeOfDay,
    Visibility,
    Weekday,
)
from app.common.types import GeoPointIn, GeoPointOut, StrictModel
from app.common.validators import LongText, ShortText
from app.modules.cricheroes.urls import normalize_profile_url, share_link_kind


def _cricheroes(v: str) -> str:
    """Strict: https, exact cricheroes.com host, /player-profile/<id>/… — returns the normalised link.
    A chshare.link share link is accepted as typed; the service expands it before anything is stored."""
    if share_link_kind(v) == "player":
        return v.strip()
    return normalize_profile_url(v, "player")[0]


CricHeroesUrl = Annotated[str, StringConstraints(max_length=300), AfterValidator(_cricheroes)]


class CricHeroesStats(StrictModel):
    """Career numbers the player copies from their CricHeroes profile. Self-reported: OneShort shows them labelled
    as such, never mixes them into OneShort ratings, and never fetches them from CricHeroes."""

    matches: int | None = Field(default=None, ge=0, le=5000)
    runs: int | None = Field(default=None, ge=0, le=250_000)
    highest_score: str | None = Field(default=None, pattern=r"^\d{1,3}\*?$", description="e.g. 87 or 102*")
    batting_average: float | None = Field(default=None, ge=0, le=300)
    strike_rate: float | None = Field(default=None, ge=0, le=500)
    wickets: int | None = Field(default=None, ge=0, le=10_000)
    best_bowling: str | None = Field(default=None, pattern=r"^\d{1,2}/\d{1,3}$", description="wickets/runs, e.g. 4/18")
    economy: float | None = Field(default=None, ge=0, le=36)
    catches: int | None = Field(default=None, ge=0, le=5000)

    def is_empty(self) -> bool:
        return all(v is None for v in self.model_dump().values())


class CricHeroesStatsOut(CricHeroesStats):
    updated_at: datetime | None = None
    self_reported: bool = True


class CricHeroesIn(StrictModel):
    """Update only the CricHeroes part of a player profile. Omit a field to keep it, send null to remove it."""

    profile_url: CricHeroesUrl | None = None
    stats: CricHeroesStats | None = None


class BattingCareerIn(StrictModel):
    best_runs: int | None = Field(default=None, ge=0, le=300, description="Best T20 score")
    best_balls: int | None = Field(default=None, ge=1, le=120, description="Balls faced in that innings")
    strike_rate: float | None = Field(default=None, ge=0, le=400)
    fours: int | None = Field(default=None, ge=0, le=20_000)
    sixes: int | None = Field(default=None, ge=0, le=20_000)
    average: float | None = Field(default=None, ge=0, le=200, description="Batting average")
    fifties: int | None = Field(default=None, ge=0, le=2000, description="Scores of 50 to 99")
    hundreds: int | None = Field(default=None, ge=0, le=500, description="Scores of 100 or more")

    @model_validator(mode="after")
    def _possible(self) -> "BattingCareerIn":
        if self.best_balls is not None and self.best_runs is None:
            raise ValueError("Add the runs for your best score too")
        if self.best_runs is not None and self.best_balls is not None and self.best_runs > 6 * self.best_balls:
            raise ValueError(f"{self.best_runs} runs needs more than {self.best_balls} balls")
        return self


class BowlingCareerIn(StrictModel):
    best_wickets: int | None = Field(default=None, ge=0, le=10, description="Wickets in the best spell")
    best_runs: int | None = Field(default=None, ge=0, le=150, description="Runs conceded in that spell")
    economy: float | None = Field(default=None, ge=0, le=36)
    wickets: int | None = Field(default=None, ge=0, le=10_000)

    @model_validator(mode="after")
    def _possible(self) -> "BowlingCareerIn":
        if self.best_runs is not None and self.best_wickets is None:
            raise ValueError("Add the wickets for your best figures too")
        if self.wickets is not None and self.best_wickets is not None and self.best_wickets > self.wickets:
            raise ValueError("Your best figures have more wickets than your career total")
        return self


class CareerIn(StrictModel):
    """The player's own career numbers. Anything they don't know is left out; one real number is enough."""

    role: PlayingRole
    matches: int = Field(ge=1, le=3000)
    years_playing: int = Field(ge=0, le=60)
    batting: BattingCareerIn | None = None
    bowling: BowlingCareerIn | None = None
    catches: int | None = Field(default=None, ge=0, le=10_000, description="Catches taken, all matches")

    @model_validator(mode="after")
    def _usable(self) -> "CareerIn":
        parts = [p for p in (self.batting, self.bowling) if p is not None]
        if not any(v is not None for p in parts for v in p.model_dump().values()):
            raise ValueError("Add at least one batting or bowling number")
        if self.batting:
            runs = 4 * (self.batting.fours or 0) + 6 * (self.batting.sixes or 0)
            if runs > 150 * self.matches:
                raise ValueError(f"That's a lot of boundaries for {self.matches} matches. Check the count")
            if (self.batting.fifties or 0) + (self.batting.hundreds or 0) > self.matches:
                raise ValueError(f"That's more fifties and hundreds than {self.matches} matches. Check the count")
        if self.bowling and (self.bowling.wickets or 0) > 10 * self.matches:
            raise ValueError(f"That's more wickets than {self.matches} matches allow. Check the count")
        if (self.catches or 0) > 10 * self.matches:
            raise ValueError(f"That's more catches than {self.matches} matches allow. Check the count")
        return self


class EstimateOut(BaseModel):
    rating: float
    rd: float


class StartingRatingOut(BaseModel):
    """Estimated from self-reported numbers. Never mixed into verified ratings, ranks or leaderboards."""

    overall: EstimateOut
    batting: EstimateOut | None
    bowling: EstimateOut | None
    all_rounder: float | None
    fielding: EstimateOut | None = None
    reasons: list[str]
    career: CareerIn
    new_questions: bool = Field(
        default=False, description="Rated before average, fifties, hundreds and catches were asked: ask them now"
    )
    self_reported: bool = True
    updated_at: datetime


class PlayerProfileIn(StrictModel):
    primary_role: PlayingRole
    secondary_roles: list[PlayingRole] = Field(default_factory=list, max_length=3)
    batting_style: BattingStyle | None = None
    bowling_style: BowlingStyle | None = None
    experience_years: int | None = Field(default=None, ge=0, le=60)
    preferred_formats: list[MatchFormat] = Field(default_factory=list, max_length=4)
    preferred_days: list[Weekday] = Field(default_factory=list, max_length=7)
    preferred_timing: list[TimeOfDay] = Field(default_factory=list, max_length=4)
    cricheroes_profile_url: CricHeroesUrl | None = Field(
        default=None, description="CricHeroes player profile link (omit to keep, null to remove)"
    )
    cricheroes_url: CricHeroesUrl | None = Field(default=None, description="Deprecated alias of cricheroes_profile_url")
    previous_teams: list[ShortText] = Field(default_factory=list, max_length=10)
    bio: LongText | None = None
    locality: ShortText | None = Field(default=None, description="Neighbourhood shown publicly, e.g. 'Sector 18'")
    home_location: GeoPointIn | None = Field(
        default=None, description="Device location (with permission). Never shown to other users."
    )
    availability_visibility: Visibility = Visibility.DISCOVERABLE

    @model_validator(mode="after")
    def _secondary_excludes_primary(self) -> "PlayerProfileIn":
        self.secondary_roles = [r for r in dict.fromkeys(self.secondary_roles) if r != self.primary_role]
        return self


class PlayerStats(BaseModel):
    matches_played: int = 0
    attended: int = 0
    no_shows: int = 0
    late_withdrawals: int = 0
    invitations_received: int = 0
    invitations_responded: int = 0
    response_rate: float | None = None


class PlayerPublicOut(BaseModel):
    """Profile as visible to other users: no location, no contact details."""

    user_id: str
    full_name: str
    profile_image: str | None
    city: str | None
    primary_role: PlayingRole
    secondary_roles: list[PlayingRole]
    batting_style: BattingStyle | None
    bowling_style: BowlingStyle | None
    experience_years: int | None
    preferred_formats: list[MatchFormat]
    preferred_days: list[Weekday]
    preferred_timing: list[TimeOfDay]
    cricheroes_url: str | None
    cricheroes_profile_url: str | None = None
    cricheroes_player_id: str | None = None
    cricheroes_stats: CricHeroesStatsOut | None = None
    previous_teams: list[str]
    bio: str | None
    locality: str | None = None
    average_rating: float | None
    rating_count: int
    rating_breakdown: dict[str, float]
    reliability_score: float
    stats: PlayerStats
    member_since: datetime


class PlayerSelfOut(PlayerPublicOut):
    home_location: GeoPointOut | None
    availability_visibility: Visibility
    missing_fields: list[str]
