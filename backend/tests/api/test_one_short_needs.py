"""Auto invite with more than one kind of player in a single search, against a real MongoDB replica set.

One search, several needs ("1 fast bowler and 1 keeper"): each kind is asked for, each has its own places, the
first to accept a kind closes only that kind, and the search ends when every requested place is taken.
"""

import asyncio
from datetime import timedelta
from typing import Any

import httpx
from bson import ObjectId

from app.core.container import Container
from tests.api.test_one_short import API, bowlers, invite_of, invites, key, seat_fakes, setup, squad
from tests.conftest import TestUser as User

BOWLER_AND_KEEPER = [{"role": "bowler", "role_detail": "fast", "count": 1}, {"role": "wicketkeeper", "count": 1}]


async def begin(client: httpx.AsyncClient, cap: User, match: dict[str, Any], needs: list[dict[str, Any]]) -> Any:
    body = {"match_id": match["id"], "needs": needs, "radius_km": 10, "idempotency_key": key()}
    return await client.post(f"{API}/one-short/searches", headers=cap.h, json=body)


async def preview(client: httpx.AsyncClient, cap: User, **body: Any) -> dict[str, Any]:
    r = await client.post(f"{API}/one-short/preview", headers=cap.h, json=body)
    assert r.status_code == 200, r.text
    return dict(r.json()["data"])


async def test_preview_reads_two_kinds_and_sends_nothing(client: httpx.AsyncClient, container: Container) -> None:
    cap, match, at, start = await setup(client, "Pair")
    await bowlers(client, 2, at, start, "Pair Pacer")
    await bowlers(client, 1, at, start, "Pair Keeper", role="wicketkeeper")
    d = await preview(client, cap, text="I need 1 fast bowler and 1 keeper.", match_id=match["id"])
    assert [(n["role"], n["role_detail"], n["label"], n["count"], n["eligible"]) for n in d["needs"]] == [
        ("bowler", "fast", "Fast bowler", 1, 2),
        ("wicketkeeper", None, "Wicketkeeper", 1, 1),
    ]
    assert (d["count"], d["eligible"], d["summary"]) == (2, 3, "1 fast bowler and 1 keeper")
    assert (d["role"], d["role_label"]) == ("bowler", "Fast bowler")  # older screens still get the first kind
    assert d["conflicts"] == [] and d["missing"] == [] and d["text_with_needs"] is None
    # both kinds appear in who would be asked, not five of one
    assert {c["reasons"][0].split(" · ")[0] for c in d["candidates"]} == {"Fast bowler", "Wicketkeeper"}
    assert await container.mongo["invitations"].count_documents({"match_id": ObjectId(match["id"])}) == 0
    assert await container.mongo["player_searches"].count_documents({"match_id": ObjectId(match["id"])}) == 0


async def test_preview_the_captains_list_wins_and_is_written_back(client: httpx.AsyncClient) -> None:
    cap, match, _at, _start = await setup(client, "Chips")
    # the role buttons: the list replaces what the sentence said, and the sentence is rewritten to match
    d = await preview(
        client,
        cap,
        text="Need 1 batter after 7 AM, fee ₹600.",
        match_id=match["id"],
        needs=[{"role": "batsman", "count": 1}, {"role": "bowler", "count": 2}],
    )
    assert [(n["role"], n["count"]) for n in d["needs"]] == [("batsman", 1), ("bowler", 2)]
    assert d["text_with_needs"] == "Need 1 batter and 2 bowlers after 7 AM, fee ₹600."
    assert d["draft"]["fee_paise"] == 60_000  # the fee in the sentence is still read
    # nothing typed yet: the buttons write the sentence
    d = await preview(client, cap, needs=[{"role": "wicketkeeper", "count": 1}])
    assert d["text_with_needs"] == "Need 1 keeper." and d["missing"] == ["match"]
    # a sentence that names no player is kept as typed; the list is held beside it
    d = await preview(client, cap, text="someone for sunday", match_id=match["id"], needs=[{"role": "bowler"}])
    assert d["text_with_needs"] is None and d["needs"][0]["role"] == "bowler"
    # an emptied list means nobody is chosen yet
    d = await preview(client, cap, text="Need 1 batter.", match_id=match["id"], needs=[])
    assert d["needs"] == [] and d["missing"] == ["role"] and d["text_with_needs"] == ""
    # the same kind written twice is one need
    d = await preview(client, cap, match_id=match["id"], needs=[{"role": "bowler"}, {"role": "bowler", "count": 2}])
    assert [(n["role"], n["count"]) for n in d["needs"]] == [("bowler", 3)]


async def test_more_players_than_places_is_refused_in_plain_words(
    client: httpx.AsyncClient, container: Container
) -> None:
    cap, match, at, start = await setup(client, "Tight", capacity=3)  # captain plays: 2 places left
    await bowlers(client, 2, at, start, "Tight Bowler")
    d = await preview(client, cap, text="need 2 bowlers and 1 keeper", match_id=match["id"])
    assert [(c["field"], c["blocking"], c["message"]) for c in d["conflicts"]] == [
        ("count", True, "Your squad has only 2 spots left. Please request 2 players or fewer.")
    ]
    assert d["candidates"] == []  # nobody is lined up while the request cannot go ahead
    r = await begin(client, cap, match, [{"role": "bowler", "count": 2}, {"role": "wicketkeeper", "count": 1}])
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "TOO_MANY_REQUESTED"
    assert r.json()["error"]["message"] == "Your squad has only 2 spots left. Please request 2 players or fewer."
    assert await container.mongo["player_searches"].count_documents({"match_id": ObjectId(match["id"])}) == 0
    assert await container.mongo["invitations"].count_documents({"match_id": ObjectId(match["id"])}) == 0
    await seat_fakes(container, match, 1)  # one place left now
    d = await preview(client, cap, text="need 2 bowlers", match_id=match["id"])
    assert d["conflicts"][0]["message"] == "Your squad has only 1 spot left. Please request 1 player or fewer."
    await seat_fakes(container, match, 1)
    d = await preview(client, cap, text="need a bowler", match_id=match["id"])
    assert (d["conflicts"][0]["message"], d["conflicts"][0]["blocking"]) == ("This squad is full.", True)
    assert (await begin(client, cap, match, [{"role": "bowler"}])).json()["error"]["code"] == "SQUAD_FULL"
    # a request must say who is wanted
    bad = await client.post(
        f"{API}/one-short/searches",
        headers=cap.h,
        json={"match_id": match["id"], "radius_km": 10, "idempotency_key": key()},
    )
    assert bad.status_code == 422


async def test_a_part_of_the_day_that_is_not_the_match_time_must_be_ticked(client: httpx.AsyncClient) -> None:
    cap, match, _at, _start = await setup(client, "Part")  # the match starts at 7 in the morning
    d = await preview(client, cap, text="need a bowler in the morning", match_id=match["id"])
    assert d["draft"]["day_part"] == "morning" and d["conflicts"] == []
    d = await preview(client, cap, text="need a bowler in the evening", match_id=match["id"])
    assert [(c["field"], c["confirm"]) for c in d["conflicts"]] == [("time", True)]
    assert d["conflicts"][0]["message"].startswith("You wrote evening, but the match is at ")
    d = await preview(client, cap, text="need 2 bowlers within 15 km", match_id=match["id"])
    assert d["draft"]["radius_km"] == 15 and d["radius_km"] == 10  # reported; the screen decides whether to use it


async def test_two_kinds_are_both_asked_and_each_closes_on_its_own(
    client: httpx.AsyncClient, container: Container
) -> None:
    cap, match, at, start = await setup(client, "Both")
    pacers = await bowlers(client, 4, at, start, "Both Pacer")
    keepers = await bowlers(client, 3, at, start, "Both Keeper", role="wicketkeeper")
    s = (await begin(client, cap, match, BOWLER_AND_KEEPER)).json()["data"]
    sid = s["id"]
    assert (s["requested"], s["filled"], s["invited"], s["summary"]) == (2, 0, 5, "1 fast bowler and 1 keeper")
    assert [(n["label"], n["count"], n["filled"]) for n in s["needs"]] == [
        ("Fast bowler", 1, 0),
        ("Wicketkeeper", 1, 0),
    ]
    # the first batch of five takes turns: three of one kind and two of the other, never five of one
    first = await invites(container, sid)
    by_role = sorted(i["proposed_role"] for i in first)
    assert by_role.count("bowler") in (2, 3) and by_role.count("wicketkeeper") in (2, 3)
    asked_keepers = [k for k in keepers if any(i["player_id"] == ObjectId(k.id) for i in first)]
    asked_pacers = [p for p in pacers if any(i["player_id"] == ObjectId(p.id) for i in first)]
    # each player is told which kind they were asked for
    k_inv = await invite_of(container, sid, asked_keepers[0])
    seen = (await client.get(f"{API}/one-short/invitations/{k_inv}", headers=asked_keepers[0].h)).json()["data"]
    assert (seen["role"], seen["role_label"], seen["positions_left"]) == ("wicketkeeper", "Wicketkeeper", 1)

    # a keeper accepts: the keeper place is gone, the search goes on for the bowler
    assert (await client.post(f"{API}/one-short/invitations/{k_inv}/accept", headers=asked_keepers[0].h)).json()[
        "data"
    ]["status"] == "accepted"
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["filled"], st["requested"]) == ("active", 1, 2)  # the first acceptance did not end it
    assert [(n["label"], n["filled"]) for n in st["needs"]] == [("Fast bowler", 0), ("Wicketkeeper", 1)]
    other_keeper = asked_keepers[1]
    late = await invite_of(container, sid, other_keeper)
    closed = await container.mongo["invitations"].find_one({"_id": ObjectId(late)})
    assert closed and (closed["invitation_status"], closed["cancel_reason"]) == ("cancelled", "filled")
    r = await client.post(f"{API}/one-short/invitations/{late}/accept", headers=other_keeper.h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "SPOT_FILLED"
    assert st["pending"] == len(asked_pacers)  # the bowlers are still being asked
    roster = await container.mongo["match_rosters"].find_one(
        {"match_id": ObjectId(match["id"]), "player_id": ObjectId(asked_keepers[0].id)}
    )
    assert roster and (roster["assigned_role"], roster["source"]) == ("wicketkeeper", "one_short")

    # the next batch asks only for what is still missing
    await container.mongo["player_searches"].update_one(
        {"_id": ObjectId(sid)}, {"$set": {"next_batch_at": start - timedelta(days=30)}}
    )
    from app.modules.one_short.service import OneShortService

    await OneShortService(container).dispatch(ObjectId(sid))
    second = [i for i in await invites(container, sid) if i["batch"] == 1]
    assert second and all(i["proposed_role"] == "bowler" for i in second)

    # a bowler accepts: both places are taken and the search is done
    p_inv = await invite_of(container, sid, asked_pacers[0])
    assert (
        await client.post(f"{API}/one-short/invitations/{p_inv}/accept", headers=asked_pacers[0].h)
    ).status_code == 200
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["filled"], st["pending"], st["squad_complete"]) == ("filled", 2, 0, False)
    assert [u["id"] for u in st["confirmed_players"]] and len(st["confirmed_players"]) == 2
    members = await squad(container, match)
    assert len(members) == 3 and len(set(members)) == 3
    assert not [i for i in await invites(container, sid) if i["invitation_status"] == "pending"]
    # nobody was asked twice in this search
    asked = [i["player_id"] for i in await invites(container, sid)]
    assert len(asked) == len(set(asked))


async def test_two_keepers_race_for_one_keeper_place_while_the_bowler_place_stays_open(
    client: httpx.AsyncClient, container: Container
) -> None:
    for round_ in range(3):
        cap, match, at, start = await setup(client, f"Kr{round_}")
        await bowlers(client, 1, at, start, f"Kr{round_} Pacer")
        two = await bowlers(client, 2, at, start, f"Kr{round_} Keeper", role="wicketkeeper")
        sid = (await begin(client, cap, match, BOWLER_AND_KEEPER)).json()["data"]["id"]
        ids = [await invite_of(container, sid, k) for k in two]
        got = await asyncio.gather(
            *[
                client.post(f"{API}/one-short/invitations/{i}/accept", headers=k.h)
                for i, k in zip(ids, two, strict=True)
            ]
        )
        assert sorted(r.status_code for r in got) == [200, 409], [r.text for r in got]
        st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
        # one keeper is in; the second keeper never takes the bowler's place
        assert (st["state"], st["filled"], st["pending"]) == ("active", 1, 1)
        assert [(n["label"], n["filled"]) for n in st["needs"]] == [("Fast bowler", 0), ("Wicketkeeper", 1)]
        assert len(await squad(container, match)) == 2
        doc = await container.mongo["player_searches"].find_one({"_id": ObjectId(sid)})
        assert doc and [(n["open"], n["filled"]) for n in doc["needs"]] == [(1, 0), (0, 1)]
        m = await container.mongo["matches"].find_one({"_id": ObjectId(match["id"])})
        assert m and m["confirmed_count"] == 2


async def test_the_last_seat_ends_a_two_kind_search_even_with_a_need_unfilled(
    client: httpx.AsyncClient, container: Container
) -> None:
    cap, match, at, start = await setup(client, "Seat", capacity=4)  # captain + 3 places
    pacer = (await bowlers(client, 1, at, start, "Seat Pacer"))[0]
    keeper = (await bowlers(client, 1, at, start, "Seat Keeper", role="wicketkeeper"))[0]
    sid = (await begin(client, cap, match, BOWLER_AND_KEEPER)).json()["data"]["id"]
    await seat_fakes(container, match, 2)  # two seats go another way: one seat left for two requested places
    k = await invite_of(container, sid, keeper)
    assert (await client.post(f"{API}/one-short/invitations/{k}/accept", headers=keeper.h)).status_code == 200
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["filled"], st["squad_complete"], st["pending"]) == ("filled", 1, True, 0)
    p = await invite_of(container, sid, pacer)
    r = await client.post(f"{API}/one-short/invitations/{p}/accept", headers=pacer.h)
    assert r.status_code == 409 and len(await squad(container, match)) == 4  # full at 4 of 4, never 5


async def test_a_search_started_before_this_change_still_fills(client: httpx.AsyncClient, container: Container) -> None:
    """Searches and invitations already running at deploy time have no ``needs``; they must keep working."""
    cap, match, at, start = await setup(client, "Old")
    two = await bowlers(client, 2, at, start, "Old Bowler")
    r = await client.post(
        f"{API}/one-short/searches",
        headers=cap.h,
        json={"match_id": match["id"], "role": "bowler", "count": 1, "radius_km": 10, "idempotency_key": key()},
    )
    assert r.status_code == 201, r.text
    sid = r.json()["data"]["id"]
    await container.mongo["player_searches"].update_one({"_id": ObjectId(sid)}, {"$unset": {"needs": ""}})
    await container.mongo["invitations"].update_many(
        {"search_id": ObjectId(sid)}, {"$unset": {"need": "", "role_detail": ""}}
    )
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert [(n["label"], n["count"], n["filled"]) for n in st["needs"]] == [("Bowler", 1, 0)]
    ids = [await invite_of(container, sid, p) for p in two]
    got = await asyncio.gather(
        *[client.post(f"{API}/one-short/invitations/{i}/accept", headers=p.h) for i, p in zip(ids, two, strict=True)]
    )
    assert sorted(x.status_code for x in got) == [200, 409]
    st = (await client.get(f"{API}/one-short/searches/{sid}", headers=cap.h)).json()["data"]
    assert (st["state"], st["filled"], st["needs"][0]["filled"]) == ("filled", 1, 1)
    assert len(await squad(container, match)) == 2
