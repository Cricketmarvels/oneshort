""" "One Short?": a captain states a need once; the app invites ranked players in batches and seats the first to accept.

How it stays safe
- A search (``player_searches``) belongs to one real match. One active search per match (partial unique index).
  Starting twice with the same idempotency key returns the first search.
- Each recipient gets an ordinary invitation document (``invitations``) carrying ``search_id``. The existing
  unique index (one active invitation per match and player) and a second one (one invitation per search and
  player, whatever its outcome) stop duplicates and re-invites.
- Acceptance is one transaction. It takes a requested opening (``filled < requested`` on the search), then a seat
  (``confirmed_count < squad_capacity`` on the match: the same guarded increment every other join path uses),
  then writes the squad row, the invitation outcome, the closing of the other invitations when the search is
  done, and the messages owed. Competing acceptances conflict on those documents and are retried by the driver,
  at which point the guards fail for everyone but the winner.
- A player's own competing acceptances (two matches at the same time) are serialised by touching the player's
  profile lock inside the transaction, so the double-booking check of the second sees the first.
- Nothing external is called inside a transaction. Messages are rows in ``one_short_notices`` written with the
  change and sent afterwards, exactly once per key, with bounded retries.
- Batches are due times stored on the search. A worker pass claims a due search atomically (lease + version),
  sends at most one batch, and stores the next due time. No timers, no sleeping requests.
"""

from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.errors import DuplicateKeyError

from app.api.dependencies import CurrentUser, latest_material_version
from app.common.enums import (
    AccountStatus,
    AvailabilityStatus,
    InvitationDirection,
    InvitationStatus,
    MatchStatus,
    NotificationType,
    RosterStatus,
)
from app.common.types import approx_km, ensure_utc
from app.core.container import Container
from app.core.exceptions import BusinessRuleViolation, Conflict, NotFound, ValidationFailed
from app.core.logging import get_logger
from app.modules.availability.booking import safe_book
from app.modules.availability.overlap import merged_coverage
from app.modules.matches import lifecycle
from app.modules.matches.service import MatchAccess, per_head_fee
from app.modules.one_short import clock, parser, scoring
from app.modules.one_short.schemas import (
    OneShortCandidateOut,
    OneShortConflictOut,
    OneShortDraftOut,
    OneShortInviteOut,
    OneShortMatchOut,
    OneShortNeedIn,
    OneShortNeedOut,
    OneShortPreviewIn,
    OneShortPreviewOut,
    OneShortSearchOut,
    OneShortStartIn,
)
from app.modules.players.service import DEFAULT_RELIABILITY
from app.modules.teams.policy import can_manage_match
from app.modules.users.schemas import public_user

log = get_logger("one_short")
S = InvitationStatus
# The app stores availability as time ranges of at most 16 hours; it has no "whole day" record. A range this
# long is read as "free that day": the player never said they can make this exact hour, so they are asked.
DAY_ONLY_HOURS = 12
STARTABLE = lifecycle.RECRUITABLE | {MatchStatus.SQUAD_CONFIRMED, MatchStatus.SCHEDULED}
CLAIM_SECONDS = 90
MAX_DISPATCH_ATTEMPTS = 3
MAX_NOTICE_ATTEMPTS = 5
#: what a player sees for each stored invitation status
PLAYER_STATUS = {
    "pending": "pending",
    "confirmed": "accepted",
    "accepted": "accepted",
    "rejected": "declined",
    "cancelled": "closed",
    "expired": "expired",
}


class SpotGone(BusinessRuleViolation):
    """The opening or the seat was taken, or the search ended, between the tap and the write."""

    status_code = 409
    code = "SPOT_FILLED"


def _when(match: dict[str, Any]) -> str:
    start = ensure_utc(match["start_at"]).astimezone(ZoneInfo(match.get("timezone") or "Asia/Kolkata"))
    return f"{start.strftime('%a')} {start.day} {start.strftime('%b')}, {start.strftime('%I:%M %p').lstrip('0')}"


def _snapshot(match: dict[str, Any]) -> dict[str, Any]:
    """The match details a player is shown. If any of these change, the search is stale and is cancelled."""
    return {
        "start_at": ensure_utc(match["start_at"]),
        "end_at": ensure_utc(match["end_at"]),
        "venue": (match.get("venue") or {}).get("name"),
        "coordinates": list((match.get("location") or {}).get("coordinates") or []),
        "fee_paise": per_head_fee(int(match.get("estimated_expenses_paise") or 0), int(match["squad_capacity"])),
    }


def _changed(match: dict[str, Any], search: dict[str, Any]) -> bool:
    now_snap, then = _snapshot(match), search["match_snapshot"]
    return any(
        (ensure_utc(then[k]) if isinstance(then[k], datetime) else then[k]) != now_snap[k]
        for k in ("start_at", "end_at", "venue", "coordinates", "fee_paise")
    )


Wanted = tuple[str, str | None, int]  # role, detail ("fast" / "spin"), how many


def _merge(needs: list[OneShortNeedIn]) -> list[Wanted]:
    """The captain's list with the same kind of player written twice added together."""
    out: dict[tuple[str, str | None], int] = {}
    for n in needs:
        out[(n.role, n.role_detail)] = out.get((n.role, n.role_detail), 0) + n.count
    return [(role, detail, count) for (role, detail), count in out.items()]


def _needs_of(s: dict[str, Any]) -> list[dict[str, Any]]:
    """What a search is looking for. Searches started before several roles were allowed have one need."""
    if s.get("needs"):
        return list(s["needs"])
    c = s["criteria"]
    requested, filled = int(s["requested"]), int(s["filled"])
    return [
        {
            "key": 0,
            "role": c["role"],
            "role_detail": c.get("role_detail"),
            "count": requested,
            "filled": filled,
            "open": max(0, requested - filled),
        }
    ]


def _fair(rows: list[dict[str, Any]], room: int) -> list[dict[str, Any]]:
    """Up to ``room`` players, best first, taking turns between the needs so each one is asked for."""
    queues: dict[int, list[dict[str, Any]]] = {}
    for r in rows:
        queues.setdefault(r["need"], []).append(r)
    out: list[dict[str, Any]] = []
    while len(out) < room and any(queues.values()):
        for k in sorted(queues):
            if queues[k] and len(out) < room:
                out.append(queues[k].pop(0))
    return out


class OneShortService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.searches = c.mongo["player_searches"]
        self.inv = c.mongo["invitations"]
        self.notices = c.mongo["one_short_notices"]
        self.access = MatchAccess(c)

    # ------------------------------------------------------------------ switches
    def _require_enabled(self) -> None:
        if not self.c.settings.one_short_enabled:
            raise NotFound("Not found")

    def _require_dispatch(self) -> None:
        self._require_enabled()
        if not self.c.settings.one_short_dispatch_enabled:
            raise BusinessRuleViolation(
                "Sending invitations automatically is switched off right now. Use Find manually.",
                code="ONE_SHORT_DISPATCH_OFF",
            )

    # ------------------------------------------------------------------ loading
    async def _managed_match(
        self, match_id: ObjectId, user: CurrentUser
    ) -> tuple[dict[str, Any], dict[str, Any] | None]:
        """The match, only for someone who manages it. Anyone else gets "not found": nothing is revealed."""
        match = await self.c.mongo["matches"].find_one({"_id": match_id})
        if not match:
            raise NotFound("Match not found")
        team = await self.c.mongo["teams"].find_one({"_id": match["team_id"]})
        if not can_manage_match(match, team, user.id):
            raise NotFound("Match not found")
        return match, team

    async def _managed_search(
        self, search_id: ObjectId, user: CurrentUser
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any] | None]:
        search = await self.searches.find_one({"_id": search_id})
        if not search:
            raise NotFound("Search not found")
        try:
            match, team = await self._managed_match(search["match_id"], user)
        except NotFound:
            raise NotFound("Search not found") from None
        return search, match, team

    # ------------------------------------------------------------------ eligibility and ranking
    async def _candidates(
        self,
        match: dict[str, Any],
        owner_id: ObjectId,
        needs: list[tuple[str, str | None]],
        radius_km: int,
        search_id: ObjectId | None = None,
    ) -> list[dict[str, Any]]:
        """Eligible players for this match, best first. Everything is decided on the server.

        ``needs`` is every kind of player wanted (role, "fast" / "spin" or None). A player who fits more than one
        is listed once, under the need they suit best; ``need`` on a row is the position in that list.

        Filters: declared availability covering the whole match, inside both the search radius and the player's
        own travel limit, discoverable, active account with the current agreement, the wanted role as primary or
        secondary, not blocked either way, not already in or asked for this match, not asked before by this
        search, not seated in another match at that time, and under the invitation limits.
        """
        now = clock.now()
        start, end = ensure_utc(match["start_at"]), ensure_utc(match["end_at"])
        mid = match["_id"]
        excluded: set[ObjectId] = {owner_id, match["captain_id"]}
        excluded |= {
            i["player_id"] async for i in self.inv.find({"match_id": mid, "is_active": True}, {"player_id": 1})
        }
        excluded |= {
            i["player_id"]
            async for i in self.inv.find({"match_id": mid, "invitation_status": S.REJECTED.value}, {"player_id": 1})
        }  # someone who said no to this match is not asked again
        if search_id:
            excluded |= {i["player_id"] async for i in self.inv.find({"search_id": search_id}, {"player_id": 1})}
        excluded |= {
            r["player_id"]
            async for r in self.c.mongo["match_rosters"].find({"match_id": mid, "is_active": True}, {"player_id": 1})
        }
        blocks = self.c.mongo["user_blocks"]
        for uid in {owner_id, match["captain_id"]}:
            excluded |= {b["blocked_id"] async for b in blocks.find({"user_id": uid}, {"blocked_id": 1})}
            excluded |= {b["user_id"] async for b in blocks.find({"blocked_id": uid}, {"user_id": 1})}

        radius_m = radius_km * 1000
        pipeline: list[dict[str, Any]] = [
            {
                "$geoNear": {
                    "near": match["location"],
                    "key": "location",
                    "distanceField": "distance_m",
                    "spherical": True,
                    "maxDistance": radius_m,
                    "query": {
                        "status": AvailabilityStatus.AVAILABLE.value,
                        "visibility": "discoverable",
                        "start_at": {"$lt": end},
                        "end_at": {"$gt": start},
                        "player_id": {"$nin": list(excluded)},
                    },
                }
            },
            {"$match": {"$expr": {"$lte": ["$distance_m", {"$multiply": ["$max_travel_km", 1000]}]}}},
            {
                "$group": {
                    "_id": "$player_id",
                    "distance_m": {"$min": "$distance_m"},
                    "slots": {"$push": {"s": "$start_at", "e": "$end_at"}},
                }
            },
            {"$sort": {"distance_m": 1, "_id": 1}},  # a stable cut when more than the cap are in range
            {"$limit": self.c.settings.discovery_candidate_cap},
            {"$lookup": {"from": "player_profiles", "localField": "_id", "foreignField": "user_id", "as": "p"}},
            {"$unwind": "$p"},
            {
                "$lookup": {
                    "from": "users",
                    "localField": "_id",
                    "foreignField": "_id",
                    "as": "u",
                    "pipeline": [
                        {
                            "$project": {
                                "full_name": 1,
                                "profile_image": 1,
                                "city": 1,
                                "account_status": 1,
                                "agreement_version_accepted": 1,
                            }
                        }
                    ],
                }
            },
            {"$unwind": "$u"},
            {"$match": {"u.account_status": AccountStatus.ACTIVE.value}},
            {"$project": {"p.home_location": 0, "p._lock": 0}},
        ]
        rows = [r async for r in await self.c.mongo["availability"].aggregate(pipeline)]
        if not rows:
            return []
        ids = [r["_id"] for r in rows]

        # anyone marked unavailable for any part of the match is out, whatever else they declared
        unavailable = {
            a["player_id"]
            async for a in self.c.mongo["availability"].find(
                {
                    "player_id": {"$in": ids},
                    "status": AvailabilityStatus.UNAVAILABLE.value,
                    "start_at": {"$lt": end},
                    "end_at": {"$gt": start},
                },
                {"player_id": 1},
            )
        }
        # seated in another match that overlaps this one
        seats: dict[ObjectId, list[ObjectId]] = {}
        async for r in self.c.mongo["match_rosters"].find(
            {"player_id": {"$in": ids}, "is_active": True, "match_id": {"$ne": mid}}, {"player_id": 1, "match_id": 1}
        ):
            seats.setdefault(r["match_id"], []).append(r["player_id"])
        busy: set[ObjectId] = set()
        if seats:
            async for m in self.c.mongo["matches"].find(
                {
                    "_id": {"$in": list(seats)},
                    "match_status": {"$nin": [MatchStatus.CANCELLED.value, MatchStatus.COMPLETED.value]},
                    "start_at": {"$lt": end},
                    "end_at": {"$gt": start},
                },
                {"_id": 1},
            ):
                busy |= set(seats[m["_id"]])
        # invitation limits across every search, so one popular player is not flooded
        open_now: dict[ObjectId, int] = {}
        today: dict[ObjectId, int] = {}
        async for i in self.inv.find(
            {
                "player_id": {"$in": ids},
                "search_id": {"$exists": True},
                "invited_at": {"$gte": now - timedelta(hours=24)},
            },
            {"player_id": 1, "invitation_status": 1, "expires_at": 1},
        ):
            today[i["player_id"]] = today.get(i["player_id"], 0) + 1
            if i["invitation_status"] == S.PENDING.value and ensure_utc(i["expires_at"]) > now:
                open_now[i["player_id"]] = open_now.get(i["player_id"], 0) + 1
        # verified skill ratings, recent verified attendance and team history, for ranking only
        verified = {
            r["user_id"]: r
            async for r in self.c.mongo["player_ratings"].find(
                {"user_id": {"$in": ids}}, {"user_id": 1, "overall": 1, "matches": 1}
            )
        }
        recent: dict[ObjectId, int] = {}
        since = now - timedelta(days=scoring.RECENT_DAYS)
        recent_matches = [
            m["_id"]
            async for m in self.c.mongo["matches"]
            .find({"match_status": MatchStatus.COMPLETED.value, "start_at": {"$gte": since}}, {"_id": 1})
            .limit(2000)
        ]
        if recent_matches:
            async for r in await self.c.mongo["match_rosters"].aggregate(
                [
                    {
                        "$match": {
                            "match_id": {"$in": recent_matches},
                            "player_id": {"$in": ids},
                            "attendance": {"$in": ["present", "late"]},
                        }
                    },
                    {"$group": {"_id": "$player_id", "n": {"$sum": 1}}},
                ]
            ):
                recent[r["_id"]] = r["n"]
        members = {
            m["user_id"]
            async for m in self.c.mongo["team_members"].find(
                {"team_id": match["team_id"], "status": "active", "user_id": {"$in": ids}}, {"user_id": 1}
            )
        }
        required_version = await latest_material_version(self.c)

        out: list[dict[str, Any]] = []
        for r in rows:
            pid, u, p = r["_id"], r["u"], r["p"]
            if pid in unavailable or pid in busy:
                continue
            if required_version is not None and (u.get("agreement_version_accepted") or 0) < required_version:
                continue
            if open_now.get(pid, 0) >= self.c.settings.one_short_max_pending_per_player:
                continue
            if today.get(pid, 0) >= self.c.settings.one_short_max_invites_per_player_day:
                continue
            slots = [(ensure_utc(s["s"]), ensure_utc(s["e"])) for s in r["slots"]]
            if merged_coverage(slots, start, end) < 0.999:
                continue  # free for only part of the match: never assumed to be free for all of it
            stats = p.get("stats") or {}
            v = verified.get(pid)
            best: tuple[float, int, str, dict[str, float]] | None = None
            for idx, (role, detail) in enumerate(needs):
                if p.get("primary_role") == role:
                    this_fit = "primary"
                elif role in (p.get("secondary_roles") or []):
                    this_fit = "secondary"
                else:
                    continue
                sig = scoring.signals(
                    role_fit=this_fit,
                    detail=detail,
                    bowling_style=p.get("bowling_style"),
                    reliability=p.get("reliability_score", DEFAULT_RELIABILITY),
                    matches_played=int(stats.get("matches_played", 0)),
                    distance_m=float(r["distance_m"]),
                    radius_m=float(radius_m),
                    verified_rating=(v or {}).get("overall", {}).get("rating") if v and v.get("matches") else None,
                    recent_attended=recent.get(pid),
                    has_history=int(stats.get("matches_played", 0)) > 0,
                    feedback_avg=p.get("average_rating"),
                    feedback_count=int(p.get("rating_count", 0)),
                )
                if best is None or scoring.total(sig) > best[0]:
                    best = (scoring.total(sig), idx, this_fit, sig)
            if best is None:
                continue  # plays none of the wanted roles
            _score, need, fit, signals = best
            role, detail = needs[need]
            label = parser.label_for(role, detail) or "Player"
            # "free that day": every slot covering the match is a whole-day slot, so the hour was never stated
            day_only = all((e - s) >= timedelta(hours=DAY_ONLY_HOURS) for s, e in slots if s < end and e > start)
            km = approx_km(float(r["distance_m"]))
            reasons = [f"{label if fit == 'primary' else 'Also plays as ' + label.lower()} · {km:g} km away"]
            if day_only:
                reasons.append("Free that day · time to confirm")
            if pid in members:
                reasons.append("In your team")
            out.append(
                {
                    "player_id": pid,
                    "user": {**u, "_id": pid},
                    "need": need,
                    "role": role,
                    "detail": detail,
                    "fit": fit,
                    "distance_m": float(r["distance_m"]),
                    "approx_km": km,
                    "day_only": day_only,
                    "signals": signals,
                    "score": scoring.total(signals),
                    "reasons": reasons,
                }
            )
        out.sort(key=lambda x: (-x["score"], x["distance_m"], str(x["player_id"])))
        return out

    # ------------------------------------------------------------------ captain: preview (read-only)
    def _facts(self, match: dict[str, Any], team: dict[str, Any] | None) -> OneShortMatchOut:
        venue = match.get("venue") or {}
        return OneShortMatchOut(
            id=str(match["_id"]),
            title=match.get("title", "Match"),
            team_name=(team or {}).get("team_name"),
            start_at=ensure_utc(match["start_at"]),
            timezone=match.get("timezone") or "Asia/Kolkata",
            when=_when(match),
            ground=venue.get("name"),
            area=venue.get("area"),
            city=venue.get("city"),
            fee_paise=per_head_fee(int(match.get("estimated_expenses_paise") or 0), int(match["squad_capacity"])),
            confirmed=int(match.get("confirmed_count", 0)),
            capacity=int(match["squad_capacity"]),
            status=str(match["match_status"]),
        )

    async def preview(self, user: CurrentUser, data: OneShortPreviewIn) -> OneShortPreviewOut:
        """What the app understood and who it would ask. Sends nothing and stores nothing."""
        self._require_enabled()
        now = clock.now()
        match = team = None
        if data.match_id:
            match, team = await self._managed_match(ObjectId(data.match_id), user)
        tz = (match or {}).get("timezone") or "Asia/Kolkata"
        d = parser.parse(data.text or "", now, tz)
        draft = self._draft_out(d)
        # who is wanted: the captain's own list, else the captain's single correction, else the sentence
        wanted: list[Wanted]
        if data.needs is not None:
            wanted = _merge(data.needs)
        elif data.role:
            wanted = [(data.role, data.role_detail, data.count or d.count or 1)]
        else:
            wanted = [(n.role, n.detail, n.count) for n in d.needs]
            if data.count and len(wanted) == 1:
                wanted = [(wanted[0][0], wanted[0][1], data.count)]
        role = wanted[0][0] if wanted else None
        detail = wanted[0][1] if wanted else None
        count = sum(w[2] for w in wanted) if wanted else (data.count or d.count or 1)
        radius = data.radius_km or 10
        if radius not in self.c.settings.discovery_allowed_radii_km:
            raise ValidationFailed("Unsupported radius")
        missing: list[str] = []
        conflicts: list[OneShortConflictOut] = []
        candidates: list[OneShortCandidateOut] = []
        eligible = 0
        suggested: str | None = None
        facts = None
        if not match:
            missing.append("match")
            if d.on:  # offer the captain's own match on that day; never pick one silently
                async for m in (
                    self.c.mongo["matches"]
                    .find(
                        {
                            "match_status": {"$in": [s.value for s in STARTABLE]},
                            "start_at": {"$gt": now},
                            "$or": [{"captain_id": user.id}, {"team_id": {"$in": await self._my_teams(user.id)}}],
                        }
                    )
                    .sort("start_at", 1)
                    .limit(20)
                ):
                    if ensure_utc(m["start_at"]).astimezone(ZoneInfo(m.get("timezone") or tz)).date() == d.on:
                        suggested = str(m["_id"])
                        break
        else:
            facts = self._facts(match, team)
            left = facts.capacity - facts.confirmed
            if left <= 0:
                conflicts.append(OneShortConflictOut(field="count", message="This squad is full.", blocking=True))
            elif count > left:
                conflicts.append(
                    OneShortConflictOut(
                        field="count",
                        message=(
                            f"Your squad has only {left} spot{'s' if left != 1 else ''} left. "
                            f"Please request {left} player{'s' if left != 1 else ''} or fewer."
                        ),
                        blocking=True,
                    )
                )
            if MatchStatus(match["match_status"]) not in STARTABLE:
                conflicts.append(
                    OneShortConflictOut(
                        field="match", message="Publish this match before inviting players.", blocking=True
                    )
                )
            if ensure_utc(match["start_at"]) <= now:
                conflicts.append(
                    OneShortConflictOut(field="match", message="This match has already started.", blocking=True)
                )
            if d.start_at and abs((d.start_at - facts.start_at).total_seconds()) >= 60:
                conflicts.append(
                    OneShortConflictOut(
                        field="time",
                        message=(
                            f"You wrote {_when({'start_at': d.start_at, 'timezone': tz})}, but the match "
                            f"is at {facts.when}. Players will be shown the match time."
                        ),
                        confirm=True,
                    )
                )
            elif d.on and not d.start_at and d.on != facts.start_at.astimezone(ZoneInfo(tz)).date():
                conflicts.append(
                    OneShortConflictOut(
                        field="time",
                        message=(
                            f"You wrote a different day. The match is at {facts.when}. Players will "
                            f"be shown the match time."
                        ),
                        confirm=True,
                    )
                )
            elif (
                d.day_part
                and not d.start_at
                and not _in_day_part(d.day_part, facts.start_at.astimezone(ZoneInfo(tz)).hour)
            ):
                conflicts.append(
                    OneShortConflictOut(
                        field="time",
                        message=(
                            f"You wrote {d.day_part}, but the match is at {facts.when}. Players will be "
                            f"shown the match time."
                        ),
                        confirm=True,
                    )
                )
            if d.fee_paise is not None and d.fee_basis != "total" and d.fee_paise != facts.fee_paise:
                conflicts.append(
                    OneShortConflictOut(
                        field="fee",
                        message=(
                            f"You wrote ₹{d.fee_paise // 100} per player, but the match fee works out "
                            f"to ₹{facts.fee_paise // 100} per player. Players will be shown the match "
                            f"fee."
                        ),
                        confirm=True,
                    )
                )
            if d.place:
                where = " ".join(
                    str(x or "")
                    for x in (facts.ground, facts.area, facts.city, (match.get("venue") or {}).get("address"))
                ).lower()
                words = [w for w in d.place.lower().split() if len(w) > 1]
                if words and not all(w in where for w in words):
                    conflicts.append(
                        OneShortConflictOut(
                            field="place",
                            message=(
                                f"You wrote {d.place}{', ' + d.city if d.city else ''}, but the match is "
                                f"at {facts.ground or 'its ground'}{', ' + facts.area if facts.area else ''}. "
                                f"Players are searched from the match ground."
                            ),
                            confirm=True,
                        )
                    )
        if not role:
            missing.append("role")
        per_need: dict[int, int] = {}
        if match and wanted and not any(c.blocking for c in conflicts):
            rows = await self._candidates(match, user.id, [(w[0], w[1]) for w in wanted], radius)
            eligible = len(rows)
            for r in rows:
                per_need[r["need"]] = per_need.get(r["need"], 0) + 1
            candidates = [self._candidate_out(r) for r in _fair(rows, 8)]
        needs_out = [
            self._need_out(w[0], w[1], w[2], eligible=per_need.get(i, 0) if match else None)
            for i, w in enumerate(wanted)
        ]
        return OneShortPreviewOut(
            draft=draft,
            match=facts,
            role=role,
            role_detail=detail,
            role_label=parser.label_for(role, detail),
            count=count,
            radius_km=radius,
            expires_minutes=self._minutes(match, data.expires_minutes)
            if match
            else (data.expires_minutes or self.c.settings.one_short_default_expiry_minutes),
            missing=missing,
            conflicts=conflicts,
            eligible=eligible,
            candidates=candidates,
            suggested_match_id=suggested,
            dispatch_on=self.c.settings.one_short_dispatch_enabled,
            invitations_sent=0,
            needs=needs_out,
            summary=parser.phrase(wanted) or None,
            text_with_needs=parser.rewrite(data.text or "", wanted, now, tz) if data.needs is not None else None,
        )

    @staticmethod
    def _need_out(
        role: str, detail: str | None, count: int, *, filled: int = 0, eligible: int | None = None
    ) -> OneShortNeedOut:
        return OneShortNeedOut(
            role=role,
            role_detail=detail,
            label=parser.label_for(role, detail) or "Player",
            count=count,
            filled=filled,
            eligible=eligible,
        )

    async def _my_teams(self, user_id: ObjectId) -> list[ObjectId]:
        return [
            t["_id"]
            async for t in self.c.mongo["teams"].find(
                {"$or": [{"captain_id": user_id}, {"admin_ids": user_id}]}, {"_id": 1}
            )
        ]

    @staticmethod
    def _candidate_out(r: dict[str, Any]) -> OneShortCandidateOut:
        return OneShortCandidateOut(
            player=public_user(r["user"]),
            role_fit=r["fit"],
            approx_distance_km=r["approx_km"],
            score=round(r["score"] * 100),
            reasons=r["reasons"],
            time_to_confirm=r["day_only"],
            signals={k: round(v, 3) for k, v in r["signals"].items()},
        )

    def _minutes(self, match: dict[str, Any], wanted: int | None) -> int:
        """Minutes the search may run: the captain's choice, never past kickoff."""
        left = int((ensure_utc(match["start_at"]) - clock.now()).total_seconds() // 60)
        return max(1, min(wanted or self.c.settings.one_short_default_expiry_minutes, left))

    def _draft_out(self, d: parser.Draft) -> OneShortDraftOut:
        return OneShortDraftOut(
            count=d.count,
            role=d.role,
            role_detail=d.role_detail,
            role_label=d.role_label,
            start_at=d.start_at,
            date=d.on,
            fee_paise=d.fee_paise,
            fee_basis=d.fee_basis,
            place=d.place,
            city=d.city,
            unclear=d.unclear,
            needs=[self._need_out(n.role, n.detail, n.count) for n in d.needs],
            day_part=d.day_part,
            radius_km=d.radius_km,
        )

    def read(self, text: str) -> OneShortDraftOut:
        """Only read a sentence (typed or spoken): no match, no players, nothing stored, nothing sent."""
        return self._draft_out(parser.parse(text, clock.now()))

    # ------------------------------------------------------------------ captain: start
    async def start(self, user: CurrentUser, data: OneShortStartIn) -> OneShortSearchOut:
        self._require_dispatch()
        match, team = await self._managed_match(ObjectId(data.match_id), user)
        existing = await self.searches.find_one({"owner_id": user.id, "idempotency_key": data.idempotency_key})
        if existing:
            return await self._out(existing, match, team)
        now = clock.now()
        if MatchStatus(match["match_status"]) not in STARTABLE:
            raise BusinessRuleViolation("Publish the match before inviting players", code="MATCH_NOT_RECRUITING")
        if ensure_utc(match["start_at"]) <= now:
            raise BusinessRuleViolation("This match has already started", code="MATCH_STARTED")
        if data.radius_km not in self.c.settings.discovery_allowed_radii_km:
            raise ValidationFailed("Unsupported radius")
        left = int(match["squad_capacity"]) - int(match.get("confirmed_count", 0))
        if left <= 0:
            raise BusinessRuleViolation("This squad is full", code="SQUAD_FULL")
        if data.needs:
            wanted = _merge(data.needs)
            if sum(w[2] for w in wanted) > left:  # several roles cannot be trimmed without guessing which one
                raise BusinessRuleViolation(
                    f"Your squad has only {left} spot{'s' if left != 1 else ''} left. "
                    f"Please request {left} player{'s' if left != 1 else ''} or fewer.",
                    code="TOO_MANY_REQUESTED",
                )
        else:
            assert data.role is not None  # the schema requires a role or a list
            wanted = [(data.role, data.role_detail, min(data.count, left))]
        needs = [
            {"key": i, "role": w[0], "role_detail": w[1], "count": w[2], "filled": 0, "open": w[2]}
            for i, w in enumerate(wanted)
        ]
        minutes = self._minutes(match, data.expires_minutes)
        plan = [
            {"at": now + timedelta(seconds=after), "size": size} for after, size in self.c.settings.one_short_batches
        ]
        doc = {
            "match_id": match["_id"],
            "team_id": match["team_id"],
            "owner_id": user.id,
            "idempotency_key": data.idempotency_key,
            "criteria": {"role": wanted[0][0], "role_detail": wanted[0][1], "radius_km": data.radius_km},
            "needs": needs,
            "radius_km": data.radius_km,
            "requested": sum(w[2] for w in wanted),
            "filled": 0,
            "state": "active",
            "is_active": True,
            "started_at": now,
            "expires_at": now + timedelta(minutes=minutes),
            "plan": plan,
            "batches_sent": 0,
            "next_batch_at": now,
            "claim_until": None,
            "attempts": 0,
            "dispatch_error": None,
            "eligible_count": 0,
            "accepted_player_ids": [],
            "match_snapshot": _snapshot(match),
            "end_reason": None,
            "version": 1,
            "created_at": now,
            "updated_at": now,
        }
        try:
            doc["_id"] = (await self.searches.insert_one(doc)).inserted_id
        except DuplicateKeyError:
            again = await self.searches.find_one({"owner_id": user.id, "idempotency_key": data.idempotency_key})
            if again:  # the same tap arrived twice
                return await self._out(again, match, team)
            raise Conflict("A search is already running for this match", code="SEARCH_ALREADY_ACTIVE") from None
        await self.c.audit.log(
            actor_id=user.id,
            action="one_short.started",
            entity_type="match",
            entity_id=match["_id"],
            new_value={
                "search_id": doc["_id"],
                "requested": doc["requested"],
                "radius_km": data.radius_km,
                "role": wanted[0][0],
                "needs": parser.phrase(wanted),
            },
            request_id=user.request_id,
        )
        log.info("one_short.started", search_id=str(doc["_id"]), requested=doc["requested"], radius_km=data.radius_km)
        await self.dispatch(doc["_id"])  # the first batch goes now, not at the next timer pass
        return await self._out(await self.searches.find_one({"_id": doc["_id"]}) or doc, match, team)

    # ------------------------------------------------------------------ worker: one batch
    async def dispatch(self, search_id: ObjectId) -> int:
        """Send the batch that is due for this search, if this caller wins the claim. Returns invitations created."""
        if not (self.c.settings.one_short_enabled and self.c.settings.one_short_dispatch_enabled):
            return 0
        now = clock.now()
        s = await self.searches.find_one_and_update(
            {
                "_id": search_id,
                "state": "active",
                "next_batch_at": {"$lte": now},
                "$or": [{"claim_until": None}, {"claim_until": {"$lte": now}}],
            },
            {"$set": {"claim_until": now + timedelta(seconds=CLAIM_SECONDS)}, "$inc": {"version": 1}},
            return_document=ReturnDocument.AFTER,
        )
        if not s:
            return 0  # not due, already finished, or another worker holds it
        made = 0
        try:
            match = await self.c.mongo["matches"].find_one({"_id": s["match_id"]})
            reason = self._stale_reason(match, s)
            if reason:
                await self._end(s["_id"], "cancelled", reason)
                return 0
            assert match is not None
            if ensure_utc(s["expires_at"]) <= now:
                await self._end(s["_id"], "expired", "timeout")
                return 0
            idx = int(s["batches_sent"])
            plan = s["plan"]
            if idx >= len(plan):
                await self.searches.update_one(
                    {"_id": s["_id"], "version": s["version"]}, {"$set": {"next_batch_at": None, "claim_until": None}}
                )
                return 0
            already = await self.inv.count_documents(
                {"search_id": s["_id"], "batch": idx}
            )  # a retried batch tops up, never repeats
            room = int(plan[idx]["size"]) - already
            still = [n for n in _needs_of(s) if n["open"] > 0]  # a need that is filled asks no one else
            rows = await self._candidates(
                match,
                s["owner_id"],
                [(n["role"], n.get("role_detail")) for n in still],
                int(s["radius_km"]),
                s["_id"],
            )
            for row in rows:
                row["need_key"] = still[row["need"]]["key"] if s.get("needs") else None
            team = await self.c.mongo["teams"].find_one({"_id": match["team_id"]}, {"team_name": 1})
            for row in _fair(rows, max(0, room)):
                if await self._invite(s, match, team, row, idx, now):
                    made += 1
            nxt = ensure_utc(plan[idx + 1]["at"]) if idx + 1 < len(plan) else None
            gap = now + timedelta(seconds=self.c.settings.one_short_min_batch_gap_seconds)
            done = await self.searches.update_one(
                {"_id": s["_id"], "version": s["version"], "state": "active"},
                {
                    "$set": {
                        "batches_sent": idx + 1,
                        "next_batch_at": max(nxt, gap) if nxt else None,
                        "claim_until": None,
                        "attempts": 0,
                        "dispatch_error": None,
                        "eligible_count": len(rows) + already,
                        "updated_at": now,
                    },
                    "$inc": {"version": 1},
                },
            )
            if not done.modified_count:  # the search ended while this batch was going out: close what was just sent
                await self._close_pending(s["_id"], "closed")
            if made:
                log.info("one_short.invited", search_id=str(s["_id"]), batch=idx, invited=made)
        except Exception as exc:  # noqa: BLE001 - a failed batch is retried, then parked for the captain to see
            attempts = int(s.get("attempts", 0)) + 1
            failed = attempts >= MAX_DISPATCH_ATTEMPTS
            await self.searches.update_one(
                {"_id": s["_id"], "state": "active"},
                {
                    "$set": {
                        "attempts": attempts,
                        "claim_until": None,
                        "next_batch_at": None if failed else now + timedelta(seconds=60 * attempts),
                        "dispatch_error": "failed" if failed else "retrying",
                    }
                },
            )
            log.warning(
                "one_short.dispatch_failed", search_id=str(s["_id"]), attempts=attempts, error=type(exc).__name__
            )
        await self.flush_notices()
        return made

    @staticmethod
    def _stale_reason(match: dict[str, Any] | None, s: dict[str, Any]) -> str | None:
        if not match or MatchStatus(match["match_status"]) in lifecycle.TERMINAL:
            return "match_cancelled"
        if MatchStatus(match["match_status"]) not in lifecycle.ROSTER_MUTABLE:
            return "match_closed"
        if _changed(match, s):
            return "match_changed"
        return None

    async def _invite(
        self,
        s: dict[str, Any],
        match: dict[str, Any],
        team: dict[str, Any] | None,
        row: dict[str, Any],
        batch: int,
        now: datetime,
    ) -> bool:
        label = parser.label_for(row["role"], row["detail"]) or "Player"
        doc = {
            "match_id": match["_id"],
            "team_id": match["team_id"],
            "captain_id": match["captain_id"],
            "player_id": row["player_id"],
            "direction": InvitationDirection.INVITE.value,
            "invitation_status": S.PENDING.value,
            "is_active": True,
            "contribution_type": match.get("default_contribution_type", "payee"),
            "proposed_role": row["role"],
            "message": None,
            "is_substitute": False,
            "replaces_player_id": None,
            "availability_state_at_invite": "available",
            "invited_by": s["owner_id"],
            "invited_at": now,
            "responded_at": None,
            "confirmed_at": None,
            "expires_at": s["expires_at"],
            "status_history": [{"from": None, "to": "pending", "by": s["owner_id"], "at": now, "reason": "one_short"}],
            "updated_at": now,
            # "One Short?" extras
            "search_id": s["_id"],
            "need": row.get("need_key"),  # which of the search's needs this player was asked for
            "role_detail": row["detail"],
            "batch": batch,
            "auto_confirm": True,
            "approx_distance_km": row["approx_km"],
            "time_to_confirm": row["day_only"],
            "score": round(row["score"], 4),
            "delivery": "queued",
            "viewed_at": None,
        }
        try:
            iid = (await self.inv.insert_one(doc)).inserted_id
        except DuplicateKeyError:
            return False  # asked already (by this search, or by hand in the meantime)
        await self.c.mongo["player_profiles"].update_one(
            {"user_id": row["player_id"]}, {"$inc": {"stats.invitations_received": 1}}
        )
        fee = _snapshot(match)["fee_paise"]
        await self._queue(
            f"{iid}:invite",
            s["_id"],
            row["player_id"],
            NotificationType.ONE_SHORT_INVITE,
            f"{(team or {}).get('team_name') or 'A team'} needs a {label.lower()}",
            f"{_when(match)} at {(match.get('venue') or {}).get('name') or 'the ground'}"
            + (f" · ₹{fee // 100} per player" if fee else "")
            + ". First to accept gets the place.",
            {"invitation_id": iid, "match_id": match["_id"], "search_id": s["_id"]},
            invitation_id=iid,
        )
        return True

    # ------------------------------------------------------------------ messages owed (outbox)
    async def _queue(
        self,
        key: str,
        search_id: ObjectId,
        user_id: ObjectId,
        ntype: NotificationType,
        title: str,
        body: str,
        data: dict[str, Any],
        *,
        invitation_id: ObjectId | None = None,
        session: AsyncClientSession | None = None,
    ) -> None:
        try:
            await self.notices.insert_one(
                {
                    "key": key,
                    "search_id": search_id,
                    "user_id": user_id,
                    "type": ntype.value,
                    "title": title,
                    "body": body,
                    "data": {k: str(v) for k, v in data.items()},
                    "invitation_id": invitation_id,
                    "state": "queued",
                    "attempts": 0,
                    "next_at": clock.now(),
                    "lease_until": None,
                    "created_at": clock.now(),
                },
                session=session,
            )
        except DuplicateKeyError:
            if session is not None:
                raise  # inside a transaction a duplicate must abort it, not be swallowed
            # outside one, the message is already owed or sent: one logical message per key

    async def flush_notices(self, limit: int = 100) -> int:
        """Send what is owed. Each row is claimed first, so two workers never send the same one."""
        sent = 0
        for _ in range(limit):
            now = clock.now()
            n = await self.notices.find_one_and_update(
                {
                    "$or": [
                        {"state": "queued", "next_at": {"$lte": now}},
                        {"state": "sending", "lease_until": {"$lte": now}},  # a worker died mid-send
                    ]
                },
                {"$set": {"state": "sending", "lease_until": now + timedelta(seconds=CLAIM_SECONDS)}},
                sort=[("next_at", 1)],
                return_document=ReturnDocument.AFTER,
            )
            if not n:
                break
            if n.get("invitation_id"):
                inv = await self.inv.find_one({"_id": n["invitation_id"]}, {"invitation_status": 1})
                if not inv or inv["invitation_status"] != S.PENDING.value:  # closed before it was sent: say nothing
                    await self.notices.update_one(
                        {"_id": n["_id"]}, {"$set": {"state": "skipped", "lease_until": None}}
                    )
                    continue
            try:
                await self.c.notifications.notify(
                    [n["user_id"]], NotificationType(n["type"]), n["title"], n["body"], n["data"]
                )
            except Exception as exc:  # noqa: BLE001 - an outage delays the message; it never undoes the change
                attempts = int(n.get("attempts", 0)) + 1
                failed = attempts >= MAX_NOTICE_ATTEMPTS
                await self.notices.update_one(
                    {"_id": n["_id"]},
                    {
                        "$set": {
                            "state": "failed" if failed else "queued",
                            "attempts": attempts,
                            "lease_until": None,
                            "next_at": now + timedelta(seconds=30 * 2**attempts),
                        }
                    },
                )
                if n.get("invitation_id"):
                    await self.inv.update_one(
                        {"_id": n["invitation_id"]}, {"$set": {"delivery": "failed" if failed else "retrying"}}
                    )
                log.warning("one_short.notice_failed", attempts=attempts, error=type(exc).__name__)
                continue
            await self.notices.update_one(
                {"_id": n["_id"]}, {"$set": {"state": "sent", "sent_at": now, "lease_until": None}}
            )
            if n.get("invitation_id"):
                await self.inv.update_one({"_id": n["invitation_id"]}, {"$set": {"delivery": "sent"}})
            sent += 1
        return sent

    # ------------------------------------------------------------------ ending a search
    async def _close_pending(
        self,
        search_id: ObjectId,
        reason: str,
        session: AsyncClientSession | None = None,
        *,
        expired: bool = False,
        need: int | None = None,
    ) -> int:
        """Close the open invitations of a search, or only those sent for one of its needs."""
        now = clock.now()
        to = S.EXPIRED.value if expired else S.CANCELLED.value
        res = await self.inv.update_many(
            {
                "search_id": search_id,
                "invitation_status": S.PENDING.value,
                **({"need": need} if need is not None else {}),
            },
            {
                "$set": {"invitation_status": to, "is_active": False, "cancel_reason": reason, "updated_at": now},
                "$push": {"status_history": {"from": "pending", "to": to, "by": None, "at": now, "reason": reason}},
            },
            session=session,
        )
        return int(res.modified_count)

    async def _end(self, search_id: ObjectId, state: str, reason: str) -> bool:
        """End an active search (cancelled or expired) and close its open invitations. Confirmed players stay."""
        now = clock.now()

        async def txn(sess: AsyncClientSession) -> dict[str, Any] | None:
            s = await self.searches.find_one_and_update(
                {"_id": search_id, "state": "active"},
                {
                    "$set": {
                        "state": state,
                        "is_active": False,
                        "end_reason": reason,
                        "finished_at": now,
                        "next_batch_at": None,
                        "claim_until": None,
                        "updated_at": now,
                    },
                    "$inc": {"version": 1},
                },
                session=sess,
                return_document=ReturnDocument.AFTER,
            )
            if not s:
                return None
            await self._close_pending(search_id, reason, sess, expired=state == "expired")
            if state == "expired" or reason.startswith("match_"):
                text = {
                    "timeout": "No one took the place in time. You can search again or look wider.",
                    "match_changed": "The match details changed, so the search was stopped. Start a new one.",
                    "match_cancelled": "The match was called off, so the search was stopped.",
                    "match_closed": "The squad can no longer change, so the search was stopped.",
                }.get(reason, "The search was stopped.")
                await self._queue(
                    f"{search_id}:ended",
                    search_id,
                    s["owner_id"],
                    NotificationType.ONE_SHORT_UPDATE,
                    "One Short? search ended" if state != "expired" else "One Short? ran out of time",
                    text,
                    {"match_id": s["match_id"], "search_id": search_id},
                    session=sess,
                )
            return s

        s = await self.c.mongo.transaction(txn)
        if s:
            log.info("one_short.ended", search_id=str(search_id), state=state, reason=reason, filled=s["filled"])
            await self._emit(s)
        return bool(s)

    async def _emit(self, s: dict[str, Any]) -> None:
        try:
            await self.c.notifications.emit(
                [s["owner_id"]], "one_short.updated", {"search_id": str(s["_id"]), "match_id": str(s["match_id"])}
            )
        except Exception:  # noqa: BLE001, S110 - live updates are a convenience; the screen also polls
            pass

    # ------------------------------------------------------------------ captain: status and controls
    async def _out(self, s: dict[str, Any], match: dict[str, Any], team: dict[str, Any] | None) -> OneShortSearchOut:
        now = clock.now()
        counts = {"pending": 0, "declined": 0, "accepted": 0, "closed": 0, "expired": 0}
        invited = viewed = 0
        async for i in self.inv.find(
            {"search_id": s["_id"]}, {"invitation_status": 1, "expires_at": 1, "viewed_at": 1}
        ):
            invited += 1
            viewed += 1 if i.get("viewed_at") else 0
            st = PLAYER_STATUS[i["invitation_status"]]
            if st == "pending" and ensure_utc(i["expires_at"]) <= now:
                st = "expired"
            counts[st] += 1
        state = s["state"]
        if state == "active" and ensure_utc(s["expires_at"]) <= now:
            state = "expired"  # shown as it is; the worker writes it at its next pass
        users = [
            public_user(u)
            async for u in self.c.mongo["users"].find(
                {"_id": {"$in": s.get("accepted_player_ids") or []}}, {"full_name": 1, "profile_image": 1, "city": 1}
            )
        ]
        confirmed, capacity = int(match.get("confirmed_count", 0)), int(match["squad_capacity"])
        radii = sorted(self.c.settings.discovery_allowed_radii_km)
        wider = [r for r in radii if r > int(s["radius_km"])]
        offer = (
            state == "active"
            and bool(wider)
            and (now - ensure_utc(s["started_at"])).total_seconds() >= self.c.settings.one_short_offer_expand_seconds
        )
        needs = _needs_of(s)
        return OneShortSearchOut(
            id=str(s["_id"]),
            needs=[
                self._need_out(n["role"], n.get("role_detail"), int(n["count"]), filled=int(n["filled"])) for n in needs
            ],
            summary=parser.phrase([(n["role"], n.get("role_detail"), int(n["count"])) for n in needs]) or None,
            match=self._facts(match, team),
            state=state,
            end_reason=s.get("end_reason"),
            role=s["criteria"]["role"],
            role_label=parser.label_for(s["criteria"]["role"], s["criteria"].get("role_detail")),
            radius_km=int(s["radius_km"]),
            requested=int(s["requested"]),
            filled=int(s["filled"]),
            started_at=ensure_utc(s["started_at"]),
            expires_at=ensure_utc(s["expires_at"]),
            seconds_left=max(0, int((ensure_utc(s["expires_at"]) - now).total_seconds())) if state == "active" else 0,
            eligible=max(int(s.get("eligible_count", 0)), invited),
            invited=invited,
            pending=counts["pending"],
            declined=counts["declined"],
            viewed=viewed,
            next_batch_at=ensure_utc(s["next_batch_at"]) if s.get("next_batch_at") and state == "active" else None,
            offer_expand=offer,
            wider_radii_km=wider if state == "active" else [],
            dispatch_error=s.get("dispatch_error") if state == "active" else None,
            confirmed_players=users,
            squad_complete=confirmed >= capacity,
        )

    async def status(self, user: CurrentUser, search_id: ObjectId) -> OneShortSearchOut:
        self._require_enabled()
        s, match, team = await self._managed_search(search_id, user)
        return await self._out(s, match, team)

    async def for_match(self, user: CurrentUser, match_id: ObjectId) -> OneShortSearchOut | None:
        """The search running for this match, or the most recent one."""
        self._require_enabled()
        match, team = await self._managed_match(match_id, user)
        s = await self.searches.find_one({"match_id": match_id}, sort=[("started_at", -1)])
        return await self._out(s, match, team) if s else None

    async def cancel(self, user: CurrentUser, search_id: ObjectId) -> OneShortSearchOut:
        self._require_enabled()
        s, match, team = await self._managed_search(search_id, user)
        await self._end(s["_id"], "cancelled", "cancelled")  # no-op when it already ended; confirmed players stay
        await self.c.audit.log(
            actor_id=user.id,
            action="one_short.cancelled",
            entity_type="match",
            entity_id=match["_id"],
            new_value={"search_id": s["_id"]},
            request_id=user.request_id,
        )
        return await self._out(await self.searches.find_one({"_id": s["_id"]}) or s, match, team)

    async def expand(self, user: CurrentUser, search_id: ObjectId, radius_km: int) -> OneShortSearchOut:
        """Look wider. Only the captain can do this; the radius never grows by itself."""
        self._require_dispatch()
        s, match, team = await self._managed_search(search_id, user)
        if radius_km not in self.c.settings.discovery_allowed_radii_km or radius_km <= int(s["radius_km"]):
            raise ValidationFailed("Choose a wider radius")
        now = clock.now()
        sent = int(s["batches_sent"])
        plan = (
            list(s["plan"][:sent])
            + [{"at": now, "size": self.c.settings.one_short_expand_batch}]
            + list(s["plan"][sent:])
        )
        res = await self.searches.update_one(
            {"_id": s["_id"], "state": "active", "expires_at": {"$gt": now}, "version": s["version"]},
            {
                "$set": {
                    "radius_km": radius_km,
                    "plan": plan,
                    "next_batch_at": now,
                    "attempts": 0,
                    "dispatch_error": None,
                    "updated_at": now,
                },
                "$inc": {"version": 1},
            },
        )
        if not res.modified_count:
            fresh = await self.searches.find_one({"_id": s["_id"]}) or s
            if fresh["state"] != "active" or ensure_utc(fresh["expires_at"]) <= now:
                raise BusinessRuleViolation("This search has ended. Start a new one.", code="SEARCH_ENDED")
            raise Conflict("The search just changed, try again", code="CONCURRENT_UPDATE")
        await self.dispatch(s["_id"])
        return await self._out(await self.searches.find_one({"_id": s["_id"]}) or s, match, team)

    async def extend(self, user: CurrentUser, search_id: ObjectId, minutes: int) -> OneShortSearchOut:
        self._require_dispatch()
        s, match, team = await self._managed_search(search_id, user)
        now = clock.now()
        until = min(max(ensure_utc(s["expires_at"]), now) + timedelta(minutes=minutes), ensure_utc(match["start_at"]))
        res = await self.searches.update_one(
            {"_id": s["_id"], "state": "active", "expires_at": {"$gt": now}},
            {"$set": {"expires_at": until, "updated_at": now}, "$inc": {"version": 1}},
        )
        if not res.modified_count:
            raise BusinessRuleViolation("This search has ended. Start a new one.", code="SEARCH_ENDED")
        await self.inv.update_many(
            {"search_id": s["_id"], "invitation_status": S.PENDING.value}, {"$set": {"expires_at": until}}
        )
        return await self._out(await self.searches.find_one({"_id": s["_id"]}) or s, match, team)

    # ------------------------------------------------------------------ player
    async def _own_invite(self, user: CurrentUser, invitation_id: ObjectId) -> dict[str, Any]:
        """The invitation, only for the player it was sent to. Anyone else gets "not found"."""
        inv = await self.inv.find_one({"_id": invitation_id, "player_id": user.id, "search_id": {"$exists": True}})
        if not inv:
            raise NotFound("Invitation not found")
        return inv

    async def _invite_out(self, inv: dict[str, Any], message: str | None = None) -> OneShortInviteOut:
        now = clock.now()
        match = await self.c.mongo["matches"].find_one({"_id": inv["match_id"]}) or {}
        team = await self.c.mongo["teams"].find_one({"_id": inv["team_id"]}, {"team_name": 1})
        s = await self.searches.find_one({"_id": inv["search_id"]}) or {}
        status = PLAYER_STATUS[inv["invitation_status"]]
        if status == "pending" and (ensure_utc(inv["expires_at"]) <= now or s.get("state") != "active"):
            status = "expired" if ensure_utc(inv["expires_at"]) <= now else "closed"
        reason = inv.get("cancel_reason") if status == "closed" else None
        venue = match.get("venue") or {}
        confirmed, capacity = int(match.get("confirmed_count", 0)), int(match.get("squad_capacity", 0))
        return OneShortInviteOut(
            id=str(inv["_id"]),
            status=status,
            closed_reason=reason,
            message=message
            or {
                "accepted": "You're in the squad.",
                "declined": "You declined this invitation.",
                "expired": "This invitation has expired.",
                "closed": "This spot has been filled."
                if reason in (None, "filled", "closed")
                else "This request was withdrawn.",
            }.get(status),
            team_name=(team or {}).get("team_name"),
            role=inv.get("proposed_role"),
            role_label=parser.label_for(
                inv.get("proposed_role"),
                inv["role_detail"] if "role_detail" in inv else (s.get("criteria") or {}).get("role_detail"),
            ),
            match_id=str(inv["match_id"]),
            match_title=match.get("title", "Match"),
            start_at=ensure_utc(match["start_at"]) if match.get("start_at") else None,
            timezone=match.get("timezone") or "Asia/Kolkata",
            when=_when(match) if match.get("start_at") else None,
            ground=venue.get("name"),
            area=venue.get("area"),
            city=venue.get("city"),
            approx_distance_km=inv.get("approx_distance_km"),
            fee_paise=per_head_fee(int(match.get("estimated_expenses_paise") or 0), capacity) if capacity else 0,
            positions_left=self._places_left(s, inv) if status == "pending" else 0,
            time_to_confirm=bool(inv.get("time_to_confirm")),
            expires_at=ensure_utc(inv["expires_at"]),
            squad_confirmed=confirmed,
            squad_capacity=capacity,
        )

    @staticmethod
    def _places_left(s: dict[str, Any], inv: dict[str, Any]) -> int:
        """Places still open for the kind of player this invitation was sent for."""
        if inv.get("need") is not None and s.get("needs"):
            return next((int(n["open"]) for n in s["needs"] if n["key"] == inv["need"]), 0)
        return max(0, int(s.get("requested", 0)) - int(s.get("filled", 0)))

    async def my_invite(self, user: CurrentUser, invitation_id: ObjectId) -> OneShortInviteOut:
        """Open the invitation to read it. Reading never accepts; it only notes that it was seen."""
        inv = await self._own_invite(user, invitation_id)
        if not inv.get("viewed_at"):
            await self.inv.update_one({"_id": inv["_id"], "viewed_at": None}, {"$set": {"viewed_at": clock.now()}})
        return await self._invite_out(inv)

    async def decline(self, user: CurrentUser, invitation_id: ObjectId) -> OneShortInviteOut:
        inv = await self._own_invite(user, invitation_id)
        now = clock.now()
        res = await self.inv.update_one(
            {"_id": inv["_id"], "invitation_status": S.PENDING.value},
            {
                "$set": {
                    "invitation_status": S.REJECTED.value,
                    "is_active": False,
                    "responded_at": now,
                    "updated_at": now,
                },
                "$push": {
                    "status_history": {"from": "pending", "to": "rejected", "by": user.id, "at": now, "reason": None}
                },
            },
        )
        if res.modified_count:
            await self.c.mongo["player_profiles"].update_one(
                {"user_id": user.id}, {"$inc": {"stats.invitations_responded": 1}}
            )
            s = await self.searches.find_one({"_id": inv["search_id"]})
            if s:
                await self._emit(s)
        return await self._invite_out(await self._own_invite(user, invitation_id))

    async def accept(self, user: CurrentUser, invitation_id: ObjectId) -> OneShortInviteOut:
        """Take the place. Everything is rechecked on the server at this moment, in one transaction."""
        inv = await self._own_invite(user, invitation_id)
        if inv["invitation_status"] == S.CONFIRMED.value:
            return await self._invite_out(inv)  # the same tap again: the same answer, even after the search closed
        if inv["invitation_status"] != S.PENDING.value:
            out = await self._invite_out(inv)
            raise SpotGone(
                out.message or "This invitation is closed",
                code="SPOT_FILLED" if out.status == "closed" else f"INVITATION_{out.status.upper()}",
            )
        if user.doc.get("account_status") != AccountStatus.ACTIVE.value:
            raise BusinessRuleViolation("Your account cannot join matches right now", code="ACCOUNT_NOT_ACTIVE")
        now = clock.now()
        prof = await self.c.mongo["player_profiles"].find_one({"user_id": user.id}, {"primary_role": 1})
        outcome: dict[str, Any] = {}

        need_key = inv.get("need")  # None on invitations sent before a search could hold several needs
        opening: dict[str, Any] = {
            "_id": inv["search_id"],
            "state": "active",
            "expires_at": {"$gt": now},
            "$expr": {"$lt": ["$filled", "$requested"]},
        }
        taken: dict[str, int] = {"filled": 1, "version": 1}
        if need_key is not None:  # the opening for this kind of player, not just any opening
            opening["needs"] = {"$elemMatch": {"key": need_key, "open": {"$gt": 0}}}
            taken |= {"needs.$.open": -1, "needs.$.filled": 1}

        async def txn(sess: AsyncClientSession) -> None:
            outcome.clear()
            search = await self.searches.find_one_and_update(
                opening,
                {
                    "$inc": taken,
                    "$set": {"updated_at": now},
                    "$push": {"accepted_player_ids": user.id},
                },
                session=sess,
                return_document=ReturnDocument.AFTER,
            )
            if not search:
                raise SpotGone("This spot has been filled")
            before = await self.c.mongo["matches"].find_one({"_id": inv["match_id"]}, session=sess)
            reason = self._stale_reason(before, search)
            if reason:
                outcome["stale"] = reason
                raise SpotGone("This match changed, so the request was withdrawn", code="SEARCH_ENDED")
            match = await self.c.mongo["matches"].find_one_and_update(
                {
                    "_id": inv["match_id"],
                    "$expr": {"$lt": ["$confirmed_count", "$squad_capacity"]},
                    "match_status": {"$in": [st.value for st in lifecycle.ROSTER_MUTABLE]},
                    "start_at": {"$gt": now},
                },
                {"$inc": {"confirmed_count": 1}, "$set": {"updated_at": now}},
                session=sess,
                return_document=ReturnDocument.AFTER,
            )
            if not match:
                outcome["squad_full"] = True
                raise SpotGone("This spot has been filled")
            outcome["match"] = match
            # one player's competing acceptances queue up here, so the second sees the first one's seat
            await self.c.mongo["player_profiles"].update_one({"user_id": user.id}, {"$inc": {"_lock": 1}}, session=sess)
            if await self._double_booked(match, user.id, sess):
                raise BusinessRuleViolation(
                    "You are already in another match at this time", code="PLAYER_DOUBLE_BOOKED"
                )
            if await self.c.mongo["availability"].count_documents(
                {
                    "player_id": user.id,
                    "status": AvailabilityStatus.UNAVAILABLE.value,
                    "start_at": {"$lt": match["end_at"]},
                    "end_at": {"$gt": match["start_at"]},
                },
                session=sess,
                limit=1,
            ):
                raise BusinessRuleViolation("You marked yourself unavailable for this time", code="PLAYER_UNAVAILABLE")
            took = await self.inv.update_one(
                {"_id": inv["_id"], "invitation_status": S.PENDING.value},
                {
                    "$set": {
                        "invitation_status": S.CONFIRMED.value,
                        "is_active": True,
                        "responded_at": now,
                        "confirmed_at": now,
                        "updated_at": now,
                    },
                    "$push": {
                        "status_history": {
                            "from": "pending",
                            "to": "confirmed",
                            "by": user.id,
                            "at": now,
                            "reason": "one_short",
                        }
                    },
                },
                session=sess,
            )
            if not took.modified_count:
                raise SpotGone("This spot has been filled")
            try:
                await self.c.mongo["match_rosters"].insert_one(
                    {
                        "match_id": match["_id"],
                        "player_id": user.id,
                        "assigned_role": inv.get("proposed_role") or (prof or {}).get("primary_role"),
                        "contribution_type": inv["contribution_type"],
                        "status": RosterStatus.CONFIRMED.value,
                        "is_active": True,
                        "is_captain": False,
                        "source": "one_short",
                        "invitation_id": inv["_id"],
                        "search_id": search["_id"],
                        "commitment": "confirmed",
                        "commitment_note": None,
                        "is_substitute": False,
                        "replaces_player_id": None,
                        "joined_at": now,
                        "updated_at": now,
                    },
                    session=sess,
                )
            except DuplicateKeyError as exc:
                raise Conflict("You are already in this squad", code="ALREADY_IN_SQUAD") from exc
            full = int(match["confirmed_count"]) >= int(match["squad_capacity"])
            done = int(search["filled"]) >= int(search["requested"]) or full
            if done:
                await self.searches.update_one(
                    {"_id": search["_id"]},
                    {
                        "$set": {
                            "state": "filled",
                            "is_active": False,
                            "end_reason": "filled",
                            "finished_at": now,
                            "next_batch_at": None,
                            "claim_until": None,
                        }
                    },
                    session=sess,
                )
                await self._close_pending(search["_id"], "filled", sess)
            elif need_key is not None and not any(
                n["key"] == need_key and n["open"] > 0 for n in search.get("needs") or []
            ):
                # this kind of player is covered; the search goes on for the others
                await self._close_pending(search["_id"], "filled", sess, need=need_key)
            title = match.get("title", "the match")
            await self._queue(
                f"{search['_id']}:accepted:{user.id}",
                search["_id"],
                search["owner_id"],
                NotificationType.ONE_SHORT_FILLED,
                f"{user.full_name} is in" + (" · squad complete" if full else ""),
                (
                    f"{user.full_name} took the place for {title}. "
                    f"Squad is now {match['confirmed_count']}/{match['squad_capacity']}."
                ),
                {"match_id": match["_id"], "search_id": search["_id"], "player_id": user.id},
                session=sess,
            )
            await self._queue(
                f"{search['_id']}:seated:{user.id}",
                search["_id"],
                user.id,
                NotificationType.MATCH_CONFIRMED,
                f"You're in: {title}",
                f"{_when(match)} at {(match.get('venue') or {}).get('name') or 'the ground'}.",
                {"match_id": match["_id"], "invitation_id": inv["_id"]},
                session=sess,
            )
            await self.c.audit.log(
                actor_id=user.id,
                action="roster.player_confirmed",
                entity_type="match",
                entity_id=match["_id"],
                new_value={
                    "player_id": user.id,
                    "invitation_id": inv["_id"],
                    "search_id": search["_id"],
                    "via": "one_short",
                },
                request_id=user.request_id,
                session=sess,
            )
            outcome.update(
                done=done,
                full=full,
                owner=search["owner_id"],
                search=search,
                seconds=(now - ensure_utc(search["started_at"])).total_seconds(),
            )

        try:
            await self.c.mongo.transaction(txn)
            await safe_book(self.c, user.id, outcome["match"])  # the place is theirs: that time is no longer advertised
        except SpotGone:
            fresh = await self._own_invite(user, invitation_id)
            if fresh["invitation_status"] == S.CONFIRMED.value:
                return await self._invite_out(fresh)  # this player's own earlier tap won
            if outcome.get("stale"):
                await self._end(inv["search_id"], "cancelled", outcome["stale"])
            elif outcome.get("squad_full"):  # the last seat went another way (a manual join): the search is over
                await self._end(inv["search_id"], "cancelled", "filled")
            else:
                s = await self.searches.find_one({"_id": inv["search_id"]}, {"state": 1, "expires_at": 1})
                if s and s["state"] == "active" and ensure_utc(s["expires_at"]) <= now:
                    await self._end(inv["search_id"], "expired", "timeout")
            await self.flush_notices()
            raise
        await self.c.mongo["player_profiles"].update_one(
            {"user_id": user.id}, {"$inc": {"stats.invitations_responded": 1}}
        )
        log.info(
            "one_short.accepted",
            search_id=str(inv["search_id"]),
            filled=outcome["done"],
            seconds_to_fill=round(outcome["seconds"]),
        )
        await self.flush_notices()  # after the commit; a provider outage leaves the message queued, not lost
        await self._emit(outcome["search"])
        try:
            await self.c.notifications.emit(
                [user.id, outcome["owner"]], "roster.updated", {"match_id": str(inv["match_id"])}
            )
        except Exception:  # noqa: BLE001, S110
            pass
        return await self._invite_out(await self._own_invite(user, invitation_id))

    async def _double_booked(self, match: dict[str, Any], player_id: ObjectId, s: AsyncClientSession) -> bool:
        seats = [
            r["match_id"]
            async for r in self.c.mongo["match_rosters"].find(
                {"player_id": player_id, "is_active": True, "match_id": {"$ne": match["_id"]}},
                {"match_id": 1},
                session=s,
            )
        ]
        if not seats:
            return False
        return bool(
            await self.c.mongo["matches"].count_documents(
                {
                    "_id": {"$in": seats},
                    "match_status": {"$nin": [MatchStatus.CANCELLED.value, MatchStatus.COMPLETED.value]},
                    "start_at": {"$lt": match["end_at"]},
                    "end_at": {"$gt": match["start_at"]},
                },
                session=s,
                limit=1,
            )
        )


def _in_day_part(part: str, hour: int) -> bool:
    """Does a match starting at ``hour`` (local, 0 to 23) fall in "morning" / "afternoon" / "evening" / "night"?"""
    return {
        "morning": 4 <= hour < 12,
        "afternoon": 12 <= hour < 17,
        "evening": 16 <= hour < 21,
        "night": hour >= 19 or hour < 4,
    }[part]


async def tick(c: Container) -> dict[str, int]:
    """One worker pass: stop stale searches, expire the ones out of time, send due batches, send owed messages."""
    out = {"batches": 0, "expired": 0, "stopped": 0, "notices": 0}
    if not c.settings.one_short_enabled:
        return out
    svc = OneShortService(c)
    now = clock.now()
    async for s in svc.searches.find({"state": "active"}).limit(200):
        match = await c.mongo["matches"].find_one({"_id": s["match_id"]})
        reason = svc._stale_reason(match, s)
        if reason:
            out["stopped"] += int(await svc._end(s["_id"], "cancelled", reason))
        elif ensure_utc(s["expires_at"]) <= now:
            out["expired"] += int(await svc._end(s["_id"], "expired", "timeout"))
        elif (
            not s.get("expand_offered")
            and (now - ensure_utc(s["started_at"])).total_seconds() >= c.settings.one_short_offer_expand_seconds
            and int(s["radius_km"]) < max(c.settings.discovery_allowed_radii_km)
        ):
            claimed = await svc.searches.update_one(
                {"_id": s["_id"], "expand_offered": {"$ne": True}}, {"$set": {"expand_offered": True}}
            )
            if claimed.modified_count:
                await svc._queue(
                    f"{s['_id']}:offer_expand",
                    s["_id"],
                    s["owner_id"],
                    NotificationType.ONE_SHORT_UPDATE,
                    "No one yet. Look wider?",
                    f"No one within {s['radius_km']} km has taken the place. You can widen the search.",
                    {"match_id": s["match_id"], "search_id": s["_id"]},
                )
    if c.settings.one_short_dispatch_enabled:
        due = [
            s["_id"]
            async for s in svc.searches.find({"state": "active", "next_batch_at": {"$lte": now}}, {"_id": 1}).limit(100)
        ]
        for sid in due:
            out["batches"] += 1 if await svc.dispatch(sid) else 0
    out["notices"] = await svc.flush_notices()
    return out
