"""A captain makes a team member co-captain: they can manage the team and their captain tools switch on."""

from datetime import timedelta

import httpx

from tests.conftest import KORAMANGALA, future, iso, make_player, make_team

API = "/api/v1"


async def _join(client: httpx.AsyncClient, cap: object, tid: str, p: object) -> None:
    r = await client.post(f"{API}/teams/{tid}/members", headers=cap.h, json={"user_id": p.id})  # type: ignore[attr-defined]
    assert r.status_code == 204, r.text
    assert (await client.post(f"{API}/teams/{tid}/membership/accept", headers=p.h)).status_code == 204  # type: ignore[attr-defined]


async def test_co_captain_gets_captain_tools_and_can_run_the_team(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Main Captain", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, "Delegate XI")
    vc = await make_player(client, "New Co Captain", "bowler", KORAMANGALA)
    other = await make_player(client, "Plain Member", "batsman", KORAMANGALA)
    await _join(client, cap, tid, vc)
    await _join(client, cap, tid, other)
    me = (await client.get(f"{API}/users/me", headers=vc.h)).json()["data"]
    assert "captain" not in me["roles"]
    # Before: a plain member can't create a match for the team.
    body = {
        "team_id": tid,
        "title": "Co-captain's game",
        "venue": {"name": "Ground", "address": "Hosur Rd", "area": "Koramangala", "city": "Bengaluru"},
        "location": {"lat": KORAMANGALA[0], "lng": KORAMANGALA[1]},
        "start_at": iso(future(9)),
        "end_at": iso(future(9) + timedelta(hours=3)),
        "format": "T20",
        "squad_capacity": 11,
        "estimated_expenses_paise": 300000,
    }
    assert (await client.post(f"{API}/matches", headers=vc.h, json=body)).status_code == 403

    r = await client.put(f"{API}/teams/{tid}/members/{vc.id}", headers=cap.h, json={"member_role": "admin"})
    assert r.status_code == 204, r.text
    me = (await client.get(f"{API}/users/me", headers=vc.h)).json()["data"]
    assert "captain" in me["roles"]  # Captain hub on
    team = (await client.get(f"{API}/teams/{tid}", headers=vc.h)).json()["data"]
    assert team["can_manage"] is True
    notes = (await client.get(f"{API}/notifications", headers=vc.h)).json()["data"]
    assert any(n["type"] == "team_role" and n["title"] == "You're now co-captain of Delegate XI" for n in notes)
    r = await client.post(f"{API}/matches", headers=vc.h, json=body)
    assert r.status_code == 201, r.text
    # Only the captain hands out roles.
    r = await client.put(f"{API}/teams/{tid}/members/{other.id}", headers=vc.h, json={"member_role": "admin"})
    assert r.status_code == 403
    # Back to member: they can't manage the team any more, and they're told.
    r = await client.put(f"{API}/teams/{tid}/members/{vc.id}", headers=cap.h, json={"member_role": "member"})
    assert r.status_code == 204
    team = (await client.get(f"{API}/teams/{tid}", headers=vc.h)).json()["data"]
    assert team["can_manage"] is False
    notes = (await client.get(f"{API}/notifications", headers=vc.h)).json()["data"]
    assert any(n["title"] == "You're no longer co-captain of Delegate XI" for n in notes)


async def test_invited_player_must_join_before_becoming_co_captain(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Cap Two", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, "Pending XI")
    p = await make_player(client, "Not Yet Joined", "bowler", KORAMANGALA)
    assert (await client.post(f"{API}/teams/{tid}/members", headers=cap.h, json={"user_id": p.id})).status_code == 204
    r = await client.put(f"{API}/teams/{tid}/members/{p.id}", headers=cap.h, json={"member_role": "admin"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "MEMBER_NOT_ACTIVE"
    # Invited straight in as co-captain: accepting switches their captain tools on.
    q = await make_player(client, "Invited As VC", "bowler", KORAMANGALA)
    r = await client.post(f"{API}/teams/{tid}/members", headers=cap.h, json={"user_id": q.id, "member_role": "admin"})
    assert r.status_code == 204
    assert (await client.post(f"{API}/teams/{tid}/membership/accept", headers=q.h)).status_code == 204
    assert "captain" in (await client.get(f"{API}/users/me", headers=q.h)).json()["data"]["roles"]
