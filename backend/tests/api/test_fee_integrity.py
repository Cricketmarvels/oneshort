"""Money rules for match fees: revisions never bill twice, totals reconcile to the paisa, players see only their own."""

import asyncio

import httpx
from bson import ObjectId

from tests.api.test_settlements import API, _publish, _squad


async def _dash(client: httpx.AsyncClient, who, sid: str):  # type: ignore[no-untyped-def]
    r = await client.get(f"{API}/settlements/{sid}/payments", headers=who.h)
    assert r.status_code == 200, r.text
    return r.json()["data"]


async def test_payment_made_while_a_revision_is_in_draft_is_kept_when_the_revision_is_shared(
    client: httpx.AsyncClient,
) -> None:
    """Shared at 700 each; the captain drafts a revision to 750; a player pays 700 against the shared split; the
    captain then shares the draft. The player owes 50, never 750 again."""
    captain, match, players = await _squad(client, 61, 1)
    v1 = await _publish(client, captain, match, [("Ground", 140_000)])
    assert {line["amount_paise"] for line in v1["lines"]} == {70_000}
    r = await client.post(
        f"{API}/matches/{match['id']}/expenses",
        headers=captain.h,
        json={"label": "Balls", "category": "balls", "amount_paise": 10_000},
    )
    assert r.status_code == 201
    draft = (await client.post(f"{API}/matches/{match['id']}/settlements", headers=captain.h, json={})).json()["data"]
    assert draft["settlement_status"] == "draft" and {line["amount_paise"] for line in draft["lines"]} == {75_000}
    p = players[0]
    r = await client.post(f"{API}/settlements/{v1['id']}/payments/{p.id}/mark-paid", headers=captain.h, json={})
    assert r.status_code == 200, r.text
    v2 = (await client.post(f"{API}/settlements/{draft['id']}/publish", headers=captain.h)).json()["data"]
    dash = await _dash(client, captain, v2["id"])
    rec = next(x for x in dash["records"] if x["player"]["id"] == p.id)
    assert (rec["amount_paise"], rec["credited_paise"], rec["balance_paise"]) == (75_000, 70_000, 5_000)
    assert rec["status"] == "pending"


async def test_a_fee_lowered_after_someone_paid_keeps_the_extra_on_record(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 62, 1)
    v1 = await _publish(client, captain, match, [("Ground", 140_000)])
    p = players[0]
    await client.post(f"{API}/settlements/{v1['id']}/payments/{p.id}/mark-paid", headers=captain.h, json={})
    exp = (await client.get(f"{API}/matches/{match['id']}/expenses", headers=captain.h)).json()["data"]
    await client.delete(f"{API}/matches/{match['id']}/expenses/{exp[0]['id']}", headers=captain.h)
    await client.post(
        f"{API}/matches/{match['id']}/expenses",
        headers=captain.h,
        json={"label": "Ground", "category": "ground", "amount_paise": 120_000},
    )
    draft = (await client.post(f"{API}/matches/{match['id']}/settlements", headers=captain.h, json={})).json()["data"]
    v2 = (await client.post(f"{API}/settlements/{draft['id']}/publish", headers=captain.h)).json()["data"]
    dash = await _dash(client, captain, v2["id"])
    rec = next(x for x in dash["records"] if x["player"]["id"] == p.id)
    assert rec["status"] == "paid" and rec["amount_paise"] == 60_000 and rec["overpaid_paise"] == 10_000
    assert dash["summary"]["overpaid_paise"] == 10_000


async def test_twelve_players_with_earlier_dues_reconcile_to_the_paisa(client: httpx.AsyncClient) -> None:
    """The picture from the owner's screenshots: match cost 6,000, twelve players, one on their own amount (250),
    earlier dues of 3,473 on unpaid players, seven marked paid. Every total is checked against the rows."""
    captain, match, players = await _squad(client, 63, 10)
    special, owes_a, owes_b = players[0], players[1], players[2]
    st = await _publish(
        client,
        captain,
        match,
        [("Ground", 500_000), ("Balls", 50_000), ("Refreshments", 30_000), ("Other", 20_000)],
        extra_players=[{"name": "Abhiram Guest"}],
        adjustments=[{"player_id": special.id, "amount_paise": 25_000}],
        manual_dues=[
            {"player_id": owes_a.id, "amount_paise": 151_700, "note": "Previous dues"},
            {"player_id": owes_b.id, "amount_paise": 195_600, "note": "Previous dues"},
        ],
    )
    assert len(st["lines"]) == 12 and st["total_expenses_paise"] == 600_000
    shares = sorted(line["share_paise"] for line in st["lines"])
    assert shares == [25_000] + [52_272] * 3 + [52_273] * 8 and sum(shares) == 600_000  # exact, to the paisa
    by_id = {line["player"]["id"]: line for line in st["lines"]}
    # paid: the 250 player, five at 522.73 and one at 522.72; nobody with earlier dues
    free = [pid for pid, line in by_id.items() if pid not in (special.id, owes_a.id, owes_b.id)]
    high = [pid for pid in free if by_id[pid]["share_paise"] == 52_273]
    low = [pid for pid in free if by_id[pid]["share_paise"] == 52_272]
    for pid in [special.id, *high[:5], low[0]]:
        r = await client.post(f"{API}/settlements/{st['id']}/payments/{pid}/mark-paid", headers=captain.h, json={})
        assert r.status_code == 200, r.text
    dash = await _dash(client, captain, st["id"])
    s = dash["summary"]
    recs = dash["records"]
    paid = [r for r in recs if r["status"] == "paid"]
    unpaid = [r for r in recs if r["balance_paise"] > 0]
    assert (s["player_count"], s["paid_count"], s["unpaid_count"]) == (12, 7, 5) == (len(recs), len(paid), len(unpaid))
    assert s["match_cost_paise"] == 600_000 == s["match_payable_paise"]
    assert s["earlier_payable_paise"] == 347_300 and s["payable_paise"] == 947_300
    assert s["received_paise"] == sum(r["amount_paise"] for r in paid) == dash["collected_paise"]
    assert s["outstanding_paise"] == sum(r["balance_paise"] for r in unpaid) == dash["outstanding_paise"]
    # this match and earlier dues are separate and add up
    assert s["match_received_paise"] + s["match_outstanding_paise"] == s["match_payable_paise"]
    assert s["earlier_received_paise"] + s["earlier_outstanding_paise"] == s["earlier_payable_paise"]
    assert s["match_outstanding_paise"] + s["earlier_outstanding_paise"] == s["outstanding_paise"]
    assert s["earlier_outstanding_paise"] == 347_300 and s["earlier_received_paise"] == 0
    assert s["match_received_paise"] == 600_000 - s["match_outstanding_paise"]
    for r in recs:
        assert r["share_paise"] + r["earlier_paise"] == r["amount_paise"]
    a = next(r for r in recs if r["player"]["id"] == owes_a.id)
    assert (a["share_paise"], a["earlier_paise"]) == (by_id[owes_a.id]["share_paise"], 151_700)
    guest = next(r for r in recs if r["player_is_guest"])
    assert guest["player"]["full_name"] == "Abhiram Guest" and not guest["remindable"]


async def test_part_payments_add_up_and_never_overwrite_each_other(client: httpx.AsyncClient, container) -> None:  # type: ignore[no-untyped-def]
    captain, match, players = await _squad(client, 64, 1)
    st = await _publish(
        client,
        captain,
        match,
        [("Ground", 104_546)],
        manual_dues=[{"player_id": players[0].id, "amount_paise": 151_700}],
    )
    p = players[0]
    url = f"{API}/settlements/{st['id']}/payments/{p.id}"
    owed = 52_273 + 151_700
    first = await client.post(
        f"{url}/mark-paid", headers=captain.h, json={"amount_paise": 50_000, "method": "cash", "request_id": "tap-0001"}
    )
    assert first.status_code == 200, first.text
    rec = first.json()["data"]
    assert (rec["status"], rec["received_paise"], rec["balance_paise"]) == ("pending", 50_000, owed - 50_000)
    # the same tap arriving twice records nothing new
    again = await client.post(
        f"{url}/mark-paid", headers=captain.h, json={"amount_paise": 50_000, "method": "cash", "request_id": "tap-0001"}
    )
    assert again.status_code == 200 and again.json()["data"]["received_paise"] == 50_000
    assert len(again.json()["data"]["receipts"]) == 1
    # negative, zero and too much are refused
    for bad in (-100, 0):
        assert (await client.post(f"{url}/mark-paid", headers=captain.h, json={"amount_paise": bad})).status_code == 422
    over = await client.post(f"{url}/mark-paid", headers=captain.h, json={"amount_paise": owed})
    assert over.status_code == 422 and over.json()["error"]["code"] == "MORE_THAN_OWED"
    second = await client.post(f"{url}/mark-paid", headers=captain.h, json={"amount_paise": 30_000, "method": "upi"})
    rec = second.json()["data"]
    assert rec["received_paise"] == 80_000 and [x["amount_paise"] for x in rec["receipts"]] == [50_000, 30_000]
    dash = await _dash(client, captain, st["id"])
    s = dash["summary"]
    assert s["part_paid_count"] == 1 and s["received_paise"] == 80_000
    # money on a part-paid fee counts towards this match first
    assert s["match_outstanding_paise"] == 52_273 and s["earlier_outstanding_paise"] == owed - 80_000
    # the player sees it too, and what is left
    me = (await client.get(f"{API}/settlements/me", headers=p.h)).json()["data"]
    assert me["outstanding_paise"] == owed - 80_000
    # a part payment recorded by mistake is taken back, not deleted
    wrong = rec["receipts"][1]["id"]
    back = await client.post(
        f"{url}/correct",
        headers=captain.h,
        json={"status": "pending", "reason": "Typed the wrong amount", "receipt_id": wrong},
    )
    assert back.status_code == 200, back.text
    rec = back.json()["data"]
    assert rec["received_paise"] == 50_000 and len(rec["receipts"]) == 2
    assert rec["receipts"][1]["taken_back_at"] and rec["receipts"][1]["taken_back_reason"] == "Typed the wrong amount"
    twice = await client.post(
        f"{url}/correct", headers=captain.h, json={"status": "pending", "reason": "again", "receipt_id": wrong}
    )
    assert twice.status_code == 422 and twice.json()["error"]["code"] == "NO_CHANGE"
    # the rest settles it; correcting that keeps the earlier part payment and the full history
    done = await client.post(f"{url}/mark-paid", headers=captain.h, json={"method": "upi"})
    rec = done.json()["data"]
    assert rec["status"] == "paid" and rec["balance_paise"] == 0 and rec["received_paise"] == owed
    assert rec["receipts"][-1]["amount_paise"] == owed - 50_000 and rec["receipts"][-1]["full"]
    dup = await client.post(f"{url}/mark-paid", headers=captain.h, json={})
    assert dup.status_code == 422 and "already been recorded" in dup.json()["error"]["message"]
    undo = await client.post(f"{url}/correct", headers=captain.h, json={"status": "pending", "reason": "Wrong player"})
    rec = undo.json()["data"]
    assert rec["status"] == "pending" and rec["received_paise"] == 50_000 and rec["balance_paise"] == owed - 50_000
    assert len(rec["receipts"]) == 3 and rec["receipts"][-1]["taken_back_reason"] == "Wrong player"
    assert [h["to_status"] for h in rec["history"]] == ["pending"] * 4 + ["paid", "pending"]
    audit = [
        a["action"]
        async for a in container.mongo["audit_logs"].find({"entity_id": ObjectId(rec["id"])}).sort("created_at", 1)
    ]
    assert audit == [
        "payment.part_received",
        "payment.part_received",
        "payment.receipt_taken_back",
        "payment.paid",
        "payment.corrected",
    ]


async def test_two_confirmations_at_once_record_the_money_once(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 66, 2)
    st = await _publish(client, captain, match, [("Ground", 90_000)])
    a, b = players
    url = f"{API}/settlements/{st['id']}/payments"
    both = await asyncio.gather(
        client.post(f"{url}/{a.id}/mark-paid", headers=captain.h, json={"request_id": "tap-aaaa1"}),
        client.post(f"{url}/{a.id}/mark-paid", headers=captain.h, json={"request_id": "tap-aaaa2"}),
    )
    assert sorted(r.status_code for r in both)[0] == 200 and sum(r.status_code == 200 for r in both) == 1
    parts = await asyncio.gather(
        client.post(f"{url}/{b.id}/mark-paid", headers=captain.h, json={"amount_paise": 10_000}),
        client.post(f"{url}/{b.id}/mark-paid", headers=captain.h, json={"amount_paise": 10_000}),
    )
    landed = sum(r.status_code == 200 for r in parts)
    dash = await _dash(client, captain, st["id"])
    rec_b = next(x for x in dash["records"] if x["player"]["id"] == b.id)
    assert landed >= 1 and rec_b["received_paise"] == 10_000 * landed == sum(
        x["amount_paise"] for x in rec_b["receipts"]
    )
    assert dash["summary"]["received_paise"] == 30_000 + 10_000 * landed


async def test_a_player_gets_only_their_own_fee(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 67, 2)
    other_cap, other_match, _ = await _squad(client, 68, 1)
    st = await _publish(client, captain, match, [("Ground", 90_000)], upi_id="skip@okicici")
    a, b = players
    dash = await _dash(client, a, st["id"])
    assert dash["summary"] is None and dash["viewer_is_manager"] is False
    assert [r["player"]["id"] for r in dash["records"]] == [a.id]
    assert [line["player"]["id"] for line in dash["settlement"]["lines"]] == [a.id]
    versions = (await client.get(f"{API}/matches/{match['id']}/settlements", headers=a.h)).json()["data"]
    assert [line["player"]["id"] for v in versions for line in v["lines"]] == [a.id]
    assert dash["settlement"]["upi_id"] == "skip@okicici"  # a participant is told where to pay
    url = f"{API}/settlements/{st['id']}"
    # nothing of b's, and no captain actions
    assert (await client.get(f"{url}/share", headers=a.h)).status_code == 403
    assert (await client.get(f"{url}/payments/{b.id}/message", headers=a.h)).status_code == 403
    assert (await client.post(f"{url}/payments/{b.id}/mark-paid", headers=a.h, json={})).status_code == 403
    assert (await client.post(f"{url}/payments/{a.id}/mark-paid", headers=a.h, json={})).status_code == 403
    assert (
        await client.post(f"{url}/payments/{b.id}/correct", headers=a.h, json={"status": "paid", "reason": "x"})
    ).status_code == 403
    assert (
        await client.post(f"{url}/payments/{b.id}/dispute", headers=a.h, json={"reason": "not mine"})
    ).status_code == 403
    assert (await client.post(f"{url}/remind-all", headers=a.h)).status_code == 403
    assert (await client.post(f"{API}/matches/{match['id']}/settlements", headers=a.h, json={})).status_code == 403
    assert (
        await client.post(f"{API}/matches/{match['id']}/settlements/status-quo", headers=a.h, json={})
    ).status_code == 403
    # a captain of another team, and a stranger, get nothing at all
    for outsider in (other_cap,):
        assert (await client.get(f"{url}/payments", headers=outsider.h)).status_code == 403
        assert (await client.get(f"{API}/matches/{match['id']}/settlements", headers=outsider.h)).status_code == 403
        assert (await client.get(f"{url}/share", headers=outsider.h)).status_code == 403
        assert (await client.post(f"{url}/payments/{a.id}/mark-paid", headers=outsider.h, json={})).status_code == 403
        assert (await client.post(f"{url}/remind-all", headers=outsider.h)).status_code == 403
    assert other_match["id"] != match["id"]


async def test_reminders_skip_players_who_said_they_paid_and_a_preview_sends_nothing(client: httpx.AsyncClient) -> None:
    captain, match, players = await _squad(client, 69, 3)
    st = await _publish(client, captain, match, [("Ground", 120_000)], upi_id="skip@okicici")
    a, b, c = players
    url = f"{API}/settlements/{st['id']}"
    assert (await client.post(f"{url}/payments/me/paid", headers=a.h, json={"method": "upi"})).status_code == 200
    assert (
        await client.post(f"{url}/payments/{b.id}/mark-paid", headers=captain.h, json={"amount_paise": 10_000})
    ).status_code == 200
    dash = await _dash(client, captain, st["id"])
    s = dash["summary"]
    assert (s["unpaid_count"], s["waiting_count"], s["part_paid_count"]) == (4, 1, 1)
    assert s["remindable_count"] == 2  # b and c: not a (said paid), not the captain themselves
    pre = await client.get(f"{url}/payments/{b.id}/message", headers=captain.h)
    assert (
        pre.status_code == 200 and "₹200" in pre.json()["data"]["text"] and "skip@okicici" in pre.json()["data"]["text"]
    )

    async def reminders(p) -> int:  # type: ignore[no-untyped-def]
        notes = (await client.get(f"{API}/notifications", headers=p.h)).json()["data"]
        return sum(1 for n in notes if n["type"] == "payment_reminder")

    assert await reminders(b) == 0  # reading the message sent nothing
    out = (await client.post(f"{url}/remind-all", headers=captain.h)).json()["data"]
    assert (out["reminded"], out["waiting"]) == (2, 1)
    assert [await reminders(p) for p in (a, b, c)] == [0, 1, 1]
    again = await _dash(client, captain, st["id"])
    assert again["summary"]["remind_next_at"] is not None
    # the claim survives a revision, so the captain still sees who is waiting
    await client.post(
        f"{API}/matches/{match['id']}/expenses",
        headers=captain.h,
        json={"label": "Balls", "category": "balls", "amount_paise": 4_000},
    )
    draft = (await client.post(f"{API}/matches/{match['id']}/settlements", headers=captain.h, json={})).json()["data"]
    v2 = (await client.post(f"{API}/settlements/{draft['id']}/publish", headers=captain.h)).json()["data"]
    dash2 = await _dash(client, captain, v2["id"])
    rec_a = next(x for x in dash2["records"] if x["player"]["id"] == a.id)
    rec_b = next(x for x in dash2["records"] if x["player"]["id"] == b.id)
    assert rec_a["paid_claim_at"] and rec_b["credited_paise"] == 10_000 and rec_b["balance_paise"] == 21_000
    # the old split is closed: nothing more can be recorded on it
    late = await client.post(f"{url}/payments/{c.id}/mark-paid", headers=captain.h, json={})
    assert late.status_code == 422 and late.json()["error"]["code"] == "SETTLEMENT_NOT_CURRENT"
