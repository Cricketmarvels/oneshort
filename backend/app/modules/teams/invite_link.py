"""Team invite link: the captain shares one link; whoever opens it and taps Join becomes a team member.

It replaces "invite by mobile number" on the team page. The link is a secret code. Opening it shows only what
the public team profile already shows (name, area, captain's name, member count). Joining needs a signed-in
account with the agreement accepted; it counts as the captain's invitation plus the player's acceptance, so the
captain is told who joined. The captain or a co-captain can turn the link off; a new one then gets a new code.
"""

import secrets
from typing import Annotated, Any, Literal

from bson import ObjectId
from fastapi import APIRouter, Path
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError

from app.api.dependencies import ContainerDep, CurrentUser, MatchmakerDep
from app.common.enums import AccountStatus
from app.common.response import ERROR_RESPONSES, Envelope, ok
from app.common.types import parse_object_id, utcnow
from app.core.container import Container
from app.core.exceptions import BusinessRuleViolation, Conflict, NotFound
from app.modules.teams.policy import ensure_team_manager
from app.modules.teams.schemas import AddMemberIn
from app.modules.teams.service import TeamService

ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
Code = Annotated[str, Path(min_length=8, max_length=24, pattern=r"^[A-Za-z0-9]+$")]

router = APIRouter(tags=["Team invite link"], responses=ERROR_RESPONSES)


class TeamInviteLinkOut(BaseModel):
    code: str
    url: str
    joined: int
    created_at: Any


class TeamLinkPreviewOut(BaseModel):
    state: Literal["open", "closed"]
    team_id: str
    team_name: str
    area: str | None
    city: str | None
    captain_name: str | None
    member_count: int
    logo: str | None


class TeamLinkJoinOut(BaseModel):
    status: Literal["joined", "already_member"]
    team_id: str
    team_name: str


def _url(c: Container, code: str) -> str:
    base = (c.settings.app_base_url or "").rstrip("/")
    return f"{base}/t/{code}"


def _out(c: Container, link: dict[str, Any]) -> TeamInviteLinkOut:
    return TeamInviteLinkOut(
        code=link["code"],
        url=_url(c, link["code"]),
        joined=len(link.get("joined_ids") or []),
        created_at=link["created_at"],
    )


async def get_or_create(c: Container, user: CurrentUser, team_id: ObjectId) -> TeamInviteLinkOut:
    team = await TeamService(c).get_team(team_id)
    ensure_team_manager(team, user.id)
    col = c.mongo["team_invite_links"]
    link = await col.find_one({"team_id": team_id, "active": True})
    if link:
        return _out(c, link)
    for _ in range(5):
        doc = {
            "team_id": team_id,
            "code": "".join(secrets.choice(ALPHABET) for _ in range(10)),
            "active": True,
            "created_by": user.id,
            "created_at": utcnow(),
            "joined_ids": [],
        }
        try:
            await col.insert_one(doc)
        except DuplicateKeyError:  # the code is taken, or another request made the link first
            link = await col.find_one({"team_id": team_id, "active": True})
            if link:
                return _out(c, link)
            continue
        await c.audit.log(
            actor_id=user.id,
            action="team.invite_link_created",
            entity_type="team",
            entity_id=team_id,
            request_id=user.request_id,
        )
        return _out(c, doc)
    raise Conflict("Could not create the link. Try again.", code="LINK_RETRY")


async def turn_off(c: Container, user: CurrentUser, team_id: ObjectId) -> None:
    team = await TeamService(c).get_team(team_id)
    ensure_team_manager(team, user.id)
    res = await c.mongo["team_invite_links"].update_many(
        {"team_id": team_id, "active": True}, {"$set": {"active": False, "closed_at": utcnow(), "closed_by": user.id}}
    )
    if res.modified_count:
        await c.audit.log(
            actor_id=user.id,
            action="team.invite_link_closed",
            entity_type="team",
            entity_id=team_id,
            request_id=user.request_id,
        )


async def _link_and_team(c: Container, code: str) -> tuple[dict[str, Any], dict[str, Any]]:
    link = await c.mongo["team_invite_links"].find_one({"code": code})
    if not link:
        raise NotFound("This team link does not exist. Ask the captain for a new one.", code="TEAM_LINK_NOT_FOUND")
    return link, await TeamService(c).get_team(link["team_id"])


async def preview(c: Container, code: str) -> TeamLinkPreviewOut:
    link, team = await _link_and_team(c, code)
    captain = await c.mongo["users"].find_one({"_id": team["captain_id"]}, {"full_name": 1})
    return TeamLinkPreviewOut(
        state="open" if link.get("active") else "closed",
        team_id=str(team["_id"]),
        team_name=team["team_name"],
        area=team.get("area"),
        city=team.get("city"),
        captain_name=(captain or {}).get("full_name"),
        member_count=int(team.get("member_count") or 0),
        logo=team.get("logo"),
    )


async def join(c: Container, user: CurrentUser, code: str) -> TeamLinkJoinOut:
    link, team = await _link_and_team(c, code)
    out = TeamLinkJoinOut(status="already_member", team_id=str(team["_id"]), team_name=team["team_name"])
    teams = TeamService(c)
    member = await c.mongo["team_members"].find_one({"team_id": team["_id"], "user_id": user.id})
    if team["captain_id"] == user.id or (member and member.get("status") == "active"):
        return out
    if not link.get("active"):
        raise BusinessRuleViolation("The captain has turned this link off. Ask for a new one.", code="TEAM_LINK_CLOSED")
    captain_doc = await c.mongo["users"].find_one({"_id": team["captain_id"]})
    if not captain_doc:
        raise NotFound("This team has no captain right now.", code="TEAM_NO_CAPTAIN")
    captain = CurrentUser(
        id=captain_doc["_id"],
        roles=list(captain_doc.get("roles", [])),
        account_status=captain_doc.get("account_status", AccountStatus.ACTIVE.value),
        full_name=captain_doc.get("full_name", ""),
        doc=captain_doc,
    )
    if not member or member.get("status") != "invited":
        await teams.add_member(captain, team["_id"], AddMemberIn(user_id=str(user.id)), quiet=True)
    await teams.respond_membership(user, team["_id"], accept=True)  # tells the captain who joined
    await c.mongo["team_invite_links"].update_one({"_id": link["_id"]}, {"$addToSet": {"joined_ids": user.id}})
    out.status = "joined"
    return out


def _tid(team_id: str) -> ObjectId:
    return parse_object_id(team_id, field="team", not_found=True)


@router.post(
    "/teams/{team_id}/invite-link",
    response_model=Envelope[TeamInviteLinkOut],
    summary="Get the team's invite link (made on first use)",
)
async def link_get_or_create(team_id: str, user: MatchmakerDep, c: ContainerDep) -> Envelope[TeamInviteLinkOut]:
    return ok(await get_or_create(c, user, _tid(team_id)))


@router.delete("/teams/{team_id}/invite-link", status_code=204, summary="Turn the team's invite link off")
async def link_turn_off(team_id: str, user: MatchmakerDep, c: ContainerDep) -> None:
    await turn_off(c, user, _tid(team_id))


@router.get(
    "/team-links/{code}",
    response_model=Envelope[TeamLinkPreviewOut],
    summary="What a team invite link leads to (public)",
)
async def link_preview(code: Code, c: ContainerDep) -> Envelope[TeamLinkPreviewOut]:
    return ok(await preview(c, code))


@router.post(
    "/team-links/{code}/join", response_model=Envelope[TeamLinkJoinOut], summary="Join the team this link is for"
)
async def link_join(code: Code, user: MatchmakerDep, c: ContainerDep) -> Envelope[TeamLinkJoinOut]:
    return ok(await join(c, user, code))
