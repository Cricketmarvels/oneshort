"""Career numbers give a labelled starting rating that stays out of verified ratings and leaderboards."""

from typing import Any

import httpx
import pytest
from bson import ObjectId

from app.core.container import Container
from tests.api.test_competition import SECTOR_18, player
from tests.conftest import register

API = "/api/v1"
BAT: dict[str, Any] = {
    "role": "batsman",
    "matches": 60,
    "years_playing": 6,
    "batting": {"best_runs": 87, "best_balls": 42, "strike_rate": 138, "fours": 140, "sixes": 45},
}


async def test_saved_rated_and_shown_to_others(client: httpx.AsyncClient) -> None:
    u = await player(client, "Career Batter", "bowler", SECTOR_18)
    other = await player(client, "Career Viewer", "bowler", SECTOR_18)
    home = (await client.get(f"{API}/home", headers=u.h)).json()["data"]
    assert home["career_prompt"] is True and home["starting_rating"] is None

    r = await client.put(f"{API}/players/me/career", headers=u.h, json=BAT)
    assert r.status_code == 200, r.text
    out = r.json()["data"]
    assert out["overall"]["rating"] > 1500 and out["bowling"] is None and out["self_reported"] is True

    home = (await client.get(f"{API}/home", headers=u.h)).json()["data"]
    assert home["career_prompt"] is False and home["starting_rating"]["overall"] == out["overall"]
    me = (await client.get(f"{API}/players/me", headers=u.h)).json()["data"]
    assert me["primary_role"] == "batsman" and "bowler" in me["secondary_roles"] and me["experience_years"] == 6

    seen = (await client.get(f"{API}/ratings/players/{me['user_id']}", headers=other.h)).json()["data"]
    assert seen["starting_rating"]["career"]["batting"]["best_runs"] == 87
    # verified side untouched: still unrated and unranked
    assert seen["verified_matches"] == 0 and seen["overall"]["rating"] == 1500 and seen["local_rank"] is None
    assert home["rating"] is None and home["rank_city"] is None


async def test_editing_the_profile_keeps_it_and_delete_removes_it(client: httpx.AsyncClient) -> None:
    u = await player(client, "Career Keeper", "batsman", SECTOR_18)
    await client.put(f"{API}/players/me/career", headers=u.h, json=BAT)
    await client.put(f"{API}/players/me", headers=u.h, json={"primary_role": "batsman", "bio": "Opener"})
    assert (await client.get(f"{API}/home", headers=u.h)).json()["data"]["starting_rating"] is not None
    assert (await client.delete(f"{API}/players/me/career", headers=u.h)).status_code == 204
    home = (await client.get(f"{API}/home", headers=u.h)).json()["data"]
    assert home["starting_rating"] is None and home["career_prompt"] is True


@pytest.mark.parametrize(
    "bad",
    [
        {**BAT, "batting": {"best_runs": 100, "best_balls": 10}},
        {**BAT, "batting": {}},
        {**BAT, "batting": None},
        {**BAT, "matches": 2, "batting": {"fours": 500}},
        {**BAT, "batting": None, "bowling": {"best_wickets": 5, "wickets": 3}},
        {**BAT, "overall": 2400},
    ],
)
async def test_impossible_numbers_are_refused(client: httpx.AsyncClient, bad: dict[str, Any]) -> None:
    u = await player(client, "Career Impossible", "batsman", SECTOR_18)
    assert (await client.put(f"{API}/players/me/career", headers=u.h, json=bad)).status_code == 422


async def test_needs_sign_in_and_a_player_profile(client: httpx.AsyncClient) -> None:
    assert (await client.put(f"{API}/players/me/career", json=BAT)).status_code == 401
    u = await register(client, "Career No Profile")
    r = await client.put(f"{API}/players/me/career", headers=u.h, json=BAT)
    assert r.status_code == 404 and r.json()["error"]["code"] == "PLAYER_PROFILE_REQUIRED"


async def test_new_questions_are_asked_once_and_update_the_rating(
    client: httpx.AsyncClient, container: Container
) -> None:
    u = await player(client, "Early Rater", "batsman", SECTOR_18)
    first = (await client.put(f"{API}/players/me/career", headers=u.h, json=BAT)).json()["data"]
    assert first["new_questions"] is False and first["fielding"] is None
    # someone rated before average, fifties, hundreds and catches existed
    await container.mongo["player_profiles"].update_one(
        {"user_id": ObjectId(u.id)}, {"$unset": {"career.questions": ""}}
    )
    home = (await client.get(f"{API}/home", headers=u.h)).json()["data"]
    assert home["starting_rating"]["new_questions"] is True
    assert home["starting_rating"]["overall"] == first["overall"]  # nothing moves until they answer

    more = {**BAT, "batting": {**BAT["batting"], "average": 34.5, "fifties": 9, "hundreds": 0}, "catches": 31}
    r = await client.put(f"{API}/players/me/career", headers=u.h, json=more)
    assert r.status_code == 200, r.text
    out = r.json()["data"]
    assert out["new_questions"] is False and out["fielding"] is not None
    assert out["overall"]["rating"] > first["overall"]["rating"]
    assert out["career"]["batting"]["average"] == 34.5 and out["career"]["catches"] == 31
    home = (await client.get(f"{API}/home", headers=u.h)).json()["data"]
    assert home["starting_rating"]["new_questions"] is False

    # answering "not sure" to all of them still counts as asked
    await container.mongo["player_profiles"].update_one(
        {"user_id": ObjectId(u.id)}, {"$unset": {"career.questions": ""}}
    )
    again = (await client.put(f"{API}/players/me/career", headers=u.h, json=BAT)).json()["data"]
    assert again["new_questions"] is False and again["overall"] == first["overall"]


async def test_impossible_new_counts_are_refused(client: httpx.AsyncClient) -> None:
    u = await player(client, "Tall Tales", "batsman", SECTOR_18)
    bad = {**BAT, "batting": {**BAT["batting"], "fifties": 50, "hundreds": 20}}
    assert (await client.put(f"{API}/players/me/career", headers=u.h, json=bad)).status_code == 422
    assert (await client.put(f"{API}/players/me/career", headers=u.h, json={**BAT, "catches": 601})).status_code == 422
