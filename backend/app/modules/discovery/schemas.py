from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.common.enums import (
    BattingStyle,
    BowlingStyle,
    ContributionType,
    MatchCategory,
    MatchFormat,
    PlayingRole,
)
from app.common.response import PageMeta
from app.common.types import AwareDatetime, GeoPointIn, ObjectIdStr, StrictModel
from app.modules.users.schemas import PublicUserOut

Radius = Literal[5, 10, 15, 20]
GameRadius = Literal[5, 10, 15, 20, 30, 50]  # a player looking for a game may look wider than a captain's search


class PlayerSearchIn(StrictModel):
    match_id: ObjectIdStr | None = Field(default=None, description="Use the match's venue and time window")
    start_at: AwareDatetime | None = None
    end_at: AwareDatetime | None = None
    location: GeoPointIn | None = Field(default=None, description="Search origin (venue) when no match_id")
    radius_km: Radius = 10
    roles: list[PlayingRole] = Field(default_factory=list, max_length=4)
    players_needed: int | None = Field(default=None, ge=1, le=22)
    role_counts: dict[PlayingRole, int] = Field(
        default_factory=dict,
        description="How many of each role you need, e.g. {bowler: 1, wicket_keeper: 1, batsman: 3}. "
        "Implies roles and (if unset) players_needed = total.",
    )
    min_rating: float | None = Field(default=None, ge=1, le=5)
    include_tentative: bool = True
    allow_partial: bool = False
    any_overlap: bool = Field(default=False, description="Anyone free at some point in the window (a day or a week)")
    ball_type: Literal["leather", "tennis"] | None = Field(default=None, description="Skip players who said no to it")
    pays: bool | None = Field(default=None, description="True: only players paying their share; False: playing free")
    standby: bool = Field(default=False, description="Only players who said they are happy to be a stand-by")
    page: int = Field(default=1, ge=1, le=100)
    page_size: int = Field(default=20, ge=1, le=50)

    @model_validator(mode="after")
    def _origin(self) -> "PlayerSearchIn":
        if any(n < 1 or n > 11 for n in self.role_counts.values()):
            raise ValueError("each role count must be between 1 and 11")
        if self.role_counts:
            self.roles = list(dict.fromkeys([*self.roles, *self.role_counts]))
            if self.players_needed is None:
                self.players_needed = min(22, sum(self.role_counts.values()))
        if self.match_id is None:
            if self.start_at is None or self.end_at is None or self.location is None:
                raise ValueError("provide match_id, or start_at + end_at + location")
            if self.end_at <= self.start_at:
                raise ValueError("end_at must be after start_at")
        return self


class PlayerResultOut(BaseModel):
    player: PublicUserOut
    primary_role: PlayingRole
    secondary_roles: list[PlayingRole]
    role_match: Literal["primary", "secondary", "any"]
    matched_role: PlayingRole | None = Field(
        default=None, description="Which requested role this player fills (primary role preferred)"
    )
    batting_style: BattingStyle | None
    bowling_style: BowlingStyle | None
    experience_years: int | None
    approx_distance_km: float = Field(description="Rounded to 0.5 km; exact location is never disclosed")
    availability_status: Literal["available", "tentative"]
    contribution: ContributionType = Field(
        default=ContributionType.PAYEE,
        description="What the player declared on the slot covering this match: pays their share, or plays free",
    )
    coverage: float
    average_rating: float | None
    rating_count: int
    reliability_score: float
    matches_played: int
    is_team_member: bool
    score: float
    score_breakdown: dict[str, float]
    whatsapp_url: str | None = Field(
        default=None, description="wa.me link, only if the player said yes to WhatsApp contact and has a number"
    )
    reason: str | None = Field(default=None, description="Why this player is listed, in plain words")
    available_from: datetime | None = Field(default=None, description="Start of the player's free time in the window")
    available_to: datetime | None = None
    available_now: bool = Field(default=False, description="Free at this moment")
    standby: bool = Field(default=False, description="Said they are happy to be called as a stand-by")
    ball_types: list[str] = Field(default_factory=list, description="Ball types the player asked for; empty = any")


class PlayerSearchMeta(PageMeta):
    radius_km: int
    ranker: str
    players_needed: int | None
    role_counts: dict[str, int] = Field(default_factory=dict)
    role_supply: dict[str, int] = Field(
        default_factory=dict, description="Available players found per requested role (all pages)"
    )


class PlayerSearchOut(BaseModel):
    data: list[PlayerResultOut]
    meta: PlayerSearchMeta


class TeamSearchIn(StrictModel):
    location: GeoPointIn | None = Field(default=None, description="Defaults to your profile location")
    radius_km: GameRadius = 10
    start_at: AwareDatetime | None = Field(default=None, description="Window start (match must start after)")
    end_at: AwareDatetime | None = Field(default=None, description="Window end (match must end before)")
    starts_before: AwareDatetime | None = Field(
        default=None, description="Match must start before this (a day search: games starting that day)"
    )
    use_my_availability: bool = Field(default=False, description="Only matches inside my declared slots")
    saved_only: bool = Field(default=False, description="Only games I saved")
    role: PlayingRole | None = None
    format: MatchFormat | None = None
    category: MatchCategory | None = None
    max_fee_paise: int | None = Field(default=None, ge=0)
    page: int = Field(default=1, ge=1, le=100)
    page_size: int = Field(default=20, ge=1, le=50)


class TeamBrief(BaseModel):
    id: str
    team_name: str
    logo: str | None
    category: MatchCategory
    area: str | None
    average_rating: float | None
    captain: PublicUserOut
    captain_rating: float | None


class OpportunityOut(BaseModel):
    match_id: str
    cover_image: str | None = None
    match_code: str
    title: str
    start_at: datetime
    end_at: datetime
    timezone: str
    format: MatchFormat
    category: MatchCategory
    area: str | None
    city: str | None
    approx_distance_km: float
    vacancies: int
    squad_capacity: int
    roles_needed: dict[str, int]
    per_head_fee_paise: int
    default_contribution_type: str
    team: TeamBrief
    my_status: str | None
    venue_name: str | None = Field(default=None, description="The ground's name, as the captain entered it")
    saved: bool = Field(default=False, description="The player bookmarked this game")


class TeamSearchOut(BaseModel):
    data: list[OpportunityOut]
    meta: PageMeta
