"""Captains and teammates rate a player out of 10 and the player's card moves; outsiders can't."""

from typing import Any

import httpx

from tests.api.test_career_rating import BAT
from tests.api.test_competition import SECTOR_18, player, team

API = "/api/v1"


async def seen(client: httpx.AsyncClient, viewer: Any, pid: str) -> dict[str, Any]:
    r = await client.get(f"{API}/ratings/players/{pid}", headers=viewer.h)
    assert r.status_code == 200, r.text
    return dict(r.json()["data"])


async def test_captain_and_teammate_move_the_rating(client: httpx.AsyncClient) -> None:
    cap = await player(client, "Vote Captain", "batsman", SECTOR_18)
    p = await player(client, "Vote Player", "batsman", SECTOR_18)
    mate = await player(client, "Vote Mate", "bowler", SECTOR_18)
    await team(client, cap, "Vote XI", SECTOR_18, [p, mate])
    url = f"{API}/ratings/players/{p.id}/vote"

    assert (await seen(client, cap, p.id))["card"]["overall"] is None
    await client.put(f"{API}/players/me/career", headers=p.h, json=BAT)
    own = (await seen(client, cap, p.id))["card"]
    assert own["own_numbers"] and 5.5 < own["overall"] < 10

    r = await client.put(url, headers=cap.h, json={"batting": 2})
    assert r.status_code == 200, r.text
    low = r.json()["data"]
    assert low["overall"] < own["overall"] and low["captains"] == 1 and low["teammates"] == 0

    # voting again replaces the first vote
    high = (await client.put(url, headers=cap.h, json={"batting": 10, "fielding": 7})).json()["data"]
    assert high["captains"] == 1 and high["batting"] > own["batting"] and high["fielding"] is not None

    both = (await client.put(url, headers=mate.h, json={"bowling": 4})).json()["data"]
    assert both["teammates"] == 1 and both["bowling"] is not None and both["all_rounder"] is not None

    view = await seen(client, cap, p.id)
    assert view["can_rate"] and view["my_vote"] == {"batting": 10, "bowling": None, "fielding": 7}
    assert view["card"] == both and (await seen(client, mate, p.id))["my_vote"]["batting"] is None
    home = (await client.get(f"{API}/home", headers=p.h)).json()["data"]
    assert home["rating_card"] == both
    # verified rating and ranks untouched
    assert view["verified_matches"] == 0 and view["overall"]["rating"] == 1500 and view["local_rank"] is None

    notes = (await client.get(f"{API}/notifications", headers=p.h)).json()["data"]
    mine = [n for n in notes if n["type"] == "rating_received"]
    assert len(mine) == 2 and all("Vote Captain" not in f"{n['title']} {n.get('body')}" for n in mine)

    after = (await client.delete(url, headers=cap.h)).json()["data"]
    assert after["captains"] == 0 and after["fielding"] is None


async def test_who_cannot_rate(client: httpx.AsyncClient) -> None:
    cap = await player(client, "Guard Captain", "batsman", SECTOR_18)
    p = await player(client, "Guard Player", "batsman", SECTOR_18)
    stranger = await player(client, "Guard Stranger", "batsman", SECTOR_18)
    await team(client, cap, "Guard XI", SECTOR_18, [p])
    url = f"{API}/ratings/players/{p.id}/vote"
    for who in (stranger, p):  # not connected; own rating
        assert (await client.put(url, headers=who.h, json={"batting": 10})).status_code == 403
        assert (await seen(client, who, p.id))["can_rate"] is False
    assert (await client.put(url, json={"batting": 10})).status_code == 401
    for bad in ({}, {"batting": 0}, {"batting": 11}, {"batting": 5.5}, {"overall": 10}):
        assert (await client.put(url, headers=cap.h, json=bad)).status_code == 422, bad
    await client.post(f"{API}/users/{cap.id}/block", headers=p.h)
    assert (await client.put(url, headers=cap.h, json={"batting": 1})).status_code == 403
