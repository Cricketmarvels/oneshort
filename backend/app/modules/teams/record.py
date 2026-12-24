"""A team's win/loss record.

Three sources add up to one record:
  * the history a captain types in once ("before OneShort": won / lost / tied / no result),
  * results the captain records after each OneShort match ends (the after-match pop-up),
  * confirmed results of team-vs-team fixtures (both captains agreed, so they are not asked again).

Only the team's captain or admins can set the history or a match result.
"""

from datetime import datetime, timedelta
from typing import Any, Literal

from bson import ObjectId
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.dependencies import ContainerDep, UserDep
from app.common.enums import MatchStatus, NotificationType, ResultStatus, ResultType
from app.common.response import Envelope, ok
from app.common.types import StrictModel, ensure_utc, parse_object_id, utcnow
from app.core.container import Container
from app.core.exceptions import BusinessRuleViolation, Forbidden, NotFound
from app.modules.players.reliability import recompute_player_stats
from app.modules.teams.policy import can_manage_team, ensure_match_manager

Outcome = Literal["won", "lost", "tied", "no_result"]
OUTCOMES: tuple[Outcome, ...] = ("won", "lost", "tied", "no_result")
ASK_WITHIN_DAYS = 30  # a match that ended longer ago than this is not asked about any more
MAX_HISTORY = 5000


class RecordIn(StrictModel):
    won: int = Field(ge=0, le=MAX_HISTORY)
    lost: int = Field(ge=0, le=MAX_HISTORY)
    tied: int = Field(ge=0, le=MAX_HISTORY, description="Ties and draws")
    no_result: int = Field(ge=0, le=MAX_HISTORY)


class Tally(BaseModel):
    played: int = 0
    won: int = 0
    lost: int = 0
    tied: int = 0
    no_result: int = 0
    win_pct: float | None = Field(default=None, description="Won out of matches with a result (no-results left out)")


class RecentResult(BaseModel):
    match_id: str | None = None
    fixture_id: str | None = None
    title: str
    start_at: datetime
    outcome: Outcome
    format: str | None = None
    area: str | None = Field(default=None, description="Area of the ground (never the full address)")


class TeamRecordOut(BaseModel):
    team_id: str
    team_name: str
    before: Tally | None = Field(description="History typed in by the captain; None until it is set")
    on_oneshort: Tally = Field(description="Results recorded on OneShort (match results and confirmed fixtures)")
    total: Tally
    recent: list[RecentResult] = Field(description="Latest OneShort results, newest first (up to 10)")
    awaiting: int = Field(description="Finished matches still waiting for a result (managers only, else 0)")
    can_manage: bool


class MatchResultIn(StrictModel):
    outcome: Outcome


class MatchResultOut(BaseModel):
    match_id: str
    outcome: Outcome
    team_id: str
    fee_split: Literal["none", "draft", "published"] = Field(
        description="So the app knows whether to offer a fee split"
    )


class AwaitingResultOut(BaseModel):
    match_id: str
    title: str
    team_id: str
    team_name: str
    start_at: datetime
    end_at: datetime
    fee_split: Literal["none", "draft", "published"]


def _tally(won: int = 0, lost: int = 0, tied: int = 0, no_result: int = 0) -> Tally:
    decided = won + lost + tied
    return Tally(
        played=won + lost + tied + no_result,
        won=won,
        lost=lost,
        tied=tied,
        no_result=no_result,
        win_pct=round(100 * won / decided, 1) if decided else None,
    )


def _fixture_outcome(team_id: ObjectId, r: dict[str, Any]) -> Outcome:
    if r["result_type"] == ResultType.TIED:
        return "tied"
    if r["result_type"] == ResultType.NO_RESULT:
        return "no_result"
    return "won" if r.get("winner_team_id") == team_id else "lost"


async def _fee_split(c: Container, match_id: ObjectId) -> Literal["none", "draft", "published"]:
    doc = await c.mongo["settlements"].find_one(
        {"match_id": match_id, "settlement_status": {"$in": ["draft", "published"]}},
        {"settlement_status": 1},
        sort=[("settlement_status", -1)],  # "published" sorts after "draft"
    )
    return doc["settlement_status"] if doc else "none"


def _finished(now: Any) -> dict[str, Any]:
    return {
        "end_at": {"$lte": now, "$gte": now - timedelta(days=ASK_WITHIN_DAYS)},
        "match_status": {"$nin": [MatchStatus.CANCELLED.value, MatchStatus.DRAFT.value]},
        "result": None,
    }


async def team_record(c: Container, team_id: ObjectId, user_id: ObjectId) -> TeamRecordOut:
    team = await c.mongo["teams"].find_one({"_id": team_id})
    if not team:
        raise NotFound("Team not found", code="TEAM_NOT_FOUND")
    counts = dict.fromkeys(OUTCOMES, 0)
    recent: list[RecentResult] = []
    async for m in c.mongo["matches"].find({"team_id": team_id, "result.outcome": {"$in": list(OUTCOMES)}}):
        o = m["result"]["outcome"]
        counts[o] += 1
        recent.append(
            RecentResult(
                match_id=str(m["_id"]),
                title=m.get("title") or "Match",
                start_at=m["start_at"],
                outcome=o,
                format=m.get("format"),
                area=(m.get("venue") or {}).get("area"),
            )
        )
    names = {}
    fx_rows = [
        f
        async for f in c.mongo["fixtures"].find(
            {
                "$or": [{"home_team_id": team_id}, {"away_team_id": team_id}],
                "result.status": ResultStatus.CONFIRMED.value,
            }
        )
    ]
    if fx_rows:
        other = {f["away_team_id"] if f["home_team_id"] == team_id else f["home_team_id"] for f in fx_rows}
        names = {
            t["_id"]: t["team_name"]
            async for t in c.mongo["teams"].find({"_id": {"$in": list(other)}}, {"team_name": 1})
        }
    for f in fx_rows:
        o = _fixture_outcome(team_id, f["result"])
        counts[o] += 1
        opp = f["away_team_id"] if f["home_team_id"] == team_id else f["home_team_id"]
        recent.append(
            RecentResult(
                fixture_id=str(f["_id"]),
                title=f"v {names.get(opp, 'opponent')}",
                start_at=f["start_at"],
                outcome=o,
                format=f.get("format"),
                area=(f.get("venue") or {}).get("area"),
            )
        )
    recent.sort(key=lambda r: r.start_at, reverse=True)

    hist = team.get("record_before")
    before = _tally(**{k: hist.get(k, 0) for k in OUTCOMES}) if hist else None
    mine = _tally(**counts)
    total = _tally(**{k: counts[k] + (hist.get(k, 0) if hist else 0) for k in OUTCOMES})
    manager = can_manage_team(team, user_id)
    awaiting = await c.mongo["matches"].count_documents({"team_id": team_id, **_finished(utcnow())}) if manager else 0
    return TeamRecordOut(
        team_id=str(team_id),
        team_name=team["team_name"],
        before=before,
        on_oneshort=mine,
        total=total,
        recent=recent[:10],
        awaiting=awaiting,
        can_manage=manager,
    )


async def set_history(c: Container, team_id: ObjectId, user_id: ObjectId, data: RecordIn) -> TeamRecordOut:
    team = await c.mongo["teams"].find_one({"_id": team_id})
    if not team:
        raise NotFound("Team not found", code="TEAM_NOT_FOUND")
    if not can_manage_team(team, user_id):
        raise Forbidden("Only the captain or a team admin can change the team record", code="NOT_TEAM_MANAGER")
    await c.mongo["teams"].update_one(
        {"_id": team_id},
        {
            "$set": {
                "record_before": {**data.model_dump(), "set_at": utcnow(), "set_by": user_id},
                "updated_at": utcnow(),
            }
        },
    )
    await c.audit.log(
        actor_id=user_id, action="team.record_set", entity_type="team", entity_id=team_id, new_value=data.model_dump()
    )
    return await team_record(c, team_id, user_id)


async def close_match(c: Container, match: dict[str, Any], user_id: ObjectId, *, quiet: bool = False) -> bool:
    """A result means the match is over: mark it played, whatever stage the captain left it at (open, squad
    confirmed, live). Same effects as completing it by hand. Returns False if it was already closed."""
    current = match["match_status"]
    if current in {MatchStatus.COMPLETED, MatchStatus.CANCELLED}:
        return False
    now = utcnow()
    res = await c.mongo["matches"].update_one(
        {"_id": match["_id"], "match_status": current},
        {
            "$set": {"match_status": MatchStatus.COMPLETED.value, "completed_at": now, "updated_at": now},
            "$push": {
                "status_history": {
                    "from": str(getattr(current, "value", current)),
                    "to": MatchStatus.COMPLETED.value,
                    "by": user_id,
                    "at": now,
                    "reason": "Result recorded",
                }
            },
        },
    )
    if res.modified_count == 0:
        return False
    seats = [
        r["player_id"]
        async for r in c.mongo["match_rosters"].find({"match_id": match["_id"], "is_active": True}, {"player_id": 1})
    ]
    await c.mongo["match_rosters"].update_many(
        {"match_id": match["_id"], "is_active": True, "attendance": None},
        {"$set": {"attendance": "present", "updated_at": now}},
    )
    await c.mongo["captain_profiles"].update_one({"user_id": match["captain_id"]}, {"$inc": {"matches_captained": 1}})
    await c.audit.log(
        actor_id=user_id,
        action="match.completed",
        entity_type="match",
        entity_id=match["_id"],
        new_value={"by": "result"},
    )
    await recompute_player_stats(c.mongo, seats)
    if not quiet:
        await c.notifications.notify(
            [p for p in seats if p != user_id],
            NotificationType.RATING_REQUEST,
            "Rate your match",
            f"{match.get('title', 'Match')} is complete. Rate your captain and teammates.",
            {"match_id": match["_id"], "action": "rate"},
        )
    return True


async def set_result(c: Container, match_id: ObjectId, user_id: ObjectId, outcome: Outcome) -> MatchResultOut:
    match = await c.mongo["matches"].find_one({"_id": match_id})
    if not match:
        raise NotFound("Match not found", code="MATCH_NOT_FOUND")
    team = await c.mongo["teams"].find_one({"_id": match.get("team_id")}) if match.get("team_id") else None
    ensure_match_manager(match, team, user_id)
    if match["match_status"] == MatchStatus.CANCELLED:
        raise BusinessRuleViolation("This match was cancelled", code="MATCH_CANCELLED")
    if utcnow() < ensure_utc(match["start_at"]):
        raise BusinessRuleViolation("You can add the result once the match has started", code="MATCH_NOT_STARTED")
    await c.mongo["matches"].update_one(
        {"_id": match_id},
        {
            "$set": {
                "result": {"outcome": outcome, "recorded_at": utcnow(), "recorded_by": user_id},
                "updated_at": utcnow(),
            }
        },
    )
    await c.audit.log(
        actor_id=user_id, action="match.result", entity_type="match", entity_id=match_id, new_value={"outcome": outcome}
    )
    await close_match(c, match, user_id)
    return MatchResultOut(
        match_id=str(match_id), outcome=outcome, team_id=str(match["team_id"]), fee_split=await _fee_split(c, match_id)
    )


async def awaiting_results(c: Container, user_id: ObjectId) -> list[AwaitingResultOut]:
    teams = {
        t["_id"]: t
        async for t in c.mongo["teams"].find(
            {"$or": [{"captain_id": user_id}, {"admin_ids": user_id}], "team_status": "active"}, {"team_name": 1}
        )
    }
    q = {**_finished(utcnow()), "$or": [{"team_id": {"$in": list(teams)}}, {"captain_id": user_id}]}
    out = []
    async for m in c.mongo["matches"].find(q).sort("end_at", -1).limit(10):
        t = teams.get(m.get("team_id"))
        out.append(
            AwaitingResultOut(
                match_id=str(m["_id"]),
                title=m.get("title") or "Match",
                team_id=str(m.get("team_id")),
                team_name=t["team_name"] if t else m.get("team_name") or "Your team",
                start_at=m["start_at"],
                end_at=m["end_at"],
                fee_split=await _fee_split(c, m["_id"]),
            )
        )
    return out


router = APIRouter(tags=["Team record"])


def _oid(v: str, what: str) -> ObjectId:
    return parse_object_id(v, field=what, not_found=True)


@router.get("/teams/{team_id}/record", response_model=Envelope[TeamRecordOut], summary="Team win/loss record")
async def get_record(team_id: str, user: UserDep, c: ContainerDep) -> Envelope[TeamRecordOut]:
    return ok(await team_record(c, _oid(team_id, "team"), user.id))


@router.put(
    "/teams/{team_id}/record", response_model=Envelope[TeamRecordOut], summary="Set the team's record before OneShort"
)
async def put_record(team_id: str, data: RecordIn, user: UserDep, c: ContainerDep) -> Envelope[TeamRecordOut]:
    return ok(await set_history(c, _oid(team_id, "team"), user.id, data))


@router.get(
    "/matches/awaiting-result",
    response_model=Envelope[list[AwaitingResultOut]],
    summary="My finished matches that still need a result (for the after-match pop-up)",
)
async def get_awaiting(user: UserDep, c: ContainerDep) -> Envelope[list[AwaitingResultOut]]:
    return ok(await awaiting_results(c, user.id))


@router.put("/matches/{match_id}/result", response_model=Envelope[MatchResultOut], summary="Record how my team did")
async def put_result(match_id: str, data: MatchResultIn, user: UserDep, c: ContainerDep) -> Envelope[MatchResultOut]:
    return ok(await set_result(c, _oid(match_id, "match"), user.id, data.outcome))
