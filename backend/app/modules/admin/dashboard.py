"""The admin's one-screen summary: people, activity, matches, money, One Short and messages.

Counts and short lists only, read straight from the collections. Days are India days (Asia/Kolkata), because that
is when the owner reads it. Amounts are integer paise.
"""

from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from app.common.types import utcnow
from app.core.container import Container
from app.modules.presence.service import place_label

IST = ZoneInfo("Asia/Kolkata")
LIVE = ["published", "recruiting", "squad_confirmed", "scheduled"]


class DayCount(BaseModel):
    day: str  # YYYY-MM-DD, India day
    count: int


class NamedCount(BaseModel):
    name: str
    count: int


class PeopleStats(BaseModel):
    total: int
    new_today: int
    new_7d: int
    new_prev_7d: int
    with_number: int
    with_photo: int
    captains: int
    active_7d: int
    signups: list[DayCount]
    cities: list[NamedCount]


class ActivityStats(BaseModel):
    opens_today: int
    opens_7d: int
    opens_prev_7d: int
    installed_7d: int
    opens: list[DayCount]


class UsageRow(BaseModel):
    id: str
    name: str
    opens: int
    days: int  # India days on which they opened the app
    seconds: int  # time the app was on screen
    last_at: datetime


class UsageStats(BaseModel):
    """Who uses the app, where from and for how long. The owner's own logins are left out: any account with the
    admin role, and the shared guest sign-in (``hidden_from_rankings``)."""

    days: int  # the window these figures cover
    opens: int
    located: int  # opens with a known place
    timed: int  # opens with time on screen recorded
    seconds: int  # time on screen, signed-in players
    places: list[NamedCount]
    top_opens: list[UsageRow]
    top_time: list[UsageRow]


class MatchStats(BaseModel):
    upcoming: int
    next_7d: int
    short_now: int
    places_open: int
    created_7d: int
    created_prev_7d: int
    completed_30d: int
    cancelled_30d: int
    teams: int
    teams_new_7d: int


class MoneyStats(BaseModel):
    billed_paise: int
    paid_paise: int
    pending_paise: int
    disputed_paise: int
    pending_players: int
    claims_waiting: int
    earlier_dues_paise: int  # part of billed: dues from earlier matches added to these splits
    splits: int  # shared fee splits these figures come from


class OneShortStats(BaseModel):
    searches_7d: int
    searches_total: int
    filled_total: int
    running_now: int
    invitations_7d: int


class MessageStats(BaseModel):
    notifications_7d: int
    notifications_read_7d: int
    whatsapp_7d: list[NamedCount]
    push_devices: int


class SignupRow(BaseModel):
    id: str
    name: str
    city: str | None
    created_at: datetime
    has_number: bool
    captain: bool


class MatchRow(BaseModel):
    id: str
    title: str
    start_at: datetime
    ground: str | None
    confirmed: int
    capacity: int
    status: str


class AdminDashboard(BaseModel):
    generated_at: datetime
    people: PeopleStats
    activity: ActivityStats
    usage: UsageStats
    matches: MatchStats
    money: MoneyStats
    one_short: OneShortStats
    messages: MessageStats
    recent_signups: list[SignupRow]
    upcoming_matches: list[MatchRow]


async def _by_day(
    c: Container, coll: str, field: str, since: datetime, days: int, match: dict[str, Any]
) -> list[DayCount]:
    rows = await (
        await c.mongo[coll].aggregate(
            [
                {"$match": {**match, field: {"$gte": since}}},
                {
                    "$group": {
                        "_id": {
                            "$dateToString": {"format": "%Y-%m-%d", "date": f"${field}", "timezone": "Asia/Kolkata"}
                        },
                        "n": {"$sum": 1},
                    }
                },
            ]
        )
    ).to_list()
    got = {r["_id"]: int(r["n"]) for r in rows}
    start = since.astimezone(IST).date()
    return [DayCount(day=(d := (start + timedelta(days=i)).isoformat()), count=got.get(d, 0)) for i in range(days)]


USAGE_DAYS = 30


async def _usage(c: Container, now: datetime) -> UsageStats:
    m = c.mongo
    since = now - timedelta(days=USAGE_DAYS)
    own = [
        u["_id"]
        async for u in m["users"].find({"$or": [{"roles": "admin"}, {"hidden_from_rankings": True}]}, {"_id": 1})
    ]
    window: dict[str, Any] = {"at": {"$gte": since}, "user_id": {"$nin": own}}
    opens = m["app_opens"]

    by_place = await (
        await opens.aggregate(
            [
                {"$match": {**window, "$or": [{"city": {"$nin": [None, ""]}}, {"country": {"$nin": [None, ""]}}]}},
                {"$group": {"_id": {"city": "$city", "region": "$region", "country": "$country"}, "n": {"$sum": 1}}},
                {"$sort": {"n": -1, "_id.city": 1}},
            ]
        )
    ).to_list()
    by_person = await (
        await opens.aggregate(
            [
                {"$match": {**window, "user_id": {"$nin": [*own, None]}}},
                {
                    "$group": {
                        "_id": "$user_id",
                        "opens": {"$sum": 1},
                        "seconds": {"$sum": {"$ifNull": ["$active_seconds", 0]}},
                        "last": {"$max": "$at"},
                        "days": {
                            "$addToSet": {
                                "$dateToString": {"format": "%Y-%m-%d", "date": "$at", "timezone": "Asia/Kolkata"}
                            }
                        },
                    }
                },
            ]
        )
    ).to_list()
    names = {
        u["_id"]: u.get("full_name") or "Unnamed"
        async for u in m["users"].find({"_id": {"$in": [r["_id"] for r in by_person]}}, {"full_name": 1})
    }
    people = [
        UsageRow(
            id=str(r["_id"]),
            name=names[r["_id"]],
            opens=int(r["opens"]),
            days=len(r["days"]),
            seconds=int(r["seconds"]),
            last_at=r["last"],
        )
        for r in by_person
        if r["_id"] in names
    ]
    return UsageStats(
        days=USAGE_DAYS,
        opens=await opens.count_documents(window),
        located=sum(int(r["n"]) for r in by_place),
        timed=await opens.count_documents({**window, "active_seconds": {"$gt": 0}}),
        seconds=sum(p.seconds for p in people),
        places=[NamedCount(name=label, count=int(r["n"])) for r in by_place[:8] if (label := place_label(r["_id"]))],
        top_opens=sorted(people, key=lambda p: (-p.opens, -p.seconds, p.name))[:8],
        top_time=sorted((p for p in people if p.seconds > 0), key=lambda p: (-p.seconds, -p.opens, p.name))[:8],
    )


async def build_dashboard(c: Container) -> AdminDashboard:
    m = c.mongo
    now = utcnow()
    today = now.astimezone(IST).replace(hour=0, minute=0, second=0, microsecond=0)
    d7, d14, d30 = now - timedelta(days=7), now - timedelta(days=14), now - timedelta(days=30)
    first_day = today - timedelta(days=13)  # 14 India days, today included
    # players only: the owner's admin-only login is not a player
    alive: dict[str, Any] = {"account_status": {"$ne": "deleted"}, "roles": {"$ne": ["admin"]}}
    users = m["users"]

    cities = await (
        await users.aggregate(
            [
                {"$match": {**alive, "city": {"$nin": [None, ""]}}},
                {"$group": {"_id": "$city", "n": {"$sum": 1}}},
                {"$sort": {"n": -1, "_id": 1}},
                {"$limit": 5},
            ]
        )
    ).to_list()
    people = PeopleStats(
        total=await users.count_documents(alive),
        new_today=await users.count_documents({**alive, "created_at": {"$gte": today}}),
        new_7d=await users.count_documents({**alive, "created_at": {"$gte": d7}}),
        new_prev_7d=await users.count_documents({**alive, "created_at": {"$gte": d14, "$lt": d7}}),
        with_number=await users.count_documents({**alive, "mobile_verified": True}),
        with_photo=await users.count_documents({**alive, "profile_image": {"$nin": [None, ""]}}),
        captains=await users.count_documents({**alive, "roles": "captain"}),
        active_7d=len(await m["app_opens"].distinct("user_id", {"at": {"$gte": d7}, "user_id": {"$ne": None}})),
        signups=await _by_day(c, "users", "created_at", first_day, 14, alive),
        cities=[NamedCount(name=str(r["_id"]), count=int(r["n"])) for r in cities],
    )

    opens = m["app_opens"]
    activity = ActivityStats(
        opens_today=await opens.count_documents({"at": {"$gte": today}}),
        opens_7d=await opens.count_documents({"at": {"$gte": d7}}),
        opens_prev_7d=await opens.count_documents({"at": {"$gte": d14, "$lt": d7}}),
        installed_7d=await opens.count_documents({"at": {"$gte": d7}, "standalone": True}),
        opens=await _by_day(c, "app_opens", "at", first_day, 14, {}),
    )

    matches = m["matches"]
    ahead = {"match_status": {"$in": LIVE}, "start_at": {"$gte": now}}
    short = await (
        await matches.aggregate(
            [
                {"$match": {**ahead, "$expr": {"$lt": ["$confirmed_count", "$squad_capacity"]}}},
                {
                    "$group": {
                        "_id": None,
                        "n": {"$sum": 1},
                        "places": {"$sum": {"$subtract": ["$squad_capacity", "$confirmed_count"]}},
                    }
                },
            ]
        )
    ).to_list()
    match_stats = MatchStats(
        upcoming=await matches.count_documents(ahead),
        next_7d=await matches.count_documents({**ahead, "start_at": {"$gte": now, "$lt": now + timedelta(days=7)}}),
        short_now=int(short[0]["n"]) if short else 0,
        places_open=int(short[0]["places"]) if short else 0,
        created_7d=await matches.count_documents({"created_at": {"$gte": d7}}),
        created_prev_7d=await matches.count_documents({"created_at": {"$gte": d14, "$lt": d7}}),
        completed_30d=await matches.count_documents({"match_status": "completed", "start_at": {"$gte": d30}}),
        cancelled_30d=await matches.count_documents({"match_status": "cancelled", "updated_at": {"$gte": d30}}),
        teams=await m["teams"].count_documents({"team_status": {"$ne": "deleted"}}),
        teams_new_7d=await m["teams"].count_documents({"created_at": {"$gte": d7}}),
    )

    # Only the split each captain has shared and not replaced: drafts and older versions of a revised split are
    # not bills. Same sums as the captain's own fee screen: a part-payment counts as collected, and a share that
    # was excused or moved onto a later match is not asked for here.
    current = [x["_id"] async for x in m["settlements"].find({"settlement_status": "published"}, {"_id": 1})]
    billed = paid = disputed = earlier = unpaid_shares = claims = 0
    async for r in m["payment_records"].find(
        {"settlement_id": {"$in": current}},
        {"status": 1, "amount_paise": 1, "credited_paise": 1, "carried_paise": 1, "prior_paise": 1, "paid_claim": 1},
    ):
        status, amount, credited = r.get("status"), int(r.get("amount_paise") or 0), int(r.get("credited_paise") or 0)
        if status in ("exempted", "carried_forward"):
            continue
        billed += amount
        earlier += int(r.get("carried_paise") or 0) + int(r.get("prior_paise") or 0)
        if status == "paid":
            paid += amount
            continue
        paid += credited
        unpaid_shares += 1
        if status == "disputed":
            disputed += max(0, amount - credited)
        elif r.get("paid_claim"):
            claims += 1
    money = MoneyStats(
        billed_paise=billed,
        paid_paise=paid,
        pending_paise=max(0, billed - paid - disputed),
        disputed_paise=disputed,
        pending_players=unpaid_shares,
        claims_waiting=claims,
        earlier_dues_paise=earlier,
        splits=len(current),
    )

    searches = m["player_searches"]
    one_short = OneShortStats(
        searches_7d=await searches.count_documents({"created_at": {"$gte": d7}}),
        searches_total=await searches.count_documents({}),
        filled_total=await searches.count_documents({"filled": {"$gte": 1}}),
        running_now=await searches.count_documents({"is_active": True}),
        invitations_7d=await m["one_short_notices"].count_documents(
            {"type": "one_short_invite", "created_at": {"$gte": d7}}
        ),
    )

    wa = await (
        await m["whatsapp_events"].aggregate(
            [
                {"$match": {"received_at": {"$gte": d7}, "kind": "status"}},
                {"$group": {"_id": "$status", "n": {"$sum": 1}}},
                {"$sort": {"n": -1}},
            ]
        )
    ).to_list()
    messages = MessageStats(
        notifications_7d=await m["notifications"].count_documents({"created_at": {"$gte": d7}}),
        notifications_read_7d=await m["notifications"].count_documents(
            {"created_at": {"$gte": d7}, "read_at": {"$ne": None}}
        ),
        whatsapp_7d=[NamedCount(name=str(r["_id"]), count=int(r["n"])) for r in wa if r["_id"]],
        push_devices=await m["devices"].count_documents({}),
    )

    recent = await users.find(alive, sort=[("created_at", -1)], limit=8).to_list()
    coming = await matches.find(ahead, sort=[("start_at", 1)], limit=6).to_list()
    return AdminDashboard(
        generated_at=now,
        people=people,
        activity=activity,
        usage=await _usage(c, now),
        matches=match_stats,
        money=money,
        one_short=one_short,
        messages=messages,
        recent_signups=[
            SignupRow(
                id=str(u["_id"]),
                name=u.get("full_name") or "Unnamed",
                city=u.get("city"),
                created_at=u["created_at"],
                has_number=bool(u.get("mobile_verified")),
                captain="captain" in (u.get("roles") or []),
            )
            for u in recent
            if u.get("created_at")
        ],
        upcoming_matches=[
            MatchRow(
                id=str(x["_id"]),
                title=x.get("title") or "Match",
                start_at=x["start_at"],
                ground=(x.get("venue") or {}).get("name"),
                confirmed=int(x.get("confirmed_count") or 0),
                capacity=int(x.get("squad_capacity") or 11),
                status=str(x.get("match_status")),
            )
            for x in coming
        ],
    )
