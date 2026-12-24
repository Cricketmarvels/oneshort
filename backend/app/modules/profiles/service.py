"""One read that builds a person's profile page from what the app already knows about them.

Player side: roles, availability, rating card, attendance, teams, recent matches.
Captain side: teams they run, the next matches with places, recent results, record.

Privacy rules kept here:
  * blocked either way, deleted or unknown: the same "not found";
  * no contact details, date of birth, map points or payment details, ever;
  * availability follows the player's own visibility setting;
  * a match is listed only for people who run it, belong to its team, are in or asked into its squad, or (upcoming
    only) when the captain opened it to players outside the team;
  * the ground's name is shown only to people who are part of the match, as on the match page.

The number of database reads does not grow with the number of teams or matches shown.
"""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from bson import ObjectId

from app.api.dependencies import CurrentUser
from app.common.enums import AccountStatus, InvitationDirection, InvitationStatus, MatchStatus, TeamMemberRole
from app.common.types import ensure_utc, utcnow
from app.core.container import Container
from app.core.exceptions import NotFound
from app.modules.competition.achievements import MIN_ATTENDANCE
from app.modules.competition.common import managed_team_ids
from app.modules.cricheroes.urls import safe_profile_url
from app.modules.matches import lifecycle
from app.modules.matches.service import ROLES
from app.modules.profiles.schemas import (
    AvailabilityNext,
    AvailabilitySlot,
    CaptainPart,
    CaptainRecent,
    CaptainRecord,
    CaptainTeam,
    Completion,
    MatchBrief,
    MissingItem,
    PlayedMatch,
    PlayerPart,
    PlayerTeam,
    PlayerViewer,
    ProfileAvailability,
    ProfileOut,
    ProfileRating,
    ProfileReliability,
    ProfileUser,
    Result,
    RoleNeed,
    ViewerState,
)
from app.modules.ratings.player_card import PlayerCardService
from app.modules.teams.policy import can_manage_match, can_manage_team
from app.modules.teams.service import UPCOMING_STATUSES

SHOWN = 5  # matches per list
SCAN = 30  # matches read per list before the "may this viewer see it" filter
MAX_SLOTS = 7
MIN_DECIDED = 3  # won + lost results needed before a win rate is shown
ACTIVE_ASKS = [InvitationStatus.PENDING.value, InvitationStatus.ACCEPTED.value, InvitationStatus.CONFIRMED.value]
NOT_PLAYED = [MatchStatus.CANCELLED.value, MatchStatus.DRAFT.value]
RESULTS: dict[str, Result] = {"won": "won", "lost": "lost", "tied": "tie", "no_result": "no_result"}
UNAVAILABLE = ProfileAvailability(status="unavailable", label="Currently unavailable", next=None, slots=[])

CompletionKey = Literal["photo", "role", "availability", "cricheroes", "whatsapp", "cover"]
COMPLETION: tuple[tuple[CompletionKey, str, str], ...] = (
    ("photo", "Add a profile photograph", "/profile"),
    ("role", "Add your playing role", "/profile"),
    ("availability", "Set your availability", "/availability"),
    ("cricheroes", "Add your CricHeroes profile", "/profile"),
    ("whatsapp", "Confirm your WhatsApp number", "/add-phone"),
    ("cover", "Add a cover photograph", "/profile"),
)


def availability_label(start: datetime, tz: str, now: datetime) -> str:
    """'Available today' / 'tomorrow' / 'Sunday' (within a week) / '3 Jan', by the calendar of the slot's time zone."""
    try:
        zone = ZoneInfo(tz or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("Asia/Kolkata")
    day = ensure_utc(start).astimezone(zone).date()
    days = (day - ensure_utc(now).astimezone(zone).date()).days
    if days <= 0:
        return "Available today"
    if days == 1:
        return "Available tomorrow"
    if days < 7:
        return f"Available {day.strftime('%A')}"
    return f"Available {day.day} {day.strftime('%b')}"


def _finished(now: datetime) -> dict[str, Any]:
    """Played: marked complete, or its time has passed and it was neither a draft nor cancelled."""
    return {
        "$or": [
            {"match_status": MatchStatus.COMPLETED.value},
            {"end_at": {"$lte": now}, "match_status": {"$nin": [*NOT_PLAYED, MatchStatus.COMPLETED.value]}},
        ]
    }


def _result(m: dict[str, Any]) -> Result | None:
    return RESULTS.get(str((m.get("result") or {}).get("outcome")))


def _title(m: dict[str, Any]) -> str:
    return m.get("title") or "Match"


@dataclass
class _View:
    """Who is looking, and how they relate to the teams and matches on this page."""

    viewer: CurrentUser
    is_self: bool
    now: datetime
    teams: dict[ObjectId, dict[str, Any]] = field(default_factory=dict)  # every team behind a listed match
    my_teams: dict[ObjectId, dict[str, Any]] = field(default_factory=dict)  # viewer's membership rows by team
    my_seats: set[ObjectId] = field(default_factory=set)  # matches where the viewer holds a squad place
    my_asks: dict[ObjectId, dict[str, Any]] = field(default_factory=dict)  # viewer's live invitation/request by match
    can_request: bool = False  # the viewer's account is allowed to ask for a place at all

    def team_name(self, m: dict[str, Any]) -> str:
        return (self.teams.get(m["team_id"]) or {}).get("team_name") or "Team"

    def manages(self, m: dict[str, Any]) -> bool:
        return can_manage_match(m, self.teams.get(m["team_id"]), self.viewer.id)

    def in_team(self, team_id: ObjectId | None) -> bool:
        row = self.my_teams.get(team_id) if team_id else None
        return bool(row and row.get("status") == "active")

    def part_of(self, m: dict[str, Any]) -> bool:
        """Runs it, has a place, or has a live invitation or request: the people the match page shows the ground to."""
        return self.manages(m) or m["_id"] in self.my_seats or m["_id"] in self.my_asks

    def may_see(self, m: dict[str, Any], *, upcoming: bool) -> bool:
        if self.is_self or self.part_of(m) or self.in_team(m.get("team_id")):
            return True
        return upcoming and bool(m.get("open_to_outside"))

    def membership(self, team_id: ObjectId) -> str | None:
        row = self.my_teams.get(team_id)
        if not row or row.get("status") not in ("active", "invited", "requested"):
            return None
        return str(row["member_role"] if row["status"] == "active" else row["status"])

    def state(self, m: dict[str, Any]) -> ViewerState:
        if self.manages(m):
            return "manager"
        if m["_id"] in self.my_seats:
            return "in_squad"
        ask = self.my_asks.get(m["_id"])
        if ask:
            status = ask["invitation_status"]
            if status == InvitationStatus.PENDING:
                if ask.get("expires_at") and ensure_utc(ask["expires_at"]) <= self.now:
                    return "closed"  # ran out; it is tidied away shortly and they can ask again
                return "invited" if ask.get("direction") == InvitationDirection.INVITE else "requested"
            if status == InvitationStatus.ACCEPTED:
                return "requested"  # they said yes; the captain still has to confirm
        if m["squad_capacity"] - m.get("confirmed_count", 0) <= 0:
            return "full"
        if MatchStatus(m["match_status"]) not in lifecycle.DISCOVERABLE:
            return "closed"
        if not (m.get("open_to_outside") or self.in_team(m.get("team_id"))):
            return "closed"
        return "can_request" if self.can_request else "closed"


class ProfileService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.m = c.mongo

    async def get(self, viewer: CurrentUser, uid: ObjectId) -> ProfileOut:
        is_self = viewer.id == uid
        owner = (
            viewer.doc
            if is_self
            else await self.m["users"].find_one({"_id": uid, "account_status": {"$ne": AccountStatus.DELETED.value}})
        )
        if not owner:
            raise NotFound("Profile not found")
        if not is_self and await self.m["user_blocks"].find_one(
            {"$or": [{"user_id": viewer.id, "blocked_id": uid}, {"user_id": uid, "blocked_id": viewer.id}]}, {"_id": 1}
        ):
            raise NotFound("Profile not found")  # same answer as an unknown id: a block is never revealed
        now = utcnow()
        view = _View(viewer=viewer, is_self=is_self, now=now)
        prof = await self.m["player_profiles"].find_one({"user_id": uid})

        # Teams: the ones they belong to and the ones they run.
        roles = {
            r["team_id"]: str(r.get("member_role") or TeamMemberRole.MEMBER.value)
            async for r in self.m["team_members"].find(
                {"user_id": uid, "status": "active"}, {"team_id": 1, "member_role": 1}
            )
        }
        own_teams = {
            t["_id"]: t
            async for t in self.m["teams"].find(
                {
                    "team_status": "active",
                    "$or": [{"_id": {"$in": list(roles)}}, {"captain_id": uid}, {"admin_ids": uid}],
                }
            )
        }
        managed = [t for t in own_teams.values() if can_manage_team(t, uid)]
        runs: dict[str, Any] = {"$or": [{"captain_id": uid}, {"team_id": {"$in": [t["_id"] for t in managed]}}]}
        has_captain = bool(managed) or bool(
            await self.m["matches"].count_documents(
                {"captain_id": uid, "match_status": {"$ne": MatchStatus.DRAFT.value}}, limit=1
            )
        )

        # Matches that might be listed, read before anything is decided about who may see them.
        matches = self.m["matches"]
        upcoming: list[dict[str, Any]] = []
        led: list[dict[str, Any]] = []
        played: list[dict[str, Any]] = []
        seats: list[dict[str, Any]] = []
        if has_captain:
            ahead = {**runs, "match_status": {"$in": [s.value for s in UPCOMING_STATUSES]}, "start_at": {"$gte": now}}
            upcoming = [m async for m in matches.find(ahead).sort("start_at", 1).limit(SCAN)]
            led = [m async for m in matches.find({"$and": [runs, _finished(now)]}).sort("start_at", -1).limit(SCAN)]
        if prof:
            seats = [
                r
                async for r in self.m["match_rosters"].find(
                    {"player_id": uid}, {"match_id": 1, "is_active": 1, "attendance": 1}
                )
            ]
            mine = [r["match_id"] for r in seats if r.get("is_active")]
            if mine:
                done = {"$and": [{"_id": {"$in": mine}}, _finished(now)]}
                played = [m async for m in matches.find(done).sort("start_at", -1).limit(SCAN)]
        listed = {m["_id"]: m for m in (*upcoming, *led, *played)}

        await self._relate(view, own_teams, listed, bool(prof))

        return ProfileOut(
            user=ProfileUser(
                id=str(uid),
                full_name=owner.get("full_name") or "Player",
                profile_image=owner.get("profile_image"),
                cover_image=owner.get("cover_image"),
                place=_place((prof or {}).get("locality"), owner.get("city")),
                member_since=owner["created_at"],
            ),
            is_self=is_self,
            has_player=prof is not None,
            has_captain=has_captain,
            completion=await self._completion(owner, prof, now) if is_self else None,
            player=await self._player(view, owner, prof, roles, own_teams, seats, played) if prof else None,
            captain=await self._captain(view, uid, managed, upcoming, led) if has_captain else None,
        )

    # ------------------------------------------------------------------ viewer
    async def _relate(
        self, view: _View, own_teams: dict[ObjectId, dict[str, Any]], listed: dict[ObjectId, dict[str, Any]], prof: bool
    ) -> None:
        """Everything about the viewer that decides what they may see, in a fixed number of reads."""
        view.teams = dict(own_teams)
        missing = list({m["team_id"] for m in listed.values() if m.get("team_id")} - set(view.teams))
        if missing:  # archived teams, or teams they organised a match for and have since left
            async for t in self.m["teams"].find(
                {"_id": {"$in": missing}}, {"team_name": 1, "captain_id": 1, "admin_ids": 1}
            ):
                view.teams[t["_id"]] = t
        me = view.viewer.id
        if view.teams:
            view.my_teams = {
                r["team_id"]: r
                async for r in self.m["team_members"].find(
                    {"user_id": me, "team_id": {"$in": list(view.teams)}}, {"team_id": 1, "status": 1, "member_role": 1}
                )
            }
        if view.is_self:
            view.can_request = prof
            return
        ids = list(listed)
        if not ids:
            return
        view.my_seats = {
            r["match_id"]
            async for r in self.m["match_rosters"].find(
                {"player_id": me, "match_id": {"$in": ids}, "is_active": True}, {"match_id": 1}
            )
        }
        async for inv in (
            self.m["invitations"]
            .find(
                {"player_id": me, "match_id": {"$in": ids}, "invitation_status": {"$in": ACTIVE_ASKS}},
                {"match_id": 1, "invitation_status": 1, "direction": 1, "expires_at": 1},
            )
            .sort("invited_at", 1)
        ):
            view.my_asks[inv["match_id"]] = inv  # latest wins
        # Same account rules as POST /matches/{id}/join-requests: not restricted, and has a player profile.
        view.can_request = view.viewer.account_status != AccountStatus.RESTRICTED and bool(
            await self.m["player_profiles"].count_documents({"user_id": me}, limit=1)
        )

    # ------------------------------------------------------------------ own profile
    async def _completion(self, owner: dict[str, Any], prof: dict[str, Any] | None, now: datetime) -> Completion:
        prof = prof or {}
        has_slot = await self.m["availability"].count_documents(
            {"player_id": owner["_id"], "end_at": {"$gt": now}}, limit=1
        )
        done: dict[str, bool] = {
            "photo": bool(owner.get("profile_image")),
            "role": bool(prof.get("primary_role")),
            "availability": bool(has_slot),
            "cricheroes": safe_profile_url(prof.get("cricheroes_url"), "player")[0] is not None,
            "whatsapp": bool(owner.get("mobile_number") and owner.get("mobile_verified")),
            "cover": bool(owner.get("cover_image")),
        }
        missing = [MissingItem(key=k, label=label, to=to) for k, label, to in COMPLETION if not done[k]]
        return Completion(percent=round(100 * (len(COMPLETION) - len(missing)) / len(COMPLETION)), missing=missing)

    # ------------------------------------------------------------------ player
    async def _availability(self, view: _View, prof: dict[str, Any]) -> ProfileAvailability:
        if not view.is_self and prof.get("availability_visibility", "discoverable") == "private":
            return UNAVAILABLE
        slots = [
            s
            async for s in self.m["availability"]
            .find({"player_id": prof["user_id"], "status": "available", "end_at": {"$gt": view.now}})
            .sort("start_at", 1)
            .limit(MAX_SLOTS)
        ]
        if not slots:
            return UNAVAILABLE
        first = slots[0]
        tz = first.get("timezone") or "Asia/Kolkata"
        return ProfileAvailability(
            status="available",
            label=availability_label(first["start_at"], tz, view.now),
            next=AvailabilityNext(
                start_at=first["start_at"],
                end_at=first["end_at"],
                timezone=tz,
                location_label=first.get("location_label"),
                max_travel_km=first.get("max_travel_km"),
                contribution=first.get("contribution"),
            ),
            slots=[AvailabilitySlot(start_at=s["start_at"], end_at=s["end_at"]) for s in slots],
        )

    async def _rating(self, prof: dict[str, Any]) -> ProfileRating:
        uid = prof["user_id"]
        card = await PlayerCardService(self.c).card(
            uid, prof, await self.m["player_ratings"].find_one({"user_id": uid})
        )
        source: Literal["verified", "assessed", "self"] | None = None
        if card.overall is not None:
            if card.verified_matches:
                source = "verified"
            elif card.captains or card.teammates:
                source = "assessed"
            elif card.own_numbers:
                source = "self"
        return ProfileRating(
            overall=card.overall,
            source=source,
            verified_matches=card.verified_matches,
            captains=card.captains,
            teammates=card.teammates,
        )

    async def _can_invite(self, view: _View, owner: dict[str, Any]) -> bool:
        """The viewer runs a match that is still to come, has a place open and can take invitations."""
        if view.is_self or owner.get("account_status") in (AccountStatus.SUSPENDED, AccountStatus.RESTRICTED):
            return False
        me = view.viewer.id
        team_ids = await managed_team_ids(self.c, me)
        return bool(
            await self.m["matches"].count_documents(
                {
                    "$or": [{"captain_id": me}, {"team_id": {"$in": list(team_ids)}}],
                    "match_status": {"$in": [s.value for s in UPCOMING_STATUSES]},
                    "start_at": {"$gt": view.now},
                    "$expr": {"$lt": [{"$ifNull": ["$confirmed_count", 0]}, "$squad_capacity"]},
                },
                limit=1,
            )
        )

    async def _player(
        self,
        view: _View,
        owner: dict[str, Any],
        prof: dict[str, Any],
        roles: dict[ObjectId, str],
        own_teams: dict[ObjectId, dict[str, Any]],
        seats: list[dict[str, Any]],
        played: list[dict[str, Any]],
    ) -> PlayerPart:
        marks = [r["attendance"] for r in seats if r.get("attendance") in ("present", "late", "no_show")]
        attended = sum(1 for a in marks if a != "no_show")
        order = {TeamMemberRole.CAPTAIN.value: 0, TeamMemberRole.ADMIN.value: 1}
        teams = sorted(
            (
                PlayerTeam(
                    id=str(tid),
                    team_name=t["team_name"],
                    logo=t.get("logo"),
                    area=t.get("area"),
                    city=t.get("city"),
                    member_role=roles[tid],
                )
                for tid, t in own_teams.items()
                if tid in roles
            ),
            key=lambda t: (order.get(t.member_role, 2), t.team_name.lower()),
        )
        return PlayerPart(
            primary_role=prof.get("primary_role"),
            secondary_roles=list(prof.get("secondary_roles") or []),
            batting_style=prof.get("batting_style"),
            bowling_style=prof.get("bowling_style"),
            preferred_formats=list(prof.get("preferred_formats") or []),
            experience_years=prof.get("experience_years"),
            bio=prof.get("bio"),
            cricheroes_url=safe_profile_url(prof.get("cricheroes_url"), "player")[0],
            availability=await self._availability(view, prof),
            rating=await self._rating(prof),
            reliability=ProfileReliability(attended=attended, marked=len(marks), rate=round(attended / len(marks), 2))
            if len(marks) >= MIN_ATTENDANCE
            else None,
            teams=teams,
            recent_matches=[
                PlayedMatch(
                    match_id=str(m["_id"]),
                    title=_title(m),
                    team_name=view.team_name(m),
                    start_at=m["start_at"],
                    result=_result(m),
                )
                for m in [m for m in played if view.may_see(m, upcoming=False)][:SHOWN]
            ],
            viewer=PlayerViewer(can_invite=await self._can_invite(view, owner)),
        )

    # ------------------------------------------------------------------ captain
    async def _needs(self, shown: list[dict[str, Any]]) -> dict[ObjectId, list[RoleNeed]]:
        """Roles still wanted per match: what the captain asked for, less who is already in the squad."""
        filled: dict[ObjectId, dict[str, int]] = {m["_id"]: dict.fromkeys(ROLES, 0) for m in shown}
        if shown:
            async for r in self.m["match_rosters"].find(
                {"match_id": {"$in": list(filled)}, "is_active": True}, {"match_id": 1, "assigned_role": 1}
            ):
                role = r.get("assigned_role")
                if role in filled[r["match_id"]]:
                    filled[r["match_id"]][role] += 1
        out: dict[ObjectId, list[RoleNeed]] = {}
        for m in shown:
            wanted = m.get("required_roles") or {}
            gaps = ((role, int(wanted.get(role) or 0) - filled[m["_id"]][role]) for role in ROLES)
            out[m["_id"]] = [RoleNeed(role=role, count=n) for role, n in gaps if n > 0]
        return out

    async def _record(self, uid: ObjectId, managed: list[dict[str, Any]]) -> CaptainRecord:
        """Matches they organised, or played by a team they captain. Counts only: nothing private is named."""
        captained = [t["_id"] for t in managed if t.get("captain_id") == uid]
        row: dict[str, Any] = {}
        async for g in await self.m["matches"].aggregate(
            [
                {
                    "$match": {
                        "$or": [{"captain_id": uid}, {"team_id": {"$in": captained}}],
                        "match_status": {"$nin": NOT_PLAYED},
                    }
                },
                {
                    "$group": {
                        "_id": None,
                        "organised": {"$sum": 1},
                        "completed": {
                            "$sum": {"$cond": [{"$eq": ["$match_status", MatchStatus.COMPLETED.value]}, 1, 0]}
                        },
                        "won": {"$sum": {"$cond": [{"$eq": ["$result.outcome", "won"]}, 1, 0]}},
                        "lost": {"$sum": {"$cond": [{"$eq": ["$result.outcome", "lost"]}, 1, 0]}},
                    }
                },
            ]
        ):
            row = g
        won, lost = int(row.get("won", 0)), int(row.get("lost", 0))
        return CaptainRecord(
            organised=int(row.get("organised", 0)),
            completed=int(row.get("completed", 0)),
            won=won,
            lost=lost,
            win_rate=round(won / (won + lost), 2) if won + lost >= MIN_DECIDED else None,
        )

    async def _captain(
        self,
        view: _View,
        uid: ObjectId,
        managed: list[dict[str, Any]],
        upcoming: list[dict[str, Any]],
        led: list[dict[str, Any]],
    ) -> CaptainPart:
        def places(m: dict[str, Any]) -> int:
            return int(m["squad_capacity"]) - int(m.get("confirmed_count", 0))

        def open_to_viewer(m: dict[str, Any]) -> bool:
            if places(m) <= 0 or MatchStatus(m["match_status"]) not in lifecycle.RECRUITABLE:
                return False
            return bool(m.get("open_to_outside")) or view.is_self or view.manages(m) or view.in_team(m.get("team_id"))

        status: Literal["recruiting", "squad_complete", "not_recruiting"]
        if any(open_to_viewer(m) for m in upcoming):
            status = "recruiting"
        elif upcoming and all(places(m) <= 0 for m in upcoming):
            status = "squad_complete"
        else:
            status = "not_recruiting"

        shown = [m for m in upcoming if view.may_see(m, upcoming=True)][:SHOWN]
        needs = await self._needs(shown)
        briefs = []
        for m in shown:
            venue = m.get("venue") or {}
            briefs.append(
                MatchBrief(
                    id=str(m["_id"]),
                    title=_title(m),
                    team_id=str(m["team_id"]),
                    team_name=view.team_name(m),
                    start_at=m["start_at"],
                    timezone=m.get("timezone") or "Asia/Kolkata",
                    format=m["format"],
                    ground=venue.get("name") if view.part_of(m) else None,
                    locality=venue.get("area") or venue.get("city"),
                    fee_per_player_paise=m.get("per_head_fee_paise"),
                    capacity=int(m["squad_capacity"]),
                    confirmed=int(m.get("confirmed_count", 0)),
                    needs=needs[m["_id"]],
                    open_to_outside=bool(m.get("open_to_outside")),
                    viewer_state=view.state(m),
                )
            )
        teams = sorted(
            (
                CaptainTeam(
                    id=str(t["_id"]),
                    team_name=t["team_name"],
                    logo=t.get("logo"),
                    cover_image=t.get("cover_image"),
                    area=t.get("area"),
                    city=t.get("city"),
                    member_count=int(t.get("member_count", 0)),
                    formats=[str(f) for f in t.get("preferred_formats") or []],
                    role="captain" if t.get("captain_id") == uid else "co_captain",
                    my_membership=view.membership(t["_id"]),
                )
                for t in managed
            ),
            key=lambda t: (t.role != "captain", t.team_name.lower()),
        )
        return CaptainPart(
            status=status,
            teams=teams,
            next_match=briefs[0] if briefs else None,
            upcoming=briefs,
            recent=[
                CaptainRecent(
                    match_id=str(m["_id"]),
                    title=_title(m),
                    team_name=view.team_name(m),
                    start_at=m["start_at"],
                    result=_result(m),
                    opponent=None,  # a OneShort match does not record who it was against, or by how much
                    margin=None,
                )
                for m in [m for m in led if view.may_see(m, upcoming=False)][:SHOWN]
            ],
            record=await self._record(uid, managed),
        )


def _place(locality: str | None, city: str | None) -> str | None:
    """'Sector 150, Noida': the area and the city as text, each once."""
    parts = [p.strip() for p in (locality, city) if p and p.strip()]
    if len(parts) == 2 and parts[1].casefold() in parts[0].casefold():
        parts = parts[:1]
    return ", ".join(parts) or None
