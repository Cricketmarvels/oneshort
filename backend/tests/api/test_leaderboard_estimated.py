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


async def test_self_rated_list_pages_in_one_fixed_order_and_hides_private_fields(client: httpx.AsyncClient) -> None:
    """Paging never repeats or skips a rank, equal scores keep one order, and rows carry public fields only."""
    city = f"Lbpage{uuid.uuid4().hex[:6]}"
    at = (27.4100, 76.2200)
    people = [await player(client, f"Pager {i}", "batsman", at, city=city) for i in range(5)]
    for p in people:  # identical answers: five equal scores
        assert (await client.put(f"{API}/players/me/career", headers=p.h, json=BAT)).status_code == 200
    viewer = people[3]

    async def page(n: int, size: int = 2) -> dict[str, Any]:
        r = await client.get(
            f"{API}/players/leaderboard",
            headers=viewer.h,
            params={"scope": "city", "city": city, "page": n, "page_size": size},
        )
        assert r.status_code == 200, r.text
        return r.json()

    pages = [await page(n) for n in (1, 2, 3, 4)]
    rows = [e for p in pages for e in p["estimated"]]
    assert [e["rank"] for e in rows] == [1, 2, 3, 4, 5]  # no gap, no repeat, nothing after the end
    assert len({e["user"]["id"] for e in rows}) == 5
    assert len({e["score"] for e in rows}) == 1  # equal scores, still five distinct ranks
    assert all(p["estimated_total"] == 5 for p in pages)
    # the viewer's own rank is the same on every page, and matches their row
    mine = {p["estimated_me"]["rank"] for p in pages}
    assert mine == {next(e["rank"] for e in rows if e["user"]["id"] == viewer.id)}
    # the order is the same when asked again, and in one big page
    again = [e["user"]["id"] for n in (1, 2, 3) for e in (await page(n))["estimated"]]
    whole = [e["user"]["id"] for e in (await page(1, 50))["estimated"]]
    assert again == whole == [e["user"]["id"] for e in rows]
    # only public fields leave the server
    for e in rows:
        assert set(e["user"]) == {"id", "full_name", "profile_image", "city"}
        flat = str(e).lower()
        for private in ("email", "phone", "password", "token", "coordinates", "date_of_birth", "home_location"):
            assert private not in flat


async def test_deleted_and_hidden_accounts_leave_the_self_rated_list(
    client: httpx.AsyncClient, container: Container
) -> None:
    city = f"Lbgone{uuid.uuid4().hex[:6]}"
    at = (26.9100, 75.1200)
    stays = await player(client, "Stays Listed", "batsman", at, city=city)
    gone = await player(client, "Deleted Account", "batsman", at, city=city)
    hidden = await player(client, "Hidden Account", "batsman", at, city=city)
    for p in (stays, gone, hidden):
        assert (await client.put(f"{API}/players/me/career", headers=p.h, json=BAT)).status_code == 200
    await container.mongo["users"].update_one({"_id": ObjectId(gone.id)}, {"$set": {"account_status": "deleted"}})
    await container.mongo["users"].update_one({"_id": ObjectId(hidden.id)}, {"$set": {"hidden_from_rankings": True}})
    lb = (
        await client.get(f"{API}/players/leaderboard", headers=stays.h, params={"scope": "city", "city": city})
    ).json()
    assert [e["user"]["full_name"] for e in lb["estimated"]] == ["Stays Listed"]
    assert lb["estimated_total"] == 1 and lb["estimated_me"]["rank"] == 1
