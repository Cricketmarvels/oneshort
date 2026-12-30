from datetime import timedelta

import httpx

from tests.conftest import HSR_LAYOUT, KORAMANGALA, add_slot, future, make_match, make_player, make_team, register

API = "/api/v1"


async def _squad(client: httpx.AsyncClient, day: int, n: int, non_payee: int = 0):  # type: ignore[no-untyped-def]
    captain = await make_player(client, f"Fee Skip {day}", "all_rounder", KORAMANGALA)
    team = await make_team(client, captain, f"Fee XI {day}")
    start = future(day)
    match = await make_match(client, captain, team, start=start, capacity=n + 1)
    players = []
    for i in range(n):
        p = await make_player(client, f"F{day}-{i}", "batsman", HSR_LAYOUT)
        await add_slot(client, p, start - timedelta(hours=1), hours=5)
        players.append(p)
    res = (
        await client.post(
            f"{API}/matches/{match['id']}/invitations",
            headers=captain.h,
            json={
                "invites": [
                    {"player_id": p.id, "contribution_type": "non_payee" if i < non_payee else "payee"}
                    for i, p in enumerate(players)
                ]
            },
        )
    ).json()["data"]
    for p, r in zip(players, res, strict=True):
        await client.post(f"{API}/invitations/{r['invitation_id']}/accept", headers=p.h)
        assert (
            await client.post(f"{API}/invitations/{r['invitation_id']}/confirm", headers=captain.h)
        ).status_code == 200
    return captain, match, players


async def _publish(client, captain, match, expenses, **draft):  # type: ignore[no-untyped-def]
    for label, amount in expenses:
        r = await client.post(
            f"{API}/matches/{match['id']}/expenses",
            headers=captain.h,
            json={"label": label, "category": "ground", "amount_paise": amount},
        )
        assert r.status_code == 201
    r = await client.post(
        f"{API}/matches/{match['id']}/settlements",
        headers=captain.h,
        json={"payment_instructions": "UPI to skipper@okaxis", **draft},
    )
    assert r.status_code == 201, r.text
    draft_out = r.json()["data"]
    assert draft_out["settlement_status"] == "draft"
    r = await client.post(f"{API}/settlements/{draft_out['id']}/publish", headers=captain.h)
    assert r.status_code == 200, r.text
    return r.json()["data"]


async def test_fee_split_with_non_payee_and_exemption(client: httpx.AsyncClient) -> None:
    # Captain + 10 players; 1 non-payee guest, 1 exempted junior → 9 eligible.
    captain, match, players = await _squad(client, 50, 10, non_payee=1)
    st = await _publish(
        client,
        captain,
        match,
        [("Ground booking", 300000), ("Balls", 60000), ("Umpire", 90000)],
        exempt_player_ids=[players[1].id],
    )
    assert st["total_expenses_paise"] == 450000
    assert st["eligible_players"] == 9 and st["individual_contribution_paise"] == 50000
    lines = {line["player"]["id"]: line for line in st["lines"]}
    assert lines[players[0].id]["amount_paise"] == 0 and not lines[players[0].id]["eligible"]
    assert lines[players[1].id]["exempt"] is True
    dash = (await client.get(f"{API}/settlements/{st['id']}/payments", headers=captain.h)).json()["data"]
    assert dash["outstanding_paise"] == 450000 and dash["exempted_count"] == 2


async def test_mark_paid_audited_and_notified(client: httpx.AsyncClient, container) -> None:  # type: ignore[no-untyped-def]
    captain, match, players = await _squad(client, 51, 3)
    st = await _publish(client, captain, match, [("Ground", 400000)])
    p = players[0]
    r = await client.post(
        f"{API}/settlements/{st['id']}/payments/{p.id}/mark-paid",
        headers=captain.h,
        json={"method": "gpay", "remarks": "Received on GPay"},
    )
    assert r.status_code == 200
    rec = r.json()["data"]
    assert rec["status"] == "paid" and rec["method"] == "gpay" and rec["verification"] == "manual_captain_confirmed"
    assert rec["updated_by"] == captain.id and rec["history"][-1]["to_status"] == "paid"
    from bson import ObjectId

    audit = await container.mongo["audit_logs"].find_one({"entity_id": ObjectId(rec["id"]), "action": "payment.paid"})
    assert audit and audit["actor_id"] == ObjectId(captain.id)
    notes = (await client.get(f"{API}/notifications", headers=p.h)).json()["data"]
    assert any(n["type"] == "payment_marked_paid" for n in notes)
    dash = (await client.get(f"{API}/settlements/{st['id']}/payments", headers=captain.h)).json()["data"]
    assert dash["collected_paise"] == 100000 and dash["outstanding_paise"] == 300000
    # Marking paid twice is rejected; correction requires a reason.
    r = await client.post(f"{API}/settlements/{st['id']}/payments/{p.id}/mark-paid", headers=captain.h, json={})
    assert r.json()["error"]["code"] == "INVALID_PAYMENT_TRANSITION"
    r = await client.post(
        f"{API}/settlements/{st['id']}/payments/{p.id}/correct", headers=captain.h, json={"status": "pending"}
    )
    assert r.status_code == 422
    r = await client.post(
        f"{API}/settlements/{st['id']}/payments/{p.id}/correct",
        headers=captain.h,
        json={"status": "pending", "reason": "Marked the wrong player"},
    )
    assert r.json()["data"]["status"] == "pending"
    # Player dashboard
    me = (await client.get(f"{API}/settlements/me", headers=p.h)).json()["data"]
    assert me["outstanding_paise"] == 100000 and me["pending_count"] == 1
    assert me["records"][0]["team_name"] == "Fee XI 51"
    share = (await client.get(f"{API}/settlements/{st['id']}/share", headers=captain.h)).json()["data"]
    assert share["whatsapp_url"].startswith("https://wa.me/?text=") and "₹1,000" in share["text"]


async def test_player_cannot_mark_paid(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 52, 2)
    st = await _publish(client, captain, match, [("Ground", 300000)])
    a, b = players
    for who, target in ((a, a), (a, b)):
        r = await client.post(f"{API}/settlements/{st['id']}/payments/{target.id}/mark-paid", headers=who.h, json={})
        assert r.status_code == 403
    stranger = await register(client)
    r = await client.get(f"{API}/settlements/{st['id']}/payments", headers=stranger.h)
    assert r.status_code == 403
    r = await client.post(
        f"{API}/matches/{match['id']}/expenses", headers=a.h, json={"label": "x", "amount_paise": 100}
    )
    assert r.status_code == 403


async def test_dispute_and_discussion(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 53, 2)
    st = await _publish(client, captain, match, [("Ground", 300000)])
    a, b = players
    r = await client.post(f"{API}/settlements/{st['id']}/payments/{b.id}/dispute", headers=a.h, json={"reason": "x"})
    assert r.status_code == 403  # not own record
    r = await client.post(
        f"{API}/settlements/{st['id']}/payments/{a.id}/dispute",
        headers=a.h,
        json={"reason": "I paid cash at the ground"},
    )
    assert r.status_code == 200 and r.json()["data"]["status"] == "disputed"
    rec_id = r.json()["data"]["id"]
    notes = (await client.get(f"{API}/notifications", headers=captain.h)).json()["data"]
    assert any(n["type"] == "payment_dispute" for n in notes)
    r = await client.post(f"{API}/payments/{rec_id}/discussion", headers=a.h, json={"message": "Gave ₹1000 to Rahul"})
    assert r.status_code == 201
    r = await client.post(f"{API}/payments/{rec_id}/discussion", headers=captain.h, json={"message": "Confirmed"})
    thread = (await client.get(f"{API}/payments/{rec_id}/discussion", headers=a.h)).json()["data"]
    assert [m["message"] for m in thread] == ["Gave ₹1000 to Rahul", "Confirmed"]
    assert (await client.get(f"{API}/payments/{rec_id}/discussion", headers=b.h)).status_code == 404
    r = await client.post(
        f"{API}/settlements/{st['id']}/payments/{a.id}/mark-paid",
        headers=captain.h,
        json={"method": "cash", "remarks": "Resolved: cash confirmed"},
    )
    assert r.json()["data"]["status"] == "paid"


async def test_published_settlement_is_immutable_and_revision_carries_credit(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 54, 3)
    st1 = await _publish(client, captain, match, [("Ground", 400000)])  # 4 payees × ₹1000
    a = players[0]
    await client.post(f"{API}/settlements/{st1['id']}/payments/{a.id}/mark-paid", headers=captain.h, json={})
    r = await client.post(f"{API}/settlements/{st1['id']}/publish", headers=captain.h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "SETTLEMENT_IMMUTABLE"
    # Additional expense → revised settlement (v2)
    await client.post(
        f"{API}/matches/{match['id']}/expenses",
        headers=captain.h,
        json={"label": "Refreshments", "category": "refreshments", "amount_paise": 80000},
    )
    r = await client.post(
        f"{API}/matches/{match['id']}/settlements", headers=captain.h, json={"revision_reason": "Added refreshments"}
    )
    draft = r.json()["data"]
    assert draft["version"] == 2 and draft["revises_settlement_id"] == st1["id"]
    assert draft["individual_contribution_paise"] == 120000
    st2 = (await client.post(f"{API}/settlements/{draft['id']}/publish", headers=captain.h)).json()["data"]
    versions = (await client.get(f"{API}/matches/{match['id']}/settlements", headers=captain.h)).json()["data"]
    assert [(v["version"], v["settlement_status"]) for v in versions] == [(2, "published"), (1, "superseded")]
    dash = (await client.get(f"{API}/settlements/{st2['id']}/payments", headers=captain.h)).json()["data"]
    rec_a = [r for r in dash["records"] if r["player"]["id"] == a.id][0]
    assert rec_a["credited_paise"] == 100000 and rec_a["balance_paise"] == 20000 and rec_a["status"] == "pending"
    # Old version can no longer be updated
    r = await client.post(
        f"{API}/settlements/{st1['id']}/payments/{players[1].id}/mark-paid", headers=captain.h, json={}
    )
    assert r.json()["error"]["code"] == "SETTLEMENT_NOT_CURRENT"
    # Player dashboard only counts the current version
    me = (await client.get(f"{API}/settlements/me", headers=a.h)).json()["data"]
    assert me["outstanding_paise"] == 20000 and len(me["records"]) == 1


async def _join(client, captain, match, player, contribution="payee"):  # type: ignore[no-untyped-def]
    res = (
        await client.post(
            f"{API}/matches/{match['id']}/invitations",
            headers=captain.h,
            json={"invites": [{"player_id": player.id, "contribution_type": contribution}]},
        )
    ).json()["data"]
    assert (
        await client.post(f"{API}/invitations/{res[0]['invitation_id']}/accept", headers=player.h)
    ).status_code == 200
    assert (
        await client.post(f"{API}/invitations/{res[0]['invitation_id']}/confirm", headers=captain.h)
    ).status_code == 200


async def test_spend_by_team_and_month(client: httpx.AsyncClient) -> None:
    """One player, two teams: what they owe each captain, what they've spent, and when."""
    from datetime import timedelta
    from zoneinfo import ZoneInfo

    me = await make_player(client, "Spender", "batsman", HSR_LAYOUT)
    teams = []
    for day, name in ((71, "Weekend Warriors"), (72, "Office XI")):
        cap = await make_player(client, f"Skip {name}", "all_rounder", KORAMANGALA)
        team = await make_team(client, cap, name)
        start = future(day)
        match = await make_match(client, cap, team, start=start, capacity=3)
        mate = await make_player(client, f"Mate {day}", "bowler", HSR_LAYOUT)
        for p in (me, mate):
            await add_slot(client, p, start - timedelta(hours=1), hours=5)
            await _join(client, cap, match, p)
        st = await _publish(client, cap, match, [("Ground", 300000)])  # 3 payers → ₹1,000 each
        teams.append((cap, team, match, st, start))

    cap_a, team_a, _, st_a, start_a = teams[0]
    r = await client.post(
        f"{API}/settlements/{st_a['id']}/payments/{me.id}/mark-paid", headers=cap_a.h, json={"method": "cash"}
    )
    assert r.status_code == 200, r.text

    spend = (await client.get(f"{API}/settlements/me/spend", headers=me.h)).json()["data"]
    assert spend["paid_paise"] == 100000 and spend["owed_paise"] == 100000 and spend["matches"] == 2
    assert [t["team_name"] for t in spend["teams"]] == ["Weekend Warriors", "Office XI"]  # most spent first
    assert spend["teams"][0] == {
        "team_id": team_a,
        "team_name": "Weekend Warriors",
        "paid_paise": 100000,
        "owed_paise": 0,
        "matches": 1,
    }
    assert spend["teams"][1]["owed_paise"] == 100000 and spend["teams"][1]["paid_paise"] == 0
    when = start_a.astimezone(ZoneInfo("Asia/Kolkata"))
    assert spend["months"] == [
        {
            "month": when.strftime("%Y-%m"),
            "paid_paise": 100000,
            "by_team": [{"team_id": team_a, "paid_paise": 100000}],
        }
    ]
    assert when.year in spend["years"]

    # Filtering by period moves spend, never the debt.
    other_year = (await client.get(f"{API}/settlements/me/spend", headers=me.h, params={"year": when.year - 1})).json()[
        "data"
    ]
    assert other_year["paid_paise"] == 0 and other_year["matches"] == 0 and other_year["owed_paise"] == 100000
    assert other_year["months"] == [] and other_year["years"] == spend["years"]
    this_month = (
        await client.get(f"{API}/settlements/me/spend", headers=me.h, params={"year": when.year, "month": when.month})
    ).json()["data"]
    assert this_month["paid_paise"] == 100000
    r = await client.get(f"{API}/settlements/me/spend", headers=me.h, params={"month": 3})
    assert r.status_code == 422 and r.json()["error"]["code"] == "SPEND_MONTH_NEEDS_YEAR"
    # Someone who has never been in a fee split gets an empty, not an error.
    nobody = await make_player(client, "Fresh", "bowler", HSR_LAYOUT)
    empty = (await client.get(f"{API}/settlements/me/spend", headers=nobody.h)).json()["data"]
    assert empty["teams"] == [] and empty["years"] == [] and empty["owed_paise"] == 0


async def test_split_ticked_players_plus_last_minute_app_player_and_guest(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 61, 3)
    late = await make_player(client, "Late Arrival", "bowler", HSR_LAYOUT)
    mid = match["id"]
    r = await client.post(
        f"{API}/matches/{mid}/expenses",
        headers=captain.h,
        json={"label": "Ground booking", "category": "ground", "amount_paise": 100000},
    )
    assert r.status_code == 201
    ticked = [captain.id, players[0].id, players[1].id]  # players[2] didn't turn up
    body = {
        "player_ids": ticked,
        "extra_players": [{"name": "Ravi Guest"}, {"name": "Late Arrival", "user_id": late.id}],
        "payment_instructions": "UPI to skipper@okaxis",
        "upi_id": "skipper@okaxis",
    }
    r = await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json=body)
    assert r.status_code == 201, r.text
    draft = r.json()["data"]
    assert draft["eligible_players"] == 5 and draft["individual_contribution_paise"] == 20000
    lines = {line["player"]["full_name"]: line for line in draft["lines"]}
    assert players[2].id not in {line["player"]["id"] for line in draft["lines"]}
    assert lines["Ravi Guest"]["guest"] and lines["Ravi Guest"]["added"]
    assert lines["Late Arrival"]["added"] and not lines["Late Arrival"]["guest"]
    guest_id = lines["Ravi Guest"]["player"]["id"]

    # Recalculating keeps the guest's id; a guest id can't be used to pull in a real player.
    body["extra_players"] = [
        {"name": "Ravi Guest", "guest_id": guest_id},
        {"name": "Spoof", "guest_id": players[2].id},
        {"name": "Late Arrival", "user_id": late.id},
    ]
    draft = (await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json=body)).json()["data"]
    ids = {line["player"]["full_name"]: line["player"]["id"] for line in draft["lines"]}
    assert ids["Ravi Guest"] == guest_id and ids["Spoof"] != players[2].id
    body["extra_players"] = [{"name": "Dup", "user_id": players[0].id}]
    r = await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "DUPLICATE_PARTICIPANT"
    body["extra_players"] = [{"name": "Ravi Guest", "guest_id": guest_id}, {"name": "Late Arrival", "user_id": late.id}]
    draft = (await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json=body)).json()["data"]

    # The captain can share the draft in the group; players can't see a draft.
    r = await client.get(f"{API}/settlements/{draft['id']}/share", headers=captain.h)
    text = r.json()["data"]["text"]
    assert "*MATCH FEE*" in text and "₹200 each" in text and "Ravi Guest" in text and "(guest)" not in text
    assert "UPI ID: *skipper@okaxis*" in text
    assert "UPI to skipper@okaxis" in text and "Total: ₹1,000" in text
    assert (await client.get(f"{API}/settlements/{draft['id']}/share", headers=players[0].h)).status_code == 404

    st = (await client.post(f"{API}/settlements/{draft['id']}/publish", headers=captain.h)).json()["data"]
    r = await client.post(
        f"{API}/settlements/{st['id']}/payments/{guest_id}/mark-paid", headers=captain.h, json={"method": "cash"}
    )
    assert r.status_code == 200, r.text
    assert r.json()["data"]["player"]["full_name"] == "Ravi Guest" and r.json()["data"]["player_is_guest"]
    # the group message lists what everyone owes: the captain's to share, not a player's to fetch
    assert (await client.get(f"{API}/settlements/{st['id']}/share", headers=players[0].h)).status_code == 403
    text = (await client.get(f"{API}/settlements/{st['id']}/share", headers=captain.h)).json()["data"]["text"]
    assert "✅ *Paid* (1)" in text and "1. Ravi Guest: ₹200" in text and "⏳ *To pay* (4)" in text

    # The last-minute app player wasn't in the squad but can see their bill.
    assert (await client.get(f"{API}/matches/{mid}/settlements", headers=late.h)).status_code == 200
    mine = (await client.get(f"{API}/settlements/me", headers=late.h)).json()["data"]
    assert any(rec["amount_paise"] == 20000 for rec in mine["records"])


async def test_captain_home_lists_finished_matches_with_fees_to_collect(client: httpx.AsyncClient, container) -> None:  # type: ignore[no-untyped-def]
    from bson import ObjectId

    from app.common.types import utcnow

    captain, match, players = await _squad(client, 62, 2)
    mid = match["id"]
    collect = f"{API}/settlements/collect"
    assert not [f for f in (await client.get(collect, headers=captain.h)).json()["data"] if f["match_id"] == mid]

    # The match is over: the card asks the captain to split the fee.
    ended = utcnow() - timedelta(hours=2)
    await container.mongo["matches"].update_one(
        {"_id": ObjectId(mid)}, {"$set": {"start_at": ended - timedelta(hours=3), "end_at": ended}}
    )
    due = {f["match_id"]: f for f in (await client.get(collect, headers=captain.h)).json()["data"]}
    assert due[mid]["stage"] == "not_split" and due[mid]["squad_size"] == 3
    assert due[mid]["settlement_id"] is None
    assert (await client.get(collect, headers=players[0].h)).json()["data"] == []

    st = await _publish(client, captain, match, [("Ground", 90000)])
    due = {f["match_id"]: f for f in (await client.get(collect, headers=captain.h)).json()["data"]}
    assert due[mid]["stage"] == "collecting" and due[mid]["outstanding_paise"] == 90000
    assert due[mid]["pending_count"] == 3
    assert due[mid]["settlement_id"] == st["id"]  # the home card reminds everyone through this
    r = await client.post(f"{API}/settlements/{due[mid]['settlement_id']}/remind-all", headers=captain.h)
    assert r.status_code == 200 and r.json()["data"]["reminded"] == 2  # both players; never the captain

    for pid in [captain.id, *(p.id for p in players)]:
        await client.post(f"{API}/settlements/{st['id']}/payments/{pid}/mark-paid", headers=captain.h, json={})
    assert mid not in {f["match_id"] for f in (await client.get(collect, headers=captain.h)).json()["data"]}


async def test_upi_id_is_validated_and_remembered_for_the_next_split(client: httpx.AsyncClient) -> None:
    captain, match, _players = await _squad(client, 63, 1)
    mid = match["id"]
    await client.post(
        f"{API}/matches/{mid}/expenses",
        headers=captain.h,
        json={"label": "Ground", "category": "ground", "amount_paise": 50000},
    )
    for bad in ("not-a-upi", "rahul@", "@okaxis", "rahul@ok axis"):
        r = await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json={"upi_id": bad})
        assert r.status_code == 422, bad
    r = await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json={"upi_id": " 98765.43210@ybl "})
    assert r.status_code == 201 and r.json()["data"]["upi_id"] == "98765.43210@ybl"
    me = (await client.get(f"{API}/users/me", headers=captain.h)).json()["data"]
    assert me["fee_upi_id"] == "98765.43210@ybl"


async def test_upi_added_after_sharing_shows_in_group_message_and_reminders(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 64, 2)
    st = await _publish(client, captain, match, [("Ground", 60000)])  # shared before any UPI ID existed
    share = f"{API}/settlements/{st['id']}/share"
    assert "UPI ID" not in (await client.get(share, headers=captain.h)).json()["data"]["text"]

    r = await client.put(f"{API}/users/me", headers=captain.h, json={"fee_upi_id": "skip@okhdfc"})
    assert r.status_code == 200 and r.json()["data"]["fee_upi_id"] == "skip@okhdfc"
    assert (await client.put(f"{API}/users/me", headers=captain.h, json={"fee_upi_id": "nope"})).status_code == 422

    assert "UPI ID: *skip@okhdfc*" in (await client.get(share, headers=captain.h)).json()["data"]["text"]
    seen = (await client.get(f"{API}/settlements/{st['id']}/payments", headers=players[0].h)).json()["data"]
    assert seen["settlement"]["upi_id"] == "skip@okhdfc"  # the player is told where to pay on their own fee page
    r = await client.post(f"{API}/settlements/{st['id']}/payments/{players[0].id}/remind", headers=captain.h)
    text = r.json()["data"]["text"]
    assert "UPI ID: *skip@okhdfc*" in text and "₹200" in text and f"/fee?ledger={match['id']}" in text
    notes = (await client.get(f"{API}/notifications", headers=players[0].h)).json()["data"]
    assert any(n["type"] == "payment_reminder" and "skip@okhdfc" in n["body"] for n in notes)


async def test_remind_everyone_unpaid_in_one_tap(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 65, 3)
    mid = match["id"]
    await client.post(
        f"{API}/matches/{mid}/expenses",
        headers=captain.h,
        json={"label": "Ground", "category": "ground", "amount_paise": 100000},
    )
    r = await client.post(
        f"{API}/matches/{mid}/settlements",
        headers=captain.h,
        json={"extra_players": [{"name": "Anshul"}], "upi_id": "skip@okicici"},
    )
    st = (await client.post(f"{API}/settlements/{r.json()['data']['id']}/publish", headers=captain.h)).json()["data"]
    await client.post(f"{API}/settlements/{st['id']}/payments/{players[0].id}/mark-paid", headers=captain.h, json={})

    # Players can't send it.
    assert (await client.post(f"{API}/settlements/{st['id']}/remind-all", headers=players[1].h)).status_code == 403
    r = await client.post(f"{API}/settlements/{st['id']}/remind-all", headers=captain.h)
    assert r.status_code == 200, r.text
    out = r.json()["data"]
    assert out["reminded"] == 2 and out["guests"] == ["Anshul"]  # not the payer who paid, not the captain
    for p, expect in ((players[1], True), (players[2], True), (players[0], False)):
        notes = (await client.get(f"{API}/notifications", headers=p.h)).json()["data"]
        got = [n for n in notes if n["type"] == "payment_reminder"]
        assert bool(got) == expect
        if expect:
            assert "₹200" in got[0]["body"] and "skip@okicici" in got[0]["body"]
    r = await client.post(f"{API}/settlements/{st['id']}/remind-all", headers=captain.h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "REMIND_COOLDOWN"


async def test_waive_one_player_and_give_another_their_own_amount(client: httpx.AsyncClient) -> None:
    """The captain waives one player's fee and sets ₹250 for another; the other four share what is left."""
    captain, match, players = await _squad(client, 96, 5)  # 6 people, ₹3000: ₹500 each if split equally
    waived, half = players[0], players[1]
    st = await _publish(
        client,
        captain,
        match,
        [("Ground", 300000)],
        exempt_player_ids=[waived.id],
        adjustments=[{"player_id": half.id, "amount_paise": 25000}],
    )
    lines = {line["player"]["id"]: line for line in st["lines"]}
    assert lines[waived.id]["amount_paise"] == 0 and lines[waived.id]["exempt"] and not lines[waived.id]["eligible"]
    assert lines[half.id]["amount_paise"] == 25000 and lines[half.id]["adjusted"] is True
    rest = [line for pid, line in lines.items() if pid not in (waived.id, half.id)]
    assert (
        len(rest) == 4 and {line["amount_paise"] for line in rest} == {68750} and not any(x["adjusted"] for x in rest)
    )
    assert sum(line["amount_paise"] for line in st["lines"]) == 300000  # nothing lost or invented
    assert st["eligible_players"] == 5

    dash = (await client.get(f"{API}/settlements/{st['id']}/payments", headers=captain.h)).json()["data"]
    by = {r["player"]["id"]: r for r in dash["records"]}
    assert by[waived.id]["status"] == "exempted" and by[half.id]["amount_paise"] == 25000
    assert dash["outstanding_paise"] == 300000
    # the waived player is told nothing is due; the group message lists them as not paying
    mine = (await client.get(f"{API}/settlements/me", headers=waived.h)).json()["data"]
    assert mine["outstanding_paise"] == 0 and mine["pending_count"] == 0
    share = (await client.get(f"{API}/settlements/{st['id']}/share", headers=captain.h)).json()["data"]
    assert "Not paying" in share["text"] and "250" in share["text"]


async def test_own_amounts_must_fit_the_total(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 97, 2)  # 3 people, ₹900
    r = await client.post(
        f"{API}/matches/{match['id']}/expenses",
        headers=captain.h,
        json={"label": "Ground", "category": "ground", "amount_paise": 90000},
    )
    assert r.status_code == 201

    async def draft(**body):  # type: ignore[no-untyped-def]
        return await client.post(f"{API}/matches/{match['id']}/settlements", headers=captain.h, json=body)

    too_much = await draft(adjustments=[{"player_id": players[0].id, "amount_paise": 100000}])
    assert too_much.status_code == 422 and too_much.json()["error"]["code"] == "ADJUSTMENTS_EXCEED_TOTAL"
    everyone = [captain.id, players[0].id, players[1].id]
    short = await draft(adjustments=[{"player_id": pid, "amount_paise": 10000} for pid in everyone])
    assert short.status_code == 422 and short.json()["error"]["code"] == "ADJUSTMENTS_DO_NOT_COVER_TOTAL"
    nobody = await draft(exempt_player_ids=everyone)
    assert nobody.status_code == 422 and nobody.json()["error"]["code"] == "NO_ELIGIBLE_PLAYERS"
    outsider = await make_player(client, "Not In This Match", "batsman", HSR_LAYOUT)
    assert (await draft(exempt_player_ids=[outsider.id])).status_code == 422
    assert (await draft(adjustments=[{"player_id": players[0].id, "amount_paise": -1}])).status_code == 422
    # exact cover is fine: everyone has their own amount and it adds up
    exact = await draft(adjustments=[{"player_id": pid, "amount_paise": 30000} for pid in everyone])
    assert exact.status_code == 201 and all(line["adjusted"] for line in exact.json()["data"]["lines"])


async def test_status_quo_drops_the_revision_and_restores_the_shared_split(client: httpx.AsyncClient) -> None:
    """Revising must never change what was shared until the revision itself is shared. 'Status quo' throws the
    revision away: same players (guests included), same amounts, same expenses, same payments."""
    captain, match, (a, b, _c) = await _squad(client, 97, 3)
    mid = match["id"]
    exp = {"label": "Ground", "category": "ground", "amount_paise": 600000}
    await client.post(f"{API}/matches/{mid}/expenses", headers=captain.h, json=exp)
    # nothing shared yet: there is no original to go back to
    r = await client.post(f"{API}/matches/{mid}/settlements/status-quo", headers=captain.h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "NO_SHARED_SPLIT"

    body = {"extra_players": [{"name": "Abhiram"}, {"name": "Abhay"}]}
    v1 = (await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json=body)).json()["data"]
    assert v1["eligible_players"] == 6 and v1["individual_contribution_paise"] == 100000
    v1 = (await client.post(f"{API}/settlements/{v1['id']}/publish", headers=captain.h)).json()["data"]
    await client.post(
        f"{API}/settlements/{v1['id']}/payments/{a.id}/mark-paid", headers=captain.h, json={"method": "upi"}
    )

    # a revision that loses the two guests, adds a due for one player and an expense
    await client.post(
        f"{API}/matches/{mid}/expenses",
        headers=captain.h,
        json={"label": "Balls", "category": "equipment", "amount_paise": 40000},
    )
    revised = {"manual_dues": [{"player_id": b.id, "amount_paise": 50000}], "revision_reason": "testing"}
    d = (await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json=revised)).json()["data"]
    assert d["settlement_status"] == "draft" and d["eligible_players"] == 4
    assert d["individual_contribution_paise"] == 160000  # everyone else went up

    r = await client.post(f"{API}/matches/{mid}/settlements/status-quo", headers=captain.h)
    assert r.status_code == 200, r.text
    back = r.json()["data"]
    assert back["id"] == v1["id"] and back["settlement_status"] == "published"
    versions = (await client.get(f"{API}/matches/{mid}/settlements", headers=captain.h)).json()["data"]
    assert [v["settlement_status"] for v in versions] == ["published"]  # the draft is gone
    assert {line["player"]["full_name"]: line["amount_paise"] for line in back["lines"]} == {
        line["player"]["full_name"]: line["amount_paise"] for line in v1["lines"]
    }
    expenses = (await client.get(f"{API}/matches/{mid}/expenses", headers=captain.h)).json()["data"]
    assert [(e["label"], e["amount_paise"]) for e in expenses] == [("Ground", 600000)]
    dash = (await client.get(f"{API}/settlements/{v1['id']}/payments", headers=captain.h)).json()["data"]
    rec = {x["player"]["id"]: x for x in dash["records"]}
    assert rec[a.id]["status"] == "paid" and rec[b.id]["status"] == "pending" and len(dash["records"]) == 6

    # asking again with nothing to undo is harmless
    assert (await client.post(f"{API}/matches/{mid}/settlements/status-quo", headers=captain.h)).status_code == 200
    # a player cannot do it
    assert (await client.post(f"{API}/matches/{mid}/settlements/status-quo", headers=a.h)).status_code == 403


async def test_unpaid_only_whatsapp_message_lists_just_the_players_who_still_owe(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 63, 3)
    mid = match["id"]
    # before the fees are shared there is nobody "unpaid": no message, and players never see a draft
    r = await client.post(
        f"{API}/matches/{mid}/expenses",
        headers=captain.h,
        json={"label": "Ground", "category": "ground", "amount_paise": 120000},
    )
    assert r.status_code == 201
    body = {"payment_instructions": "UPI to skipper@okaxis", "upi_id": "skipper@okaxis"}
    draft = (await client.post(f"{API}/matches/{mid}/settlements", headers=captain.h, json=body)).json()["data"]
    r = await client.get(f"{API}/settlements/{draft['id']}/share/unpaid", headers=captain.h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "FEES_NOT_SHARED"
    assert (await client.get(f"{API}/settlements/{draft['id']}/share/unpaid", headers=players[0].h)).status_code == 404

    st = (await client.post(f"{API}/settlements/{draft['id']}/publish", headers=captain.h)).json()["data"]
    url = f"{API}/settlements/{st['id']}/share/unpaid"
    # it names who owes what: the captain's to share, not a player's to fetch
    assert (await client.get(url, headers=players[0].h)).status_code == 403
    assert (await client.get(url)).status_code == 401

    out = (await client.get(url, headers=captain.h)).json()["data"]
    text = out["text"]
    assert out["whatsapp_url"].startswith("https://wa.me/?text=")
    lines = text.split("\n")
    assert lines[0] == "*Match fee: payment pending*" and lines[1].startswith(match["title"])
    assert "Yet to pay (4):" in lines and "*Total pending: ₹1,200*" in lines
    assert "UPI ID: skipper@okaxis" in lines and lines[-1] == "Please pay and reply here once done. Thank you."
    # sober: plain text only, no emoji, no expenses, no link
    assert all(ord(ch) < 0x2000 or ch == "₹" for ch in text), text
    assert "Ground" not in text and "http" not in text
    # alphabetical, each with what they still owe
    names = [ln.split(". ", 1)[1].split(":")[0] for ln in lines if ln[:1].isdigit()]
    assert names == sorted(names, key=str.casefold) and len(names) == 4
    assert f"{players[0].name}: ₹300" in text

    # one pays in full, one pays part, one says they have paid
    pay = f"{API}/settlements/{st['id']}/payments"
    assert (await client.post(f"{pay}/{players[0].id}/mark-paid", headers=captain.h, json={})).status_code == 200
    r = await client.post(f"{pay}/{players[1].id}/mark-paid", headers=captain.h, json={"amount_paise": 10000})
    assert r.status_code == 200, r.text
    r = await client.post(f"{pay}/me/paid", headers=players[2].h, json={"method": "upi"})
    assert r.status_code == 200, r.text
    text = (await client.get(url, headers=captain.h)).json()["data"]["text"]
    assert players[0].name not in text  # paid: not in the message at all
    assert "Yet to pay (3):" in text and "*Total pending: ₹800*" in text
    assert f"{players[1].name}: ₹200 (₹100 received)" in text
    assert f"{players[2].name}: ₹300 (says paid, to be confirmed)" in text
    assert f"{captain.name}: ₹300" in text

    # the full group message is unchanged and still lists everyone
    full = (await client.get(f"{API}/settlements/{st['id']}/share", headers=captain.h)).json()["data"]["text"]
    assert players[0].name in full and "✅ *Paid* (1)" in full

    # once everyone has paid there is nothing to send
    for who in (players[1], players[2], captain):
        r = await client.post(f"{pay}/{who.id}/mark-paid", headers=captain.h, json={})
        assert r.status_code == 200, r.text
    r = await client.get(url, headers=captain.h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "NOTHING_UNPAID"
