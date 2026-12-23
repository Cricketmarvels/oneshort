"""Lightweight in-process scheduler (single instance).

Jobs: expire overdue invitations, send 24h match reminders and the "starts in an hour" message, purge old availability.
For multi-instance deployments, run with SCHEDULER_ENABLED=true on exactly one instance
or move these jobs to a worker / cron.
"""

import asyncio
from datetime import timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.common.enums import MatchStatus, NotificationType
from app.common.types import ensure_utc, utcnow
from app.core.container import Container
from app.core.logging import get_logger

log = get_logger("scheduler")


def _when(m: dict[str, Any]) -> str:
    """Start time in the match's own timezone, e.g. 'Sun 20 Dec, 2:00 PM'."""
    start = ensure_utc(m["start_at"]).astimezone(ZoneInfo(m.get("timezone") or "Asia/Kolkata"))
    return f"{start.strftime('%a')} {start.day} {start.strftime('%b')}, {start.strftime('%I:%M %p').lstrip('0')}"


async def send_reminders(c: Container) -> int:
    now = utcnow()
    sent = 0
    async for m in (
        c.mongo["matches"]
        .find(
            {
                "match_status": {"$in": [MatchStatus.SQUAD_CONFIRMED, MatchStatus.SCHEDULED, MatchStatus.RECRUITING]},
                "start_at": {"$gt": now, "$lte": now + timedelta(hours=24)},
                "reminder_sent_at": None,
            }
        )
        .limit(200)
    ):
        claimed = await c.mongo["matches"].update_one(
            {"_id": m["_id"], "reminder_sent_at": None}, {"$set": {"reminder_sent_at": now}}
        )
        if not claimed.modified_count:
            continue
        players = [
            r["player_id"] async for r in c.mongo["match_rosters"].find({"match_id": m["_id"], "is_active": True})
        ]
        await c.notifications.notify(
            players,
            NotificationType.MATCH_REMINDER,
            f"Match reminder: {m.get('title', 'Match')}",
            f"{_when(m)} at {(m.get('venue') or {}).get('name') or 'the venue'}. You are in the squad.",
            {"match_id": m["_id"]},
        )
        sent += 1
    return sent


def _map_url(m: dict[str, Any]) -> str | None:
    """The ground on Google Maps, from the match's own map point."""
    try:
        lng, lat = (m.get("location") or {})["coordinates"]
        return f"https://www.google.com/maps/search/?api=1&query={float(lat):.6f},{float(lng):.6f}"
    except (KeyError, TypeError, ValueError):
        return None


async def send_starting_soon(c: Container) -> int:
    """About an hour before the start: tell the squad it's time to set off, with the ground on the map.
    Sent once per match. A match that had no day-before reminder yet (created late) gets only this one."""
    now = utcnow()
    sent = 0
    async for m in (
        c.mongo["matches"]
        .find(
            {
                "match_status": {
                    "$in": [
                        MatchStatus.PUBLISHED,
                        MatchStatus.RECRUITING,
                        MatchStatus.SQUAD_CONFIRMED,
                        MatchStatus.SCHEDULED,
                    ]
                },
                "start_at": {"$gt": now + timedelta(minutes=10), "$lte": now + timedelta(minutes=60)},
                "starting_sent_at": None,
            }
        )
        .limit(200)
    ):
        claimed = await c.mongo["matches"].update_one(
            {"_id": m["_id"], "starting_sent_at": None},
            {"$set": {"starting_sent_at": now, "reminder_sent_at": m.get("reminder_sent_at") or now}},
        )
        if not claimed.modified_count:
            continue
        players = [
            r["player_id"] async for r in c.mongo["match_rosters"].find({"match_id": m["_id"], "is_active": True})
        ]
        start = ensure_utc(m["start_at"]).astimezone(ZoneInfo(m.get("timezone") or "Asia/Kolkata"))
        ground = (m.get("venue") or {}).get("name") or "the ground"
        data: dict[str, Any] = {"match_id": m["_id"]}
        if url := _map_url(m):
            data["map_url"] = url
        await c.notifications.notify(
            players,
            NotificationType.MATCH_STARTING,
            f"Pads on! {m.get('title', 'Your match')} starts in an hour",
            f"First ball at {start.strftime('%I:%M %p').lstrip('0')} at {ground}. Grab your kit and set off now.",
            data,
        )
        sent += 1
    return sent


async def purge_old_availability(c: Container) -> int:
    res = await c.mongo["availability"].delete_many({"end_at": {"$lt": utcnow() - timedelta(days=180)}})
    return res.deleted_count


async def run_once(c: Container) -> None:
    from app.modules.invitations.service import InvitationService
    from app.modules.notifications.service import check_push_receipts

    expired = await InvitationService(c).expire_due()
    starting = await send_starting_soon(c)  # first, so a late-created match gets this one and not both
    reminded = await send_reminders(c)
    purged = await purge_old_availability(c)
    receipts = await check_push_receipts(c)
    from app.modules.search.indexer import SearchIndexer, sync_window

    reindexed = await SearchIndexer(c.mongo).sync_recent(sync_window(c.settings.scheduler_interval_seconds))
    from app.modules.one_short.service import tick as one_short_tick

    one_short = await one_short_tick(c)  # "One Short?": due batches, expiry, owed messages
    if any(one_short.values()):
        log.info("scheduler.one_short", **one_short)
    if expired or reminded or starting or purged or receipts or reindexed:
        log.info(
            "scheduler.tick",
            expired=expired,
            reminders=reminded,
            starting=starting,
            purged=purged,
            push_receipts=receipts,
            search_reindexed=reindexed,
        )


async def run_scheduler(c: Container) -> None:
    while True:
        try:
            await run_once(c)
        except Exception as exc:  # noqa: BLE001 - keep the loop alive
            log.warning("scheduler.error", error=type(exc).__name__)
        await asyncio.sleep(c.settings.scheduler_interval_seconds)
