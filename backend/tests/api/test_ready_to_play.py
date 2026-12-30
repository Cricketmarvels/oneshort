"""“Ready to play?”: publishing availability for several days, pause, dismissal, booking and the captain's list."""

import asyncio
from datetime import UTC, datetime, timedelta, timezone
from typing import Any

import httpx
from bson import ObjectId

from app.core.container import Container
from tests.conftest import TestUser, future, iso, make_match, make_player, make_team

API = "/api/v1"
IST = timezone(timedelta(hours=5, minutes=30))
# Far from every other test's players, so lists here hold only this file's people.
NOIDA = (28.5355, 77.3910)
NOIDA_NEAR = (28.5500, 77.4000)  # about 2 km away
NOIDA_FAR = (28.6200, 77.4300)  # about 10 km away


def at_ist(n: int, hour: int) -> datetime:
    """``hour`` o'clock India time, ``n`` days from now."""
    d = future(n).astimezone(IST).date()
    return datetime(d.year, d.month, d.day, hour, tzinfo=IST)


def day(n: int) -> str:
    return future(n).astimezone(IST).date().isoformat()


async def publish(client: httpx.AsyncClient, u: TestUser, days: list[dict[str, Any]], **extra: Any) -> httpx.Response:
    return await client.post(f"{API}/availability/days", headers=u.h, json={"confirm": True, "days": days, **extra})


async def mine(client: httpx.AsyncClient, u: TestUser) -> list[dict[str, Any]]:
    return list((await client.get(f"{API}/availability/me", headers=u.h)).json()["data"])


async def available(client: httpx.AsyncClient, cap: TestUser, **params: Any) -> list[dict[str, Any]]:
    r = await client.get(f"{API}/players/available", headers=cap.h, params=params)
    assert r.status_code == 200, r.text
    return list(r.json()["data"])


def hours(slot: dict[str, Any]) -> tuple[int, int]:
    s = datetime.fromisoformat(slot["start_at"]).astimezone(IST)
    e = datetime.fromisoformat(slot["end_at"]).astimezone(IST)
    return s.hour, e.hour or 24


async def test_switched_off_nothing_is_offered(client: httpx.AsyncClient, container: Container) -> None:
    p = await make_player(client, "Ready Off 1", "batsman", NOIDA)
    container.settings.ready_to_play_enabled = False
    try:
        r = await client.get(f"{API}/availability/prompt", headers=p.h)
        assert r.status_code == 200 and r.json()["data"] == {**r.json()["data"], "enabled": False, "question": None}
        assert (await publish(client, p, [{"date": day(70), "bands": ["morning"]}])).status_code == 404
        assert (await client.post(f"{API}/availability/pause", headers=p.h, json={"paused": True})).status_code == 404
        assert (await client.get(f"{API}/players/available", headers=p.h)).status_code == 404
        opts = (await client.get(f"{API}/auth/options")).json()["data"]
        assert opts["ready_to_play"] is False
    finally:
        container.settings.ready_to_play_enabled = True
    assert (await client.get(f"{API}/auth/options")).json()["data"]["ready_to_play"] is True


async def test_publish_needs_the_players_own_confirmation(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Confirm 2", "batsman", NOIDA)
    body = {"days": [{"date": day(71), "bands": ["morning"]}]}
    assert (await client.post(f"{API}/availability/days", headers=p.h, json=body)).status_code == 422
    r = await client.post(f"{API}/availability/days", headers=p.h, json={**body, "confirm": False})
    assert r.status_code == 422
    assert await mine(client, p) == []
    assert (await client.post(f"{API}/availability/days", json={**body, "confirm": True})).status_code == 401


async def test_several_days_each_with_its_own_times(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Multi 3", "bowler", NOIDA)
    r = await publish(
        client,
        p,
        [
            {"date": day(72), "bands": ["early_morning", "morning", "night"]},  # 5–12 joins up; 20–24 is separate
            {"date": day(73), "bands": ["anytime"]},
            {"date": day(74), "custom": [{"start": "14:30", "end": "17:00"}]},
        ],
        max_travel_km=30,
        prefs={"ball_types": ["tennis"], "standby": True, "max_fee_paise": 30000},
    )
    assert r.status_code == 201, r.text
    slots = r.json()["data"]["slots"]
    assert [hours(s) for s in slots] == [(5, 12), (20, 24), (5, 24), (14, 17)]
    assert slots[0]["bands"] == ["early_morning", "morning"] and slots[1]["bands"] == ["night"]
    assert all(s["status"] == "available" and s["max_travel_km"] == 30 for s in slots)
    assert slots[0]["prefs"]["ball_types"] == ["tennis"] and slots[0]["prefs"]["standby"] is True
    assert r.json()["data"]["skipped"] == []
    assert len(await mine(client, p)) == 4


async def test_publishing_again_replaces_that_day_and_repeating_changes_nothing(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Replace 4", "bowler", NOIDA)
    body = [{"date": day(75), "bands": ["morning"]}, {"date": day(76), "bands": ["evening"]}]
    assert (await publish(client, p, body)).status_code == 201
    assert (await publish(client, p, body)).status_code == 201  # same request again: same end state
    assert [hours(s) for s in await mine(client, p)] == [(8, 12), (16, 20)]
    assert (await publish(client, p, [{"date": day(75), "bands": ["evening"]}])).status_code == 201  # an edit
    assert [hours(s) for s in await mine(client, p)] == [(16, 20), (16, 20)]


async def test_two_presses_at_once_leave_no_duplicates(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Race 5", "bowler", NOIDA)
    body = [{"date": day(77), "bands": ["morning", "afternoon"]}]
    rs = await asyncio.gather(*[publish(client, p, body) for _ in range(4)])
    assert all(r.status_code == 201 for r in rs), [r.text for r in rs]
    assert [hours(s) for s in await mine(client, p)] == [(8, 16)]


async def test_past_days_are_refused_and_bad_input_is_rejected(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Past 6", "bowler", NOIDA)
    r = await publish(client, p, [{"date": day(-2), "bands": ["morning"]}])
    assert r.status_code == 422 and r.json()["error"]["code"] == "PAST_SLOT"
    r = await publish(client, p, [{"date": day(-2), "bands": ["morning"]}, {"date": day(78), "bands": ["morning"]}])
    assert r.status_code == 201 and len(r.json()["data"]["slots"]) == 1
    assert "already passed" in r.json()["data"]["skipped"][0]
    assert (await publish(client, p, [{"date": day(78)}])).status_code == 422  # a day with no time
    assert (await publish(client, p, [])).status_code == 422
    two = [{"date": day(78), "bands": ["morning"]}, {"date": day(78), "bands": ["night"]}]
    assert (await publish(client, p, two)).status_code == 422  # the same day twice
    assert (await publish(client, p, [{"date": day(78), "bands": ["lunch"]}])).status_code == 422
    assert (await publish(client, p, [{"date": day(400), "bands": ["morning"]}])).status_code == 422
    bad = [{"date": day(78), "custom": [{"start": "18:00", "end": "09:00"}]}]
    assert (await publish(client, p, bad)).status_code == 422
    r = await client.post(
        f"{API}/availability",
        headers=p.h,
        json={"start_at": iso(future(79)), "end_at": iso(at_ist(79, 10)), "status": "booked"},
    )
    assert r.status_code == 422  # "booked" and "paused" are the app's to set, never the form's


async def test_free_right_now_starts_now_and_ends_by_itself(client: httpx.AsyncClient, container: Container) -> None:
    p = await make_player(client, "Ready Now 7", "bowler", NOIDA)
    r = await client.post(f"{API}/availability/days", headers=p.h, json={"confirm": True, "now": True})
    assert r.status_code == 201, r.text
    (slot,) = r.json()["data"]["slots"]
    start, end = datetime.fromisoformat(slot["start_at"]), datetime.fromisoformat(slot["end_at"])
    assert slot["urgent"] is True and end - start == timedelta(hours=3)
    assert abs((start - datetime.now(IST)).total_seconds()) < 120
    cap = await make_player(client, "Ready Now Cap 7", "batsman", NOIDA_NEAR)
    found = [x for x in await available(client, cap, lat=NOIDA[0], lng=NOIDA[1]) if x["player"]["id"] == p.id]
    assert found and found[0]["available_now"] is True
    # once its end has passed nothing lists it, whether or not any clean-up job has run
    await container.mongo["availability"].update_one(
        {"_id": ObjectId(slot["id"])},
        {"$set": {"start_at": start - timedelta(hours=5), "end_at": end - timedelta(hours=5)}},
    )
    assert all(x["player"]["id"] != p.id for x in await available(client, cap, lat=NOIDA[0], lng=NOIDA[1]))
    assert await mine(client, p) == []
    prompt = (await client.get(f"{API}/availability/prompt", headers=p.h)).json()["data"]
    assert prompt["active"] == []


async def test_pause_hides_the_player_and_resume_brings_them_back(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Pause 8", "bowler", NOIDA)
    cap = await make_player(client, "Ready Pause Cap 8", "batsman", NOIDA_NEAR)
    assert (await publish(client, p, [{"date": day(80), "bands": ["morning"]}])).status_code == 201
    window = {"start_at": iso(at_ist(80, 6)), "end_at": iso(at_ist(80, 13)), "lat": NOIDA[0], "lng": NOIDA[1]}
    assert any(x["player"]["id"] == p.id for x in await available(client, cap, **window))

    r = await client.post(f"{API}/availability/pause", headers=p.h, json={"paused": True})
    assert r.status_code == 200 and [s["status"] for s in r.json()["data"]] == ["paused"]
    assert all(x["player"]["id"] != p.id for x in await available(client, cap, **window))
    # the old search (Find a Player) does not list a paused player either
    r = await client.post(
        f"{API}/discovery/players",
        headers=cap.h,
        json={
            "start_at": iso(at_ist(80, 9)),
            "end_at": iso(at_ist(80, 11)),
            "location": {"lat": NOIDA[0], "lng": NOIDA[1]},
        },
    )
    assert all(x["player"]["id"] != p.id for x in r.json()["data"])
    prompt = (await client.get(f"{API}/availability/prompt", headers=p.h)).json()["data"]
    assert prompt["active"] == [] and len(prompt["paused"]) == 1

    r = await client.post(f"{API}/availability/pause", headers=p.h, json={"paused": False})
    assert [s["status"] for s in r.json()["data"]] == ["available"]
    assert any(x["player"]["id"] == p.id for x in await available(client, cap, **window))


async def test_nobody_else_can_change_my_availability(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Owner 9", "bowler", NOIDA)
    other = await make_player(client, "Ready Stranger 9", "bowler", NOIDA)
    (slot,) = (await publish(client, p, [{"date": day(81), "bands": ["morning"]}])).json()["data"]["slots"]
    r = await client.post(f"{API}/availability/pause", headers=other.h, json={"paused": True, "ids": [slot["id"]]})
    assert r.status_code == 200 and r.json()["data"] == []
    assert (await mine(client, p))[0]["status"] == "available"
    r = await client.patch(f"{API}/availability/{slot['id']}", headers=other.h, json={"max_travel_km": 50})
    assert r.status_code == 404
    assert (await client.delete(f"{API}/availability/{slot['id']}", headers=other.h)).status_code == 404
    r = await client.patch(f"{API}/availability/{slot['id']}", headers=p.h, json={"max_travel_km": 15})
    assert r.status_code == 200 and r.json()["data"]["max_travel_km"] == 15
    for path in ("prompt",):
        assert (await client.get(f"{API}/availability/{path}")).status_code == 401
    assert (await client.post(f"{API}/availability/dismiss", json={"action": "later"})).status_code == 401
    assert (await client.get(f"{API}/players/available")).status_code == 401


async def test_dismissal_is_remembered_for_the_account(client: httpx.AsyncClient, container: Container) -> None:
    p = await make_player(client, "Ready Dismiss 10", "bowler", NOIDA)
    # busy the whole week so only the stored dismissal decides; then free one day by checking the stored state
    r = await client.post(
        f"{API}/availability/dismiss", headers=p.h, json={"action": "later", "prompt_key": "weekend:x"}
    )
    assert r.status_code == 204
    row = await container.mongo["availability_prompts"].find_one({"user_id": ObjectId(p.id)})
    assert row and row["last_action"] == "later" and row["last_prompt_key"] == "weekend:x"
    left = row["snooze_until"].replace(tzinfo=UTC) - datetime.now(UTC)
    assert timedelta(hours=23, minutes=58) < left <= timedelta(hours=24)
    # any device of the same account gets the same answer: no question while snoozed
    again = (await client.get(f"{API}/availability/prompt", headers=p.h)).json()["data"]
    assert again["enabled"] is True and again["question"] is None
    # once the snooze has run out the question can come back (it does unless today leaves nothing to ask)
    await container.mongo["availability_prompts"].update_one(
        {"user_id": ObjectId(p.id)}, {"$set": {"snooze_until": datetime.now(UTC) - timedelta(minutes=1)}}
    )
    back = (await client.get(f"{API}/availability/prompt", headers=p.h, params={"tz": "Asia/Kolkata"})).json()["data"]
    now = datetime.now(IST)
    if not (now.weekday() == 6 and now.hour >= 19):
        assert back["question"] is not None and back["question"]["options"]
        assert all(d >= now.date().isoformat() for o in back["question"]["options"] for d in o["dates"])
    assert (await client.post(f"{API}/availability/dismiss", headers=p.h, json={"action": "never"})).status_code == 422
    r = await client.post(f"{API}/availability/dismiss", headers=p.h, json={"action": "not_this_week"})
    row = await container.mongo["availability_prompts"].find_one({"user_id": ObjectId(p.id)})
    assert row and row["snooze_until"].replace(tzinfo=UTC).astimezone(IST).weekday() == 0


async def test_matching_games_are_counted_not_invented(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Count 11", "bowler", NOIDA)
    r = await publish(client, p, [{"date": day(82), "bands": ["morning"]}])
    assert r.json()["data"]["matching_matches"] == 0
    cap = await make_player(client, "Ready Count Cap 11", "batsman", NOIDA_NEAR)
    team = await make_team(client, cap, "Ready Count XI 11", at=NOIDA_NEAR)
    await make_match(client, cap, team, start=at_ist(82, 9), hours=3, at=NOIDA_NEAR)  # 9–12: inside the morning
    await make_match(client, cap, team, start=at_ist(82, 17), hours=3, at=NOIDA_NEAR)  # evening: outside it
    r = await publish(client, p, [{"date": day(82), "bands": ["morning"]}])
    assert r.json()["data"]["matching_matches"] == 1
    prompt = (await client.get(f"{API}/availability/prompt", headers=p.h)).json()["data"]
    assert prompt["matching_matches"] == 1 and len(prompt["active"]) == 1
    assert prompt["defaults"]["bands"] == ["morning"] and prompt["defaults"]["max_travel_km"] == 10


async def _seat(client: httpx.AsyncClient, cap: TestUser, match: dict[str, Any], p: TestUser) -> str:
    r = await client.post(
        f"{API}/matches/{match['id']}/invitations", headers=cap.h, json={"invites": [{"player_id": p.id}]}
    )
    assert r.status_code == 201 and r.json()["data"][0]["ok"] is True, r.text
    inv = (await client.get(f"{API}/invitations/me?box=received", headers=p.h)).json()["data"][0]
    return str(inv["id"])


async def test_a_confirmed_place_books_only_the_match_time_and_a_called_off_match_asks_first(
    client: httpx.AsyncClient,
) -> None:
    p = await make_player(client, "Ready Book 12", "bowler", NOIDA)
    cap = await make_player(client, "Ready Book Cap 12", "batsman", NOIDA_NEAR)
    team = await make_team(client, cap, "Ready Book XI 12", at=NOIDA_NEAR)
    match = await make_match(client, cap, team, start=at_ist(83, 9), hours=3, at=NOIDA_NEAR)  # 9 AM – 12 noon
    assert (await publish(client, p, [{"date": day(83), "bands": ["morning", "afternoon"]}])).status_code == 201  # 8–16

    inv = await _seat(client, cap, match, p)
    assert [s["status"] for s in await mine(client, p)] == ["available"]  # an invitation alone books nothing
    assert (await client.post(f"{API}/invitations/{inv}/accept", headers=p.h)).status_code == 200
    assert [s["status"] for s in await mine(client, p)] == ["available"]  # nor does the player's yes
    assert (await client.post(f"{API}/invitations/{inv}/confirm", headers=cap.h)).status_code == 200

    slots = await mine(client, p)
    assert [(hours(s), s["status"]) for s in slots] == [
        ((8, 9), "available"),
        ((9, 12), "booked"),
        ((12, 16), "available"),
    ]
    assert slots[1]["booked_match_id"] == match["id"]
    # another captain: not offered for the match time, still offered for the afternoon
    cap2 = await make_player(client, "Ready Book Cap2 12", "batsman", NOIDA_NEAR)
    at = {"lat": NOIDA[0], "lng": NOIDA[1]}
    during = await available(client, cap2, start_at=iso(at_ist(83, 9)), end_at=iso(at_ist(83, 12)), **at)
    after = await available(client, cap2, start_at=iso(at_ist(83, 13)), end_at=iso(at_ist(83, 15)), **at)
    assert all(x["player"]["id"] != p.id for x in during) and any(x["player"]["id"] == p.id for x in after)
    # the booked hours can't be edited away or published over
    r = await client.patch(f"{API}/availability/{slots[1]['id']}", headers=p.h, json={"max_travel_km": 5})
    assert r.status_code == 422 and r.json()["error"]["code"] == "SLOT_BOOKED"
    r = await publish(client, p, [{"date": day(83), "bands": ["morning"]}])  # 8–12 asked, 9–12 is the match
    assert [(hours(s), s["status"]) for s in r.json()["data"]["slots"]] == [((8, 9), "available")]
    assert "left out" in r.json()["data"]["skipped"][0]
    r = await publish(client, p, [{"date": day(83), "custom": [{"start": "09:30", "end": "11:30"}]}])
    assert r.status_code == 422 and r.json()["error"]["code"] == "ALREADY_BOOKED"

    # the match is called off: the time comes back switched off, and the card asks
    r = await client.post(f"{API}/matches/{match['id']}/cancel", headers=cap.h, json={"reason": "Ground unavailable"})
    assert r.status_code == 200, r.text
    slots = await mine(client, p)
    back = next(s for s in slots if hours(s) == (9, 12))
    assert back["status"] == "paused" and back["released"] is True and back["booked_match_id"] is None
    during = await available(client, cap2, start_at=iso(at_ist(83, 9)), end_at=iso(at_ist(83, 12)), **at)
    assert all(x["player"]["id"] != p.id for x in during)  # not advertised again by itself
    prompt = (await client.get(f"{API}/availability/prompt", headers=p.h)).json()["data"]
    assert prompt["question"]["kind"] == "released" and prompt["question"]["options"][0]["dates"] == [day(83)]
    # the player says yes: now it is back
    r = await client.post(f"{API}/availability/pause", headers=p.h, json={"paused": False, "ids": [back["id"]]})
    assert next(s for s in r.json()["data"] if s["id"] == back["id"])["status"] == "available"
    during = await available(client, cap2, start_at=iso(at_ist(83, 9)), end_at=iso(at_ist(83, 12)), **at)
    assert any(x["player"]["id"] == p.id for x in during)


async def test_leaving_the_squad_hands_the_time_back_switched_off(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Leave 13", "bowler", NOIDA)
    cap = await make_player(client, "Ready Leave Cap 13", "batsman", NOIDA_NEAR)
    team = await make_team(client, cap, "Ready Leave XI 13", at=NOIDA_NEAR)
    match = await make_match(client, cap, team, start=at_ist(84, 8), hours=4, at=NOIDA_NEAR)
    assert (await publish(client, p, [{"date": day(84), "bands": ["morning"]}])).status_code == 201
    inv = await _seat(client, cap, match, p)
    assert (await client.post(f"{API}/invitations/{inv}/accept", headers=p.h)).status_code == 200
    assert (await client.post(f"{API}/invitations/{inv}/confirm", headers=cap.h)).status_code == 200
    assert [s["status"] for s in await mine(client, p)] == ["booked"]
    r = await client.post(f"{API}/matches/{match['id']}/withdraw", headers=p.h, json={"reason": "Unwell"})
    assert r.status_code == 204, r.text
    (slot,) = await mine(client, p)
    assert slot["status"] == "paused" and slot["released"] is True


async def test_the_captains_own_place_books_their_time(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Ready Own Cap 14", "batsman", NOIDA_NEAR)
    team = await make_team(client, cap, "Ready Own XI 14", at=NOIDA_NEAR)
    assert (await publish(client, cap, [{"date": day(85), "bands": ["morning"]}])).status_code == 201
    await make_match(client, cap, team, start=at_ist(85, 8), hours=4, at=NOIDA_NEAR)
    assert [s["status"] for s in await mine(client, cap)] == ["booked"]


async def test_captain_list_is_ranked_explained_and_private(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Ready List Cap 15", "batsman", NOIDA)
    team = await make_team(client, cap, "Ready List XI 15", at=NOIDA)
    match = await make_match(client, cap, team, start=at_ist(86, 9), hours=3, at=NOIDA, roles={"bowler": 1})
    bowler = await make_player(client, "Ready List Bowler 15", "bowler", NOIDA_FAR)
    batter = await make_player(client, "Ready List Batter 15", "batsman", NOIDA_NEAR, secondary=["bowler"])
    keeper = await make_player(client, "Ready List Keeper 15", "wicketkeeper", NOIDA_NEAR)
    leather = await make_player(client, "Ready List Leather 15", "bowler", NOIDA_NEAR)
    for u in (bowler, batter, keeper):
        r = await publish(client, u, [{"date": day(86), "bands": ["morning"]}], max_travel_km=20)
        assert r.status_code == 201, r.text
    r = await publish(client, leather, [{"date": day(86), "bands": ["morning"]}], prefs={"ball_types": ["leather"]})
    assert r.status_code == 201

    r = await client.get(
        f"{API}/matches/{match['id']}/recommended-players", headers=cap.h, params={"radius_km": 20, "role": "bowler"}
    )
    assert r.status_code == 200, r.text
    rows = r.json()["data"]
    ids = [x["player"]["id"] for x in rows]
    assert keeper.id not in ids  # can't fill the role asked for
    assert set(ids) == {bowler.id, batter.id, leather.id}
    assert ids.index(leather.id) < ids.index(batter.id)  # a bowler nearby beats a batter who can also bowl
    assert r.json()["meta"]["ranker"] == "ready-v1"
    top = rows[0]
    assert top["reason"].startswith("Plays as bowler · about ") and "free for the whole match" in top["reason"]
    assert "said so today" in top["reason"] and "new to OneShort" in top["reason"]
    assert set(top["score_breakdown"]) == {"role", "proximity", "availability", "freshness", "reliability"}
    # privacy: a rounded distance only; no coordinates, no phone number, no email anywhere in the reply
    text = r.text
    for secret in (
        "lat",
        "lng",
        "coordinates",
        "home_location",
        "mobile_number",
        "email",
        bowler.mobile,
        leather.mobile,
    ):
        assert secret not in text, secret
    assert all(x["approx_distance_km"] * 2 == int(x["approx_distance_km"] * 2) for x in rows)

    tennis = await available(client, cap, match_id=match["id"], radius_km=20, ball_type="tennis")
    assert leather.id not in [x["player"]["id"] for x in tennis] and bowler.id in [x["player"]["id"] for x in tennis]
    # a stranger cannot use someone's private match to search; a bad id is a plain 404
    assert (await client.get(f"{API}/matches/{'0' * 24}/recommended-players", headers=cap.h)).status_code == 404
    assert (await client.get(f"{API}/matches/not-an-id/recommended-players", headers=cap.h)).status_code == 404
    assert (await client.get(f"{API}/players/available", headers=cap.h, params={"radius_km": 500})).status_code == 422
    # outside the player's own travel limit they are not listed, whatever radius the captain picks
    homebody = await make_player(client, "Ready List Homebody 15", "bowler", NOIDA_FAR)
    assert (
        await publish(client, homebody, [{"date": day(86), "bands": ["morning"]}], max_travel_km=5)
    ).status_code == 201
    wide = await available(client, cap, match_id=match["id"], radius_km=20)
    assert homebody.id not in [x["player"]["id"] for x in wide]


async def test_private_players_are_never_listed(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Ready Private Cap 16", "batsman", NOIDA)
    p = await make_player(client, "Ready Private 16", "bowler", NOIDA_NEAR)
    r = await client.put(
        f"{API}/players/me",
        headers=p.h,
        json={
            "primary_role": "bowler",
            "home_location": {"lat": NOIDA_NEAR[0], "lng": NOIDA_NEAR[1]},
            "availability_visibility": "private",
        },
    )
    assert r.status_code == 200, r.text
    assert (await publish(client, p, [{"date": day(87), "bands": ["morning"]}])).status_code == 201
    rows = await available(client, cap, start_at=iso(at_ist(87, 6)), end_at=iso(at_ist(87, 13)))
    assert p.id not in [x["player"]["id"] for x in rows]


async def test_captains_are_told_only_when_switched_on_and_never_twice(
    client: httpx.AsyncClient, container: Container
) -> None:
    cap = await make_player(client, "Ready Tell Cap 17", "batsman", NOIDA_NEAR)
    team = await make_team(client, cap, "Ready Tell XI 17", at=NOIDA_NEAR)
    match = await make_match(client, cap, team, start=at_ist(88, 9), hours=3, at=NOIDA_NEAR)
    p = await make_player(client, "Ready Tell 17", "bowler", NOIDA)
    notes = container.mongo["notifications"]
    q = {"user_id": ObjectId(cap.id), "type": "player_available"}
    assert (await publish(client, p, [{"date": day(88), "bands": ["morning"]}])).status_code == 201
    assert await notes.count_documents(q) == 0  # the switch is off by default
    container.settings.ready_notify_captains = True
    try:
        assert (await publish(client, p, [{"date": day(88), "bands": ["morning"]}])).status_code == 201
        (note,) = [n async for n in notes.find(q)]
        assert note["data"] == {"match_id": match["id"], "player_id": p.id} and "Ready Tell 17" in note["body"]
        assert (await publish(client, p, [{"date": day(88), "bands": ["morning", "afternoon"]}])).status_code == 201
        assert await notes.count_documents(q) == 1  # the same player is not announced again that day
        # a captain who muted this kind of notice gets none
        cap2 = await make_player(client, "Ready Tell Cap2 17", "batsman", NOIDA_NEAR)
        team2 = await make_team(client, cap2, "Ready Tell XI2 17", at=NOIDA_NEAR)
        await make_match(client, cap2, team2, start=at_ist(89, 9), hours=3, at=NOIDA_NEAR)
        await container.mongo["users"].update_one(
            {"_id": ObjectId(cap2.id)}, {"$set": {"notification_prefs.muted_types": ["player_available"]}}
        )
        assert (await publish(client, p, [{"date": day(89), "bands": ["morning"]}])).status_code == 201
        assert await notes.count_documents({"user_id": ObjectId(cap2.id), "type": "player_available"}) == 0
    finally:
        container.settings.ready_notify_captains = False


async def test_moving_a_match_hands_the_old_time_back_and_books_the_new_one(client: httpx.AsyncClient) -> None:
    p = await make_player(client, "Ready Move 18", "bowler", NOIDA)
    cap = await make_player(client, "Ready Move Cap 18", "batsman", NOIDA_NEAR)
    team = await make_team(client, cap, "Ready Move XI 18", at=NOIDA_NEAR)
    match = await make_match(client, cap, team, start=at_ist(90, 8), hours=4, at=NOIDA_NEAR)  # 8–12
    assert (await publish(client, p, [{"date": day(90), "bands": ["morning", "evening"]}])).status_code == 201
    inv = await _seat(client, cap, match, p)
    assert (await client.post(f"{API}/invitations/{inv}/accept", headers=p.h)).status_code == 200
    assert (await client.post(f"{API}/invitations/{inv}/confirm", headers=cap.h)).status_code == 200
    assert [(hours(s), s["status"]) for s in await mine(client, p)] == [((8, 12), "booked"), ((16, 20), "available")]
    r = await client.put(
        f"{API}/matches/{match['id']}",
        headers=cap.h,
        json={"start_at": iso(at_ist(90, 16)), "end_at": iso(at_ist(90, 19)), "reschedule_reason": "Ground slot moved"},
    )
    assert r.status_code == 200, r.text
    slots = await mine(client, p)
    assert [(hours(s), s["status"], s["released"]) for s in slots] == [
        ((8, 12), "paused", True),  # the morning comes back switched off: the player is asked, not assumed free
        ((16, 19), "booked", False),
        ((19, 20), "available", False),
    ]


async def test_saved_games_and_looking_for_a_team(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Home Save Cap 19", "batsman", NOIDA_NEAR)
    team = await make_team(client, cap, "Home Save XI 19", at=NOIDA_NEAR)
    match = await make_match(client, cap, team, start=at_ist(95, 9), hours=3, at=NOIDA_NEAR)
    p = await make_player(client, "Home Save 19", "bowler", NOIDA)
    other = await make_player(client, "Home Save Other 19", "bowler", NOIDA)
    window = {"radius_km": 10, "start_at": iso(at_ist(95, 0)), "starts_before": iso(at_ist(96, 0))}

    async def games(u: TestUser, **extra: Any) -> list[dict[str, Any]]:
        r = await client.post(f"{API}/discovery/teams", headers=u.h, json={**window, **extra})
        assert r.status_code == 200, r.text
        return list(r.json()["data"])

    (g,) = await games(p)
    assert g["saved"] is False and g["venue_name"] == "Jyoti Nivas College Ground"
    assert await games(p, saved_only=True) == []
    assert (await client.put(f"{API}/matches/{match['id']}/save", headers=p.h)).status_code == 204
    assert (await client.put(f"{API}/matches/{match['id']}/save", headers=p.h)).status_code == 204  # twice is fine
    assert (await games(p))[0]["saved"] is True
    assert [x["match_id"] for x in await games(p, saved_only=True)] == [match["id"]]
    assert (await games(other))[0]["saved"] is False  # a bookmark is the player's own
    m = (await client.get(f"{API}/matches/{match['id']}", headers=cap.h)).json()["data"]
    assert m["composition"]["vacancies"] == 10  # saving reserves nothing
    assert (await client.delete(f"{API}/matches/{match['id']}/save", headers=p.h)).status_code == 204
    assert (await games(p))[0]["saved"] is False
    assert (await client.put(f"{API}/matches/{'0' * 24}/save", headers=p.h)).status_code == 404
    assert (await client.put(f"{API}/matches/{match['id']}/save")).status_code == 401

    home = (await client.get(f"{API}/home", headers=p.h)).json()["data"]
    assert home["looking_for_team"] is False
    assert (await client.put(f"{API}/players/me/looking-for-team", headers=p.h, json={"on": True})).status_code == 204
    assert (await client.get(f"{API}/home", headers=p.h)).json()["data"]["looking_for_team"] is True
    r = await client.get(
        f"{API}/players/nearby", headers=cap.h, params={"lat": NOIDA[0], "lng": NOIDA[1], "radius_km": 5}
    )
    assert r.status_code == 200, r.text
    rows = {x["user"]["id"]: x for x in r.json()["data"]}
    assert rows[p.id]["looking_for_team"] is True and rows[other.id]["looking_for_team"] is False
    assert (await client.put(f"{API}/players/me/looking-for-team", json={"on": True})).status_code == 401
    prompt = (await client.get(f"{API}/availability/prompt", headers=p.h)).json()["data"]
    assert prompt["snoozed_until"] is None
    assert (await client.post(f"{API}/availability/dismiss", headers=p.h, json={"action": "later"})).status_code == 204
    assert (await client.get(f"{API}/availability/prompt", headers=p.h)).json()["data"]["snoozed_until"] is not None
