"""Where a player plays: Ola place search (no sign-in), saved at sign-up or later, used by leaderboard filters;
and leaderboard photos come as signed links."""

import uuid
from collections.abc import Iterator

import httpx
import pytest
from bson import ObjectId

from app.core.container import Container
from app.infrastructure.integrations.places import Place
from tests.api.test_accounts import form
from tests.api.test_career_rating import BAT
from tests.api.test_competition import player
from tests.api.test_leaderboard_estimated import BOWL

API = "/api/v1"


class FakePlaces:
    name = "ola"
    billed = False

    def __init__(self) -> None:
        self.calls = 0

    async def search(self, q: str, lat: float | None, lng: float | None, country: str) -> list[Place]:
        self.calls += 1
        rows = [
            ("Noida", "Uttar Pradesh", "Uttar Pradesh", "Noida, Uttar Pradesh, India", 28.541, 77.385),
            ("Indirapuram", "Ghaziabad", "Uttar Pradesh", "Indirapuram, Ghaziabad, Uttar Pradesh", 28.646, 77.37),
            ("Shaurya Apartments", "Sector 62", "Noida", "Shaurya Apartments, Sector 62, Noida", 28.622, 77.372),
            ("Noida", "Uttar Pradesh", "Uttar Pradesh", "Noida, Uttar Pradesh, India", 28.541, 77.385),  # duplicate
        ]
        return [
            Place(source="ola", place_id=f"ola:{i}", name=n, area=a, city=c, address=ad, lat=la, lng=ln)
            for i, (n, a, c, ad, la, ln) in enumerate(rows)
        ]


@pytest.fixture
def places(container: Container, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakePlaces]:
    fake = FakePlaces()
    monkeypatch.setattr(container, "places", fake)
    monkeypatch.setattr(container.settings, "places_cache_hours", 0)
    yield fake


async def test_place_search_picks_the_real_city_without_sign_in(client: httpx.AsyncClient, places: FakePlaces) -> None:
    r = await client.get(f"{API}/venues/places", params={"q": f"noida {uuid.uuid4().hex[:4]}"})
    assert r.status_code == 200, r.text
    got = [(x["label"], x["city"], x["locality"]) for x in r.json()["data"]]
    assert got == [
        ("Noida", "Noida", None),
        ("Indirapuram", "Ghaziabad", "Indirapuram"),
        ("Shaurya Apartments", "Noida", "Sector 62"),
    ]
    assert (await client.get(f"{API}/venues/places", params={"q": "no"})).status_code == 422  # too short


async def test_sign_up_and_later_save_where_i_play(client: httpx.AsyncClient, container: Container) -> None:
    area = {"city": "Ghaziabad", "locality": "Indirapuram", "lat": 28.646, "lng": 77.37}
    r = await client.post(f"{API}/auth/register/email", json={**form(), "home_area": area})
    assert r.status_code == 201, r.text
    uid = ObjectId(r.json()["data"]["user"]["id"])
    assert (await container.mongo["users"].find_one({"_id": uid}))["city"] == "Ghaziabad"
    prof = await container.mongo["player_profiles"].find_one({"user_id": uid})
    assert prof["locality"] == "Indirapuram" and prof["home_location"]["coordinates"] == [77.37, 28.646]

    plain = await client.post(f"{API}/auth/register/email", json=form())  # still optional
    h = {"Authorization": f"Bearer {plain.json()['data']['access_token']}"}
    put = await client.put(f"{API}/users/me/home-area", headers=h, json={"city": "Noida", "lat": 28.54, "lng": 77.38})
    assert put.status_code == 200 and put.json()["data"]["city"] == "Noida"
    bad = await client.put(f"{API}/users/me/home-area", headers=h, json={"city": "Noida", "lat": 123, "lng": 77})
    assert bad.status_code == 422
    assert (
        await client.put(f"{API}/users/me/home-area", json={"city": "Noida", "lat": 1, "lng": 1})
    ).status_code == 401


async def test_leaderboard_filters_and_signed_photos(client: httpx.AsyncClient, container: Container) -> None:
    city = f"Filtertown{uuid.uuid4().hex[:5]}"
    centre = (26.10, 80.10)
    bat = await player(client, "Filter Batter", "batsman", centre, city=city)
    bowl = await player(client, "Filter Bowler", "bowler", centre, city=city)
    nearby = await player(client, "Lives Nearby", "batsman", (26.15, 80.12), city="Elsewhere")  # ~6 km away
    for u, answers in ((bat, BAT), (bowl, BOWL), (nearby, BAT)):
        assert (await client.put(f"{API}/players/me/career", headers=u.h, json=answers)).status_code == 200
    key = f"/uploads/profile/{uuid.uuid4().hex}.jpg"
    await container.mongo["users"].update_one({"_id": ObjectId(bat.id)}, {"$set": {"profile_image": key}})

    def names(d: dict) -> set[str]:
        return {e["user"]["full_name"] for e in d["estimated"]}

    by_name = (
        await client.get(f"{API}/players/leaderboard", headers=bat.h, params={"scope": "city", "city": city})
    ).json()
    assert names(by_name) == {"Filter Batter", "Filter Bowler"}
    picked = (
        await client.get(
            f"{API}/players/leaderboard",
            headers=bat.h,
            params={"scope": "city", "city": city, "lat": centre[0], "lng": centre[1]},
        )
    ).json()
    assert names(picked) == {"Filter Batter", "Filter Bowler", "Lives Nearby"}  # a picked city covers ~25 km
    batters = (
        await client.get(
            f"{API}/players/leaderboard", headers=bat.h, params={"scope": "city", "city": city, "role": "batsman"}
        )
    ).json()
    assert names(batters) == {"Filter Batter"}

    img = next(e for e in by_name["estimated"] if e["user"]["id"] == bat.id)["user"]["profile_image"]
    assert img.startswith(f"{API}/media/profile/") and "s=" in img and not img.startswith("/uploads/")
