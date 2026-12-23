"""A player can switch on captain tools themselves, then use captain-only features."""

import httpx

from app.core.container import Container
from tests.conftest import register

API = "/api/v1"


async def test_player_turns_on_captain_tools_and_can_create_a_team(
    client: httpx.AsyncClient, container: Container
) -> None:
    p = await register(client, "Switch Player")
    me = (await client.get(f"{API}/users/me", headers=p.h)).json()["data"]
    if "captain" in me["roles"]:  # sign-up default may already grant it; strip to test the switch itself
        await container.mongo["users"].update_one({"full_name": "Switch Player"}, {"$pull": {"roles": "captain"}})

    team = {"team_name": "Switch XI", "area": "Sector 18", "city": "Noida", "location": {"lat": 28.57, "lng": 77.32}}
    r = await client.post(f"{API}/teams", json=team, headers=p.h)
    assert r.status_code == 403, r.text

    r = await client.post(f"{API}/captains/me/enable", headers=p.h)
    assert r.status_code == 200, r.text
    me = (await client.get(f"{API}/users/me", headers=p.h)).json()["data"]
    assert "captain" in me["roles"] and "player" in me["roles"]

    assert (await client.post(f"{API}/captains/me/enable", headers=p.h)).status_code == 200  # idempotent
    logs = await container.mongo["audit_logs"].count_documents({"action": "user.captain_enabled"})
    assert logs == 1

    r = await client.post(f"{API}/teams", json=team, headers=p.h)
    assert r.status_code == 201, r.text


async def test_enabling_captain_tools_needs_a_signed_in_user(client: httpx.AsyncClient) -> None:
    assert (await client.post(f"{API}/captains/me/enable")).status_code == 401
