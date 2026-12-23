"""Team record: the captain's earlier history plus after-match results, the pop-up list of matches waiting for a
result, and the fee-split hint that follows."""

from datetime import timedelta

import httpx
from bson import ObjectId

from app.common.types import utcnow
from app.core.container import Container
from tests.conftest import make_match, make_team, register

API = "/api/v1"


async def finished_match(client: httpx.AsyncClient, container: Container, cap, team: str, hours_ago: int = 5) -> str:  # type: ignore[no-untyped-def]
    m = await make_match(client, cap, team)
    end = utcnow() - timedelta(hours=hours_ago)
    await container.mongo["matches"].update_one(
        {"_id": ObjectId(m["id"])},
        {"$set": {"start_at": end - timedelta(hours=3), "end_at": end, "match_status": "recruiting"}},
    )
    return str(m["id"])


async def test_history_and_results_add_up(client: httpx.AsyncClient, container: Container) -> None:
    cap = await register(client, "Sameer Captain")
    team = await make_team(client, cap, "SFCC")
    r = await client.get(f"{API}/teams/{team}/record", headers=cap.h)
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["before"] is None and d["total"]["played"] == 0 and d["can_manage"] is True
    assert (await client.get(f"{API}/teams/{team}", headers=cap.h)).json()["data"]["record_set"] is False

    r = await client.put(
        f"{API}/teams/{team}/record", headers=cap.h, json={"won": 12, "lost": 6, "tied": 1, "no_result": 1}
    )
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["before"]["played"] == 20 and d["total"]["won"] == 12
    assert d["total"]["win_pct"] == round(100 * 12 / 19, 1)  # no-results left out
    assert (await client.get(f"{API}/teams/{team}", headers=cap.h)).json()["data"]["record_set"] is True

    mid = await finished_match(client, container, cap, team)
    waiting = (await client.get(f"{API}/matches/awaiting-result", headers=cap.h)).json()["data"]
    assert (
        [w["match_id"] for w in waiting] == [mid]
        and waiting[0]["team_name"] == "SFCC"
        and waiting[0]["fee_split"] == "none"
    )
    assert (await client.get(f"{API}/teams/{team}/record", headers=cap.h)).json()["data"]["awaiting"] == 1

    r = await client.put(f"{API}/matches/{mid}/result", headers=cap.h, json={"outcome": "won"})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["fee_split"] == "none"
    assert (await client.get(f"{API}/matches/awaiting-result", headers=cap.h)).json()["data"] == []
    d = (await client.get(f"{API}/teams/{team}/record", headers=cap.h)).json()["data"]
    assert d["on_oneshort"]["won"] == 1 and d["total"]["played"] == 21 and d["total"]["won"] == 13
    assert d["recent"][0]["outcome"] == "won" and d["awaiting"] == 0

    # changing their mind: the result is replaced, not added twice
    await client.put(f"{API}/matches/{mid}/result", headers=cap.h, json={"outcome": "no_result"})
    d = (await client.get(f"{API}/teams/{team}/record", headers=cap.h)).json()["data"]
    assert d["total"]["played"] == 21 and d["total"]["won"] == 12 and d["total"]["no_result"] == 2


async def test_only_managers_and_only_after_the_start(client: httpx.AsyncClient, container: Container) -> None:
    cap, other = await register(client, "Cap One"), await register(client, "Not Captain")
    team = await make_team(client, cap, "Riverside XI")
    m = await make_match(client, cap, team)  # in the future
    r = await client.put(f"{API}/matches/{m['id']}/result", headers=cap.h, json={"outcome": "won"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "MATCH_NOT_STARTED"
    mid = await finished_match(client, container, cap, team)
    assert (
        await client.put(f"{API}/matches/{mid}/result", headers=other.h, json={"outcome": "won"})
    ).status_code == 403
    assert (
        await client.put(
            f"{API}/teams/{team}/record", headers=other.h, json={"won": 1, "lost": 0, "tied": 0, "no_result": 0}
        )
    ).status_code == 403
    assert (await client.get(f"{API}/teams/{team}/record", headers=other.h)).json()["data"]["can_manage"] is False
    assert (await client.get(f"{API}/matches/awaiting-result", headers=other.h)).json()["data"] == []
    assert (
        await client.put(f"{API}/matches/{mid}/result", headers=cap.h, json={"outcome": "abandoned"})
    ).status_code == 422
    assert (
        await client.put(
            f"{API}/teams/{team}/record", headers=cap.h, json={"won": -1, "lost": 0, "tied": 0, "no_result": 0}
        )
    ).status_code == 422


async def test_old_and_cancelled_matches_are_not_asked(client: httpx.AsyncClient, container: Container) -> None:
    cap = await register(client, "Cap Two")
    team = await make_team(client, cap, "Old Boys")
    old = await finished_match(client, container, cap, team, hours_ago=24 * 40)
    gone = await finished_match(client, container, cap, team)
    await container.mongo["matches"].update_one({"_id": ObjectId(gone)}, {"$set": {"match_status": "cancelled"}})
    ids = [w["match_id"] for w in (await client.get(f"{API}/matches/awaiting-result", headers=cap.h)).json()["data"]]
    assert old not in ids and gone not in ids


async def test_a_result_closes_the_match_and_counts_the_fee_split_extras(
    client: httpx.AsyncClient, container: Container
) -> None:
    cap = await register(client, "Closing Captain")
    team = await make_team(client, cap, "Closers")
    mid = await finished_match(client, container, cap, team)
    # left "live" by the captain, two places never filled
    await container.mongo["matches"].update_one({"_id": ObjectId(mid)}, {"$set": {"match_status": "in_progress"}})
    before = (await client.get(f"{API}/matches/{mid}", headers=cap.h)).json()["data"]
    assert before["match_status"] == "in_progress"
    assert before["composition"]["vacancies"] > 0 and before["composition"]["extras"] == []

    # two guests are added on the fee split and it is shared
    assert (
        await client.post(
            f"{API}/matches/{mid}/expenses",
            headers=cap.h,
            json={"label": "Ground", "category": "ground", "amount_paise": 300_000},
        )
    ).status_code == 201
    d = await client.post(
        f"{API}/matches/{mid}/settlements",
        headers=cap.h,
        json={"extra_players": [{"name": "Guest One"}, {"name": "Guest Two"}]},
    )
    assert d.status_code in (200, 201), d.text
    assert (
        await client.post(f"{API}/settlements/{d.json()['data']['id']}/publish", headers=cap.h, json={})
    ).status_code == 200

    r = await client.put(f"{API}/matches/{mid}/result", headers=cap.h, json={"outcome": "lost"})
    assert r.status_code == 200, r.text
    m = (await client.get(f"{API}/matches/{mid}", headers=cap.h)).json()["data"]
    assert m["match_status"] == "completed"  # no longer live
    c = m["composition"]
    assert c["vacancies"] == 0  # nothing left to fill
    assert sorted(c["extras"]) == ["Guest One", "Guest Two"]
    assert c["played_total"] == c["confirmed_total"] + 2
    doc = await container.mongo["matches"].find_one({"_id": ObjectId(mid)})
    assert doc and doc["status_history"][-1]["to"] == "completed" and doc["completed_at"]
    seat = await container.mongo["match_rosters"].find_one({"match_id": ObjectId(mid), "is_active": True})
    assert seat and seat["attendance"] == "present"

    # changing the answer later still works and does not close it twice
    r = await client.put(f"{API}/matches/{mid}/result", headers=cap.h, json={"outcome": "won"})
    assert r.status_code == 200
    doc2 = await container.mongo["matches"].find_one({"_id": ObjectId(mid)})
    assert doc2 and len(doc2["status_history"]) == len(doc["status_history"])
