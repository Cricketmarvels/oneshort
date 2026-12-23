"""Captain ↔ player chat for a match invitation. It opens as soon as the request is sent, so a captain who
finds a player can say hello with the request; while the request is still waiting, nobody can send more than
PENDING_RUN messages in a row without a reply. It closes if the request is declined, withdrawn or expires.

Only the invitation's player and captain can read or write. The WhatsApp option is a deep link
(wa.me) to the OTHER person's number, offered only when that person has opted in to WhatsApp
(notification_prefs.whatsapp) — OneShort never shows a number to someone who hasn't been allowed it.
"""

from datetime import datetime
from typing import Any

from bson import ObjectId
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.dependencies import ContainerDep, CurrentUser, UserDep
from app.common.enums import NotificationType
from app.common.response import ERROR_RESPONSES, Envelope, ok
from app.common.types import StrictModel, parse_object_id, utcnow
from app.common.whatsapp_links import wa_link, wa_text
from app.core.exceptions import BusinessRuleViolation, NotFound
from app.modules.notifications.service import whatsapp_contact_ok

router = APIRouter(prefix="/invitations", tags=["Chat"], responses=ERROR_RESPONSES)
OPEN = {"accepted", "confirmed"}  # WhatsApp link is offered only here
CHAT = OPEN | {"pending"}
PENDING_RUN = 3


class ChatPerson(BaseModel):
    id: str
    full_name: str
    profile_image: str | None


class ChatMessageOut(BaseModel):
    id: str
    body: str
    mine: bool
    sender_name: str
    created_at: datetime


class ChatThreadOut(BaseModel):
    invitation_id: str
    match_id: str
    match_title: str
    match_start_at: datetime
    other: ChatPerson
    can_send: bool
    waiting: bool = Field(default=False, description="The request has not been answered yet")
    whatsapp_url: str | None = Field(description="wa.me link to the other person, only if they opted in to WhatsApp")
    messages: list[ChatMessageOut]


class ChatMessageIn(StrictModel):
    body: str = Field(min_length=1, max_length=1000)


async def _load(
    c: ContainerDep, user: CurrentUser, invitation_id: str
) -> tuple[dict[str, Any], dict[str, Any], ObjectId]:
    inv = await c.mongo["invitations"].find_one(
        {"_id": parse_object_id(invitation_id, field="invitation", not_found=True)}
    )
    if not inv or user.id not in (inv["player_id"], inv["captain_id"]):
        raise NotFound("Chat not found")
    match = await c.mongo["matches"].find_one({"_id": inv["match_id"]}, {"title": 1, "start_at": 1}) or {}
    other = inv["captain_id"] if user.id == inv["player_id"] else inv["player_id"]
    return inv, match, other


@router.get("/{invitation_id}/chat", response_model=Envelope[ChatThreadOut], summary="Chat for an invitation")
async def thread(invitation_id: str, user: UserDep, c: ContainerDep) -> Envelope[ChatThreadOut]:
    inv, match, other_id = await _load(c, user, invitation_id)
    other = await c.mongo["users"].find_one(
        {"_id": other_id}, {"full_name": 1, "profile_image": 1, "mobile_number": 1, "notification_prefs": 1}
    ) or {"_id": other_id, "full_name": "OneShort player"}
    is_open = inv["invitation_status"] in OPEN
    wa = None
    # Only a player who switched WhatsApp on themselves shares their number (the default-on updates don't).
    if is_open and whatsapp_contact_ok(other.get("notification_prefs")) and other.get("mobile_number"):
        wa = wa_link(
            other["mobile_number"],
            wa_text(other["full_name"], user.full_name, match, c.settings.app_base_url or c.settings.web_base_url),
        )
    rows = [
        m async for m in c.mongo["chat_messages"].find({"invitation_id": inv["_id"]}).sort("created_at", 1).limit(500)
    ]
    names = {inv["player_id"]: None, inv["captain_id"]: None}
    async for u in c.mongo["users"].find({"_id": {"$in": list(names)}}, {"full_name": 1}):
        names[u["_id"]] = u["full_name"]
    return ok(
        ChatThreadOut(
            invitation_id=str(inv["_id"]),
            match_id=str(inv["match_id"]),
            match_title=match.get("title", "Match"),
            match_start_at=match.get("start_at", inv["invited_at"]),
            other=ChatPerson(id=str(other_id), full_name=other["full_name"], profile_image=other.get("profile_image")),
            can_send=inv["invitation_status"] in CHAT,
            waiting=inv["invitation_status"] == "pending",
            whatsapp_url=wa,
            messages=[
                ChatMessageOut(
                    id=str(m["_id"]),
                    body=m["body"],
                    mine=m["sender_id"] == user.id,
                    sender_name=names.get(m["sender_id"]) or "Player",
                    created_at=m["created_at"],
                )
                for m in rows
            ],
        )
    )


@router.post(
    "/{invitation_id}/chat", status_code=201, response_model=Envelope[ChatMessageOut], summary="Send a chat message"
)
async def send(invitation_id: str, data: ChatMessageIn, user: UserDep, c: ContainerDep) -> Envelope[ChatMessageOut]:
    inv, match, other_id = await _load(c, user, invitation_id)
    if inv["invitation_status"] not in CHAT:
        raise BusinessRuleViolation("This chat is closed because the request is no longer active", code="CHAT_CLOSED")
    body = data.body.strip()
    if not body:
        raise BusinessRuleViolation("Write a message first", code="EMPTY_MESSAGE")
    if inv["invitation_status"] == "pending":
        last = c.mongo["chat_messages"].find({"invitation_id": inv["_id"]}, {"sender_id": 1}).sort("created_at", -1)
        recent = [m["sender_id"] async for m in last.limit(PENDING_RUN)]
        if len(recent) == PENDING_RUN and all(s == user.id for s in recent):
            raise BusinessRuleViolation("Wait for a reply before sending more", code="CHAT_WAIT")
    doc = {
        "invitation_id": inv["_id"],
        "match_id": inv["match_id"],
        "sender_id": user.id,
        "body": body,
        "created_at": utcnow(),
    }
    doc["_id"] = (await c.mongo["chat_messages"].insert_one(doc)).inserted_id
    await c.notifications.notify(
        [other_id],
        NotificationType.CHAT_MESSAGE,
        f"New message from {user.full_name}",
        f"{match.get('title', 'Match')}: {body[:120]}",
        {"invitation_id": inv["_id"], "match_id": inv["match_id"]},
    )
    await c.notifications.emit([other_id, user.id], "chat.message", {"invitation_id": str(inv["_id"])})
    return ok(
        ChatMessageOut(
            id=str(doc["_id"]), body=body, mine=True, sender_name=user.full_name, created_at=doc["created_at"]
        )
    )
