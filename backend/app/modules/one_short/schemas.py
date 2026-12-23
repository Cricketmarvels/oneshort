from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.common.types import ObjectIdStr, StrictModel
from app.modules.users.schemas import PublicUserOut

Role = Literal["batsman", "bowler", "wicketkeeper", "all_rounder"]
Detail = Literal["fast", "spin"]


class OneShortPreviewIn(StrictModel):
    text: str | None = Field(default=None, max_length=300, description="The captain's sentence. Optional.")
    match_id: ObjectIdStr | None = None
    role: Role | None = Field(default=None, description="The captain's correction; wins over the sentence")
    role_detail: Detail | None = None
    count: int | None = Field(default=None, ge=1, le=11)
    radius_km: int | None = None
    expires_minutes: int | None = Field(default=None, ge=5, le=24 * 60)


class OneShortStartIn(StrictModel):
    match_id: ObjectIdStr
    role: Role
    role_detail: Detail | None = None
    count: int = Field(default=1, ge=1, le=11)
    radius_km: int = 10
    expires_minutes: int | None = Field(default=None, ge=5, le=24 * 60)
    idempotency_key: str = Field(min_length=8, max_length=80, description="One per tap of Find & Invite")


class OneShortExpandIn(StrictModel):
    radius_km: int


class OneShortExtendIn(StrictModel):
    minutes: int = Field(default=15, ge=5, le=120)


class OneShortDraftOut(BaseModel):
    """What the sentence said. Never applied to the match."""

    count: int | None
    role: Role | None
    role_detail: Detail | None
    role_label: str | None
    start_at: datetime | None
    date: date | None
    fee_paise: int | None = Field(description="None = not stated, 0 = free")
    fee_basis: Literal["per_player", "total"] | None
    place: str | None
    city: str | None
    unclear: list[str]


class OneShortMatchOut(BaseModel):
    id: str
    title: str
    team_name: str | None
    start_at: datetime
    timezone: str
    when: str
    ground: str | None
    area: str | None
    city: str | None
    fee_paise: int
    confirmed: int
    capacity: int
    status: str


class OneShortConflictOut(BaseModel):
    field: Literal["time", "fee", "place", "count", "match"]
    message: str
    confirm: bool = Field(default=False, description="The captain must tick this before Find & Invite")
    blocking: bool = Field(default=False, description="Nothing can be sent until this is fixed")


class OneShortCandidateOut(BaseModel):
    player: PublicUserOut
    role_fit: Literal["primary", "secondary"]
    approx_distance_km: float
    score: int = Field(description="Suitability, 0 to 100. Not a chance of accepting.")
    reasons: list[str]
    time_to_confirm: bool = Field(description="Said they are free that day, not at this exact time")
    signals: dict[str, float]


class OneShortPreviewOut(BaseModel):
    draft: OneShortDraftOut
    match: OneShortMatchOut | None
    role: Role | None
    role_detail: Detail | None
    role_label: str | None
    count: int
    radius_km: int
    expires_minutes: int
    missing: list[str]
    conflicts: list[OneShortConflictOut]
    eligible: int
    candidates: list[OneShortCandidateOut]
    suggested_match_id: str | None
    dispatch_on: bool
    invitations_sent: int = 0


class OneShortSearchOut(BaseModel):
    id: str
    match: OneShortMatchOut
    state: Literal["active", "filled", "cancelled", "expired"]
    end_reason: str | None
    role: Role
    role_label: str | None
    radius_km: int
    requested: int
    filled: int
    started_at: datetime
    expires_at: datetime
    seconds_left: int
    eligible: int
    invited: int
    pending: int
    declined: int
    viewed: int
    next_batch_at: datetime | None
    offer_expand: bool
    wider_radii_km: list[int]
    dispatch_error: str | None
    confirmed_players: list[PublicUserOut]
    squad_complete: bool


class OneShortInviteOut(BaseModel):
    id: str
    status: Literal["pending", "accepted", "declined", "closed", "expired"]
    closed_reason: str | None
    message: str | None
    team_name: str | None
    role: str | None
    role_label: str | None
    match_id: str
    match_title: str
    start_at: datetime | None
    timezone: str
    when: str | None
    ground: str | None
    area: str | None
    city: str | None
    approx_distance_km: float | None
    fee_paise: int
    positions_left: int
    time_to_confirm: bool
    expires_at: datetime
    squad_confirmed: int
    squad_capacity: int
