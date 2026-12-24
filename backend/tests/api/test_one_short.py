""" "One Short?" end to end against a real MongoDB replica set: preview, matching, batches, and the races for a seat.

Every test works at its own far-away spot on the map so other tests' players are never in range. The feature's
clock (app.modules.one_short.clock) is frozen where timing matters; nothing here sleeps or reaches a provider.
"""

import asyncio
from datetime import UTC, datetime, timedelta
from itertools import count
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest
from bson import ObjectId

from app.core.container import Container
from app.modules.notifications.service import NotificationService
from app.modules.one_short import clock
from app.modules.one_short.service import OneShortService, tick
from tests.api.test_competition import player, team
from tests.conftest import TestUser as User
from tests.conftest import add_slot, future, iso

API = "/api/v1"
IST = ZoneInfo("Asia/Kolkata")
_spots = count()
_keys = count()


def spot() -> tuple[float, float]:
    """A fresh place roughly 55 km from every other test's place."""
    return (8.0 + next(_spots) * 0.5, 60.0)


def north(at: tuple[float, float], km: float) -> tuple[float, float]:
    return (at[0] + km / 111.2, at[1])


def key() -> str:
    return f"test-key-{next(_keys):06d}"


@pytest.fixture
def frozen(monkeypatch: pytest.MonkeyPatch) -> Any:
    """Freeze the feature's clock; call the returned function to move it."""
    state = {"now": datetime.now(UTC).replace(microsecond=0)}
    monkeypatch.setattr(clock, "now", lambda: state["now"])

    def move(to: datetime | None = None, **delta: float) -> datetime:
        state["now"] = to if to else state["now"] + timedelta(**delta)
        return state["now"]

    return move


async def mk_match(
    client: httpx.AsyncClient,
    cap: User,
    tid: str,
    at: tuple[float, float],
    *,
    start: datetime | None = None,
    capacity: int = 11,
    fee: int = 650,
    ground: str = "Sector 150 Sports Ground",
    area: str = "Sector 150",
) -> dict[str, Any]:
    start = start or future(5, 7)
    r = await client.post(
        f"{API}/matches",
        headers=cap.h,
        json={
            "team_id": tid,
            "title": "Sunday T20",
            "venue": {"name": ground, "address": "Expressway", "area": area, "city": "Noida"},
            "location": {"lat": at[0], "lng": at[1]},
            "start_at": iso(start),
            "end_at": iso(start + timedelta(hours=3)),
            "format": "T20",
            "category": "friendly",
            "squad_capacity": capacity,
            "required_roles": {},
            "estimated_expenses_paise": fee * capacity * 100,
            "captain_plays": True,
        },
    )
    assert r.status_code == 201, r.text
    return dict(r.json()["data"])


async def setup(
    client: httpx.AsyncClient, name: str, *, capacity: int = 11, start: datetime | None = None
) -> tuple[User, dict[str, Any], tuple[float, float], datetime]:
    at = spot()
    cap = await player(client, f"{name} Captain", "all_rounder", at)
    tid = await team(client, cap, f"{name} XI {next(_keys)}", at, [])
    start = start or future(5, 7)
    return cap, await mk_match(client, cap, tid, at, start=start, capacity=capacity), at, start


async def bowlers(
    client: httpx.AsyncClient,
    n: int,
    at: tuple[float, float],
    start: datetime,
    name: str = "Bowler",
    role: str = "bowler",
) -> list[User]:
    out = []
    for i in range(n):
        u = await player(client, f"{name} {i}", role, at)
        assert (await add_slot(client, u, start - timedelta(hours=1), hours=5, at=at)).status_code == 201
        out.append(u)
    return out


async def begin(client: httpx.AsyncClient, cap: User, match: dict[str, Any], **kw: Any) -> httpx.Response:
    body = {"match_id": match["id"], "role": "bowler", "count": 1, "radius_km": 10, "idempotency_key": key(), **kw}
    return await client.post(f"{API}/one-short/searches", headers=cap.h, json=body)


async def invites(c: Container, search_id: str, **q: Any) -> list[dict[str, Any]]:
    return [i async for i in c.mongo["invitations"].find({"search_id": ObjectId(search_id), **q})]


async def invite_of(c: Container, search_id: str, u: User) -> str:
    i = await c.mongo["invitations"].find_one({"search_id": ObjectId(search_id), "player_id": ObjectId(u.id)})
    assert i, "player was not invited"
    return str(i["_id"])


async def seat_fakes(c: Container, match: dict[str, Any], n: int) -> None:
    """Fill ``n`` more seats with stand-in squad rows, the way confirmed players occupy them."""
    now = datetime.now(UTC)
    await c.mongo["match_rosters"].insert_many(
        [
            {
                "match_id": ObjectId(match["id"]),
                "player_id": ObjectId(),
                "status": "confirmed",
                "is_active": True,
                "is_captain": False,
                "contribution_type": "payee",
                "joined_at": now,
                "updated_at": now,
            }
            for _ in range(n)
        ]
    )
    await c.mongo["matches"].update_one({"_id": ObjectId(match["id"])}, {"$inc": {"confirmed_count": n}})


async def squad(c: Container, match: dict[str, Any]) -> list[ObjectId]:
    return [
        r["player_id"]
        async for r in c.mongo["match_rosters"].find({"match_id": ObjectId(match["id"]), "is_active": True})
    ]


# ---------------------------------------------------------------------------- phase 1: review, nothing sent
async def test_sample_sentence_previews_and_sends_nothing(
    client: httpx.AsyncClient, container: Container, frozen: Any
) -> None:
    frozen(datetime(2026, 12, 21, 18, 0, tzinfo=IST))  # Monday 21 Dec 2026, 6 PM IST
    kickoff = datetime(2026, 12, 22, 7, 0, tzinfo=IST)
    cap, match, at, _ = await setup(client, "Sample")
    mid = ObjectId(match["id"])
    await container.mongo["matches"].update_one(
        {"_id": mid}, {"$set": {"start_at": kickoff, "end_at": kickoff + timedelta(hours=3)}}
    )
    pace = await player(client, "Sample Pacer", "bowler", north(at, 3))
    await container.mongo["availability"].insert_one(  # the app's own slot shape, at the frozen match time
        {
            "player_id": ObjectId(pace.id),
            "start_at": kickoff - timedelta(hours=1),
            "end_at": kickoff + timedelta(hours=4),
            "status": "available",
            "visibility": "discoverable",
            "max_travel_km": 20,
            "contribution": "payee",
            "location": {"type": "Point", "coordinates": [north(at, 3)[1], north(at, 3)[0]]},
        }
    )
    r = await client.post(
        f"{API}/one-short/preview",
        headers=cap.h,
        json={
            "text": "Need 1 fast bowler tomorrow at 7 AM, Sector 150 Noida, ₹650 per player.",
            "match_id": match["id"],
        },
    )
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert datetime.fromisoformat(d["draft"]["start_at"]) == kickoff
    assert (d["draft"]["count"], d["draft"]["role"], d["draft"]["role_detail"]) == (1, "bowler", "fast")
    assert (d["draft"]["fee_paise"], d["draft"]["place"], d["draft"]["city"]) == (65000, "Sector 150", "Noida")
    assert (d["count"], d["role_label"], d["radius_km"], d["expires_minutes"]) == (1, "Fast bowler", 10, 30)
    assert d["match"]["ground"] == "Sector 150 Sports Ground" and d["match"]["fee_paise"] == 65000
    assert d["match"]["when"] == "Tue 22 Dec, 7:00 AM"
    assert d["conflicts"] == [] and d["missing"] == []
    assert d["eligible"] == 1 and d["candidates"][0]["reasons"][0] == "Fast bowler · 3 km away"
    assert "lat" not in str(d["candidates"]) and "coordinates" not in str(d["candidates"])  # distance only, rounded
    assert d["invitations_sent"] == 0
    assert await container.mongo["invitations"].count_documents({"match_id": mid}) == 0
    assert await container.mongo["player_searches"].count_documents({"match_id": mid}) == 0
    assert (
        await container.mongo["notifications"].count_documents(
            {"user_id": ObjectId(pace.id), "type": "one_short_invite"}
        )
        == 0
    )


async def test_preview_flags_differences_and_keeps_corrections(client: httpx.AsyncClient, container: Container) -> None:
    cap, match, at, start = await setup(client, "Differ", capacity=3)
    text = "need 5 keepers tomorrow at 9 pm, Cubbon Park, ₹100 each"
    d = (
        await client.post(f"{API}/one-short/preview", headers=cap.h, json={"text": text, "match_id": match["id"]})
    ).json()["data"]
    fields = {c["field"]: c for c in d["conflicts"]}
    assert set(fields) == {"count", "time", "fee", "place"}
    # 3 seats, captain plays: asking for 5 is refused in plain words, never trimmed without being told
    assert d["count"] == 5 and fields["count"]["blocking"] is True
    assert fields["count"]["message"] == "Your squad has only 2 spots left. Please request 2 players or fewer."
    assert all(
        fields[f]["confirm"] for f in ("time", "fee", "place")
    )  # each must be ticked; the match is never altered
    after = (await client.get(f"{API}/matches/{match['id']}", headers=cap.h)).json()["data"]
    assert after["start_at"] == match["start_at"] and after["per_head_fee_paise"] == match["per_head_fee_paise"]
    assert after["venue"]["name"] == "Sector 150 Sports Ground"
    # the captain's own correction wins over the sentence
    d = (
        await client.post(
            f"{API}/one-short/preview",
            headers=cap.h,
            json={"text": text, "match_id": match["id"], "role": "bowler", "count": 1, "radius_km": 20},
        )
    ).json()["data"]
    assert (d["role"], d["count"], d["radius_km"]) == ("bowler", 1, 20)
    # unclear and unparsable text still gives an editable draft
    d = (
        await client.post(
            f"{API}/one-short/preview", headers=cap.h, json={"text": "someone at 7 pls", "match_id": match["id"]}
        )
    ).json()["data"]
    assert d["draft"]["unclear"] == ["time_am_pm"] and d["missing"] == ["role"] and d["candidates"] == []
    d = (await client.post(f"{API}/one-short/preview", headers=cap.h, json={"text": "need a bowler"})).json()["data"]
    assert d["missing"] == ["match"] and d["match"] is None
    assert (
        await client.post(f"{API}/one-short/preview", headers=cap.h, json={"match_id": match["id"], "radius_km": 7})
    ).status_code == 422


async def test_switches_and_manual_search(
    client: httpx.AsyncClient, container: Container, monkeypatch: pytest.MonkeyPatch
) -> None:
    cap, match, at, start = await setup(client, "Switch")
    await bowlers(client, 1, at, start, "Switch Bowler")
    manual = {"match_id": match["id"], "radius_km": 10, "role_counts": {"bowler": 1}}

    async def manual_total() -> int:
        r = await client.post(f"{API}/discovery/players", headers=cap.h, json=manual)
        assert r.status_code == 200, r.text
        return int(r.json()["meta"]["total"])

    assert await manual_total() == 1  # feature on
    assert (await client.get(f"{API}/auth/options")).json()["data"]["one_short"] is True
    monkeypatch.setattr(container.settings, "one_short_dispatch_enabled", False)
    assert (
        await client.post(f"{API}/one-short/preview", headers=cap.h, json={"match_id": match["id"], "role": "bowler"})
    ).status_code == 200
    r = await begin(client, cap, match)
    assert r.status_code == 422 and r.json()["error"]["code"] == "ONE_SHORT_DISPATCH_OFF"
    assert (await client.get(f"{API}/auth/options")).json()["data"]["one_short_dispatch"] is False
    monkeypatch.setattr(container.settings, "one_short_enabled", False)
    assert (
        await client.post(f"{API}/one-short/preview", headers=cap.h, json={"match_id": match["id"]})
    ).status_code == 404
    assert (await begin(client, cap, match)).status_code == 404
    assert (await client.get(f"{API}/auth/options")).json()["data"]["one_short"] is False
    assert await manual_total() == 1  # manual search is untouched with the feature off
    assert await container.mongo["invitations"].count_documents({"match_id": ObjectId(match["id"])}) == 0


async def test_who_is_eligible_and_in_what_order(client: httpx.AsyncClient, container: Container) -> None:
    cap, match, at, start = await setup(client, "Elig")
    mid = ObjectId(match["id"])
    near = (await bowlers(client, 1, north(at, 2), start, "Elig Near"))[0]
    edge = (await bowlers(client, 1, north(at, 9), start, "Elig Edge"))[0]
    far = (await bowlers(client, 1, north(at, 11.5), start, "Elig Far"))[0]
    blocked = (await bowlers(client, 1, north(at, 1), start, "Elig Blocked"))[0]
    blocker = (await bowlers(client, 1, north(at, 1), start, "Elig Blocker"))[0]
    busy = (await bowlers(client, 1, north(at, 1), start, "Elig Busy"))[0]
    batter = (await bowlers(client, 1, north(at, 1), start, "Elig Batter", role="batsman"))[0]
    second = (await bowlers(client, 1, north(at, 2), start, "Elig Second", role="batsman"))[0]
    await container.mongo["player_profiles"].update_one(
        {"user_id": ObjectId(second.id)}, {"$set": {"secondary_roles": ["bowler"]}}
    )
    part = await player(client, "Elig Partial", "bowler", north(at, 1))
    await add_slot(client, part, start + timedelta(hours=1), hours=4, at=north(at, 1))  # free for only part of it
    off = (await bowlers(client, 1, north(at, 1), start, "Elig Off"))[0]
    await container.mongo["availability"].insert_one(  # "can't make it" always wins, whatever else is declared
        {
            "player_id": ObjectId(off.id),
            "start_at": start + timedelta(hours=2),
            "end_at": start + timedelta(hours=3),
            "status": "unavailable",
            "location": {"type": "Point", "coordinates": [north(at, 1)[1], north(at, 1)[0]]},
        }
    )
    silent = await player(client, "Elig Silent", "bowler", north(at, 1))  # declared nothing: never assumed free
    allday = await player(client, "Elig Allday", "bowler", north(at, 4))
    assert (await add_slot(client, allday, start - timedelta(hours=6), hours=16, at=north(at, 4))).status_code == 201
    twin_a, twin_b = await bowlers(client, 2, north(at, 6), start, "Elig Twin")
    await container.mongo["user_blocks"].insert_many(
        [
            {"user_id": ObjectId(cap.id), "blocked_id": ObjectId(blocked.id)},
            {"user_id": ObjectId(blocker.id), "blocked_id": ObjectId(cap.id)},
        ]
    )
    other = await container.mongo["matches"].insert_one(
        {
            "match_status": "scheduled",
            "start_at": start + timedelta(hours=1),
            "end_at": start + timedelta(hours=4),
            "team_id": ObjectId(),
            "captain_id": ObjectId(),
        }
    )
    await container.mongo["match_rosters"].insert_one(
        {"match_id": other.inserted_id, "player_id": ObjectId(busy.id), "is_active": True, "status": "confirmed"}
    )

    async def ranked(radius: int) -> list[dict[str, Any]]:
        r = await client.post(
            f"{API}/one-short/preview",
            headers=cap.h,
            json={"match_id": match["id"], "role": "bowler", "radius_km": radius},
        )
        assert r.status_code == 200, r.text
        return list(r.json()["data"]["candidates"])

    got = await ranked(10)
    ids = [c["player"]["id"] for c in got]
    twins = sorted([twin_a.id, twin_b.id])
    assert ids == [near.id, allday.id, *twins, second.id, edge.id]  # score, then distance, then id: never query order
    for gone in (far, blocked, blocker, busy, batter, part, off, silent, cap):
        assert gone.id not in ids
    by = {c["player"]["id"]: c for c in got}
    assert by[near.id]["role_fit"] == "primary" and by[second.id]["role_fit"] == "secondary"
    assert by[second.id]["reasons"][0].startswith("Also plays as bowler")
    assert by[allday.id]["time_to_confirm"] is True and "Free that day · time to confirm" in by[allday.id]["reasons"]
    assert by[near.id]["time_to_confirm"] is False
    s = by[near.id]["signals"]  # no history, no ratings: neutral, never invented
    assert (s["reliability"], s["performance"], s["form"], s["feedback"]) == (0.5, 0.5, 0.5, 0.5)
    assert by[twins[0]]["score"] == by[twins[1]]["score"]
    assert [c["player"]["id"] for c in await ranked(10)] == ids  # the same order every time
    assert far.id in [c["player"]["id"] for c in await ranked(15)]  # 11.5 km: outside 10, inside 15
    assert await container.mongo["invitations"].count_documents({"match_id": mid}) == 0


# ---------------------------------------------------------------------------- phase 3: batches on a clock
async def test_batches_reach_5_10_20_without_duplicates(
    client: httpx.AsyncClient, container: Container, frozen: Any
) -> None:
    cap, match, at, start = await setup(client, "Batch")
    players = await bowlers(client, 25, at, start, "Batch Bowler")
    t0 = frozen()
    r = await begin(client, cap, match)
    assert r.status_code == 201, r.text
    s = r.json()["data"]
    sid = s["id"]
    assert (s["state"], s["invited"], s["pending"], s["eligible"], s["requested"], s["filled"]) == (
        "active",
        5,
        5,
        25,
        1,
        0,
    )
    assert s["seconds_left"] == 30 * 60 and s["offer_expand"] is False

    async def invited() -> int:
        rows = await invites(container, sid)
        assert len({i["player_id"] for i in rows}) == len(rows)  # distinct players
        return len(rows)

    svc = OneShortService(container)
    assert await svc.dispatch(ObjectId(sid)) == 0 and await invited() == 5  # the first batch went with the start
    await tick(container)
    await asyncio.gather(*[tick(container) for _ in range(4)])  # several workers at once
    assert await invited() == 5
    frozen(t0 + timedelta(minutes=4, seconds=59))
    await tick(container)
    assert await invited() == 5
    frozen(t0 + timedelta(minutes=5))
    await asyncio.gather(*[tick(container) for _ in range(4)])
    assert await invited() == 10
    frozen(t0 + timedelta(minutes=10))
    await tick(container)
    await tick(container)
    assert await invited() == 20
    frozen(t0 + timedelta(minutes=14))
    await tick(container)
    assert await invited() == 20  # the plan is spent; the radius never widens by itself
    doc = await container.mongo["player_searches"].find_one({"_id": ObjectId(sid)})
    assert doc and doc["radius_km"] == 10
    # one in-app message per invited player, none for the rest
    sent = await container.mongo["notifications"].count_documents(
        {"type": "one_short_invite", "data.search_id": sid, "user_id": {"$in": [ObjectId(p.id) for p in players]}}
    )
    assert sent == 20
    # after 15 minutes the captain is offered a wider search, once
    frozen(t0 + timedelta(minutes=15))
    await tick(container)
    await tick(container)
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert st["offer_expand"] is True and st["wider_radii_km"] == [15, 20] and st["invited"] == 20
    q = {"user_id": ObjectId(cap.id), "type": "one_short_update", "data.search_id": sid}
    assert await container.mongo["notifications"].count_documents(q) == 1
    # 30 minutes: expired, open invitations closed, captain told once
    frozen(t0 + timedelta(minutes=30))
    await tick(container)
    await tick(container)
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["end_reason"], st["pending"], st["seconds_left"]) == ("expired", "timeout", 0, 0)
    assert await container.mongo["notifications"].count_documents(q) == 2
    assert {i["invitation_status"] for i in await invites(container, sid)} == {"expired"}
    late = await client.post(
        f"{API}/one-short/invitations/{await invite_of(container, sid, players[0])}/accept", headers=players[0].h
    )
    assert late.status_code == 409 and late.json()["error"]["code"] == "INVITATION_EXPIRED"
    assert len(await squad(container, match)) == 1


async def test_late_worker_sends_one_missed_batch_at_a_time(
    client: httpx.AsyncClient, container: Container, frozen: Any
) -> None:
    cap, match, at, start = await setup(client, "Late")
    await bowlers(client, 22, at, start, "Late Bowler")
    t0 = frozen()
    sid = (await begin(client, cap, match)).json()["data"]["id"]
    frozen(t0 + timedelta(minutes=12))  # the timer was down: two batches are overdue
    await tick(container)
    assert len(await invites(container, sid)) == 10
    await tick(container)
    assert len(await invites(container, sid)) == 10  # not both at once
    frozen(t0 + timedelta(minutes=13, seconds=1))
    await tick(container)
    assert len(await invites(container, sid)) == 20


async def test_failed_batches_retry_then_park_and_a_restart_never_repeats(
    client: httpx.AsyncClient, container: Container, frozen: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    cap, match, at, start = await setup(client, "Retry")
    await bowlers(client, 12, at, start, "Retry Bowler")
    t0 = frozen()
    sid = (await begin(client, cap, match)).json()["data"]["id"]
    oid = ObjectId(sid)
    real = OneShortService._candidates

    async def boom(*a: Any, **k: Any) -> Any:
        raise RuntimeError("database hiccup")

    monkeypatch.setattr(OneShortService, "_candidates", boom)
    for n in (1, 2, 3):
        frozen(t0 + timedelta(minutes=5 + n * 4))
        await tick(container)
        doc = await container.mongo["player_searches"].find_one({"_id": oid})
        assert doc and doc["attempts"] == n and doc["claim_until"] is None
    assert doc["dispatch_error"] == "failed" and doc["next_batch_at"] is None and doc["state"] == "active"
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert st["dispatch_error"] == "failed" and st["invited"] == 5
    monkeypatch.setattr(OneShortService, "_candidates", real)
    # a worker died after sending a batch but before recording it: the retry tops up to the batch size, no more
    now = frozen(t0 + timedelta(minutes=20))
    await container.mongo["player_searches"].update_one(
        {"_id": oid},
        {
            "$set": {
                "batches_sent": 0,
                "next_batch_at": now,
                "claim_until": now - timedelta(seconds=1),
                "attempts": 0,
                "dispatch_error": None,
            }
        },
    )
    await tick(container)
    doc = await container.mongo["player_searches"].find_one({"_id": oid})
    assert doc and doc["batches_sent"] == 1 and len(await invites(container, sid)) == 5
    # a claim another worker still holds is respected
    await container.mongo["player_searches"].update_one(
        {"_id": oid}, {"$set": {"next_batch_at": now, "claim_until": now + timedelta(seconds=60)}}
    )
    assert await OneShortService(container).dispatch(oid) == 0 and len(await invites(container, sid)) == 5


async def test_expand_extend_cancel_and_no_candidates(
    client: httpx.AsyncClient, container: Container, frozen: Any
) -> None:
    cap, match, at, start = await setup(client, "Wide")
    out = await bowlers(client, 3, north(at, 12), start, "Wide Bowler")
    t0 = frozen()
    s = (await begin(client, cap, match)).json()["data"]
    sid = s["id"]
    assert (s["state"], s["invited"], s["eligible"]) == ("active", 0, 0)  # nobody in 10 km: it waits, it does not widen
    assert (
        await client.post(f"{API}/one-short/searches/{sid}/expand", headers=cap.h, json={"radius_km": 10})
    ).status_code == 422
    assert (
        await client.post(f"{API}/one-short/searches/{sid}/expand", headers=cap.h, json={"radius_km": 12})
    ).status_code == 422
    s = (await client.post(f"{API}/one-short/searches/{sid}/expand", headers=cap.h, json={"radius_km": 15})).json()[
        "data"
    ]
    assert (s["radius_km"], s["invited"], s["wider_radii_km"]) == (15, 3, [20])
    s = (await client.post(f"{API}/one-short/searches/{sid}/extend", headers=cap.h, json={"minutes": 30})).json()[
        "data"
    ]
    assert s["seconds_left"] == 60 * 60
    far = (await client.post(f"{API}/one-short/searches/{sid}/extend", headers=cap.h, json={"minutes": 120})).json()[
        "data"
    ]
    for _ in range(80):  # extending again and again can never pass kickoff
        far = (
            await client.post(f"{API}/one-short/searches/{sid}/extend", headers=cap.h, json={"minutes": 120})
        ).json()["data"]
    assert datetime.fromisoformat(far["expires_at"]) == datetime.fromisoformat(match["start_at"])
    assert all(
        i["expires_at"].replace(tzinfo=UTC) == datetime.fromisoformat(match["start_at"])
        for i in await invites(container, sid)
    )
    # a player declines: counted, and never asked again by this search
    iid = await invite_of(container, sid, out[0])
    d = (await client.post(f"{API}/one-short/invitations/{iid}/decline", headers=out[0].h)).json()["data"]
    assert d["status"] == "declined"
    assert (await client.post(f"{API}/one-short/invitations/{iid}/decline", headers=out[0].h)).json()["data"][
        "status"
    ] == "declined"
    assert (await client.post(f"{API}/one-short/invitations/{iid}/accept", headers=out[0].h)).status_code == 409
    s = (await client.post(f"{API}/one-short/searches/{sid}/expand", headers=cap.h, json={"radius_km": 20})).json()[
        "data"
    ]
    assert (s["declined"], s["pending"], s["invited"]) == (1, 2, 3)
    # cancel: open invitations close, a late tap is told plainly, and the search cannot be revived
    s = (await client.post(f"{API}/one-short/searches/{sid}/cancel", headers=cap.h)).json()["data"]
    assert (s["state"], s["pending"], s["end_reason"]) == ("cancelled", 0, "cancelled")
    iid = await invite_of(container, sid, out[1])
    late = await client.post(f"{API}/one-short/invitations/{iid}/accept", headers=out[1].h)
    assert late.status_code == 409 and late.json()["error"]["message"] == "This request was withdrawn."
    assert (await client.get(f"{API}/one-short/invitations/{iid}", headers=out[1].h)).json()["data"][
        "status"
    ] == "closed"
    assert (
        await client.post(f"{API}/one-short/searches/{sid}/extend", headers=cap.h, json={"minutes": 15})
    ).status_code == 422
    assert (
        await client.post(f"{API}/one-short/searches/{sid}/expand", headers=cap.h, json={"radius_km": 20})
    ).status_code == 422
    frozen(t0 + timedelta(minutes=40))
    await tick(container)
    assert len(await invites(container, sid)) == 3 and len(await squad(container, match)) == 1
    # a new search for the same match may start now, and skips the player who said no
    s2 = (await begin(client, cap, match, radius_km=15)).json()["data"]
    assert s2["id"] != sid and s2["invited"] == 2
    assert (
        await container.mongo["invitations"].count_documents(
            {"search_id": ObjectId(s2["id"]), "player_id": ObjectId(out[0].id)}
        )
        == 0
    )


# ---------------------------------------------------------------------------- phase 2: the last place
async def test_five_race_for_the_last_place(client: httpx.AsyncClient, container: Container) -> None:
    cap, match, at, start = await setup(client, "Race")
    await seat_fakes(container, match, 9)  # captain + 9 = 10 of 11
    five = await bowlers(client, 5, at, start, "Race Bowler")
    s = (await begin(client, cap, match)).json()["data"]
    sid = s["id"]
    assert (s["match"]["confirmed"], s["match"]["capacity"], s["invited"], s["requested"]) == (10, 11, 5, 1)
    ids = [await invite_of(container, sid, p) for p in five]
    got = await asyncio.gather(
        *[client.post(f"{API}/one-short/invitations/{i}/accept", headers=p.h) for i, p in zip(ids, five, strict=True)]
    )
    codes = sorted(r.status_code for r in got)
    assert codes == [200, 409, 409, 409, 409], [r.text for r in got]
    win = next(k for k, r in enumerate(got) if r.status_code == 200)
    assert got[win].json()["data"]["status"] == "accepted"
    for k, r in enumerate(got):
        if k != win:
            assert (
                r.json()["error"]["code"] == "SPOT_FILLED"
                and r.json()["error"]["message"] == "This spot has been filled"
            )
    members = await squad(container, match)
    assert len(members) == 11 and len(set(members)) == 11 and ObjectId(five[win].id) in members
    m = await container.mongo["matches"].find_one({"_id": ObjectId(match["id"])})
    assert m and m["confirmed_count"] == 11
    states = sorted(i["invitation_status"] for i in await invites(container, sid))
    assert states == ["cancelled"] * 4 + ["confirmed"]
    assert all(i["cancel_reason"] == "filled" for i in await invites(container, sid, invitation_status="cancelled"))
    told = {"user_id": ObjectId(cap.id), "type": "one_short_filled", "data.search_id": sid}
    assert await container.mongo["notifications"].count_documents(told) == 1  # one confirmation, not five
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["filled"], st["pending"], st["squad_complete"]) == ("filled", 1, 0, True)
    assert [u["id"] for u in st["confirmed_players"]] == [five[win].id]
    # the winner's tap arrives again after everything closed: the same success, nothing changes
    again = await client.post(f"{API}/one-short/invitations/{ids[win]}/accept", headers=five[win].h)
    assert again.status_code == 200 and again.json()["data"]["status"] == "accepted"
    assert len(await squad(container, match)) == 11
    assert await container.mongo["notifications"].count_documents(told) == 1
    loser = (win + 1) % 5
    seen = (await client.get(f"{API}/one-short/invitations/{ids[loser]}", headers=five[loser].h)).json()["data"]
    assert (seen["status"], seen["message"], seen["positions_left"]) == ("closed", "This spot has been filled.", 0)
    # the ordinary accept route gives the same guarded outcome for these invitations
    old = await client.post(f"{API}/invitations/{ids[loser]}/accept", headers=five[loser].h)
    assert old.status_code == 409 and len(await squad(container, match)) == 11


async def test_automatic_accept_against_a_manual_join(client: httpx.AsyncClient, container: Container) -> None:
    for round_ in range(3):  # either side may win the single seat; the squad is never overfilled
        cap, match, at, start = await setup(client, f"Mix{round_}", capacity=2)
        hand = (await bowlers(client, 1, at, start, f"Mix{round_} Hand", role="batsman"))[0]
        res = (
            await client.post(
                f"{API}/matches/{match['id']}/invitations", headers=cap.h, json={"invites": [{"player_id": hand.id}]}
            )
        ).json()["data"]
        manual = res[0]["invitation_id"]
        assert (await client.post(f"{API}/invitations/{manual}/accept", headers=hand.h)).status_code == 200
        auto = (await bowlers(client, 1, at, start, f"Mix{round_} Auto"))[0]
        sid = (await begin(client, cap, match)).json()["data"]["id"]
        iid = await invite_of(container, sid, auto)
        a, b = await asyncio.gather(
            client.post(f"{API}/one-short/invitations/{iid}/accept", headers=auto.h),
            client.post(f"{API}/invitations/{manual}/confirm", headers=cap.h),
        )
        assert sorted([a.status_code, b.status_code]) in ([200, 409], [200, 422]), (a.text, b.text)
        members = await squad(container, match)
        assert len(members) == 2 and len(set(members)) == 2
        m = await container.mongo["matches"].find_one({"_id": ObjectId(match["id"])})
        assert m and m["confirmed_count"] == 2
        st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
        assert st["pending"] == 0 and st["squad_complete"] is True
        if a.status_code == 200:
            assert st["state"] == "filled" and b.json()["error"]["code"] == "SQUAD_FULL"
        else:  # the manual join took the seat: the search ends and the late tap is told the spot is gone
            assert st["state"] == "cancelled" and st["filled"] == 0 and a.json()["error"]["code"] == "SPOT_FILLED"


async def test_two_requested_places_stop_at_two(client: httpx.AsyncClient, container: Container) -> None:
    cap, match, at, start = await setup(client, "Two", capacity=6)
    four = await bowlers(client, 4, at, start, "Two Bowler")
    s = (await begin(client, cap, match, count=2)).json()["data"]
    sid = s["id"]
    assert s["requested"] == 2
    ids = [await invite_of(container, sid, p) for p in four]
    assert (await client.get(f"{API}/one-short/invitations/{ids[0]}", headers=four[0].h)).json()["data"][
        "positions_left"
    ] == 2
    assert (await client.post(f"{API}/one-short/invitations/{ids[0]}/accept", headers=four[0].h)).status_code == 200
    mid_way = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (mid_way["state"], mid_way["filled"], mid_way["pending"]) == ("active", 1, 3)
    assert (await client.get(f"{API}/one-short/invitations/{ids[1]}", headers=four[1].h)).json()["data"][
        "positions_left"
    ] == 1
    got = await asyncio.gather(
        *[
            client.post(f"{API}/one-short/invitations/{i}/accept", headers=p.h)
            for i, p in zip(ids[1:], four[1:], strict=True)
        ]
    )
    assert sorted(r.status_code for r in got) == [200, 409, 409]
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    # requested places are filled, but the squad (3 of 6) is not complete: the screen must not say it is
    assert (st["state"], st["filled"], st["requested"], st["squad_complete"], st["pending"]) == (
        "filled",
        2,
        2,
        False,
        0,
    )
    assert len(await squad(container, match)) == 3
    told = {"user_id": ObjectId(cap.id), "type": "one_short_filled", "data.search_id": sid}
    assert await container.mongo["notifications"].count_documents(told) == 2
    # asking for more than the places left is capped at the start
    cap2, match2, at2, start2 = await setup(client, "TwoCap", capacity=3)
    await bowlers(client, 1, at2, start2, "TwoCap Bowler")
    assert (await begin(client, cap2, match2, count=9)).json()["data"]["requested"] == 2


async def test_cancel_during_acceptance_is_consistent(client: httpx.AsyncClient, container: Container) -> None:
    for round_ in range(4):
        cap, match, at, start = await setup(client, f"Cx{round_}", capacity=3)
        p = (await bowlers(client, 1, at, start, f"Cx{round_} Bowler"))[0]
        sid = (await begin(client, cap, match)).json()["data"]["id"]
        iid = await invite_of(container, sid, p)
        a, c = await asyncio.gather(
            client.post(f"{API}/one-short/invitations/{iid}/accept", headers=p.h),
            client.post(f"{API}/one-short/searches/{sid}/cancel", headers=cap.h),
        )
        assert c.status_code == 200 and a.status_code in (200, 409), (a.text, c.text)
        st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
        members = await squad(container, match)
        inv = (await invites(container, sid))[0]
        if a.status_code == 200:  # the player got in first: they stay, whatever the cancel said
            assert ObjectId(p.id) in members and len(members) == 2 and inv["invitation_status"] == "confirmed"
            assert (st["state"], st["filled"]) == ("filled", 1)
        else:
            assert ObjectId(p.id) not in members and len(members) == 1 and inv["invitation_status"] == "cancelled"
            assert (st["state"], st["filled"]) == ("cancelled", 0)
        m = await container.mongo["matches"].find_one({"_id": ObjectId(match["id"])})
        assert m and m["confirmed_count"] == len(members)


async def test_changed_fee_or_cancelled_match_stops_the_search(
    client: httpx.AsyncClient, container: Container, frozen: Any
) -> None:
    cap, match, at, start = await setup(client, "Change", capacity=4)
    p, q = await bowlers(client, 2, at, start, "Change Bowler")
    frozen()
    sid = (await begin(client, cap, match)).json()["data"]["id"]
    iid = await invite_of(container, sid, p)
    seen = (await client.get(f"{API}/one-short/invitations/{iid}", headers=p.h)).json()["data"]
    assert seen["fee_paise"] == 65000 and seen["status"] == "pending"
    r = await client.put(
        f"{API}/matches/{match['id']}", headers=cap.h, json={"estimated_expenses_paise": 900 * 4 * 100}
    )
    assert r.status_code == 200, r.text
    late = await client.post(f"{API}/one-short/invitations/{iid}/accept", headers=p.h)  # agreed to ₹650, now ₹900
    assert late.status_code == 409 and late.json()["error"]["code"] == "SEARCH_ENDED"
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["end_reason"], st["pending"]) == ("cancelled", "match_changed", 0)
    assert len(await squad(container, match)) == 1
    told = {"user_id": ObjectId(cap.id), "type": "one_short_update", "data.search_id": sid}
    assert await container.mongo["notifications"].count_documents(told) == 1
    # the worker notices a called-off match by itself
    cap2, match2, at2, start2 = await setup(client, "Called", capacity=4)
    r2 = (await bowlers(client, 1, at2, start2, "Called Bowler"))[0]
    sid2 = (await begin(client, cap2, match2)).json()["data"]["id"]
    off = await client.post(
        f"{API}/matches/{match2['id']}/cancel", headers=cap2.h, json={"reason": "Ground flooded after the rain"}
    )
    assert off.status_code == 200, off.text
    await tick(container)
    st2 = (await client.get(f"{API}/one-short/searches/{sid2}", headers=cap2.h)).json()["data"]
    assert (st2["state"], st2["end_reason"]) == ("cancelled", "match_cancelled")
    iid2 = await invite_of(container, sid2, r2)
    assert (await client.post(f"{API}/one-short/invitations/{iid2}/accept", headers=r2.h)).status_code == 409


async def test_concurrent_starts_and_repeated_taps(client: httpx.AsyncClient, container: Container) -> None:
    cap, match, at, start = await setup(client, "Start")
    await bowlers(client, 3, at, start, "Start Bowler")
    same = key()
    a, b = await asyncio.gather(
        begin(client, cap, match, idempotency_key=same), begin(client, cap, match, idempotency_key=same)
    )
    assert {a.status_code, b.status_code} == {201} and a.json()["data"]["id"] == b.json()["data"]["id"]
    sid = a.json()["data"]["id"]
    assert len(await invites(container, sid)) == 3
    c, d = await asyncio.gather(begin(client, cap, match), begin(client, cap, match))  # two different taps
    assert {c.status_code, d.status_code} == {409}
    assert c.json()["error"]["code"] == "SEARCH_ALREADY_ACTIVE"
    assert await container.mongo["player_searches"].count_documents({"match_id": ObjectId(match["id"])}) == 1
    assert (await begin(client, cap, match, idempotency_key=same)).json()["data"]["id"] == sid  # the old tap, replayed
    cap2, match2, at2, start2 = await setup(client, "Start2")
    await bowlers(client, 2, at2, start2, "Start2 Bowler")
    e, f = await asyncio.gather(begin(client, cap2, match2), begin(client, cap2, match2))
    assert sorted([e.status_code, f.status_code]) == [201, 409]
    assert await container.mongo["player_searches"].count_documents({"match_id": ObjectId(match2["id"])}) == 1
    won = e if e.status_code == 201 else f
    assert len(await invites(container, won.json()["data"]["id"])) == 2


async def test_one_player_cannot_take_two_matches_at_the_same_time(
    client: httpx.AsyncClient, container: Container
) -> None:
    for round_ in range(3):
        at = spot()
        start = future(6 + round_, 7)
        caps, matches = [], []
        for k in range(2):
            cap = await player(client, f"Dbl{round_}{k} Captain", "all_rounder", at)
            tid = await team(client, cap, f"Dbl{round_}{k} XI {next(_keys)}", at, [])
            caps.append(cap)
            matches.append(await mk_match(client, cap, tid, at, start=start, capacity=5))
        p = (await bowlers(client, 1, at, start, f"Dbl{round_} Bowler"))[0]
        sids = [(await begin(client, c, m)).json()["data"]["id"] for c, m in zip(caps, matches, strict=True)]
        ids = [await invite_of(container, s, p) for s in sids]
        got = await asyncio.gather(*[client.post(f"{API}/one-short/invitations/{i}/accept", headers=p.h) for i in ids])
        assert sorted(r.status_code for r in got) == [200, 422], [r.text for r in got]
        lost = next(r for r in got if r.status_code == 422)
        assert lost.json()["error"]["code"] == "PLAYER_DOUBLE_BOOKED"
        seats = await container.mongo["match_rosters"].count_documents({"player_id": ObjectId(p.id), "is_active": True})
        assert seats == 1
        counts = [
            (await container.mongo["matches"].find_one({"_id": ObjectId(m["id"])}) or {})["confirmed_count"]
            for m in matches
        ]
        assert sorted(counts) == [1, 2]  # the losing match keeps its seat and its search stays open
        open_search = sids[got.index(lost)]
        st = (await client.get(f"{API}/one-short/searches/{open_search}", headers=caps[got.index(lost)].h)).json()[
            "data"
        ]
        assert (st["state"], st["filled"]) == ("active", 0)


# ---------------------------------------------------------------------------- who may do what
async def test_only_the_right_people_can_act(client: httpx.AsyncClient, container: Container) -> None:
    cap, match, at, start = await setup(client, "Auth")
    p, other = await bowlers(client, 2, at, start, "Auth Bowler")
    sid = (await begin(client, cap, match)).json()["data"]["id"]
    iid = await invite_of(container, sid, p)
    rival, rival_match, _, _ = await setup(client, "AuthRival")
    stranger = await player(client, "Auth Stranger", "bowler", spot())  # an ordinary player, no captain tools

    def clean(r: httpx.Response) -> None:
        assert "Auth XI" not in r.text and "Sector 150" not in r.text and "65000" not in r.text and p.name not in r.text

    for who in (rival, p):  # another captain, and a player with captain tools off
        for call in (
            client.get(f"{API}/one-short/searches/{sid}", headers=who.h),
            client.get(f"{API}/matches/{match['id']}/one-short", headers=who.h),
            client.post(f"{API}/one-short/searches/{sid}/cancel", headers=who.h),
            client.post(f"{API}/one-short/searches/{sid}/extend", headers=who.h, json={"minutes": 15}),
            client.post(f"{API}/one-short/searches/{sid}/expand", headers=who.h, json={"radius_km": 20}),
            client.post(f"{API}/one-short/preview", headers=who.h, json={"match_id": match["id"], "role": "bowler"}),
            client.post(
                f"{API}/one-short/searches",
                headers=who.h,
                json={"match_id": match["id"], "role": "bowler", "idempotency_key": key()},
            ),
        ):
            r = await call
            assert r.status_code in (403, 404), r.text
            clean(r)
    for who in (other, rival, stranger, cap):  # only the invited player may read or answer the invitation
        for call in (
            client.get(f"{API}/one-short/invitations/{iid}", headers=who.h),
            client.post(f"{API}/one-short/invitations/{iid}/accept", headers=who.h),
            client.post(f"{API}/one-short/invitations/{iid}/decline", headers=who.h),
            client.post(f"{API}/invitations/{iid}/accept", headers=who.h),
        ):
            r = await call
            assert r.status_code == 404, r.text
            clean(r)
    for call in (
        client.get(f"{API}/one-short/invitations/{iid}"),
        client.post(f"{API}/one-short/invitations/{iid}/accept"),
        client.get(f"{API}/one-short/searches/{sid}"),
        client.post(f"{API}/one-short/searches/{sid}/cancel"),
    ):
        r = await call
        assert r.status_code == 401
        clean(r)
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["pending"], st["filled"], st["viewed"]) == ("active", 2, 0, 0)
    assert len(await squad(container, match)) == 1
    # reading never accepts; it only records that the invitation was seen
    seen = await client.get(f"{API}/one-short/invitations/{iid}", headers=p.h)
    assert seen.status_code == 200 and seen.json()["data"]["status"] == "pending"
    body = seen.json()["data"]
    assert (body["team_name"], body["role_label"], body["ground"], body["fee_paise"], body["positions_left"]) == (
        st["match"]["team_name"],
        "Bowler",
        "Sector 150 Sports Ground",
        65000,
        1,
    )
    assert body["approx_distance_km"] == 0.5 and "address" not in body and "lat" not in str(body)
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["viewed"], st["pending"], st["filled"]) == (1, 2, 0) and len(await squad(container, match)) == 1


# ---------------------------------------------------------------------------- outages and restarts
async def test_a_provider_outage_cannot_undo_an_acceptance(
    client: httpx.AsyncClient, container: Container, monkeypatch: pytest.MonkeyPatch, frozen: Any
) -> None:
    cap, match, at, start = await setup(client, "Outage", capacity=3)
    p = (await bowlers(client, 1, at, start, "Outage Bowler"))[0]
    t0 = frozen()
    real = NotificationService.notify
    calls = {"n": 0}

    async def down(*a: Any, **k: Any) -> None:
        calls["n"] += 1
        raise ConnectionError("push provider is down")

    monkeypatch.setattr(NotificationService, "notify", down)
    r = await begin(client, cap, match)
    assert r.status_code == 201, r.text  # the search started although its messages could not go out
    sid = r.json()["data"]["id"]
    inv = (await invites(container, sid))[0]
    assert inv["delivery"] == "retrying" and calls["n"] == 1
    ok = await client.post(f"{API}/one-short/invitations/{inv['_id']}/accept", headers=p.h)
    assert ok.status_code == 200 and ok.json()["data"]["status"] == "accepted"
    assert ObjectId(p.id) in await squad(container, match)
    told = {"user_id": ObjectId(cap.id), "type": "one_short_filled", "data.search_id": sid}
    assert await container.mongo["notifications"].count_documents(told) == 0
    owed = await container.mongo["one_short_notices"].count_documents({"search_id": ObjectId(sid), "state": "queued"})
    assert owed == 3  # the invite, the captain's confirmation and the player's "you're in" all wait
    # the provider comes back; a later worker pass delivers each owed message once
    monkeypatch.setattr(NotificationService, "notify", real)
    frozen(t0 + timedelta(minutes=10))
    await asyncio.gather(tick(container), tick(container), tick(container))
    await tick(container)
    assert await container.mongo["notifications"].count_documents(told) == 1
    mine = {"user_id": ObjectId(p.id), "type": "match_confirmed", "data.match_id": match["id"]}
    assert await container.mongo["notifications"].count_documents(mine) == 1
    assert (
        await container.mongo["notifications"].count_documents({"user_id": ObjectId(p.id), "type": "one_short_invite"})
        == 0
    )
    assert (
        await container.mongo["one_short_notices"].count_documents(
            {"search_id": ObjectId(sid), "state": {"$in": ["queued", "sending"]}}
        )
        == 0
    )
    assert len(await squad(container, match)) == 2
    # a worker that died while sending left a message claimed; the next pass after the lease picks it up
    await container.mongo["one_short_notices"].insert_one(
        {
            "key": f"{sid}:orphan",
            "search_id": ObjectId(sid),
            "user_id": ObjectId(cap.id),
            "type": "one_short_update",
            "title": "t",
            "body": "b",
            "data": {"search_id": sid, "orphan": "1"},
            "invitation_id": None,
            "state": "sending",
            "attempts": 0,
            "next_at": t0,
            "lease_until": t0 + timedelta(minutes=11),
            "created_at": t0,
        }
    )
    await tick(container)
    orphan = {"user_id": ObjectId(cap.id), "data.orphan": "1"}
    assert await container.mongo["notifications"].count_documents(orphan) == 0  # lease still held
    frozen(t0 + timedelta(minutes=12))
    await tick(container)
    await tick(container)
    assert await container.mongo["notifications"].count_documents(orphan) == 1
