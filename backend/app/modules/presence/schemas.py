from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.common.types import StrictModel
from app.common.validators import Name, ShortText


class OpenIn(StrictModel):
    token: str | None = Field(default=None, max_length=64, description="Personal link token, if this device has one")
    device_id: str = Field(min_length=8, max_length=64)
    path: str = Field(default="/", max_length=200)
    standalone: bool = False
    tz: str | None = Field(default=None, max_length=64)


class OpenOut(BaseModel):
    recorded: bool
    name: str | None


class InviteResolveOut(BaseModel):
    name: str
    greeting: str | None


class InviteIn(StrictModel):
    name: Name
    greeting: ShortText | None = None
    user_id: str | None = Field(default=None, description="Link this personal link to an existing account")


class InviteOut(BaseModel):
    id: str
    token: str
    url: str
    name: str
    greeting: str | None
    user_id: str | None
    opens: int
    last_opened_at: datetime | None
    created_at: datetime
    revoked_at: datetime | None


class OpenEventOut(BaseModel):
    id: str
    at: datetime
    name: str
    kind: Literal["user", "invite", "anonymous"]
    user_id: str | None
    invite_id: str | None
    path: str
    standalone: bool
    tz: str | None


class PresenceStats(BaseModel):
    online_now: int = Field(description="Distinct people who opened OneShort in the last 5 minutes")
    today: int
    today_people: int
    week: int
    week_people: int
    alerts: Literal["off", "whatsapp"]
    push_subscriptions: int


class BulkInvitesOut(BaseModel):
    created: int
    existing: int


class PushSubscriptionIn(StrictModel):
    endpoint: str = Field(max_length=2048)
    keys: dict[str, str]


class VapidOut(BaseModel):
    public_key: str | None
