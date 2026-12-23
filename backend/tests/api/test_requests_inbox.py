"""Captain's home: join requests for a match or a team, approved or rejected in one tap."""

import httpx

from tests.conftest import KORAMANGALA, make_match, make_player, make_team, register

API = "/api/v1"


async def _inbox(client: httpx.AsyncClient, h: dict[str, str]) -> list[dict]:
    r = await client.get(f"{API}/requests/incoming", headers=h)
    assert r.status_code == 200, r.text
    return r.json()["data"]


async def test_match_request_approve_adds_to_match_and_team(client: httpx.AsyncClient) -> None:
    cap = await register(client, "Inbox Captain")
    tid = await make_team(client, cap, name="Inbox XI")
    match = await make_match(client, cap, tid)
    await client.put(f"{API}/matches/{match['id']}/status", headers=cap.h, json={"status": "published"})
    p = await make_player(client, "Inbox Joiner", "batsman", KORAMANGALA)
    q = await make_player(client, "Inbox Declined", "bowler", KORAMANGALA)
    for who in (p, q):
        r = await client.post(f"{API}/matches/{match['id']}/join-requests", headers=who.h, json={})
        assert r.status_code in (200, 201), r.text

    items = await _inbox(client, cap.h)
    mine = [i for i in items if i["match_id"] == match["id"]]
    assert {i["player_name"] for i in mine} == {"Inbox Joiner", "Inbox Declined"}
    first = next(i for i in mine if i["player_id"] == p.id)
    assert first["kind"] == "match" and first["team_name"] == "Inbox XI" and first["in_team"] is False
    assert first["squad_capacity"] == 11
    # the player cannot answer their own request, nor see the captain's list
    assert (await client.post(f"{API}/requests/incoming/match/{first['id']}/approve", headers=p.h)).status_code == 403
    assert all(i["match_id"] != match["id"] for i in await _inbox(client, p.h))

    r = await client.post(f"{API}/requests/incoming/match/{first['id']}/approve", headers=cap.h)
    assert r.status_code == 200, r.text
    assert r.json()["data"] == {"kind": "match", "status": "approved", "added_to_team": True}
    roster = (await client.get(f"{API}/matches/{match['id']}/roster", headers=cap.h)).json()["data"]
    assert p.id in [e["player"]["id"] for e in roster["active"]]
    members = (await client.get(f"{API}/teams/{tid}/members", headers=cap.h)).json()["data"]
    assert any(m["user"]["id"] == p.id and m["status"] == "active" for m in members)
    notes = (await client.get(f"{API}/notifications", headers=p.h)).json()["data"]
    assert any(n["type"] == "match_confirmed" for n in notes)

    second = next(i for i in mine if i["player_id"] == q.id)
    r = await client.post(f"{API}/requests/incoming/match/{second['id']}/reject", headers=cap.h)
    assert r.status_code == 200 and r.json()["data"]["status"] == "rejected"
    roster = (await client.get(f"{API}/matches/{match['id']}/roster", headers=cap.h)).json()["data"]
    assert q.id not in [e["player"]["id"] for e in roster["active"]]

    # answered requests leave the list; answering twice is refused
    assert all(i["match_id"] != match["id"] for i in await _inbox(client, cap.h))
    again = await client.post(f"{API}/requests/incoming/match/{first['id']}/approve", headers=cap.h)
    assert again.status_code in (409, 422), again.text


async def test_team_request_approve_and_reject(client: httpx.AsyncClient) -> None:
    cap = await register(client, "Team Inbox Captain")
    tid = await make_team(client, cap, name="Team Inbox XI")
    a = await register(client, "Team Asker")
    b = await register(client, "Team Refused")
    for who in (a, b):
        assert (await client.post(f"{API}/teams/{tid}/join-requests", headers=who.h)).status_code == 204

    items = [i for i in await _inbox(client, cap.h) if i["team_id"] == tid]
    assert {(i["kind"], i["player_name"]) for i in items} == {("team", "Team Asker"), ("team", "Team Refused")}
    ra = next(i for i in items if i["player_id"] == a.id)
    rb = next(i for i in items if i["player_id"] == b.id)
    assert (await client.post(f"{API}/requests/incoming/team/{ra['id']}/approve", headers=a.h)).status_code == 403

    r = await client.post(f"{API}/requests/incoming/team/{ra['id']}/approve", headers=cap.h)
    assert r.status_code == 200 and r.json()["data"]["status"] == "approved"
    r = await client.post(f"{API}/requests/incoming/team/{rb['id']}/reject", headers=cap.h)
    assert r.status_code == 200 and r.json()["data"]["status"] == "rejected"
    members = {
        m["user"]["id"]: m["status"]
        for m in (await client.get(f"{API}/teams/{tid}/members", headers=cap.h)).json()["data"]
    }
    assert members.get(a.id) == "active" and members.get(b.id) != "active"
    assert all(i["team_id"] != tid for i in await _inbox(client, cap.h))
    assert (await client.post(f"{API}/requests/incoming/team/{ra['id']}/approve", headers=cap.h)).status_code == 404
