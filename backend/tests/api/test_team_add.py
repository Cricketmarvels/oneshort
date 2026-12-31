"""Captain puts players of the match's own team straight into the squad; each one is told (WhatsApp faked)."""

import httpx

from app.core.container import Container
from tests.conftest import KORAMANGALA, add_slot, future, iso, make_match, make_player, make_team, register

API = "/api/v1"


class FakeWhatsApp:
    configured = True

    def __init__(self) -> None:
        self.sent: list[tuple[str, str, list[str], str]] = []

    async def send(self, to_e164: str, body: str, params: list[str], kind: str = "invite") -> str:
        self.sent.append((to_e164, body, params, kind))
        return "sent"


async def _join(client: httpx.AsyncClient, cap: object, tid: str, p: object) -> None:
    r = await client.post(f"{API}/teams/{tid}/members", headers=cap.h, json={"user_id": p.id})  # type: ignore[attr-defined]
    assert r.status_code == 204, r.text
    assert (await client.post(f"{API}/teams/{tid}/membership/accept", headers=p.h)).status_code == 204  # type: ignore[attr-defined]


async def _list(client: httpx.AsyncClient, h: dict[str, str], mid: str) -> dict:
    r = await client.get(f"{API}/matches/{mid}/team-players", headers=h)
    assert r.status_code == 200, r.text
    return r.json()["data"]


async def _add(client: httpx.AsyncClient, h: dict[str, str], mid: str, players: list[object]) -> dict:
    r = await client.post(f"{API}/matches/{mid}/team-players", headers=h, json={"player_ids": [p.id for p in players]})  # type: ignore[attr-defined]
    assert r.status_code == 200, r.text
    return r.json()["data"]


async def _roster(client: httpx.AsyncClient, h: dict[str, str], mid: str) -> set[str]:
    data = (await client.get(f"{API}/matches/{mid}/roster", headers=h)).json()["data"]
    return {e["player"]["id"] for e in data["active"]}


async def test_captain_adds_team_players_and_each_one_is_told(client: httpx.AsyncClient, container: Container) -> None:
    cap = await make_player(client, "Add Captain", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, "Regulars XI")
    yes = await make_player(client, "Asha Pollyes", "bowler", KORAMANGALA)
    free = await make_player(client, "Bala Free", "batsman", KORAMANGALA)
    busy = await make_player(client, "Chetan Away", "bowler", KORAMANGALA)
    plain = await make_player(client, "Dipa Plain", "all_rounder", KORAMANGALA)
    stranger = await make_player(client, "Not In Team", "batsman", KORAMANGALA)
    for p in (yes, free, busy, plain):
        await _join(client, cap, tid, p)
    start = future(5, 7)
    # what the app already knows about that day: a team poll answer, a free slot, a "not available"
    poll = (
        await client.post(
            f"{API}/teams/{tid}/polls",
            headers=cap.h,
            json={"options": [{"start_at": iso(start)}, {"start_at": iso(future(6, 7))}]},
        )
    ).json()["data"]
    same_day = poll["options"][0]["id"]
    assert (
        await client.put(f"{API}/polls/{poll['id']}/vote", headers=yes.h, json={"option_ids": [same_day]})
    ).status_code == 200
    assert (
        await client.put(f"{API}/polls/{poll['id']}/vote", headers=plain.h, json={"option_ids": []})
    ).status_code == 200
    assert (await add_slot(client, free, start, hours=4)).status_code in (200, 201)
    assert (await add_slot(client, busy, start, hours=4, status="unavailable")).status_code in (200, 201)
    match = await make_match(client, cap, tid, start=start)
    mid = match["id"]

    data = await _list(client, cap.h, mid)
    assert data["open"] is True and data["places_left"] == 10  # the captain plays
    rows = {r["player"]["id"]: r for r in data["players"]}
    assert set(rows) == {yes.id, free.id, busy.id, plain.id}  # team only, not the captain who is already in
    assert [r["player"]["full_name"] for r in data["players"]][:2] == ["Asha Pollyes", "Bala Free"]  # likeliest first
    assert rows[yes.id]["poll_answer"] == "yes" and rows[plain.id]["poll_answer"] == "no"
    assert rows[free.id]["availability_state"] == "available" and rows[free.id]["poll_answer"] is None
    assert rows[busy.id]["can_add"] is False and rows[busy.id]["why_not"] == "Marked not available at this time"
    assert data["players"][-1]["player"]["id"] == busy.id
    # only the people who run the match see the list or add
    assert (await client.get(f"{API}/matches/{mid}/team-players", headers=yes.h)).status_code == 403
    r = await client.post(f"{API}/matches/{mid}/team-players", headers=yes.h, json={"player_ids": [free.id]})
    assert r.status_code == 403

    fake, original = FakeWhatsApp(), container.whatsapp
    container.whatsapp = fake  # type: ignore[assignment]
    try:
        out = await _add(client, cap.h, mid, [yes, free, busy, stranger])
    finally:
        container.whatsapp = original
    by = {r["player_id"]: r for r in out["results"]}
    assert out["added"] == 2 and out["places_left"] == 8
    assert by[yes.id]["ok"] and by[free.id]["ok"]
    assert (by[busy.id]["ok"], by[busy.id]["error_code"]) == (False, "PLAYER_UNAVAILABLE")
    assert by[busy.id]["message"] == "Marked not available at this time"
    assert (by[stranger.id]["ok"], by[stranger.id]["error_code"]) == (False, "NOT_IN_TEAM")
    assert await _roster(client, cap.h, mid) == {cap.id, yes.id, free.id}

    # each added player is told in the app, with the day, time and ground, and on WhatsApp
    for p in (yes, free):
        notes = (await client.get(f"{API}/notifications", headers=p.h)).json()["data"]
        note = next(n for n in notes if n["type"] == "match_confirmed")
        assert note["title"] == "You're in: Sunday T20"
        assert note["body"].startswith("Add Captain added you to the squad. ") and " at " in note["body"]
        seen = (await client.get(f"{API}/matches/{mid}", headers=p.h)).json()["data"]
        assert seen["viewer_relation"] == "roster"
    assert sorted(s[0] for s in fake.sent) == sorted([yes.mobile, free.mobile])
    assert all("added you to the squad" in s[1] for s in fake.sent)
    for p in (busy, stranger):
        notes = (await client.get(f"{API}/notifications", headers=p.h)).json()["data"]
        assert not any(n["type"] == "match_confirmed" for n in notes)

    # added players leave the list; adding again says so and tells nobody twice
    left = {r["player"]["id"] for r in (await _list(client, cap.h, mid))["players"]}
    assert left == {busy.id, plain.id}
    again = await _add(client, cap.h, mid, [yes])
    assert again["added"] == 0 and again["results"][0]["error_code"] == "ALREADY_IN_SQUAD"
    notes = (await client.get(f"{API}/notifications", headers=yes.h)).json()["data"]
    assert sum(n["type"] == "match_confirmed" for n in notes) == 1
    # an added player can leave like anyone else, and is offered again
    assert (await client.post(f"{API}/matches/{mid}/withdraw", headers=yes.h, json={})).status_code in (200, 204)
    assert yes.id in {r["player"]["id"] for r in (await _list(client, cap.h, mid))["players"]}


async def test_adding_settles_invitations_and_requests_and_stops_at_a_full_squad(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Full Captain", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, "Small Squad XI")
    invited = await make_player(client, "Invited Quiet", "bowler", KORAMANGALA)
    asked = await make_player(client, "Asked Already", "batsman", KORAMANGALA)
    late = await make_player(client, "One Too Many", "bowler", KORAMANGALA)
    for p in (invited, asked, late):
        await _join(client, cap, tid, p)
    start = future(8, 7)
    for p in (invited, asked, late):
        assert (await add_slot(client, p, start, hours=4)).status_code in (200, 201)
    match = await make_match(client, cap, tid, start=start, capacity=3)
    mid = match["id"]
    r = await client.post(
        f"{API}/matches/{mid}/invitations", headers=cap.h, json={"invites": [{"player_id": invited.id}]}
    )
    assert r.status_code in (200, 201), r.text
    assert r.json()["data"][0]["ok"] is True, r.text
    assert (await client.post(f"{API}/matches/{mid}/join-requests", headers=asked.h, json={})).status_code == 201
    rows = {r["player"]["id"]: r for r in (await _list(client, cap.h, mid))["players"]}
    assert (
        rows[invited.id]["asked"] == "invited" and rows[asked.id]["asked"] == "asked" and rows[late.id]["asked"] is None
    )

    out = await _add(client, cap.h, mid, [invited, asked, late])
    by = {r["player_id"]: r for r in out["results"]}
    assert out["added"] == 2 and out["places_left"] == 0
    assert by[invited.id]["ok"] and by[asked.id]["ok"]
    assert (by[late.id]["ok"], by[late.id]["message"]) == (False, "The squad is full")
    assert await _roster(client, cap.h, mid) == {cap.id, invited.id, asked.id}
    # the unanswered invitation is closed quietly: the player hears "added", not "cancelled"
    notes = (await client.get(f"{API}/notifications", headers=invited.h)).json()["data"]
    assert any(n["type"] == "match_confirmed" for n in notes)
    assert not any(n["type"] == "invitation_cancelled" for n in notes)
    invs = (await client.get(f"{API}/matches/{mid}/invitations", headers=cap.h)).json()["data"]
    live = [i for i in invs if i["player"]["id"] == invited.id and i["invitation_status"] == "confirmed"]
    assert len(live) == 1


async def test_co_captain_adds_the_team_captain_but_nobody_adds_themselves(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Owner Skipper", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, "Two Skippers XI")
    vc = await make_player(client, "Deputy Skipper", "bowler", KORAMANGALA)
    outsider = await register(client, "Nosy Captain")
    await _join(client, cap, tid, vc)
    r = await client.put(f"{API}/teams/{tid}/members/{vc.id}", headers=cap.h, json={"member_role": "admin"})
    assert r.status_code == 204, r.text
    match = await make_match(client, vc, tid)  # the co-captain set it up
    mid = match["id"]
    assert (await client.get(f"{API}/matches/{mid}/team-players", headers=outsider.h)).status_code == 403

    # the team captain runs the match too, but is not offered themselves and cannot add themselves
    assert (await _list(client, cap.h, mid))["players"] == []
    out = await _add(client, cap.h, mid, [cap])
    assert out["added"] == 0 and out["results"][0]["error_code"] == "OWN_REQUEST"
    # the co-captain sees and adds the team captain, who is told
    assert [r["player"]["id"] for r in (await _list(client, vc.h, mid))["players"]] == [cap.id]
    out = await _add(client, vc.h, mid, [cap])
    assert out["added"] == 1
    assert await _roster(client, vc.h, mid) == {cap.id, vc.id}
    notes = (await client.get(f"{API}/notifications", headers=cap.h)).json()["data"]
    assert any(n["type"] == "match_confirmed" and "Deputy Skipper added you" in n["body"] for n in notes)
