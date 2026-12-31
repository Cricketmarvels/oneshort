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


async def _two_captains(client: httpx.AsyncClient, tag: str) -> tuple[object, object, str, str]:
    """A team captain, a co-captain, and a match the co-captain set up (so only the co-captain is in its squad)."""
    cap = await make_player(client, f"{tag} Team Captain", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, f"{tag} XI")
    vc = await make_player(client, f"{tag} Co Captain", "bowler", KORAMANGALA)
    assert (await client.post(f"{API}/teams/{tid}/members", headers=cap.h, json={"user_id": vc.id})).status_code == 204
    assert (await client.post(f"{API}/teams/{tid}/membership/accept", headers=vc.h)).status_code == 204
    r = await client.put(f"{API}/teams/{tid}/members/{vc.id}", headers=cap.h, json={"member_role": "admin"})
    assert r.status_code == 204, r.text
    match = await make_match(client, vc, tid)
    await client.put(f"{API}/matches/{match['id']}/status", headers=vc.h, json={"status": "published"})
    return cap, vc, tid, match["id"]


async def test_team_captain_asks_for_a_place_in_a_co_captains_match(client: httpx.AsyncClient) -> None:
    cap, vc, _tid, mid = await _two_captains(client, "Shared")
    seen = (await client.get(f"{API}/matches/{mid}", headers=cap.h)).json()["data"]
    assert seen["viewer_relation"] == "manager" and seen["can_request_place"] is True
    # whoever set the match up has nobody to ask, and is already in the squad
    own = (await client.get(f"{API}/matches/{mid}", headers=vc.h)).json()["data"]
    assert own["can_request_place"] is False
    r = await client.post(f"{API}/matches/{mid}/join-requests", headers=vc.h, json={})
    assert r.status_code == 422 and r.json()["error"]["code"] == "SELF_INVITE"

    # the team captain asks: allowed, and it waits on the co-captain, never on the one who asked
    r = await client.post(f"{API}/matches/{mid}/join-requests", headers=cap.h, json={})
    assert r.status_code in (200, 201), r.text
    inv = r.json()["data"]
    assert inv["invitation_status"] == "pending"
    assert (inv["can_confirm"], inv["can_reject"], inv["can_cancel"]) == (False, False, True)
    seen = (await client.get(f"{API}/matches/{mid}", headers=cap.h)).json()["data"]
    assert seen["can_request_place"] is False
    assert (seen["my_invitation_status"], seen["my_invitation_direction"]) == ("pending", "request")
    assert all(i["match_id"] != mid for i in await _inbox(client, cap.h))
    r = await client.post(f"{API}/requests/incoming/match/{inv['id']}/approve", headers=cap.h)
    assert r.status_code == 403 and r.json()["error"]["code"] == "OWN_REQUEST"
    r = await client.post(f"{API}/invitations/{inv['id']}/confirm", headers=cap.h)
    assert r.status_code == 403 and r.json()["error"]["code"] == "OWN_REQUEST"
    notes = (await client.get(f"{API}/notifications", headers=cap.h)).json()["data"]
    assert not any(n["type"] == "join_request" for n in notes)  # nobody is told about their own request

    # the co-captain is told, sees the card and lets them in
    notes = (await client.get(f"{API}/notifications", headers=vc.h)).json()["data"]
    assert any(n["type"] == "join_request" and "Shared Team Captain" in n["body"] for n in notes)
    card = next(i for i in await _inbox(client, vc.h) if i["match_id"] == mid)
    assert card["player_id"] == cap.id and card["in_team"] is True
    r = await client.post(f"{API}/requests/incoming/match/{card['id']}/approve", headers=vc.h)
    assert r.status_code == 200, r.text
    assert r.json()["data"] == {"kind": "match", "status": "approved", "added_to_team": False}
    roster = (await client.get(f"{API}/matches/{mid}/roster", headers=cap.h)).json()["data"]
    assert {cap.id, vc.id} <= {e["player"]["id"] for e in roster["active"]}
    # in the squad now: still runs the match, nothing left to ask
    seen = (await client.get(f"{API}/matches/{mid}", headers=cap.h)).json()["data"]
    assert seen["viewer_relation"] == "manager" and seen["can_request_place"] is False
    r = await client.post(f"{API}/matches/{mid}/join-requests", headers=cap.h, json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "ALREADY_IN_SQUAD"


async def test_captain_withdraws_own_request_and_can_ask_again(client: httpx.AsyncClient) -> None:
    cap, vc, _tid, mid = await _two_captains(client, "Rethink")
    inv = (await client.post(f"{API}/matches/{mid}/join-requests", headers=cap.h, json={})).json()["data"]
    # "reject" on your own request is the same as taking it back
    r = await client.post(f"{API}/invitations/{inv['id']}/reject", headers=cap.h, json={})
    assert r.status_code == 200 and r.json()["data"]["invitation_status"] == "cancelled", r.text
    assert all(i["match_id"] != mid for i in await _inbox(client, vc.h))
    notes = (await client.get(f"{API}/notifications", headers=vc.h)).json()["data"]
    assert any(n["type"] == "invitation_cancelled" for n in notes)  # the co-captain hears, not the one who withdrew
    notes = (await client.get(f"{API}/notifications", headers=cap.h)).json()["data"]
    assert not any(n["type"] == "invitation_cancelled" for n in notes)
    seen = (await client.get(f"{API}/matches/{mid}", headers=cap.h)).json()["data"]
    assert seen["can_request_place"] is True

    again = await client.post(f"{API}/matches/{mid}/join-requests", headers=cap.h, json={})
    assert again.status_code in (200, 201), again.text
    r = await client.post(f"{API}/invitations/{again.json()['data']['id']}/cancel", headers=cap.h, json={})
    assert r.status_code == 200 and r.json()["data"]["invitation_status"] == "cancelled"
    # the co-captain can still decline a request from the team captain
    third = (await client.post(f"{API}/matches/{mid}/join-requests", headers=cap.h, json={})).json()["data"]
    r = await client.post(f"{API}/requests/incoming/match/{third['id']}/reject", headers=vc.h)
    assert r.status_code == 200 and r.json()["data"]["status"] == "rejected"
    roster = (await client.get(f"{API}/matches/{mid}/roster", headers=vc.h)).json()["data"]
    assert cap.id not in {e["player"]["id"] for e in roster["active"]}
