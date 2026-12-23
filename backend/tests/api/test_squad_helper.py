"""A player in the squad helps fill their own match: they can search and send requests, within limits."""

from datetime import timedelta

import httpx

from tests.conftest import HSR_LAYOUT, KORAMANGALA, add_slot, future, make_match, make_player, make_team

API = "/api/v1"


async def _seat(client: httpx.AsyncClient, captain, match_id: str, p) -> None:  # type: ignore[no-untyped-def]
    r = await client.post(
        f"{API}/matches/{match_id}/invitations", headers=captain.h, json={"invites": [{"player_id": p.id}]}
    )
    iid = r.json()["data"][0]["invitation_id"]
    assert (await client.post(f"{API}/invitations/{iid}/accept", headers=p.h)).status_code == 200
    r = await client.post(f"{API}/matches/{match_id}/roster", headers=captain.h, json={"invitation_id": iid})
    assert r.status_code == 200, r.text


async def test_squad_player_finds_and_invites_within_limits(client: httpx.AsyncClient) -> None:
    captain = await make_player(client, "Helper Skipper", "all_rounder", KORAMANGALA)
    team = await make_team(client, captain, "Helper XI")
    start = future(16)
    match = await make_match(client, captain, team, start=start, capacity=4)  # captain + 3 open spots
    mid = match["id"]
    mate = await make_player(client, "Squad Mate", "batsman", KORAMANGALA)
    assert (await add_slot(client, mate, start - timedelta(hours=1), hours=5)).status_code == 201
    await _seat(client, captain, mid, mate)  # 2 open spots left
    free = []
    for i in range(3):
        p = await make_player(client, f"Free Agent {i}", "bowler", HSR_LAYOUT)
        assert (await add_slot(client, p, start - timedelta(hours=1), hours=5)).status_code == 201
        free.append(p)
    outsider = await make_player(client, "Not In Squad", "batsman", KORAMANGALA)

    # Outsiders can't search for this match; the squad player can, without WhatsApp buttons.
    body = {"match_id": mid, "radius_km": 10}
    assert (await client.post(f"{API}/discovery/players", headers=outsider.h, json=body)).status_code == 403
    r = await client.post(f"{API}/discovery/players", headers=mate.h, json=body)
    assert r.status_code == 200, r.text
    found = {d["player"]["full_name"] for d in r.json()["data"]}
    assert {"Free Agent 0", "Free Agent 1", "Free Agent 2"} <= found
    assert all(d["whatsapp_url"] is None for d in r.json()["data"])

    # Two open spots: three requests at once is too many; "plays free" is ignored for a helper.
    too_many = {"invites": [{"player_id": p.id} for p in free]}
    r = await client.post(f"{API}/matches/{mid}/invitations", headers=mate.h, json=too_many)
    assert r.status_code == 422 and r.json()["error"]["code"] == "HELPER_LIMIT"
    two = {"invites": [{"player_id": free[0].id, "contribution_type": "non_payee"}, {"player_id": free[1].id}]}
    r = await client.post(f"{API}/matches/{mid}/invitations", headers=mate.h, json=two)
    assert r.status_code == 201, r.text
    assert all(x["ok"] for x in r.json()["data"])
    r = await client.post(
        f"{API}/matches/{mid}/invitations", headers=mate.h, json={"invites": [{"player_id": free[2].id}]}
    )
    assert r.json()["error"]["code"] == "HELPER_LIMIT"  # both of their requests are still waiting

    inbox = (await client.get(f"{API}/invitations/me?box=received", headers=free[0].h)).json()["data"]
    assert inbox[0]["contribution_type"] == "payee"  # only a captain can offer a free spot
    notes = (await client.get(f"{API}/notifications", headers=free[0].h)).json()["data"]
    assert any("Squad Mate, who's playing in this match" in n["body"] for n in notes)
    told = (await client.get(f"{API}/notifications", headers=captain.h)).json()["data"]
    assert any(n["type"] == "teammate_invited" and n["title"].startswith("Squad Mate invited") for n in told)

    # The invited player accepts; the captain still confirms the seat as usual.
    iid = inbox[0]["id"]
    assert (await client.post(f"{API}/invitations/{iid}/accept", headers=free[0].h)).status_code == 200
    r = await client.post(f"{API}/matches/{mid}/roster", headers=captain.h, json={"invitation_id": iid})
    assert r.status_code == 200, r.text


async def test_outsider_cannot_invite_and_full_squad_stops_helpers(client: httpx.AsyncClient) -> None:
    captain = await make_player(client, "Full Skipper", "all_rounder", KORAMANGALA)
    team = await make_team(client, captain, "Full XI")
    start = future(17)
    match = await make_match(client, captain, team, start=start, capacity=2)  # captain + 1
    mid = match["id"]
    mate = await make_player(client, "Last Seat", "batsman", KORAMANGALA)
    assert (await add_slot(client, mate, start - timedelta(hours=1), hours=5)).status_code == 201
    other = await make_player(client, "Wants In", "bowler", HSR_LAYOUT)
    r = await client.post(
        f"{API}/matches/{mid}/invitations", headers=other.h, json={"invites": [{"player_id": mate.id}]}
    )
    assert r.status_code == 403 and r.json()["error"]["code"] == "NOT_IN_SQUAD"
    await _seat(client, captain, mid, mate)  # squad is now full
    r = await client.post(
        f"{API}/matches/{mid}/invitations", headers=mate.h, json={"invites": [{"player_id": other.id}]}
    )
    assert r.json()["error"]["code"] == "SQUAD_FULL"
