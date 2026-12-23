"""The owner's admin summary: admins only, and the figures move when something happens."""

import httpx
from bson import ObjectId

from app.core.container import Container
from tests.conftest import make_team, register

API = "/api/v1"


async def test_dashboard_is_for_admins_and_counts(client: httpx.AsyncClient, container: Container) -> None:
    admin = await register(client, "Dash Admin")
    assert (await client.get(f"{API}/admin/dashboard", headers=admin.h)).status_code == 403
    assert (await client.get(f"{API}/admin/dashboard")).status_code == 401
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})

    r = await client.get(f"{API}/admin/dashboard", headers=admin.h)
    assert r.status_code == 200, r.text
    before = r.json()["data"]
    assert len(before["people"]["signups"]) == 14 and len(before["activity"]["opens"]) == 14
    assert before["people"]["signups"][-1]["count"] >= 1  # the admin signed up today
    assert before["recent_signups"][0]["name"] == "Dash Admin"

    # an admin-only login is not counted as a player
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$set": {"roles": ["admin"]}})
    only = (await client.get(f"{API}/admin/dashboard", headers=admin.h)).json()["data"]
    assert only["people"]["total"] == before["people"]["total"] - 1
    assert all(u["name"] != "Dash Admin" for u in only["recent_signups"])
    before = only
    assert all("email" not in u and "mobile_number" not in u for u in before["recent_signups"])

    newcomer = await register(client, "Dash Newcomer")
    await make_team(client, newcomer, name="Dashboard XI")
    after = (await client.get(f"{API}/admin/dashboard", headers=admin.h)).json()["data"]
    assert after["people"]["total"] == before["people"]["total"] + 1
    assert after["people"]["new_today"] == before["people"]["new_today"] + 1
    assert after["people"]["captains"] == before["people"]["captains"] + 1
    assert after["matches"]["teams"] == before["matches"]["teams"] + 1
    assert after["money"]["billed_paise"] >= after["money"]["paid_paise"] >= 0


async def test_money_counts_only_the_shared_split(client: httpx.AsyncClient, container: Container) -> None:
    # a revised split leaves its older version behind: that old version and drafts are not bills
    admin = await register(client, "Money Admin")
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    before = (await client.get(f"{API}/admin/dashboard", headers=admin.h)).json()["data"]["money"]

    m = container.mongo
    old, cur, draft = ObjectId(), ObjectId(), ObjectId()
    await m["settlements"].insert_many(
        [
            {"_id": old, "settlement_status": "superseded", "match_id": ObjectId(), "settlement_code": f"ST-{old}"},
            {"_id": cur, "settlement_status": "published", "match_id": ObjectId(), "settlement_code": f"ST-{cur}"},
            {"_id": draft, "settlement_status": "draft", "match_id": ObjectId(), "settlement_code": f"ST-{draft}"},
        ],
        bypass_document_validation=True,  # bare records: only the fields these sums read
    )

    def rec(sid: ObjectId, status: str, amount: int, **more: object) -> dict[str, object]:
        return {"settlement_id": sid, "player_id": ObjectId(), "status": status, "amount_paise": amount, **more}

    await m["payment_records"].insert_many(
        [
            rec(old, "pending", 90_000),  # the replaced version: ignored
            rec(old, "paid", 90_000),
            rec(draft, "pending", 70_000),  # not shared yet: ignored
            rec(cur, "paid", 50_000),
            rec(cur, "pending", 80_000, credited_paise=30_000, prior_paise=30_000, paid_claim={"at": "now"}),
            rec(cur, "disputed", 50_000),
            rec(cur, "exempted", 50_000),  # excused: not asked for
            rec(cur, "carried_forward", 50_000),  # moved to a later match: not asked for here
        ],
        bypass_document_validation=True,
    )
    after = (await client.get(f"{API}/admin/dashboard", headers=admin.h)).json()["data"]["money"]
    assert {k: after[k] - before[k] for k in after} == {
        "billed_paise": 180_000,
        "paid_paise": 80_000,
        "pending_paise": 50_000,
        "disputed_paise": 50_000,
        "pending_players": 2,
        "claims_waiting": 1,
        "earlier_dues_paise": 30_000,
        "splits": 1,
    }
    assert after["billed_paise"] == after["paid_paise"] + after["pending_paise"] + after["disputed_paise"]
