"""Find a game: a player picks a day and a distance; games starting that day with open spots are listed."""

from datetime import datetime, timedelta, timezone

import httpx

from tests.conftest import HSR_LAYOUT, KORAMANGALA, future, iso, make_match, make_player, make_team

API = "/api/v1"
IST = timezone(timedelta(hours=5, minutes=30))


def _day_bounds(at: datetime) -> tuple[str, str]:
    d = at.astimezone(IST).date()
    start = datetime(d.year, d.month, d.day, tzinfo=IST)
    return iso(start), iso(start + timedelta(days=1))


async def test_day_search_lists_games_starting_that_day_within_the_distance(client: httpx.AsyncClient) -> None:
    captain = await make_player(client, "Game Host 41", "all_rounder", KORAMANGALA)
    team = await make_team(client, captain, "Find A Game XI 41")
    late = future(41, 21)  # a night game that runs past midnight still counts for its start day
    night = await make_match(client, captain, team, start=late, hours=5)
    next_day = await make_match(client, captain, team, start=future(42, 7))
    player = await make_player(client, "Game Seeker 41", "batsman", HSR_LAYOUT)  # ~2.5 km away

    start, before = _day_bounds(late)
    body = {"radius_km": 5, "start_at": start, "starts_before": before, "page_size": 50}
    r = await client.post(f"{API}/discovery/teams", headers=player.h, json=body)
    assert r.status_code == 200, r.text
    ids = {o["match_id"] for o in r.json()["data"]}
    assert night["id"] in ids and next_day["id"] not in ids

    nd_start, nd_before = _day_bounds(future(42, 7))
    r = await client.post(
        f"{API}/discovery/teams",
        headers=player.h,
        json={"radius_km": 15, "start_at": nd_start, "starts_before": nd_before, "page_size": 50},
    )
    ids = {o["match_id"] for o in r.json()["data"]}
    assert next_day["id"] in ids and night["id"] not in ids


async def test_every_distance_choice_is_accepted(client: httpx.AsyncClient) -> None:
    player = await make_player(client, "Range Seeker", "batsman", HSR_LAYOUT)
    for km in (5, 10, 15, 20):
        r = await client.post(f"{API}/discovery/teams", headers=player.h, json={"radius_km": km})
        assert r.status_code == 200, (km, r.text)


async def test_find_a_player_for_a_day_lists_only_players_free_that_day(client: httpx.AsyncClient) -> None:
    from tests.conftest import add_slot

    seeker = await make_player(client, "Day Seeker 55", "batsman", KORAMANGALA)
    free = await make_player(client, "Free That Day 55", "bowler", HSR_LAYOUT)
    other_day = await make_player(client, "Free Next Day 55", "bowler", HSR_LAYOUT)
    await make_player(client, "Never Shared 55", "bowler", HSR_LAYOUT)
    start = future(55, 7)
    assert (await add_slot(client, free, start, hours=3)).status_code == 201
    assert (await add_slot(client, other_day, start + timedelta(days=1), hours=3)).status_code == 201
    day = start.astimezone(IST).date().isoformat()
    r = await client.get(
        f"{API}/players/nearby", headers=seeker.h, params={"radius_km": 10, "available_on": day, "q": "55"}
    )
    assert r.status_code == 200, r.text
    rows = r.json()["data"]
    assert [p["user"]["full_name"] for p in rows] == ["Free That Day 55"]
    assert rows[0]["free_start_at"] is not None and rows[0]["free_end_at"] is not None
    # without a day everyone nearby is still listed
    r = await client.get(f"{API}/players/nearby", headers=seeker.h, params={"radius_km": 10, "q": "55"})
    assert {p["user"]["full_name"] for p in r.json()["data"]} == {
        "Free That Day 55",
        "Free Next Day 55",
        "Never Shared 55",
    }
