"""Team profile: what the page is told about the team's next match, its members and its record.

A match's places belong to the match (never the team's size); people outside the team see only matches the
captain opened to outside players, and never the ground's name; team size is the number of active members and
stays right through join, approve, a repeated approve, remove and leave; only managers change the team."""

import asyncio
from datetime import timedelta

import httpx
from bson import ObjectId

from app.common.types import utcnow
from app.core.container import Container
from tests.conftest import future, make_match, make_team, register

API = "/api/v1"


async def _team(client: httpx.AsyncClient, user, team: str) -> dict:  # type: ignore[no-untyped-def,type-arg]
    r = await client.get(f"{API}/teams/{team}", headers=user.h)
    assert r.status_code == 200, r.text
    return dict(r.json()["data"])


async def _active(client: httpx.AsyncClient, user, team: str) -> int:  # type: ignore[no-untyped-def]
    d = (await client.get(f"{API}/teams/{team}/dashboard", headers=user.h)).json()["data"]
    return sum(1 for m in d["roster"] if m["member_status"] == "active")


async def test_next_match_places_belong_to_the_match_and_outsiders_see_only_open_matches(
    client: httpx.AsyncClient,
) -> None:
    cap = await register(client, "Asha Captain")
    team = await make_team(client, cap, "Profile XI")
    mate, outsider = await register(client, "Mohan Mate"), await register(client, "Olive Outsider")
    link = (await client.post(f"{API}/teams/{team}/invite-link", headers=cap.h)).json()["data"]
    assert (await client.post(f"{API}/team-links/{link['code']}/join", headers=mate.h)).status_code == 200
    later = await make_match(client, cap, team, start=future(9), capacity=14)
    m = await make_match(client, cap, team, start=future(3), capacity=12)

    mine = (await _team(client, mate, team))["upcoming_matches"]
    assert [x["id"] for x in mine] == [m["id"], later["id"]]  # nearest first
    first = mine[0]
    # 2 people in the team, 1 seat taken in a 12-place match: the two numbers are unrelated
    assert (first["joined"], first["squad_capacity"], first["vacancies"]) == (1, 12, 11)
    assert first["venue_name"] == "Jyoti Nivas College Ground" and first["timezone"]
    assert await _active(client, cap, team) == 2

    assert (await _team(client, outsider, team))["upcoming_matches"] == []  # nothing opened to outside players
    r = await client.put(f"{API}/matches/{m['id']}", headers=cap.h, json={"open_to_outside": True})
    assert r.status_code == 200, r.text
    seen = (await _team(client, outsider, team))["upcoming_matches"]
    assert [x["id"] for x in seen] == [m["id"]]
    assert seen[0]["venue_name"] is None and seen[0]["area"] == "Koramangala"  # area only, no ground name
    assert seen[0]["open_to_outside"] is True and seen[0]["vacancies"] == 11


async def test_team_size_stays_right_through_join_approve_remove_and_leave(client: httpx.AsyncClient) -> None:
    cap = await register(client, "Bina Captain")
    team = await make_team(client, cap, "Count XI")
    a, b, c = await register(client, "Arun Ask"), await register(client, "Bala Ask"), await register(client, "Cy Link")
    for u in (a, b):
        assert (await client.post(f"{API}/teams/{team}/join-requests", headers=u.h)).status_code == 204
    # asking twice does not make a second request, and a request is not a member
    again = await client.post(f"{API}/teams/{team}/join-requests", headers=a.h)
    assert again.status_code in (204, 409, 422)
    d = (await client.get(f"{API}/teams/{team}/dashboard", headers=cap.h)).json()["data"]
    assert len(d["join_requests"]) == 2 and await _active(client, cap, team) == 1
    assert (await client.get(f"{API}/teams/{team}/dashboard", headers=a.h)).json()["data"][
        "my_membership"
    ] == "requested"

    # two approvals of the same request at once: one member, counted once
    both = await asyncio.gather(
        client.post(f"{API}/teams/{team}/join-requests/{a.id}/approve", headers=cap.h),
        client.post(f"{API}/teams/{team}/join-requests/{a.id}/approve", headers=cap.h),
    )
    assert 204 in {r.status_code for r in both}
    assert await _active(client, cap, team) == 2
    assert (await _team(client, cap, team))["member_count"] == 2
    assert (await client.post(f"{API}/teams/{team}/join-requests/{b.id}/decline", headers=cap.h)).status_code == 204
    assert await _active(client, cap, team) == 2

    link = (await client.post(f"{API}/teams/{team}/invite-link", headers=cap.h)).json()["data"]
    for _ in range(2):  # opening the link twice joins once
        assert (await client.post(f"{API}/team-links/{link['code']}/join", headers=c.h)).status_code == 200
    assert await _active(client, cap, team) == 3 and (await _team(client, cap, team))["member_count"] == 3

    # a member cannot remove someone else; the captain can; a member can leave; the captain cannot
    assert (await client.delete(f"{API}/teams/{team}/members/{a.id}", headers=c.h)).status_code == 403
    assert (await client.delete(f"{API}/teams/{team}/members/{a.id}", headers=cap.h)).status_code == 204
    assert (await client.delete(f"{API}/teams/{team}/members/{c.id}", headers=c.h)).status_code == 204
    assert (await client.delete(f"{API}/teams/{team}/members/{cap.id}", headers=cap.h)).status_code == 422
    assert await _active(client, cap, team) == 1 and (await _team(client, cap, team))["member_count"] == 1

    # a link that was turned off stays off
    assert (await client.delete(f"{API}/teams/{team}/invite-link", headers=cap.h)).status_code == 204
    assert (await client.post(f"{API}/team-links/{link['code']}/join", headers=b.h)).status_code != 200
    assert await _active(client, cap, team) == 1


async def test_only_managers_change_the_team_and_outsiders_see_no_requests(client: httpx.AsyncClient) -> None:
    cap = await register(client, "Chitra Captain")
    team = await make_team(client, cap, "Locked XI")
    member, outsider, asker = (
        await register(client, "Mani Member"),
        await register(client, "Omar Outsider"),
        await register(client, "Ravi Asks"),
    )
    link = (await client.post(f"{API}/teams/{team}/invite-link", headers=cap.h)).json()["data"]
    await client.post(f"{API}/team-links/{link['code']}/join", headers=member.h)
    await client.post(f"{API}/teams/{team}/join-requests", headers=asker.h)
    for u in (member, outsider):
        assert (await client.put(f"{API}/teams/{team}", headers=u.h, json={"team_name": "Taken"})).status_code == 403
        assert (
            await client.put(
                f"{API}/teams/{team}/record", headers=u.h, json={"won": 9, "lost": 0, "tied": 0, "no_result": 0}
            )
        ).status_code == 403
        assert (
            await client.post(f"{API}/teams/{team}/join-requests/{asker.id}/approve", headers=u.h)
        ).status_code == 403
        assert (
            await client.put(f"{API}/teams/{team}/members/{member.id}", headers=u.h, json={"member_role": "admin"})
        ).status_code == 403
        assert (await client.post(f"{API}/teams/{team}/invite-link", headers=u.h)).status_code == 403
        d = (await client.get(f"{API}/teams/{team}/dashboard", headers=u.h)).json()["data"]
        assert d["join_requests"] == [] and d["can_manage"] is False
        assert all(m["member_status"] == "active" for m in d["roster"])  # no pending people shown
    # an image that OneShort did not store is refused as a logo
    r = await client.put(f"{API}/teams/{team}", headers=cap.h, json={"logo": "https://example.com/logo.png"})
    assert r.status_code == 422
    assert (await _team(client, cap, team))["team_name"] == "Locked XI"


async def test_results_list_carries_format_and_area_and_no_matches_means_no_rate(
    client: httpx.AsyncClient, container: Container
) -> None:
    cap = await register(client, "Dev Captain")
    team = await make_team(client, cap, "Fresh XI")
    d = (await client.get(f"{API}/teams/{team}/record", headers=cap.h)).json()["data"]
    assert d["total"]["played"] == 0 and d["total"]["win_pct"] is None and d["recent"] == []

    await client.put(
        f"{API}/teams/{team}/record", headers=cap.h, json={"won": 48, "lost": 54, "tied": 0, "no_result": 0}
    )
    d = (await client.get(f"{API}/teams/{team}/record", headers=cap.h)).json()["data"]
    assert d["total"]["played"] == 102 and round(d["total"]["win_pct"]) == 47
    assert d["on_oneshort"]["played"] == 0 and d["recent"] == []  # totals never turn into match-by-match results

    m = await make_match(client, cap, team)
    end = utcnow() - timedelta(hours=5)
    await container.mongo["matches"].update_one(
        {"_id": ObjectId(m["id"])},
        {"$set": {"start_at": end - timedelta(hours=3), "end_at": end, "match_status": "recruiting"}},
    )
    assert (
        await client.put(f"{API}/matches/{m['id']}/result", headers=cap.h, json={"outcome": "no_result"})
    ).status_code == 200
    d = (await client.get(f"{API}/teams/{team}/record", headers=cap.h)).json()["data"]
    assert d["total"]["played"] == 103 and d["before"]["played"] == 102 and d["on_oneshort"]["played"] == 1
    assert round(d["total"]["win_pct"]) == 47  # a no-result does not move the win rate
    assert d["recent"][0]["format"] == "T20" and d["recent"][0]["area"] == "Koramangala"
