"""Team polls: a captain (or co-captain) asks the team which day and time to play.

The captain lists two to four day-and-time options. Every active member of that team is notified with a link
(/poll/<id>) that opens the poll on their home screen. Members tick every option they can play, or say they can't
make any; they can change their answer while the poll is open. Everyone in the team sees who picked what (it is a
team decision, like a group-chat poll). The captain closes it, optionally naming the option the team will play.

A poll also stops taking answers once its last option has started.
"""

from datetime import datetime, timedelta
from typing import Annotated, Any, Literal
from urllib.parse import quote
from uuid import uuid4
from zoneinfo import ZoneInfo

from bson import ObjectId
from fastapi import APIRouter, Query
from pydantic import AwareDatetime, BaseModel, Field

from app.api.dependencies import ContainerDep, CurrentUser, UserDep
from app.common.enums import NotificationType
from app.common.response import ERROR_RESPONSES, Envelope, ok
from app.common.types import StrictModel, ensure_utc, parse_object_id, utcnow
from app.core.container import Container
from app.core.exceptions import BusinessRuleViolation, Forbidden, NotFound, ValidationFailed
from app.modules.teams.policy import can_manage_team, ensure_team_manager
from app.modules.users.schemas import PublicUserOut, public_user

router = APIRouter(tags=["Polls"], responses=ERROR_RESPONSES)

IST = ZoneInfo("Asia/Kolkata")
MAX_OPEN_PER_TEAM = 3
DEFAULT_QUESTION = "When should we play?"


class PollOptionIn(StrictModel):
    start_at: AwareDatetime = Field(description="Day and start time of this option")
    end_at: AwareDatetime | None = Field(default=None, description="Optional end time")


class PollIn(StrictModel):
    question: str = Field(default=DEFAULT_QUESTION, min_length=3, max_length=120)
    options: list[PollOptionIn] = Field(min_length=2, max_length=4)


class VoteIn(StrictModel):
    option_ids: list[str] = Field(max_length=4, description="Every option you can play. Empty = can't make any.")


class CloseIn(StrictModel):
    chosen_option_id: str | None = Field(default=None, description="The option the team will play, if decided")


class PollOptionOut(BaseModel):
    id: str
    start_at: datetime
    end_at: datetime | None
    label: str = Field(description="e.g. 'Sat 27 Dec, 7:00 AM'")
    votes: int
    voters: list[PublicUserOut]
    mine: bool = Field(description="I ticked this option")


class PollOut(BaseModel):
    id: str
    team_id: str
    team_name: str
    question: str
    created_by: PublicUserOut
    created_at: datetime
    status: Literal["open", "closed"]
    options: list[PollOptionOut]
    cant_play: list[PublicUserOut] = Field(description="Members who said they can't make any option")
    my_vote: Literal["voted", "cant_play"] | None = Field(description="None until I answer")
    voted_count: int
    member_count: int
    not_voted: list[PublicUserOut] = Field(description="Members yet to answer (shown to the captain)")
    can_manage: bool
    chosen_option_id: str | None
    link: str
    share_text: str
    whatsapp_url: str


def _label(start: datetime, end: datetime | None = None) -> str:
    s = ensure_utc(start).astimezone(IST)
    text = s.strftime("%a %d %b, %I:%M %p")
    if end:
        text += " to " + ensure_utc(end).astimezone(IST).strftime("%I:%M %p")
    return text.replace(" 0", " ")


class PollService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.polls = c.mongo["polls"]
        self.votes = c.mongo["poll_votes"]

    # ------------------------------------------------------------------ access
    async def _team(self, team_id: ObjectId) -> dict[str, Any]:
        team = await self.c.mongo["teams"].find_one({"_id": team_id})
        if not team:
            raise NotFound("Team not found", code="TEAM_NOT_FOUND")
        return team

    async def _member_ids(self, team: dict[str, Any]) -> list[ObjectId]:
        ids = {
            m["user_id"]
            async for m in self.c.mongo["team_members"].find(
                {"team_id": team["_id"], "status": "active"}, {"user_id": 1}
            )
        }
        ids.add(team["captain_id"])  # the captain always belongs, whatever the member rows say
        return list(ids)

    async def _load(self, poll_id: str, user: CurrentUser) -> tuple[dict[str, Any], dict[str, Any], list[ObjectId]]:
        poll = await self.polls.find_one({"_id": parse_object_id(poll_id, field="poll", not_found=True)})
        if not poll:
            raise NotFound("Poll not found", code="POLL_NOT_FOUND")
        team = await self._team(poll["team_id"])
        members = await self._member_ids(team)
        if user.id not in members and not can_manage_team(team, user.id):
            raise Forbidden("This poll is for the team's players", code="NOT_TEAM_MEMBER")
        return poll, team, members

    @staticmethod
    def _is_open(poll: dict[str, Any]) -> bool:
        return poll["status"] == "open" and utcnow() < ensure_utc(poll["closes_at"])

    # ------------------------------------------------------------------ output
    async def _out(
        self, poll: dict[str, Any], team: dict[str, Any], members: list[ObjectId], user: CurrentUser
    ) -> PollOut:
        votes = [v async for v in self.votes.find({"poll_id": poll["_id"], "user_id": {"$in": members}})]
        people = {
            u["_id"]: public_user(u)
            async for u in self.c.mongo["users"].find(
                {"_id": {"$in": [*members, poll["created_by"]]}}, {"full_name": 1, "profile_image": 1, "city": 1}
            )
        }

        def who(ids: list[ObjectId]) -> list[PublicUserOut]:
            return sorted((people[i] for i in ids if i in people), key=lambda p: p.full_name.lower())

        mine = next((v for v in votes if v["user_id"] == user.id), None)
        options = [
            PollOptionOut(
                id=o["id"],
                start_at=o["start_at"],
                end_at=o.get("end_at"),
                label=_label(o["start_at"], o.get("end_at")),
                votes=sum(o["id"] in v["option_ids"] for v in votes),
                voters=who([v["user_id"] for v in votes if o["id"] in v["option_ids"]]),
                mine=bool(mine and o["id"] in mine["option_ids"]),
            )
            for o in poll["options"]
        ]
        voted = {v["user_id"] for v in votes}
        manage = can_manage_team(team, user.id)
        base = (self.c.settings.app_base_url or self.c.settings.web_base_url).rstrip("/")
        link = f"{base}/poll/{poll['_id']}"
        text = "\n".join(
            [
                f"{team['team_name']}: {poll['question']}",
                *(f"{i}. {o.label}" for i, o in enumerate(options, 1)),
                f"Vote on OneShort: {link}",
            ]
        )
        return PollOut(
            id=str(poll["_id"]),
            team_id=str(team["_id"]),
            team_name=team["team_name"],
            question=poll["question"],
            created_by=people.get(poll["created_by"])
            or PublicUserOut(id=str(poll["created_by"]), full_name="Captain", profile_image=None, city=None),
            created_at=poll["created_at"],
            status="open" if self._is_open(poll) else "closed",
            options=options,
            cant_play=who([v["user_id"] for v in votes if not v["option_ids"]]),
            my_vote=None if mine is None else ("voted" if mine["option_ids"] else "cant_play"),
            voted_count=len(voted),
            member_count=len(members),
            not_voted=who([m for m in members if m not in voted]) if manage else [],
            can_manage=manage,
            chosen_option_id=poll.get("chosen_option_id"),
            link=link,
            share_text=text,
            whatsapp_url=f"https://wa.me/?text={quote(text)}",
        )

    # ------------------------------------------------------------------ actions
    async def create(self, team_id: str, user: CurrentUser, data: PollIn) -> PollOut:
        team = await self._team(parse_object_id(team_id, field="team", not_found=True))
        ensure_team_manager(team, user.id)
        now = utcnow()
        starts = [ensure_utc(o.start_at) for o in data.options]
        if any(s <= now for s in starts):
            raise ValidationFailed("Every option must be in the future", code="POLL_OPTION_PAST")
        if any(s > now + timedelta(days=90) for s in starts):
            raise ValidationFailed("Options can be at most 90 days ahead", code="POLL_OPTION_TOO_FAR")
        if len(set(starts)) != len(starts):
            raise ValidationFailed("Two options have the same day and time", code="POLL_OPTION_DUPLICATE")
        for o in data.options:
            if o.end_at and ensure_utc(o.end_at) <= ensure_utc(o.start_at):
                raise ValidationFailed("An option ends before it starts", code="POLL_OPTION_RANGE")
        open_now = await self.polls.count_documents(
            {"team_id": team["_id"], "status": "open", "closes_at": {"$gt": now}}
        )
        if open_now >= MAX_OPEN_PER_TEAM:
            raise BusinessRuleViolation(
                "This team already has open polls. Close one before starting another.", code="POLL_LIMIT"
            )
        ordered = sorted(data.options, key=lambda o: ensure_utc(o.start_at))
        poll = {
            "team_id": team["_id"],
            "created_by": user.id,
            "question": data.question.strip(),
            "options": [
                {"id": uuid4().hex[:8], "start_at": ensure_utc(o.start_at), "end_at": o.end_at and ensure_utc(o.end_at)}
                for o in ordered
            ],
            "status": "open",
            "closes_at": max(starts),
            "chosen_option_id": None,
            "created_at": now,
            "updated_at": now,
        }
        poll["_id"] = (await self.polls.insert_one(poll)).inserted_id
        members = await self._member_ids(team)
        labels = [_label(o["start_at"], o.get("end_at")) for o in poll["options"]]
        base = (self.c.settings.app_base_url or self.c.settings.web_base_url).rstrip("/")
        await self.c.notifications.notify(
            [m for m in members if m != user.id],
            NotificationType.TEAM_POLL,
            f"{team['team_name']}: {poll['question']}",
            f"{user.full_name.split()[0]} asks: {' or '.join(labels)}. Tap to answer.",
            {"poll_id": poll["_id"], "team_id": team["_id"], "link": f"{base}/poll/{poll['_id']}"},
        )
        return await self._out(poll, team, members, user)

    async def mine(self, user: CurrentUser, status: str) -> list[PollOut]:
        team_ids = {
            m["team_id"]
            async for m in self.c.mongo["team_members"].find({"user_id": user.id, "status": "active"}, {"team_id": 1})
        }
        teams = {
            t["_id"]: t
            async for t in self.c.mongo["teams"].find(
                {"$or": [{"_id": {"$in": list(team_ids)}}, {"captain_id": user.id}, {"admin_ids": user.id}]}
            )
        }
        q: dict[str, Any] = {"team_id": {"$in": list(teams)}}
        if status == "open":
            q.update({"status": "open", "closes_at": {"$gt": utcnow()}})
        out = []
        async for poll in self.polls.find(q).sort("created_at", -1).limit(20):
            team = teams[poll["team_id"]]
            out.append(await self._out(poll, team, await self._member_ids(team), user))
        return out

    async def get(self, poll_id: str, user: CurrentUser) -> PollOut:
        poll, team, members = await self._load(poll_id, user)
        return await self._out(poll, team, members, user)

    async def vote(self, poll_id: str, user: CurrentUser, data: VoteIn) -> PollOut:
        poll, team, members = await self._load(poll_id, user)
        if user.id not in members:
            raise Forbidden("Only the team's players can answer", code="NOT_TEAM_MEMBER")
        if not self._is_open(poll):
            raise BusinessRuleViolation("This poll is closed", code="POLL_CLOSED")
        valid = {o["id"] for o in poll["options"]}
        picked = list(dict.fromkeys(data.option_ids))
        if any(i not in valid for i in picked):
            raise ValidationFailed("That option isn't part of this poll", code="POLL_OPTION_UNKNOWN")
        now = utcnow()
        await self.votes.update_one(
            {"poll_id": poll["_id"], "user_id": user.id},
            {"$set": {"option_ids": picked, "updated_at": now}, "$setOnInsert": {"created_at": now}},
            upsert=True,
        )
        return await self._out(poll, team, members, user)

    async def close(self, poll_id: str, user: CurrentUser, data: CloseIn) -> PollOut:
        poll, team, members = await self._load(poll_id, user)
        ensure_team_manager(team, user.id)
        if poll["status"] == "closed":
            raise BusinessRuleViolation("This poll is already closed", code="POLL_CLOSED")
        chosen = next((o for o in poll["options"] if o["id"] == data.chosen_option_id), None)
        if data.chosen_option_id and not chosen:
            raise ValidationFailed("That option isn't part of this poll", code="POLL_OPTION_UNKNOWN")
        now = utcnow()
        update = {"status": "closed", "closed_at": now, "updated_at": now, "chosen_option_id": chosen and chosen["id"]}
        await self.polls.update_one({"_id": poll["_id"]}, {"$set": update})
        poll.update(update)
        if chosen:  # the team is told what was decided
            await self.c.notifications.notify(
                [m for m in members if m != user.id],
                NotificationType.TEAM_POLL,
                f"{team['team_name']}: we play {_label(chosen['start_at'], chosen.get('end_at'))}",
                f"{user.full_name.split()[0]} closed the poll “{poll['question']}”.",
                {"poll_id": poll["_id"], "team_id": team["_id"]},
            )
        return await self._out(poll, team, members, user)


def _svc(c: ContainerDep) -> PollService:
    return PollService(c)


@router.post(
    "/teams/{team_id}/polls",
    response_model=Envelope[PollOut],
    status_code=201,
    summary="Ask the team which day and time to play (captain or co-captain)",
)
async def create_poll(team_id: str, data: PollIn, user: UserDep, c: ContainerDep) -> Envelope[PollOut]:
    return ok(await _svc(c).create(team_id, user, data))


@router.get("/polls", response_model=Envelope[list[PollOut]], summary="Polls of the teams I play for or run")
async def my_polls(
    user: UserDep, c: ContainerDep, status: Annotated[Literal["open", "all"], Query()] = "open"
) -> Envelope[list[PollOut]]:
    return ok(await _svc(c).mine(user, status))


@router.get("/polls/{poll_id}", response_model=Envelope[PollOut], summary="One poll with everyone's answers")
async def get_poll(poll_id: str, user: UserDep, c: ContainerDep) -> Envelope[PollOut]:
    return ok(await _svc(c).get(poll_id, user))


@router.put("/polls/{poll_id}/vote", response_model=Envelope[PollOut], summary="Answer (or change my answer)")
async def vote_poll(poll_id: str, data: VoteIn, user: UserDep, c: ContainerDep) -> Envelope[PollOut]:
    return ok(await _svc(c).vote(poll_id, user, data))


@router.post("/polls/{poll_id}/close", response_model=Envelope[PollOut], summary="Close the poll (captain)")
async def close_poll(poll_id: str, data: CloseIn, user: UserDep, c: ContainerDep) -> Envelope[PollOut]:
    return ok(await _svc(c).close(poll_id, user, data))
