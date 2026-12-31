"""Requests waiting on a captain: players asking to join a match squad or a team, answered from the home screen.

GET  /requests/incoming                  -> every open request across the matches and teams the user manages
POST /requests/incoming/{kind}/{id}/approve
POST /requests/incoming/{kind}/{id}/reject

Approving a match request puts the player in that match's squad and, if they are not in the team yet, in the
team too. Approving a team request makes them a team member. Each answer goes through the existing services,
so the usual guards (squad full, double booking, squad locked) and the player's notification still apply.
A request that has expired, or whose match has started or can no longer change, is not listed.
"""

from datetime import datetime
from typing import Any, Literal

from bson import ObjectId
from fastapi import APIRouter
from pydantic import BaseModel

from app.api.dependencies import ContainerDep, CurrentUser, MatchmakerDep, UserDep
from app.common.enums import AccountStatus
from app.common.response import ERROR_RESPONSES, Envelope, ok
from app.common.types import ensure_utc, parse_object_id, utcnow
from app.core.container import Container
from app.core.exceptions import Conflict, NotFound
from app.modules.invitations.service import InvitationService
from app.modules.matches import lifecycle
from app.modules.teams.policy import ensure_team_manager
from app.modules.teams.schemas import AddMemberIn
from app.modules.teams.service import TeamService

Kind = Literal["match", "team"]
router = APIRouter(prefix="/requests", tags=["Join requests"], responses=ERROR_RESPONSES)


class IncomingRequestOut(BaseModel):
    kind: Kind
    id: str  # invitation id (match) or team membership id (team)
    player_id: str
    player_name: str
    player_image: str | None
    player_role: str | None
    player_city: str | None
    team_id: str
    team_name: str
    in_team: bool  # already a team member (match requests only)
    match_id: str | None
    match_title: str | None
    match_start_at: datetime | None
    ground: str | None
    squad_confirmed: int | None
    squad_capacity: int | None
    message: str | None
    tentative_note: str | None
    asked_at: datetime | None


class AnswerOut(BaseModel):
    kind: Kind
    status: Literal["approved", "rejected"]
    added_to_team: bool


def _as_user(doc: dict[str, Any]) -> CurrentUser:
    return CurrentUser(
        id=doc["_id"],
        roles=list(doc.get("roles", [])),
        account_status=doc.get("account_status", AccountStatus.ACTIVE.value),
        full_name=doc.get("full_name", ""),
        doc=doc,
    )


async def _managed_teams(c: Container, user_id: ObjectId) -> dict[ObjectId, dict[str, Any]]:
    return {
        t["_id"]: t
        async for t in c.mongo["teams"].find(
            {"$or": [{"captain_id": user_id}, {"admin_ids": user_id}], "team_status": {"$ne": "archived"}},
            {"team_name": 1, "captain_id": 1, "admin_ids": 1},
        )
    }


async def incoming(c: Container, user: CurrentUser) -> list[IncomingRequestOut]:
    m = c.mongo
    now = utcnow()
    teams = await _managed_teams(c, user.id)
    out: list[IncomingRequestOut] = []
    players: dict[ObjectId, dict[str, Any]] = {}
    roles: dict[ObjectId, str | None] = {}

    async def player(pid: ObjectId) -> tuple[dict[str, Any], str | None]:
        if pid not in players:
            players[pid] = (
                await m["users"].find_one(
                    {"_id": pid}, {"full_name": 1, "profile_image": 1, "city": 1, "account_status": 1}
                )
                or {}
            )
            prof = await m["player_profiles"].find_one({"user_id": pid}, {"primary_role": 1})
            roles[pid] = (prof or {}).get("primary_role")
        return players[pid], roles[pid]

    # match squads
    q = {
        "direction": "request",
        "invitation_status": "pending",
        "is_active": True,
        "player_id": {"$ne": user.id},  # my own request waits on another captain of the match, not on me
        "$or": [{"captain_id": user.id}, {"team_id": {"$in": list(teams)}}],
    }
    async for inv in m["invitations"].find(q).sort("invited_at", -1).limit(50):
        if inv.get("expires_at") and ensure_utc(inv["expires_at"]) <= now:
            continue
        match = await m["matches"].find_one({"_id": inv["match_id"]})
        if not match or match.get("match_status") not in {s.value for s in lifecycle.ROSTER_MUTABLE}:
            continue
        if match.get("start_at") and ensure_utc(match["start_at"]) <= now:
            continue
        p, role = await player(inv["player_id"])
        if not p or p.get("account_status") == "deleted":
            continue
        team = (
            teams.get(match["team_id"]) or await m["teams"].find_one({"_id": match["team_id"]}, {"team_name": 1}) or {}
        )
        member = await m["team_members"].find_one(
            {"team_id": match["team_id"], "user_id": inv["player_id"]}, {"status": 1}
        )
        out.append(
            IncomingRequestOut(
                kind="match",
                id=str(inv["_id"]),
                player_id=str(inv["player_id"]),
                player_name=p.get("full_name", "Player"),
                player_image=p.get("profile_image"),
                player_role=inv.get("proposed_role") or role,
                player_city=p.get("city"),
                team_id=str(match["team_id"]),
                team_name=team.get("team_name", "Team"),
                in_team=bool(member and member.get("status") == "active"),
                match_id=str(match["_id"]),
                match_title=match.get("title"),
                match_start_at=match.get("start_at"),
                ground=(match.get("venue") or {}).get("name"),
                squad_confirmed=int(match.get("confirmed_count") or 0),
                squad_capacity=int(match.get("squad_capacity") or 11),
                message=inv.get("message"),
                tentative_note=inv.get("commitment_note") if inv.get("commitment") == "tentative" else None,
                asked_at=inv.get("invited_at"),
            )
        )

    # teams
    async for tm in (
        m["team_members"]
        .find({"team_id": {"$in": list(teams)}, "status": "requested"})
        .sort("updated_at", -1)
        .limit(50)
    ):
        p, role = await player(tm["user_id"])
        if not p or p.get("account_status") == "deleted":
            continue
        out.append(
            IncomingRequestOut(
                kind="team",
                id=str(tm["_id"]),
                player_id=str(tm["user_id"]),
                player_name=p.get("full_name", "Player"),
                player_image=p.get("profile_image"),
                player_role=role,
                player_city=p.get("city"),
                team_id=str(tm["team_id"]),
                team_name=teams[tm["team_id"]].get("team_name", "Team"),
                in_team=False,
                match_id=None,
                match_title=None,
                match_start_at=None,
                ground=None,
                squad_confirmed=None,
                squad_capacity=None,
                message=None,
                tentative_note=None,
                asked_at=tm.get("updated_at"),
            )
        )
    out.sort(key=lambda r: ensure_utc(r.asked_at) if r.asked_at else now, reverse=True)
    return out


async def _into_team(c: Container, manager: CurrentUser, team_id: ObjectId, player_id: ObjectId) -> bool:
    """Make the player an active member of the team. Returns True if they were not one before."""
    teams = TeamService(c)
    member = await c.mongo["team_members"].find_one({"team_id": team_id, "user_id": player_id}, {"status": 1})
    status = (member or {}).get("status")
    if status == "active":
        return False
    team = await teams.get_team(team_id)
    if team.get("captain_id") == player_id:
        return False
    if status == "requested":
        await teams.respond_join_request(manager, team_id, player_id, approve=True)
        return True
    pdoc = await c.mongo["users"].find_one({"_id": player_id})
    if not pdoc:
        return False
    if status != "invited":
        try:
            await teams.add_member(manager, team_id, AddMemberIn(user_id=str(player_id)), quiet=True)
        except Conflict:
            pass  # someone else changed it a moment ago; accepting below settles it
    await teams.respond_membership(_as_user(pdoc), team_id, accept=True, quiet=True)
    return True


async def answer(c: Container, user: CurrentUser, kind: Kind, rid: ObjectId, approve: bool) -> AnswerOut:
    if kind == "match":
        svc = InvitationService(c)
        if not approve:
            await svc.reject(user, rid, None)
            return AnswerOut(kind=kind, status="rejected", added_to_team=False)
        inv = await svc._get(rid)
        await svc.confirm(user, rid)  # squad place first: the guards (full, double booking) apply here
        added = False
        try:
            added = await _into_team(c, user, inv["team_id"], inv["player_id"])
        except (Conflict, NotFound):
            added = False  # the squad place is what matters; membership can be sorted on the team page
        return AnswerOut(kind=kind, status="approved", added_to_team=added)

    tm = await c.mongo["team_members"].find_one({"_id": rid})
    if not tm or tm.get("status") != "requested":
        raise NotFound("This request has already been answered", code="NO_JOIN_REQUEST")
    team = await TeamService(c).get_team(tm["team_id"])
    ensure_team_manager(team, user.id)
    await TeamService(c).respond_join_request(user, tm["team_id"], tm["user_id"], approve)
    return AnswerOut(kind=kind, status="approved" if approve else "rejected", added_to_team=approve)


def _rid(request_id: str) -> ObjectId:
    return parse_object_id(request_id, field="request", not_found=True)


@router.get("/incoming", response_model=Envelope[list[IncomingRequestOut]], summary="Join requests waiting on me")
async def list_incoming(user: UserDep, c: ContainerDep) -> Envelope[list[IncomingRequestOut]]:
    return ok(await incoming(c, user))


@router.post(
    "/incoming/{kind}/{request_id}/approve", response_model=Envelope[AnswerOut], summary="Approve a join request"
)
async def approve_request(kind: Kind, request_id: str, user: MatchmakerDep, c: ContainerDep) -> Envelope[AnswerOut]:
    return ok(await answer(c, user, kind, _rid(request_id), True))


@router.post(
    "/incoming/{kind}/{request_id}/reject", response_model=Envelope[AnswerOut], summary="Reject a join request"
)
async def reject_request(kind: Kind, request_id: str, user: MatchmakerDep, c: ContainerDep) -> Envelope[AnswerOut]:
    return ok(await answer(c, user, kind, _rid(request_id), False))
