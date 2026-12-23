"""Notifications people actually see: "X joined your squad" for squad-link joins (without the noise of a join
request and a team invitation), "X says they paid" for the captain, and the unread count behind the bell."""

import httpx

from tests.api.test_settlements import _publish, _squad
from tests.conftest import KORAMANGALA, make_match, make_player, make_team, register

API = "/api/v1"


async def _notes(client: httpx.AsyncClient, h: dict[str, str]) -> tuple[list[dict], int]:  # type: ignore[type-arg]
    r = (await client.get(f"{API}/notifications", headers=h, params={"page_size": 50})).json()
    return r["data"], r["meta"]["unread"]


async def test_squad_link_join_tells_the_captain_once(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Link Captain", "all_rounder", KORAMANGALA)
    team = await make_team(client, cap, "Link XI")
    match = await make_match(client, cap, team, capacity=11)
    code = (await client.post(f"{API}/matches/{match['id']}/invite-link", headers=cap.h)).json()["data"]["code"]
    before, unread0 = await _notes(client, cap.h)

    p = await make_player(client, "Ravi Joiner", "bowler", KORAMANGALA)
    j = await client.post(f"{API}/join/{code}", headers=p.h, json={})
    assert j.status_code == 200 and j.json()["data"]["status"] == "joined", j.text

    notes, unread = await _notes(client, cap.h)
    new = notes[: len(notes) - len(before)]
    assert [n["type"] for n in new] == ["squad_joined"]
    assert new[0]["title"] == "Ravi Joiner joined your squad" and "/11 in" in new[0]["body"]
    assert new[0]["data"]["match_id"] == match["id"] and unread == unread0 + 1
    # the player hears "you're in", not "you're invited to a team"
    types = [n["type"] for n in (await _notes(client, p.h))[0]]
    assert "match_confirmed" in types and "team_invitation" not in types

    # reading it brings the bell count down
    await client.post(f"{API}/notifications/{new[0]['id']}/read", headers=cap.h)
    assert (await _notes(client, cap.h))[1] == unread - 1


async def test_player_says_paid_and_captain_is_told(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 61, 3)
    st = await _publish(client, captain, match, [("Ground", 400000)])
    p = players[0]
    _, unread0 = await _notes(client, captain.h)
    r = await client.post(f"{API}/settlements/{st['id']}/payments/me/paid", headers=p.h, json={"method": "upi"})
    assert r.status_code == 200, r.text
    rec = r.json()["data"]
    assert rec["status"] == "pending" and rec["paid_claim_at"] and rec["paid_claim_method"] == "upi"
    notes, unread = await _notes(client, captain.h)
    assert notes[0]["type"] == "payment_claimed" and notes[0]["title"] == f"{p.name} says they paid ₹1,000"
    assert "by UPI" in notes[0]["body"] and notes[0]["data"]["ledger"] == match["id"] and unread == unread0 + 1
    # tapping it again straight away doesn't ping the captain twice
    await client.post(f"{API}/settlements/{st['id']}/payments/me/paid", headers=p.h, json={})
    assert (await _notes(client, captain.h))[1] == unread

    # the captain confirms: the player is told, and the claim is cleared from the record
    r = await client.post(
        f"{API}/settlements/{st['id']}/payments/{p.id}/mark-paid", headers=captain.h, json={"method": "upi"}
    )
    assert r.status_code == 200 and r.json()["data"]["paid_claim_at"] is None
    assert (await _notes(client, p.h))[0][0]["type"] == "payment_marked_paid"
    again = await client.post(f"{API}/settlements/{st['id']}/payments/me/paid", headers=p.h, json={})
    assert again.status_code == 422 and again.json()["error"]["code"] == "ALREADY_SETTLED"


async def test_only_people_in_the_split_can_say_paid(client: httpx.AsyncClient) -> None:
    captain, match, _ = await _squad(client, 62, 2)
    st = await _publish(client, captain, match, [("Ground", 200000)])
    outsider = await register(client, "Not In Split")
    r = await client.post(f"{API}/settlements/{st['id']}/payments/me/paid", headers=outsider.h, json={})
    assert r.status_code == 404
