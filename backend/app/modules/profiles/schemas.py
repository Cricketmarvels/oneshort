"""Shapes for the profile page: one person, seen as a player and as a captain.

Nothing here may carry contact details, date of birth, coordinates, payment details or account internals.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Result = Literal["won", "lost", "tie", "no_result"]
ViewerState = Literal["manager", "in_squad", "invited", "requested", "can_request", "full", "closed"]


class ProfileUser(BaseModel):
    id: str
    full_name: str
    profile_image: str | None
    cover_image: str | None
    place: str | None = Field(description="Area or city as text. Never a map point")
    member_since: datetime


class MissingItem(BaseModel):
    key: Literal["photo", "role", "availability", "cricheroes", "whatsapp", "cover"]
    label: str
    to: str = Field(description="App route where the owner can fix it")


class Completion(BaseModel):
    percent: int = Field(ge=0, le=100)
    missing: list[MissingItem]


class AvailabilityNext(BaseModel):
    start_at: datetime
    end_at: datetime
    timezone: str
    location_label: str | None
    max_travel_km: int | None
    contribution: str | None


class AvailabilitySlot(BaseModel):
    start_at: datetime
    end_at: datetime


class ProfileAvailability(BaseModel):
    status: Literal["available", "unavailable"]
    label: str = Field(description="'Available today', 'Available Sunday', 'Available 3 Jan', 'Currently unavailable'")
    next: AvailabilityNext | None
    slots: list[AvailabilitySlot] = Field(description="Upcoming available slots, soonest first (up to 7)")


class ProfileRating(BaseModel):
    overall: float | None = Field(description="Out of 10, the same number as the rating card")
    source: Literal["verified", "assessed", "self"] | None = Field(
        description="verified: has verified matches; assessed: captains or teammates rated them; "
        "self: only the player's own career answers; None: no rating yet"
    )
    verified_matches: int
    captains: int
    teammates: int


class ProfileReliability(BaseModel):
    attended: int
    marked: int
    rate: float | None


class PlayerTeam(BaseModel):
    id: str
    team_name: str
    logo: str | None
    area: str | None
    city: str | None
    member_role: str = Field(description="captain | admin (co-captain) | member")


class PlayedMatch(BaseModel):
    match_id: str
    title: str
    team_name: str
    start_at: datetime
    result: Result | None


class PlayerViewer(BaseModel):
    can_invite: bool = Field(description="The viewer runs an upcoming match with a place open and may invite them")


class PlayerPart(BaseModel):
    primary_role: str | None
    secondary_roles: list[str]
    batting_style: str | None
    bowling_style: str | None
    preferred_formats: list[str]
    experience_years: int | None
    bio: str | None
    cricheroes_url: str | None
    availability: ProfileAvailability
    rating: ProfileRating
    reliability: ProfileReliability | None = Field(description="None until at least 3 matches have attendance marked")
    teams: list[PlayerTeam]
    recent_matches: list[PlayedMatch]
    viewer: PlayerViewer


class CaptainTeam(BaseModel):
    id: str
    team_name: str
    logo: str | None
    cover_image: str | None
    area: str | None
    city: str | None
    member_count: int
    formats: list[str]
    role: Literal["captain", "co_captain"]
    my_membership: str | None = Field(description="The viewer's: captain | admin | member | invited | requested | None")


class RoleNeed(BaseModel):
    role: str
    count: int


class MatchBrief(BaseModel):
    id: str
    title: str
    team_id: str
    team_name: str
    start_at: datetime
    timezone: str
    format: str
    ground: str | None = Field(description="Ground name; None for viewers who are not part of the match")
    locality: str | None
    fee_per_player_paise: int | None
    capacity: int
    confirmed: int
    needs: list[RoleNeed]
    open_to_outside: bool
    viewer_state: ViewerState


class CaptainRecent(BaseModel):
    match_id: str
    title: str
    team_name: str
    start_at: datetime
    result: Result | None
    opponent: str | None
    margin: str | None


class CaptainRecord(BaseModel):
    organised: int
    completed: int
    won: int
    lost: int
    win_rate: float | None = Field(description="Won out of won + lost; None until 3 matches have such a result")


class CaptainPart(BaseModel):
    status: Literal["recruiting", "squad_complete", "not_recruiting"]
    teams: list[CaptainTeam]
    next_match: MatchBrief | None
    upcoming: list[MatchBrief]
    recent: list[CaptainRecent]
    record: CaptainRecord


class ProfileOut(BaseModel):
    user: ProfileUser
    is_self: bool
    has_player: bool
    has_captain: bool
    completion: Completion | None = Field(description="Only on your own profile")
    player: PlayerPart | None
    captain: CaptainPart | None
