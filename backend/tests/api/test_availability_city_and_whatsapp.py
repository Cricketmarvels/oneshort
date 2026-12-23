"""Sharing availability without a map pin (city fallback) and the WhatsApp contact yes/no."""

import httpx

from app.core.container import Container
from app.infrastructure.integrations.places import Place
from tests.conftest import KORAMANGALA, add_slot, future, make_match, make_player, make_team, register

API = "/api/v1"


async def _city_only_player(client: httpx.AsyncClient, name: str, city: str = "Bengaluru") -> object:
    u = await register(client, name, city=city)
    r = await client.put(f"{API}/players/me", headers=u.h, json={"primary_role": "batsman", "secondary_roles": []})
    assert r.status_code == 200, r.text
    return u


async def test_slot_without_pin_uses_the_city_centre_and_remembers_it(client: httpx.AsyncClient) -> None:
    p = await _city_only_player(client, "City Only")
    r = await add_slot(client, p, future(12))  # type: ignore[arg-type]
    assert r.status_code == 201, r.text
    slot = r.json()["data"][0]
    assert round(slot["lat"], 2) == 12.97 and round(slot["lng"], 2) == 77.59
    me = (await client.get(f"{API}/players/me", headers=p.h)).json()["data"]  # type: ignore[attr-defined]
    assert me["home_location"] is not None  # saved, so "near you" lists work for them too


class _FakePlaces:
    name = "fake"
    billed = False

    async def search(self, q: str, lat: float | None, lng: float | None, country: str) -> list[Place]:
        if q == "Mysuru":
            return [
                Place(
                    source="osm",
                    place_id="1",
                    name="Mysuru",
                    address="Mysuru",
                    area="",
                    city="Mysuru",
                    lat=12.2958,
                    lng=76.6394,
                )
            ]
        return [
            Place(
                source="osm",
                place_id="2",
                name="Atlas Cycles",
                address="x",
                area="",
                city="Sonipat",
                lat=28.99,
                lng=77.01,
            )
        ]  # a fuzzy near-miss must not be used


async def test_other_cities_use_the_place_search_and_unknown_ones_ask(
    client: httpx.AsyncClient, container: Container
) -> None:
    original = container.places
    container.places = _FakePlaces()  # type: ignore[assignment]
    try:
        p = await _city_only_player(client, "Mysuru Player", city="Mysuru")
        r = await add_slot(client, p, future(12))  # type: ignore[arg-type]
        assert r.status_code == 201, r.text
        assert round(r.json()["data"][0]["lat"], 2) == 12.30
        q = await _city_only_player(client, "Nowhere Player", city="Atlantis Test Town")
        r = await add_slot(client, q, future(12))  # type: ignore[arg-type]
        assert r.status_code == 422 and r.json()["error"]["code"] == "LOCATION_REQUIRED"
    finally:
        container.places = original


async def test_whatsapp_link_only_for_players_who_said_yes(client: httpx.AsyncClient) -> None:
    captain = await make_player(client, "WA Captain", "batsman", KORAMANGALA)
    team = await make_team(client, captain, "WA Kings")
    start = future(14)
    match = await make_match(client, captain, team, start=start)
    yes = await make_player(client, "Says Yes", "bowler", KORAMANGALA)
    no = await make_player(client, "Says No", "bowler", KORAMANGALA)
    unset = await make_player(client, "Not Chosen", "bowler", KORAMANGALA)
    for p in (yes, no, unset):
        assert (await add_slot(client, p, start, hours=4)).status_code == 201
    r = await client.put(f"{API}/users/me", headers=yes.h, json={"notification_prefs": {"whatsapp_contact": True}})
    assert r.status_code == 200 and r.json()["data"]["notification_prefs"]["whatsapp_contact"] is True
    # "No" to contact must not switch off WhatsApp updates (reminders) — they are separate choices.
    r = await client.put(
        f"{API}/users/me", headers=no.h, json={"notification_prefs": {"whatsapp": True, "whatsapp_contact": False}}
    )
    assert r.json()["data"]["notification_prefs"]["whatsapp"] is True
    r = await client.post(f"{API}/discovery/players", headers=captain.h, json={"match_id": match["id"], "radius_km": 5})
    assert r.status_code == 200, r.text
    links = {d["player"]["full_name"]: d["whatsapp_url"] for d in r.json()["data"]}
    assert links["Says Yes"] and links["Says Yes"].startswith(f"https://wa.me/{yes.mobile.lstrip('+')}?text=")
    assert "WA+Captain" in links["Says Yes"] or "WA%20Captain" in links["Says Yes"]
    assert links["Says No"] is None and links["Not Chosen"] is None
    assert yes.mobile not in r.text.replace(f"wa.me/{yes.mobile.lstrip('+')}", "")  # the number itself is never shown


async def test_find_a_player_works_for_a_city_only_profile(client: httpx.AsyncClient) -> None:
    p = await _city_only_player(client, "Finder City Only")
    for km in (5, 10, 15, 20):
        r = await client.get(f"{API}/players/nearby?radius_km={km}&sort=distance", headers=p.h)  # type: ignore[attr-defined]
        assert r.status_code == 200, r.text  # was 422 "share your location" before the city fallback


async def test_no_city_uses_the_team_ground_area(client: httpx.AsyncClient, container: Container) -> None:
    from tests.conftest import make_team

    cap = await make_player(client, "Ground Captain", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, "Ground XI")  # team at Koramangala
    p = await _city_only_player(client, "No City Player")
    await container.mongo["users"].update_one({"full_name": "No City Player"}, {"$unset": {"city": ""}})
    await container.mongo["player_profiles"].update_many(
        {"city": "Bengaluru", "home_location": None}, {"$unset": {"city": ""}}
    )
    r = await client.post(f"{API}/teams/{tid}/members", headers=cap.h, json={"user_id": p.id})  # type: ignore[attr-defined]
    assert r.status_code == 204
    assert (await client.post(f"{API}/teams/{tid}/membership/accept", headers=p.h)).status_code == 204  # type: ignore[attr-defined]
    r = await client.get(f"{API}/players/nearby?radius_km=5", headers=p.h)  # type: ignore[attr-defined]
    assert r.status_code == 200, r.text
    me = (await client.get(f"{API}/players/me", headers=p.h)).json()["data"]  # type: ignore[attr-defined]
    assert round(me["home_location"]["lat"], 2) == round(KORAMANGALA[0], 2)
