"""A captain puts players of the match's own team straight into the squad.

A team's regulars often say yes outside the app (the WhatsApp group, a team poll, at the ground). The captain
opens the match, sees the team's players who are not in the squad yet, ticks the ones who are playing and adds
them. Each added player takes a squad place at once and is told: in the app, by push, and on WhatsApp when they
have a confirmed number and have not switched WhatsApp updates off (the same "you're in the squad" message as an
approved request).

Nothing new is stored: an added player is a join request the captain approves in the same step, so the squad
size limit, the double-booking check, a player's own "not available" and every later rule (leaving, fees,
reminders) work exactly as for any other squad player.

GET  /matches/{id}/team-players   the team's players not in the squad, with what the app knows about that day
POST /matches/{id}/team-players   add the ticked players; one result per player
"""

from typing import Any, Literal
from zoneinfo import ZoneInfo

from bson import ObjectId
from pydantic import BaseModel, Field

from app.api.dependencies import CurrentUser
from app.common.enums import AccountStatus, PlayingRole
from app.common.enums import InvitationDirection as D
from app.common.enums import InvitationStatus as S
from app.common.types import StrictModel, ensure_utc, parse_object_id
from app.core.container import Container
from app.core.exceptions import AppError
from app.modules.availability.service import AvailabilityService
from app.modules.invitations.schemas import JoinRequestIn
from app.modules.invitations.service import InvitationService
from app.modules.matches import lifecycle
from app.modules.matches.service import MatchAccess
from app.modules.users.schemas import PublicUserOut, public_user

Asked = Literal["invited", "said_yes", "asked"]

#: Why a player could not be added, in the captain's words (the join-request errors are worded for the player).
_WHY = {
    "ALREADY_IN_SQUAD": "Already in the squad",
    "PLAYER_UNAVAILABLE": "Marked not available at this time",
    "PLAYER_DOUBLE_BOOKED": "Already in another match at this time",
    "SQUAD_FULL": "The squad is full",
    "PLAYER_PROFILE_MISSING": "Has not set up a player profile yet",
    "PLAYER_RESTRICTED": "Cannot be added right now",
    "PLAYER_NOT_FOUND": "This account is no longer active",
    "MATCH_NOT_RECRUITING": "This squad can no longer change",
    "ROSTER_LOCKED": "This squad can no longer change",
}


class TeamPlayerOut(BaseModel):
    player: PublicUserOut
    primary_role: PlayingRole | None
    availability_state: str = Field(description="available | tentative | partial | unknown | unavailable")
    poll_answer: Literal["yes", "no"] | None = Field(
        description="Their answer in the team's day poll for the match day: ticked that day, or answered without it"
    )
    asked: Asked | None = Field(description="Invited and not answered, said yes to an invitation, or asked to join")
    can_add: bool
    why_not: str | None


class TeamPlayersOut(BaseModel):
    places_left: int
    open: bool = Field(description="The squad can still change")
    players: list[TeamPlayerOut]


class TeamAddIn(StrictModel):
    player_ids: list[str] = Field(min_length=1, max_length=30)


class TeamAddResult(BaseModel):
    player_id: str
    name: str
    ok: bool
    error_code: str | None = None
    message: str | None = None


class TeamAddOut(BaseModel):
    added: int
    places_left: int
    results: list[TeamAddResult]


def _as_user(doc: dict[str, Any]) -> CurrentUser:
    return CurrentUser(
        id=doc["_id"],
        roles=list(doc.get("roles", [])),
        account_status=doc.get("account_status", AccountStatus.ACTIVE.value),
        full_name=doc.get("full_name", ""),
        doc=doc,
    )


class TeamAddService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.m = c.mongo
        self.access = MatchAccess(c)
        self.avail = AvailabilityService(c)

    async def _members(self, match: dict[str, Any], team: dict[str, Any] | None) -> set[ObjectId]:
        ids = {
            r["user_id"]
            async for r in self.m["team_members"].find(
                {"team_id": match["team_id"], "status": "active"}, {"user_id": 1}
            )
        }
        if team and team.get("captain_id"):
            ids.add(team["captain_id"])
        return ids

    @staticmethod
    def _may_pick(match: dict[str, Any], user: CurrentUser, pid: ObjectId) -> bool:
        """Anyone in the team but yourself: another captain of the match lets you in (the join request).
        Whoever set the match up has nobody to ask, so they alone may add themselves."""
        return pid != user.id or match["captain_id"] == user.id

    async def _poll_answers(self, match: dict[str, Any]) -> dict[ObjectId, Literal["yes", "no"]]:
        """What each player answered in the team's day polls about the match day (the newest poll wins)."""
        tz = ZoneInfo(match.get("timezone") or "Asia/Kolkata")
        day = ensure_utc(match["start_at"]).astimezone(tz).date()
        answers: dict[ObjectId, Literal["yes", "no"]] = {}
        async for poll in self.m["polls"].find({"team_id": match["team_id"]}).sort("created_at", -1).limit(10):
            that_day = {o["id"] for o in poll["options"] if ensure_utc(o["start_at"]).astimezone(tz).date() == day}
            if not that_day:
                continue
            async for v in self.m["poll_votes"].find({"poll_id": poll["_id"]}, {"user_id": 1, "option_ids": 1}):
                answers.setdefault(v["user_id"], "yes" if that_day & set(v.get("option_ids") or []) else "no")
        return answers

    async def players(self, user: CurrentUser, match_id: ObjectId) -> TeamPlayersOut:
        match, team = await self.access.load_managed(match_id, user)
        seated = {
            r["player_id"]
            async for r in self.m["match_rosters"].find({"match_id": match_id, "is_active": True}, {"player_id": 1})
        }
        ids = [i for i in await self._members(match, team) if i not in seated and self._may_pick(match, user, i)]
        users = {
            u["_id"]: u
            async for u in self.m["users"].find({"_id": {"$in": ids}, "account_status": AccountStatus.ACTIVE.value})
        }
        roles = {
            p["user_id"]: p.get("primary_role")
            async for p in self.m["player_profiles"].find({"user_id": {"$in": ids}}, {"user_id": 1, "primary_role": 1})
        }
        asks: dict[ObjectId, Asked] = {}
        async for inv in self.m["invitations"].find(
            {
                "match_id": match_id,
                "is_active": True,
                "invitation_status": {"$in": [S.PENDING.value, S.ACCEPTED.value]},
            },
            {"player_id": 1, "direction": 1, "invitation_status": 1},
        ):
            invite = inv["direction"] == D.INVITE
            asks[inv["player_id"]] = (
                "asked" if not invite else "said_yes" if inv["invitation_status"] == S.ACCEPTED else "invited"
            )
        polls = await self._poll_answers(match)
        start, end = ensure_utc(match["start_at"]), ensure_utc(match["end_at"])
        out: list[TeamPlayerOut] = []
        for uid, u in users.items():
            state = (await self.avail.status_for_window(uid, start, end))["state"]
            why = (
                _WHY["PLAYER_PROFILE_MISSING"]
                if uid not in roles
                else _WHY["PLAYER_UNAVAILABLE"]
                if state == "unavailable"
                else None
            )
            out.append(
                TeamPlayerOut(
                    player=public_user(u),
                    primary_role=roles.get(uid),
                    availability_state=state,
                    poll_answer=polls.get(uid),
                    asked=asks.get(uid),
                    can_add=why is None,
                    why_not=why,
                )
            )
        # who most likely said yes comes first: asked or accepted, ticked the day in the poll, marked available
        rank = {"available": 0, "tentative": 1, "partial": 2, "unknown": 2, "unavailable": 4}
        out.sort(
            key=lambda p: (
                not p.can_add,
                p.asked not in ("asked", "said_yes"),
                p.poll_answer != "yes",
                rank.get(p.availability_state, 3),
                p.player.full_name.lower(),
            )
        )
        return TeamPlayersOut(
            places_left=max(0, match["squad_capacity"] - match.get("confirmed_count", 0)),
            open=match["match_status"] in {s.value for s in lifecycle.ROSTER_MUTABLE},
            players=out,
        )

    async def add(self, user: CurrentUser, match_id: ObjectId, data: TeamAddIn) -> TeamAddOut:
        match, team = await self.access.load_managed(match_id, user)
        members = await self._members(match, team)
        invites = InvitationService(self.c)
        results: list[TeamAddResult] = []
        for raw in dict.fromkeys(data.player_ids):
            pid = parse_object_id(raw, field="player")
            doc = await self.m["users"].find_one({"_id": pid})
            name = (doc or {}).get("full_name") or "Player"

            def no(code: str, message: str, pid: ObjectId = pid, name: str = name) -> TeamAddResult:
                return TeamAddResult(player_id=str(pid), name=name, ok=False, error_code=code, message=message)

            if not doc or pid not in members:
                results.append(no("NOT_IN_TEAM", "Not a player of this team"))
                continue
            if not self._may_pick(match, user, pid):
                results.append(no("OWN_REQUEST", "Ask for your place on the match page: another captain approves it"))
                continue
            try:
                live = await invites.col.find_one({"match_id": match_id, "player_id": pid, "is_active": True})
                if live and live["invitation_status"] == S.CONFIRMED:
                    results.append(no("ALREADY_IN_SQUAD", _WHY["ALREADY_IN_SQUAD"]))
                    continue
                if live and live["direction"] == D.INVITE and live["invitation_status"] == S.PENDING:
                    # an unanswered invitation is overtaken by the captain adding them: closed quietly, no message
                    await invites._transition(live, S.CANCELLED, user.id, "Added to the squad by the captain")
                    live = None
                inv_id = (
                    live["_id"]
                    if live  # they asked, or said yes to an invitation: adding them is approving that
                    else ObjectId(
                        (
                            await invites.request_join(
                                _as_user(doc),
                                match_id,
                                JoinRequestIn(message="Added by the captain from the team"),
                                quiet=True,
                                by_captain=True,
                            )
                        ).id
                    )
                )
                await invites.confirm(user, inv_id, added=True)
                results.append(TeamAddResult(player_id=str(pid), name=name, ok=True))
            except AppError as err:
                results.append(no(err.code, _WHY.get(err.code, err.message)))
        now = await self.m["matches"].find_one({"_id": match_id}, {"squad_capacity": 1, "confirmed_count": 1}) or match
        return TeamAddOut(
            added=sum(r.ok for r in results),
            places_left=max(0, now["squad_capacity"] - now.get("confirmed_count", 0)),
            results=results,
        )
