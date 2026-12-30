"""Keeps a player's availability in step with the places they hold.

* A confirmed place in a match books the part of any slot that the match covers. What is left either side stays as it
  was, so a player free 8 AM to 4 PM with a 9 to 12 match is still found for the afternoon (partial booking).
* An invitation on its own changes nothing here: only a confirmed place does.
* When the match is called off, or the player leaves the squad, the booked time is handed back **switched off** and
  marked ``released``. The home card then asks "Still free?"; nothing is advertised again until the player says yes.

All of it is skipped while READY_TO_PLAY_ENABLED is off. Failures are logged and never undo the seat itself: the
double-booking check on confirmation is what protects the squad, this only keeps the search honest.
"""

from datetime import timedelta
from typing import Any

from bson import ObjectId

from app.common.enums import AvailabilityStatus as A
from app.common.types import ensure_utc, utcnow
from app.core.container import Container
from app.core.logging import get_logger
from app.modules.availability.overlap import subtract_spans

log = get_logger("ready_to_play")
_BOOKABLE = [A.AVAILABLE.value, A.TENTATIVE.value, A.PAUSED.value]


async def book_for_match(c: Container, player_id: ObjectId, match: dict[str, Any]) -> int:
    """Mark the player's slots as booked for the time of ``match``. Returns how many slots were touched."""
    if not c.settings.ready_to_play_enabled:
        return 0
    col = c.mongo["availability"]
    start, end = ensure_utc(match["start_at"]), ensure_utc(match["end_at"])
    min_piece = timedelta(minutes=c.settings.ready_min_piece_minutes).total_seconds()
    now = utcnow()
    touched = 0
    slots = [
        d
        async for d in col.find(
            {"player_id": player_id, "status": {"$in": _BOOKABLE}, "start_at": {"$lt": end}, "end_at": {"$gt": start}}
        )
    ]
    for sl in slots:
        s0, e0 = ensure_utc(sl["start_at"]), ensure_utc(sl["end_at"])
        res = await col.update_one(
            {"_id": sl["_id"], "status": sl["status"]},
            {
                "$set": {
                    "start_at": max(s0, start),
                    "end_at": min(e0, end),
                    "status": A.BOOKED.value,
                    "status_before": sl["status"],
                    "booked_match_id": match["_id"],
                    "released": False,
                    "updated_at": now,
                }
            },
        )
        if not res.modified_count:
            continue
        touched += 1
        rest = {k: v for k, v in sl.items() if k != "_id"}
        for ps, pe in subtract_spans((s0, e0), [(start, end)], min_piece):
            await col.insert_one({**rest, "start_at": ps, "end_at": pe, "updated_at": now})
    if touched:
        log.info("ready_to_play.availability_booked", user_id=str(player_id), match_id=str(match["_id"]))
    return touched


async def release_for_match(c: Container, match_id: ObjectId, player_ids: list[ObjectId] | None = None) -> int:
    """Hand booked time back, switched off. ``player_ids=None`` means everyone (the match was called off)."""
    if not c.settings.ready_to_play_enabled:
        return 0
    q: dict[str, Any] = {"booked_match_id": match_id, "status": A.BOOKED.value}
    if player_ids is not None:
        q["player_id"] = {"$in": player_ids}
    res = await c.mongo["availability"].update_many(
        q,
        [
            {
                "$set": {
                    "status": A.PAUSED.value,
                    # paused before the booking: it simply goes back to paused, with nothing to ask
                    "released": {"$ne": ["$status_before", A.PAUSED.value]},
                    "status_before": {
                        "$cond": [
                            {"$in": ["$status_before", [A.AVAILABLE.value, A.TENTATIVE.value]]},
                            "$status_before",
                            A.AVAILABLE.value,
                        ]
                    },
                    "updated_at": utcnow(),
                }
            },
            {"$unset": "booked_match_id"},
        ],
    )
    if res.modified_count:
        log.info("ready_to_play.availability_released", match_id=str(match_id), slots=res.modified_count)
    return int(res.modified_count)


async def safe_book(c: Container, player_id: ObjectId, match: dict[str, Any]) -> None:
    try:
        await book_for_match(c, player_id, match)
    except Exception as exc:  # noqa: BLE001 - the seat is already saved; never fail it over this
        log.warning("ready_to_play.book_failed", error=type(exc).__name__, match_id=str(match.get("_id")))


async def safe_release(c: Container, match_id: ObjectId, player_ids: list[ObjectId] | None = None) -> None:
    try:
        await release_for_match(c, match_id, player_ids)
    except Exception as exc:  # noqa: BLE001
        log.warning("ready_to_play.release_failed", error=type(exc).__name__, match_id=str(match_id))
