"""Find a Player / Find a Team (join mode)."""

from datetime import timedelta

import httpx

from tests.api.test_competition import SECTOR_18, SECTOR_62, player, setup_two_teams
from tests.conftest import add_slot, future, make_match

API = "/api/v1"
IST_OFFSET = timedelta(hours=5, minutes=30)
NEAR = f"lat={SECTOR_18[0]}&lng={SECTOR_18[1]}"


async def test_find_players_filters_and_privacy(client: httpx.AsyncClient) -> None:
    me = await player(client, "Seeker FP", "batsman", SECTOR_18)
    bowler = await player(client, "Bowler FP", "bowler", SECTOR_18)
    keeper = await player(client, "Keeper FP", "wicketkeeper", SECTOR_18)
    far = await player(client, "Far FP", "bowler", SECTOR_62)
    hidden = await player(client, "Hidden FP", "bowler", SECTOR_18)
    r = await client.put(
        f"{API}/players/me",
        headers=hidden.h,
        json={
            "primary_role": "bowler",
            "availability_visibility": "private",
            "home_location": {"lat": SECTOR_18[0], "lng": SECTOR_18[1]},
        },
    )
    assert r.status_code == 200
    await add_slot(client, bowler, future(2, 7), at=SECTOR_18)

    res = (await client.get(f"{API}/players/nearby?{NEAR}&radius_km=5&q=FP", headers=me.h)).json()["data"]
    names = {p["user"]["full_name"] for p in res}
    assert {"Bowler FP", "Keeper FP"} <= names
    assert "Seeker FP" not in names and "Hidden FP" not in names and "Far FP" not in names  # self, private, 7.5 km
    assert all(p["distance_km"] % 0.5 == 0 and "lat" not in str(p) for p in res)
    assert all(p["rating"] is None for p in res)  # unrated players are still findable
    bowlers = (await client.get(f"{API}/players/nearby?{NEAR}&radius_km=5&q=FP&role=bowler", headers=me.h)).json()[
        "data"
    ]
    assert [p["user"]["full_name"] for p in bowlers] == ["Bowler FP"]
    free = (await client.get(f"{API}/players/nearby?{NEAR}&radius_km=5&q=FP&available=true", headers=me.h)).json()[
        "data"
    ]
    assert [p["user"]["full_name"] for p in free] == ["Bowler FP"] and free[0]["available_this_week"]
    rated = (await client.get(f"{API}/players/nearby?{NEAR}&radius_km=5&q=FP&min_rating=1000", headers=me.h)).json()[
        "data"
    ]
    assert rated == []
    wide = (await client.get(f"{API}/players/nearby?{NEAR}&radius_km=10&q=FP", headers=me.h)).json()["data"]
    assert "Far FP" in {p["user"]["full_name"] for p in wide}
    del keeper, far


async def test_find_teams_to_join_shows_open_spots_and_membership(client: httpx.AsyncClient) -> None:
    s = await setup_two_teams(client, "FT")
    seeker = await player(client, "Joiner FT", "batsman", SECTOR_18)
    start = future(5, 7)
    m = await make_match(client, s["cap_b"], s["tb"], start=start, at=SECTOR_62, capacity=11)
    discover = f"{API}/teams/discover?{NEAR}&radius_km=20&purpose=join"
    # until the captain switches on "Look for players from outside" the match's open places stay private
    assert m["open_to_outside"] is False
    quiet = {e["team"]["id"]: e for e in (await client.get(f"{discover}&q=FT", headers=seeker.h)).json()["data"]}
    assert quiet[s["tb"]]["open_spots"] == 0 and quiet[s["tb"]]["next_open_match_id"] is None
    assert (await client.get(f"{discover}&recruiting=true&q=FT", headers=seeker.h)).json()["data"] == []
    r = await client.put(f"{API}/matches/{m['id']}", headers=seeker.h, json={"open_to_outside": True})
    assert r.status_code in (403, 404)  # only the people who run the match can switch it
    r = await client.put(f"{API}/matches/{m['id']}", headers=s["cap_b"].h, json={"open_to_outside": True})
    assert r.status_code == 200 and r.json()["data"]["open_to_outside"] is True
    join = (await client.get(f"{API}/teams/discover?{NEAR}&radius_km=20&purpose=join&q=FT", headers=s["a1"].h)).json()[
        "data"
    ]
    by = {e["team"]["id"]: e for e in join}
    assert s["ta"] in by and by[s["ta"]]["my_membership"] == "member"  # join mode includes my own teams, flagged
    assert by[s["tb"]]["open_spots"] > 0 and by[s["tb"]]["next_open_match_id"]
    assert by[s["tb"]]["next_open_match_at"] and by[s["tb"]]["next_open_match_format"]
    assert isinstance(by[s["tb"]]["open_roles"], dict)
    recruiting = (
        await client.get(
            f"{API}/teams/discover?{NEAR}&radius_km=20&purpose=join&recruiting=true&q=FT", headers=seeker.h
        )
    ).json()["data"]
    assert [e["team"]["id"] for e in recruiting] == [s["tb"]]
    # and off again hides it
    r = await client.put(f"{API}/matches/{m['id']}", headers=s["cap_b"].h, json={"open_to_outside": False})
    assert r.status_code == 200 and r.json()["data"]["open_to_outside"] is False
    assert (await client.get(f"{discover}&recruiting=true&q=FT", headers=seeker.h)).json()["data"] == []
    await client.put(f"{API}/matches/{m['id']}", headers=s["cap_b"].h, json={"open_to_outside": True})
    challenge = (await client.get(f"{API}/teams/discover?{NEAR}&radius_km=20&q=FT", headers=s["a1"].h)).json()["data"]
    assert s["ta"] not in {e["team"]["id"] for e in challenge}  # challenge mode still excludes own teams


async def test_a_day_search_also_finds_players_free_near_the_place(client: httpx.AsyncClient) -> None:
    """Browse players: the place given with a shared availability counts, not only the home area."""
    me = await player(client, "Seeker DS", "batsman", SECTOR_18)
    traveller = await player(client, "Traveller DS", "bowler", SECTOR_62)  # lives 7.5 km away
    private = await player(client, "Private DS", "bowler", SECTOR_62)
    r = await client.put(
        f"{API}/players/me",
        headers=private.h,
        json={
            "primary_role": "bowler",
            "availability_visibility": "private",
            "home_location": {"lat": SECTOR_62[0], "lng": SECTOR_62[1]},
        },
    )
    assert r.status_code == 200
    start = future(3, 7)
    for p in (traveller, private):
        await add_slot(client, p, start, at=SECTOR_18)  # "free near Sector 18 that morning"
    day = (start + IST_OFFSET).date().isoformat()
    url = f"{API}/players/nearby?{NEAR}&radius_km=5&q=DS"

    found = (await client.get(f"{url}&available_on={day}", headers=me.h)).json()["data"]
    assert [p["user"]["full_name"] for p in found] == ["Traveller DS"]  # the private profile stays hidden
    assert found[0]["distance_km"] <= 0.5 and found[0]["free_status"] == "available"
    assert "lat" not in str(found[0]) and "coordinates" not in str(found[0])
    assert (await client.get(f"{url}&available_on={day}&role=wicketkeeper", headers=me.h)).json()["data"] == []
    other_day = (start + IST_OFFSET + timedelta(days=2)).date().isoformat()
    assert (await client.get(f"{url}&available_on={other_day}", headers=me.h)).json()["data"] == []
    # without a day, the list is still by home area only
    assert (await client.get(url, headers=me.h)).json()["data"] == []
