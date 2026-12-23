"""Players rated from their career answers (and captain/teammate votes) show on the leaderboard in their own,
labelled list, never inside the verified ranking."""

import uuid
from typing import Any

import httpx
from bson import ObjectId

from app.core.container import Container
from tests.api.test_career_rating import BAT
from tests.api.test_competition import player
from tests.conftest import register

API = "/api/v1"
BOWL: dict[str, Any] = {
    "role": "bowler",
    "matches": 40,
    "years_playing": 4,
    "bowling": {"best_wickets": 5, "best_runs": 18, "economy": 6.5, "wickets": 70},
}


async def test_career_rated_players_listed_apart_from_verified(client: httpx.AsyncClient) -> None:
    city = f"Lbtown{uuid.uuid4().hex[:6]}"
    at = (28.5700, 77.3200)
    strong = await player(client, "Strong Career", "batsman", at, city=city)
    modest = await player(client, "Modest Career", "bowler", at, city=city)
    unrated = await player(client, "No Answers", "batsman", at, city=city)
    assert (await client.put(f"{API}/players/me/career", headers=strong.h, json=BAT)).status_code == 200
    assert (await client.put(f"{API}/players/me/career", headers=modest.h, json=BOWL)).status_code == 200

    lb = (
        await client.get(f"{API}/players/leaderboard", headers=strong.h, params={"scope": "city", "city": city})
    ).json()
    assert lb["data"] == [] and lb["meta"]["total"] == 0  # the verified ranking is untouched
    names = [e["user"]["full_name"] for e in lb["estimated"]]
    assert set(names) == {"Strong Career", "Modest Career"} and "No Answers" not in names
    assert lb["estimated_total"] == 2
    assert [e["rank"] for e in lb["estimated"]] == [1, 2]
    assert lb["estimated"][0]["score"] >= lb["estimated"][1]["score"]
    e = next(x for x in lb["estimated"] if x["user"]["id"] == strong.id)
    assert e["own_numbers"] is True and 0 < e["score"] <= 10 and e["distance_km"] is None
    assert lb["estimated_me"]["user"]["id"] == strong.id
    # the score is the same number the player's own rating card shows
    home = (await client.get(f"{API}/home", headers=strong.h)).json()["data"]
    assert home["rating_card"]["overall"] == e["score"]

    # batting board: only players with a batting number; rising needs verified matches
    bat = (
        await client.get(
            f"{API}/players/leaderboard",
            headers=unrated.h,
            params={"scope": "city", "city": city, "category": "batting"},
        )
    ).json()
    assert "Strong Career" in [x["user"]["full_name"] for x in bat["estimated"]] and bat["estimated_me"] is None
    rising = (
        await client.get(
            f"{API}/players/leaderboard", headers=strong.h, params={"scope": "city", "city": city, "category": "rising"}
        )
    ).json()
    assert rising["estimated"] == []

    # radius scopes keep working and give distances
    near = (
        await client.get(
            f"{API}/players/leaderboard", headers=strong.h, params={"scope": "5km", "lat": at[0], "lng": at[1]}
        )
    ).json()
    assert {"Strong Career", "Modest Career"} <= {x["user"]["full_name"] for x in near["estimated"]}
    assert all(x["distance_km"] is not None for x in near["estimated"] if x["user"]["id"] in (strong.id, modest.id))

    # India-wide view needs no location or city
    nowhere = await register(client, "No City", city="")
    nat = (await client.get(f"{API}/players/leaderboard", headers=nowhere.h, params={"scope": "national"})).json()
    assert {strong.id, modest.id} <= {x["user"]["id"] for x in nat["estimated"]} or nat["estimated_total"] > 30

    # removing the answers takes the player off the list
    assert (await client.delete(f"{API}/players/me/career", headers=modest.h)).status_code == 204
    lb2 = (
        await client.get(f"{API}/players/leaderboard", headers=strong.h, params={"scope": "city", "city": city})
    ).json()
    assert [x["user"]["full_name"] for x in lb2["estimated"]] == ["Strong Career"]


async def test_an_account_marked_hidden_is_left_off_the_rankings(
    client: httpx.AsyncClient, container: Container
) -> None:
    city = f"Lbtown{uuid.uuid4().hex[:6]}"
    at = (28.5700, 77.3200)
    real = await player(client, "Real Player", "batsman", at, city=city)
    guest = await player(client, "Shared Guest", "bowler", at, city=city)
    for u, body in ((real, BAT), (guest, BOWL)):
        assert (await client.put(f"{API}/players/me/career", headers=u.h, json=body)).status_code == 200
    await container.mongo["users"].update_one({"_id": ObjectId(guest.id)}, {"$set": {"hidden_from_rankings": True}})

    for viewer in (real, guest):
        lb = (
            await client.get(f"{API}/players/leaderboard", headers=viewer.h, params={"scope": "city", "city": city})
        ).json()
        assert [e["user"]["full_name"] for e in lb["estimated"]] == ["Real Player"] and lb["estimated_total"] == 1
    assert lb["estimated_me"] is None  # the hidden account has no place of its own either
