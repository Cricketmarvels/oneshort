from datetime import date, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.common.enums import AvailabilityStatus, ContributionType, MatchFormat, PlayingRole
from app.common.types import AwareDatetime, GeoPointIn, StrictModel, utcnow
from app.common.validators import ShortText, Timezone

MAX_SLOT_HOURS = 19  # "Anytime" is 5 AM to midnight
#: What a player may type into the form. "paused" and "booked" are set by the app only.
DECLARABLE = (AvailabilityStatus.AVAILABLE, AvailabilityStatus.UNAVAILABLE, AvailabilityStatus.TENTATIVE)
BandKey = Literal["early_morning", "morning", "afternoon", "evening", "night", "anytime"]
#: Local start and end hour of each time band. 24 is midnight at the end of the day.
BANDS: dict[str, tuple[int, int]] = {
    "early_morning": (5, 8),
    "morning": (8, 12),
    "afternoon": (12, 16),
    "evening": (16, 20),
    "night": (20, 24),
    "anytime": (5, 24),
}
BallType = Literal["leather", "tennis"]


def _declarable(v: AvailabilityStatus | None) -> AvailabilityStatus | None:
    if v is not None and v not in DECLARABLE:
        raise ValueError("status must be available, tentative or unavailable")
    return v


MAX_DAYS_AHEAD = 120


class _SlotTimes(StrictModel):
    start_at: AwareDatetime
    end_at: AwareDatetime

    @model_validator(mode="after")
    def _check_times(self) -> "_SlotTimes":
        if self.end_at <= self.start_at:
            raise ValueError("end_at must be after start_at")
        if self.end_at - self.start_at > timedelta(hours=MAX_SLOT_HOURS):
            raise ValueError(f"a slot can be at most {MAX_SLOT_HOURS} hours long")
        now = utcnow()
        if self.end_at <= now:
            raise ValueError("slot must end in the future")
        if self.start_at > now + timedelta(days=MAX_DAYS_AHEAD):
            raise ValueError(f"slots can be at most {MAX_DAYS_AHEAD} days ahead")
        return self


class AvailabilityIn(_SlotTimes):
    timezone: Timezone = "Asia/Kolkata"
    status: AvailabilityStatus = AvailabilityStatus.AVAILABLE
    contribution: ContributionType = Field(
        default=ContributionType.PAYEE,
        description="Pays their share of the match fee (payee) or wants to play free (non_payee)",
    )
    location: GeoPointIn | None = Field(
        default=None, description="Preferred location; defaults to the profile location"
    )
    location_label: ShortText | None = None
    max_travel_km: int = Field(default=10, ge=1, le=50)
    note: ShortText | None = None
    repeat_weeks: int = Field(default=0, ge=0, le=8, description="Also create the same slot for N following weeks")

    _status_ok = field_validator("status")(_declarable)


class AvailabilityUpdateIn(StrictModel):
    start_at: AwareDatetime | None = None
    end_at: AwareDatetime | None = None
    timezone: Timezone | None = None
    status: AvailabilityStatus | None = None
    contribution: ContributionType | None = None
    location: GeoPointIn | None = None
    location_label: ShortText | None = None
    max_travel_km: int | None = Field(default=None, ge=1, le=50)
    note: ShortText | None = None
    prefs: "SlotPrefs | None" = None

    _status_ok = field_validator("status")(_declarable)


class SlotPrefs(StrictModel):
    """Optional detail a player adds to a slot. Empty lists mean "no preference"."""

    roles: list[PlayingRole] = Field(default_factory=list, max_length=4)
    ball_types: list[BallType] = Field(default_factory=list, max_length=2)
    formats: list[MatchFormat] = Field(default_factory=list, max_length=4)
    max_fee_paise: int | None = Field(default=None, ge=0, le=1_000_000)
    grounds: list[ShortText] = Field(default_factory=list, max_length=5)
    open_to_new_team: bool = True
    standby: bool = Field(default=False, description="Happy to be called as a stand-by if someone drops out")


class DayWindowIn(StrictModel):
    start: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$", description="Local time, HH:MM")
    end: str = Field(pattern=r"^(([01]\d|2[0-3]):[0-5]\d|24:00)$", description="Local time, HH:MM; 24:00 = midnight")

    @model_validator(mode="after")
    def _order(self) -> "DayWindowIn":
        if self.end <= self.start:
            raise ValueError("end must be after start")
        return self


class DayIn(StrictModel):
    date: date
    bands: list[BandKey] = Field(default_factory=list, max_length=6)
    custom: list[DayWindowIn] = Field(default_factory=list, max_length=3)

    @model_validator(mode="after")
    def _some(self) -> "DayIn":
        if not self.bands and not self.custom:
            raise ValueError("choose at least one time for each day")
        return self


class PublishIn(StrictModel):
    """ "I'm available": one or more days, each with its own times. Replaces what the player had on those days."""

    confirm: Literal[True] = Field(description="The player pressed the button. Nothing is published without it.")
    timezone: Timezone = "Asia/Kolkata"
    days: list[DayIn] = Field(default_factory=list, max_length=14)
    now: bool = Field(default=False, description="Free right now, for the next few hours")
    contribution: ContributionType = ContributionType.PAYEE
    location: GeoPointIn | None = None
    location_label: ShortText | None = None
    max_travel_km: int = Field(default=10, ge=1, le=50)
    prefs: SlotPrefs = Field(default_factory=SlotPrefs)

    @model_validator(mode="after")
    def _some(self) -> "PublishIn":
        if not self.days and not self.now:
            raise ValueError("choose at least one day")
        if len({d.date for d in self.days}) != len(self.days):
            raise ValueError("each day can be listed once")
        return self


class PauseIn(StrictModel):
    paused: bool
    ids: list[str] = Field(default_factory=list, max_length=100, description="Only these slots; empty = all upcoming")


class DismissIn(StrictModel):
    action: Literal["not_this_week", "later", "close"]
    prompt_key: str | None = Field(default=None, max_length=60)
    timezone: Timezone = "Asia/Kolkata"


class AvailabilityOut(BaseModel):
    """Owner's own view. Includes the location because it is their own data."""

    id: str
    start_at: datetime
    end_at: datetime
    timezone: str
    status: AvailabilityStatus
    contribution: ContributionType
    location_label: str | None
    lat: float
    lng: float
    max_travel_km: int
    note: str | None
    visibility: str
    bands: list[str] = Field(default_factory=list, description="The time bands the player picked, if any")
    prefs: SlotPrefs | None = None
    booked_match_id: str | None = Field(default=None, description="status=booked: the match holding this time")
    released: bool = Field(default=False, description="Handed back from a called-off match; off until switched on")
    urgent: bool = Field(default=False, description='Shared as "free right now"')
    updated_at: datetime | None = None


class PublishOut(BaseModel):
    slots: list[AvailabilityOut]
    skipped: list[str] = Field(default_factory=list, description="Why a chosen time was left out, in plain words")
    matching_matches: int | None = Field(default=None, description="Open games nearby inside these times; None = n/a")


class PromptOptionOut(BaseModel):
    key: str
    label: str
    dates: list[date]


class PromptQuestionOut(BaseModel):
    key: str
    kind: Literal["released", "demand", "weekend", "day"]
    title: str
    body: str
    options: list[PromptOptionOut]
    demand_count: int | None


class PromptDefaultsOut(BaseModel):
    """What the player chose last time, to fill the sheet (and to offer the one-tap "same as last time")."""

    bands: list[str]
    max_travel_km: int
    contribution: ContributionType
    location_label: str | None
    prefs: SlotPrefs | None


class PromptOut(BaseModel):
    enabled: bool
    question: PromptQuestionOut | None = None
    active: list[AvailabilityOut] = Field(default_factory=list, description="Upcoming slots captains can see")
    paused: list[AvailabilityOut] = Field(default_factory=list)
    matching_matches: int | None = Field(default=None, description="Open games nearby inside the active slots")
    defaults: PromptDefaultsOut | None = None
    timezone: str = "Asia/Kolkata"
    now_hours: int = 3
    snoozed_until: datetime | None = Field(default=None, description="The player asked not to be asked until then")
