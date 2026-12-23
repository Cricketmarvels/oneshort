"""Team polls: the captain asks which day and time to play; team players are told, answer, and see the result."""

from datetime import timedelta

import httpx

from tests.conftest import KORAMANGALA, future, iso, make_player, make_team

API = "/api/v1"


async def _join(client: httpx.AsyncClient, cap: object, tid: str, p: object) -> None:
    r = await client.post(f"{API}/teams/{tid}/members", headers=cap.h, json={"user_id": p.id})  # type: ignore[attr-defined]
    assert r.status_code == 204, r.text
    assert (await client.post(f"{API}/teams/{tid}/membership/accept", headers=p.h)).status_code == 204  # type: ignore[attr-defined]


def _options(day_a: int = 6, day_b: int = 7) -> list[dict[str, str]]:
    return [{"start_at": iso(future(day_a, 7))}, {"start_at": iso(future(day_b, 16)), "end_at": iso(future(day_b, 19))}]


async def _team_with_two(client: httpx.AsyncClient, tag: str) -> tuple[object, str, object, object]:
    cap = await make_player(client, f"Poll Captain {tag}", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, f"Poll XI {tag}")
    a = await make_player(client, f"Asha Voter {tag}", "bowler", KORAMANGALA)
    b = await make_player(client, f"Bala Voter {tag}", "batsman", KORAMANGALA)
    await _join(client, cap, tid, a)
    await _join(client, cap, tid, b)
    return cap, tid, a, b


async def test_captain_asks_team_is_told_with_a_link_and_everyone_answers(client: httpx.AsyncClient) -> None:
    cap, tid, a, b = await _team_with_two(client, "one")
    r = await client.post(f"{API}/teams/{tid}/polls", headers=cap.h, json={"options": _options()})  # type: ignore[attr-defined]
    assert r.status_code == 201, r.text
    poll = r.json()["data"]
    assert poll["question"] == "When should we play?" and poll["status"] == "open" and poll["member_count"] == 3
    assert len(poll["options"]) == 2 and poll["options"][0]["start_at"] < poll["options"][1]["start_at"]
    assert poll["link"].endswith(f"/poll/{poll['id']}") and poll["link"] in poll["share_text"]
    assert poll["whatsapp_url"].startswith("https://wa.me/?text=")
    assert [p["full_name"] for p in poll["not_voted"]] == ["Asha Voter one", "Bala Voter one", "Poll Captain one"]

    # every other member is told, with the link that opens the poll; the captain who asked is not
    for player in (a, b):
        notes = (await client.get(f"{API}/notifications", headers=player.h)).json()["data"]  # type: ignore[attr-defined]
        note = next(n for n in notes if n["type"] == "team_poll")
        assert note["title"] == "Poll XI one: When should we play?" and "Tap to answer" in note["body"]
        assert note["data"]["poll_id"] == poll["id"] and note["data"]["link"].endswith(f"/poll/{poll['id']}")
    mine = (await client.get(f"{API}/notifications", headers=cap.h)).json()["data"]  # type: ignore[attr-defined]
    assert not any(n["type"] == "team_poll" for n in mine)

    # it shows up as an open poll for the players
    open_for_a = (await client.get(f"{API}/polls", headers=a.h)).json()["data"]  # type: ignore[attr-defined]
    assert [p["id"] for p in open_for_a] == [poll["id"]] and open_for_a[0]["my_vote"] is None
    assert open_for_a[0]["not_voted"] == [] and open_for_a[0]["can_manage"] is False  # the chase list is the captain's

    first, second = (o["id"] for o in poll["options"])
    r = await client.put(f"{API}/polls/{poll['id']}/vote", headers=a.h, json={"option_ids": [first, second]})  # type: ignore[attr-defined]
    assert r.status_code == 200 and r.json()["data"]["my_vote"] == "voted"
    r = await client.put(f"{API}/polls/{poll['id']}/vote", headers=b.h, json={"option_ids": []})  # type: ignore[attr-defined]
    assert r.json()["data"]["my_vote"] == "cant_play"
    # changing an answer replaces it
    r = await client.put(f"{API}/polls/{poll['id']}/vote", headers=b.h, json={"option_ids": [second]})  # type: ignore[attr-defined]
    assert r.json()["data"]["my_vote"] == "voted"

    seen = (await client.get(f"{API}/polls/{poll['id']}", headers=cap.h)).json()["data"]  # type: ignore[attr-defined]
    assert [o["votes"] for o in seen["options"]] == [1, 2] and seen["voted_count"] == 2
    assert [v["full_name"] for v in seen["options"][1]["voters"]] == ["Asha Voter one", "Bala Voter one"]
    assert seen["cant_play"] == [] and [p["full_name"] for p in seen["not_voted"]] == ["Poll Captain one"]


async def test_only_the_teams_people_can_see_or_answer_and_only_managers_ask(client: httpx.AsyncClient) -> None:
    cap, tid, a, _ = await _team_with_two(client, "two")
    outsider = await make_player(client, "Poll Outsider", "batsman", KORAMANGALA)
    assert (await client.post(f"{API}/teams/{tid}/polls", headers=a.h, json={"options": _options()})).status_code == 403  # type: ignore[attr-defined]
    poll = (await client.post(f"{API}/teams/{tid}/polls", headers=cap.h, json={"options": _options()})).json()["data"]  # type: ignore[attr-defined]
    r = await client.get(f"{API}/polls/{poll['id']}", headers=outsider.h)
    assert r.status_code == 403 and r.json()["error"]["code"] == "NOT_TEAM_MEMBER"
    r = await client.put(f"{API}/polls/{poll['id']}/vote", headers=outsider.h, json={"option_ids": []})
    assert r.status_code == 403
    assert (await client.get(f"{API}/polls", headers=outsider.h)).json()["data"] == []
    r = await client.put(f"{API}/polls/{poll['id']}/vote", headers=a.h, json={"option_ids": ["nope"]})  # type: ignore[attr-defined]
    assert r.status_code == 422 and r.json()["error"]["code"] == "POLL_OPTION_UNKNOWN"
    assert (await client.post(f"{API}/polls/{poll['id']}/close", headers=a.h, json={})).status_code == 403  # type: ignore[attr-defined]


async def test_options_must_be_sensible(client: httpx.AsyncClient) -> None:
    cap = await make_player(client, "Poll Captain three", "batsman", KORAMANGALA)
    tid = await make_team(client, cap, "Poll XI three")
    post = lambda options: client.post(f"{API}/teams/{tid}/polls", headers=cap.h, json={"options": options})  # noqa: E731
    assert (await post([{"start_at": iso(future(6, 7))}])).status_code == 422  # one option is not a poll
    same = iso(future(6, 7))
    r = await post([{"start_at": same}, {"start_at": same}])
    assert r.status_code == 422 and r.json()["error"]["code"] == "POLL_OPTION_DUPLICATE"
    r = await post([{"start_at": iso(future(6, 7) - timedelta(days=30))}, {"start_at": iso(future(7, 7))}])
    assert r.status_code == 422 and r.json()["error"]["code"] == "POLL_OPTION_PAST"
    r = await post([{"start_at": iso(future(6, 9)), "end_at": iso(future(6, 8))}, {"start_at": iso(future(7, 7))}])
    assert r.status_code == 422 and r.json()["error"]["code"] == "POLL_OPTION_RANGE"
    for d in (8, 10, 12):
        assert (await post(_options(d, d + 1))).status_code == 201
    r = await post(_options(20, 21))
    assert r.status_code == 422 and r.json()["error"]["code"] == "POLL_LIMIT"


async def test_closing_with_a_chosen_option_tells_the_team_and_stops_answers(client: httpx.AsyncClient) -> None:
    cap, tid, a, _ = await _team_with_two(client, "four")
    poll = (await client.post(f"{API}/teams/{tid}/polls", headers=cap.h, json={"options": _options()})).json()["data"]  # type: ignore[attr-defined]
    chosen = poll["options"][1]
    r = await client.post(f"{API}/polls/{poll['id']}/close", headers=cap.h, json={"chosen_option_id": chosen["id"]})  # type: ignore[attr-defined]
    assert r.status_code == 200, r.text
    assert r.json()["data"]["status"] == "closed" and r.json()["data"]["chosen_option_id"] == chosen["id"]
    notes = (await client.get(f"{API}/notifications", headers=a.h)).json()["data"]  # type: ignore[attr-defined]
    assert any(n["type"] == "team_poll" and n["title"] == f"Poll XI four: we play {chosen['label']}" for n in notes)
    r = await client.put(f"{API}/polls/{poll['id']}/vote", headers=a.h, json={"option_ids": [chosen["id"]]})  # type: ignore[attr-defined]
    assert r.status_code == 422 and r.json()["error"]["code"] == "POLL_CLOSED"
    assert (await client.get(f"{API}/polls", headers=a.h)).json()["data"] == []  # no longer listed as open  # type: ignore[attr-defined]
    assert len((await client.get(f"{API}/polls", headers=a.h, params={"status": "all"})).json()["data"]) == 1  # type: ignore[attr-defined]
    assert (await client.post(f"{API}/polls/{poll['id']}/close", headers=cap.h, json={})).status_code == 422  # type: ignore[attr-defined]
