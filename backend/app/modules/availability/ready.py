"""“Ready to play?”: the home-card question, one-press publishing for several days, pause and dismissal.

Built on the same ``availability`` slots every search already reads; there is no second availability store.
Everything is behind READY_TO_PLAY_ENABLED.
"""

from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.dependencies import CurrentUser
from app.common.enums import AvailabilityStatus as A
from app.common.enums import MatchStatus, NotificationType
from app.common.types import ensure_utc, utcnow
from app.core.container import Container
from app.core.exceptions import AppError, BusinessRuleViolation, NotFound, ValidationFailed
from app.core.logging import get_logger
from app.modules.availability import prompt as engine
from app.modules.availability.overlap import merge_spans, merged_coverage, subtract_spans
from app.modules.availability.schemas import (
    BANDS,
    MAX_DAYS_AHEAD,
    MAX_SLOT_HOURS,
    AvailabilityOut,
    DismissIn,
    PauseIn,
    PromptDefaultsOut,
    PromptOptionOut,
    PromptOut,
    PromptQuestionOut,
    PublishIn,
    PublishOut,
)
from app.modules.availability.service import AvailabilityService, to_out

log = get_logger("ready_to_play")
_LIVE = [A.AVAILABLE.value, A.TENTATIVE.value]
_DEMAND_DAYS = 8


def _at(d: date, hhmm: str, tz: ZoneInfo) -> datetime:
    """Local wall-clock time on a day, as UTC. "24:00" is midnight at the end of that day."""
    h, m = (int(x) for x in hhmm.split(":"))
    local = datetime(d.year, d.month, d.day, tzinfo=tz) + timedelta(hours=h, minutes=m)
    return ensure_utc(local)


def _days_of(start: datetime, end: datetime, tz: ZoneInfo) -> list[date]:
    """Every local day a time range touches (a range ending at midnight does not touch the next day)."""
    first = start.astimezone(tz).date()
    last = (end - timedelta(seconds=1)).astimezone(tz).date()
    return [first + timedelta(days=i) for i in range((last - first).days + 1)]


class ReadyService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.col = c.mongo["availability"]
        self.state = c.mongo["availability_prompts"]
        self.base = AvailabilityService(c)

    @property
    def cfg(self) -> engine.PromptConfig:
        s = self.c.settings
        return engine.PromptConfig(
            same_day_cutoff_hour=s.ready_same_day_cutoff_hour,
            inactive_days=s.ready_inactive_days,
            later_hours=s.ready_later_hours,
            close_hours=s.ready_close_hours,
        )

    def _require_on(self) -> None:
        if not self.c.settings.ready_to_play_enabled:
            raise NotFound("Not available", code="FEATURE_OFF")

    # ------------------------------------------------------------ open games (real demand, never invented)
    async def _open_games(
        self, user: CurrentUser, start: datetime, end: datetime, radius_km: int, location: Any | None = None
    ) -> list[tuple[datetime, datetime]] | None:
        """Time ranges of open games near the player that still need someone. ``None`` when it can't be worked out."""
        from app.modules.discovery.schemas import TeamSearchIn
        from app.modules.discovery.service import DiscoveryService

        allowed = sorted(self.c.settings.discovery_allowed_radii_km)
        radius = max([r for r in allowed if r <= radius_km] or allowed[:1])
        try:
            res = await DiscoveryService(self.c).find_teams(
                user,
                TeamSearchIn(location=location, radius_km=radius, start_at=start, starts_before=end, page_size=50),
            )
        except AppError:
            return None
        return [(ensure_utc(o.start_at), ensure_utc(o.end_at)) for o in res.data]

    @staticmethod
    def _inside(games: list[tuple[datetime, datetime]] | None, spans: list[tuple[datetime, datetime]]) -> int | None:
        """How many open games fall wholly inside the player's free time (the ones a captain would find them for)."""
        if games is None:
            return None
        return sum(1 for s, e in games if merged_coverage(spans, s, e) >= 0.999)

    async def _match_spans(
        self, player_id: ObjectId, lo: datetime, hi: datetime, s: AsyncClientSession | None = None
    ) -> list[tuple[datetime, datetime]]:
        """Time the player already holds a confirmed place for."""
        ids = [
            r["match_id"]
            async for r in self.c.mongo["match_rosters"].find(
                {"player_id": player_id, "is_active": True}, {"match_id": 1}, session=s
            )
        ]
        if not ids:
            return []
        return [
            (ensure_utc(m["start_at"]), ensure_utc(m["end_at"]))
            async for m in self.c.mongo["matches"].find(
                {
                    "_id": {"$in": ids},
                    "start_at": {"$lt": hi},
                    "end_at": {"$gt": lo},
                    "match_status": {"$nin": [MatchStatus.CANCELLED.value, MatchStatus.COMPLETED.value]},
                },
                {"start_at": 1, "end_at": 1},
                session=s,
            )
        ]

    # ------------------------------------------------------------ publish
    async def publish(self, user: CurrentUser, data: PublishIn) -> PublishOut:
        self._require_on()
        prof = await self.base._profile(user.id)
        location = await self.base.resolve_location(user.id, prof, data.location)
        tz = engine.zone(data.timezone)
        now = utcnow()
        floor = now.replace(second=0, microsecond=0)
        today = now.astimezone(tz).date()
        min_piece = timedelta(minutes=self.c.settings.ready_min_piece_minutes).total_seconds()
        skipped: list[str] = []
        spans: list[tuple[datetime, datetime]] = []
        band_spans: list[tuple[str, datetime, datetime]] = []
        day_ranges: list[tuple[datetime, datetime]] = []
        for day in data.days:
            name = day.date.strftime("%a %-d %b")
            if day.date < today:
                skipped.append(f"{name} has already passed")
                continue
            if day.date > today + timedelta(days=MAX_DAYS_AHEAD):
                raise ValidationFailed(f"You can share availability up to {MAX_DAYS_AHEAD} days ahead")
            day_ranges.append((_at(day.date, "00:00", tz), _at(day.date, "24:00", tz)))
            for b in day.bands:
                h0, h1 = BANDS[b]
                s, e = _at(day.date, f"{h0:02d}:00", tz), _at(day.date, f"{h1:02d}:00", tz)
                band_spans.append((b, s, e))
                spans.append((s, e))
            spans += [(_at(day.date, w.start, tz), _at(day.date, w.end, tz)) for w in day.custom]
        urgent: tuple[datetime, datetime] | None = None
        if data.now:
            urgent = (floor, floor + timedelta(hours=self.c.settings.ready_now_hours))
            spans.append(urgent)
        windows: list[tuple[datetime, datetime]] = []
        for s, e in merge_spans(spans):
            s = max(s, floor)  # never claim time that has already gone
            if (e - s).total_seconds() < min_piece:
                skipped.append(f"{s.astimezone(tz).strftime('%a %-d %b')}: that time is already over")
                continue
            if e - s > timedelta(hours=MAX_SLOT_HOURS):
                raise ValidationFailed(f"One stretch of availability can be at most {MAX_SLOT_HOURS} hours long")
            windows.append((s, e))
        if not windows:
            raise ValidationFailed("Those times have already passed. Pick a later time.", code="PAST_SLOT")

        base = {
            "player_id": user.id,
            "timezone": data.timezone,
            "status": A.AVAILABLE.value,
            "contribution": data.contribution.value,
            "location": location,
            "location_label": data.location_label,
            "max_travel_km": data.max_travel_km,
            "note": None,
            "visibility": prof.get("availability_visibility", "discoverable"),
            "prefs": data.prefs.model_dump(mode="json"),
            "source": "ready",
            "created_at": now,
            "updated_at": now,
            "confirmed_at": now,  # the player pressed "I'm available" at this moment
        }
        lo = min([w[0] for w in windows] + [r[0] for r in day_ranges])
        hi = max([w[1] for w in windows] + [r[1] for r in day_ranges])

        async def txn(s: AsyncClientSession) -> list[dict[str, Any]]:
            await self.base.profiles.update_one({"user_id": user.id}, {"$inc": {"_lock": 1}}, session=s)
            existing = [
                d
                async for d in self.col.find(
                    {"player_id": user.id, "start_at": {"$lt": hi}, "end_at": {"$gt": lo}}, session=s
                )
            ]
            busy = [
                (ensure_utc(d["start_at"]), ensure_utc(d["end_at"])) for d in existing if d["status"] == A.BOOKED.value
            ]
            busy += await self._match_spans(user.id, lo, hi, s)
            docs: list[dict[str, Any]] = []
            for w in windows:
                for ps, pe in subtract_spans(w, busy, min_piece):
                    docs.append(
                        {
                            **base,
                            "start_at": ps,
                            "end_at": pe,
                            "bands": [b for b, bs, be in band_spans if bs >= ps and be <= pe],
                            "urgent": bool(urgent and urgent[0] >= ps and urgent[1] <= pe),
                        }
                    )
            if not docs:
                raise BusinessRuleViolation("You already have a match at those times", code="ALREADY_BOOKED")

            def replaced(d: dict[str, Any]) -> bool:
                if d["status"] == A.BOOKED.value:
                    return False
                ds, de = ensure_utc(d["start_at"]), ensure_utc(d["end_at"])
                on_day = any(r0 <= ds < r1 for r0, r1 in day_ranges)  # what was said for that day before
                return on_day or any(ds < we and ws < de for ws, we in windows)

            old = [d["_id"] for d in existing if replaced(d)]
            if old:
                await self.col.delete_many({"_id": {"$in": old}}, session=s)
            res = await self.col.insert_many([dict(d) for d in docs], session=s)
            return [{**d, "_id": i} for d, i in zip(docs, res.inserted_ids, strict=True)]

        created = await self.c.mongo.transaction(txn)
        live = [(ensure_utc(d["start_at"]), ensure_utc(d["end_at"])) for d in created]
        asked = sum((e - st).total_seconds() for st, e in windows)
        if sum((e - st).total_seconds() for st, e in live) < asked - 1:
            skipped.append("Time you already have a match for was left out")
        games = await self._open_games(
            user, min(s for s, _ in live), max(e for _, e in live), data.max_travel_km, data.location
        )
        log.info(
            "ready_to_play.availability_published",
            user_id=str(user.id),
            slots=len(created),
            days=len(data.days),
            now=data.now,
            travel_km=data.max_travel_km,
        )
        if self.c.settings.ready_notify_captains and base["visibility"] == "discoverable":
            try:
                await self._tell_captains(user, live, data, tz)
            except Exception as exc:  # noqa: BLE001 - the slots are saved; a notice must never undo that
                log.warning("ready_to_play.notify_failed", error=type(exc).__name__)
        return PublishOut(
            slots=[to_out(d) for d in created], skipped=skipped, matching_matches=self._inside(games, live)
        )

    async def _tell_captains(
        self, user: CurrentUser, live: list[tuple[datetime, datetime]], data: PublishIn, tz: ZoneInfo
    ) -> int:
        """Tell a few captains with an open place nearby. In-app and push only, through the normal notifier
        (so each captain's own mute settings apply); never WhatsApp. Capped per captain per day and never repeated
        for the same player within a day."""
        from app.modules.discovery.schemas import TeamSearchIn
        from app.modules.discovery.service import DiscoveryService

        s = self.c.settings
        allowed = sorted(s.discovery_allowed_radii_km)
        radius = max([r for r in allowed if r <= data.max_travel_km] or allowed[:1])
        res = await DiscoveryService(self.c).find_teams(
            user,
            TeamSearchIn(
                location=data.location,
                radius_km=radius,
                start_at=min(a for a, _ in live),
                starts_before=max(b for _, b in live),
                page_size=50,
            ),
        )
        fits = [o for o in res.data if merged_coverage(live, ensure_utc(o.start_at), ensure_utc(o.end_at)) >= 0.999]
        fits = fits[: s.ready_notify_max_matches]
        if not fits:
            return 0
        me = await self.c.mongo["users"].find_one({"_id": user.id}, {"full_name": 1})
        name = (me or {}).get("full_name") or "A player"
        since = utcnow() - timedelta(hours=24)
        notes = self.c.mongo["notifications"]
        sent = 0
        told: set[ObjectId] = set()
        async for m in self.c.mongo["matches"].find(
            {"_id": {"$in": [ObjectId(o.match_id) for o in fits]}}, {"captain_id": 1, "title": 1, "start_at": 1}
        ):
            cap = m["captain_id"]
            if cap in told or cap == user.id:
                continue
            kind = NotificationType.PLAYER_AVAILABLE.value
            if await notes.count_documents(
                {"user_id": cap, "type": kind, "created_at": {"$gte": since}, "data.player_id": str(user.id)}, limit=1
            ):
                continue
            if (
                await notes.count_documents({"user_id": cap, "type": kind, "created_at": {"$gte": since}})
                >= s.ready_notify_daily_cap
            ):
                continue
            told.add(cap)
            when = ensure_utc(m["start_at"]).astimezone(tz).strftime("%a %-d %b")
            await self.c.notifications.notify(
                [cap],
                NotificationType.PLAYER_AVAILABLE,
                "A player near you is free",
                f"{name} is available on {when}, when {m.get('title') or 'your match'} still has a place open.",
                {"match_id": m["_id"], "player_id": user.id},
            )
            sent += 1
        log.info("ready_to_play.captains_notified", user_id=str(user.id), captains=sent)
        return sent

    # ------------------------------------------------------------ pause / dismiss
    async def pause(self, user: CurrentUser, data: PauseIn) -> list[AvailabilityOut]:
        self._require_on()
        now = utcnow()
        q: dict[str, Any] = {"player_id": user.id, "end_at": {"$gt": now}}
        if data.ids:
            try:
                q["_id"] = {"$in": [ObjectId(i) for i in data.ids]}
            except Exception as exc:  # noqa: BLE001
                raise ValidationFailed("Unknown slot") from exc
        if data.paused:
            q["status"] = {"$in": _LIVE}
            await self.col.update_many(
                q,
                [
                    {
                        "$set": {
                            "status_before": "$status",
                            "status": A.PAUSED.value,
                            "released": False,
                            "updated_at": now,
                        }
                    }
                ],
            )
        else:
            q["status"] = A.PAUSED.value
            # back on only for time the player is not already playing in
            paused = [d async for d in self.col.find(q)]
            if paused:
                lo = min(ensure_utc(d["start_at"]) for d in paused)
                hi = max(ensure_utc(d["end_at"]) for d in paused)
                busy = await self._match_spans(user.id, lo, hi)
                free = [
                    d["_id"]
                    for d in paused
                    if not any(ensure_utc(d["start_at"]) < e and s < ensure_utc(d["end_at"]) for s, e in busy)
                ]
                await self.col.update_many(
                    {"_id": {"$in": free}, "status": A.PAUSED.value},
                    [
                        {
                            "$set": {
                                "status": {
                                    "$cond": [{"$in": ["$status_before", _LIVE]}, "$status_before", A.AVAILABLE.value]
                                },
                                "released": False,
                                "updated_at": now,
                                "confirmed_at": now,
                            }
                        },
                        {"$unset": "status_before"},
                    ],
                )
        log.info(
            "ready_to_play.availability_paused" if data.paused else "ready_to_play.availability_resumed",
            user_id=str(user.id),
        )
        return await self.base.list_mine(user, None, None, include_past=False)

    async def dismiss(self, user: CurrentUser, data: DismissIn) -> datetime:
        self._require_on()
        now = utcnow()
        until = ensure_utc(engine.snooze_until(data.action, now, engine.zone(data.timezone), self.cfg))
        await self.state.update_one(
            {"user_id": user.id},
            {
                "$set": {
                    "snooze_until": until,
                    "last_action": data.action,
                    "last_prompt_key": data.prompt_key,
                    "updated_at": now,
                }
            },
            upsert=True,
        )
        log.info("ready_to_play.prompt_dismissed", user_id=str(user.id), action=data.action, prompt=data.prompt_key)
        return until

    # ------------------------------------------------------------ the home card
    async def prompt(self, user: CurrentUser, tz_name: str | None) -> PromptOut:
        s = self.c.settings
        if not s.ready_to_play_enabled:
            return PromptOut(enabled=False)
        tz = engine.zone(tz_name)
        now = utcnow()
        out = PromptOut(enabled=True, timezone=tz.key, now_hours=s.ready_now_hours)
        if not await self.base.profiles.count_documents({"user_id": user.id}, limit=1):
            return out  # no player profile yet: nothing to ask
        slots = [
            d
            async for d in self.col.find({"player_id": user.id, "end_at": {"$gt": now}}).sort("start_at", 1).limit(200)
        ]
        active = [d for d in slots if d["status"] in _LIVE]
        paused = [d for d in slots if d["status"] == A.PAUSED.value]
        out.active = [to_out(d) for d in active]
        out.paused = [to_out(d) for d in paused]
        horizon = now + timedelta(days=_DEMAND_DAYS)
        busy: set[date] = set()
        for d in slots:
            if d["status"] in (*_LIVE, A.BOOKED.value, A.UNAVAILABLE.value):
                busy.update(_days_of(ensure_utc(d["start_at"]), ensure_utc(d["end_at"]), tz))
        for ms, me in await self._match_spans(user.id, now, horizon):
            busy.update(_days_of(ms, me, tz))
        last = await self.col.find_one({"player_id": user.id}, sort=[("created_at", -1)])
        if last:
            out.defaults = PromptDefaultsOut(
                bands=last.get("bands") or [],
                max_travel_km=last["max_travel_km"],
                contribution=last.get("contribution", "payee"),
                location_label=last.get("location_label"),
                prefs=last.get("prefs"),
            )
        radius = last["max_travel_km"] if last else 10
        # one search covers both the days the card may ask about and every slot already shared
        reach = max([horizon] + [ensure_utc(d["end_at"]) for d in active])
        games = await self._open_games(user, now, reach, radius)
        demand: dict[date, int] | None = None
        if games is not None:
            demand = {}
            for gs, _ in games:
                day = gs.astimezone(tz).date()
                demand[day] = demand.get(day, 0) + 1
        if active:
            out.matching_matches = self._inside(
                games, [(ensure_utc(d["start_at"]), ensure_utc(d["end_at"])) for d in active]
            )
        seat = await self.c.mongo["match_rosters"].find_one({"player_id": user.id}, sort=[("joined_at", -1)])
        seen = [ensure_utc(x) for x in ((last or {}).get("created_at"), (seat or {}).get("joined_at")) if x]
        state = await self.state.find_one({"user_id": user.id})
        snooze = ensure_utc(state["snooze_until"]) if state and state.get("snooze_until") else None
        out.snoozed_until = snooze if snooze and snooze > now else None
        q = engine.decide(
            engine.Context(
                now=now,
                tz=tz,
                busy_days=busy,
                snooze_until=snooze,
                demand=demand,
                inactive_days=(now - max(seen)).days if seen else None,
                released=[ensure_utc(d["start_at"]).astimezone(tz).date() for d in paused if d.get("released")],
            ),
            self.cfg,
        )
        if q:
            out.question = PromptQuestionOut(
                key=q.key,
                kind=q.kind,
                title=q.title,
                body=q.body,
                options=[PromptOptionOut(key=o.key, label=o.label, dates=o.dates) for o in q.options],
                demand_count=q.demand_count,
            )
        return out
