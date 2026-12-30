"""Who opened OneShort: personal links, app-open events, admin feed and alerts."""

import httpx
from bson import ObjectId

from app.core.container import Container
from tests.conftest import register

API = "/api/v1"


async def make_admin(client: httpx.AsyncClient, container: Container) -> dict[str, str]:
    admin = await register(client, "Site Admin")
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    # roles live in the token: log in again so the new role is carried
    return admin.h


async def test_personal_link_names_the_person_and_the_admin_sees_the_open(
    client: httpx.AsyncClient, container: Container
) -> None:
    admin = await register(client, "Site Admin")
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    ah = admin.h
    # the token still says "player": refresh the access token so the admin role is present
    r = await client.post(f"{API}/auth/refresh", json={"refresh_token": admin.refresh})
    assert r.status_code == 200, r.text
    ah = {"Authorization": f"Bearer {r.json()['data']['access_token']}"}

    r = await client.post(
        f"{API}/admin/invites", headers=ah, json={"name": "Ayush Sharma", "greeting": "See you Sunday"}
    )
    assert r.status_code == 201, r.text
    inv = r.json()["data"]
    assert inv["url"].endswith(f"/i/{inv['token']}") and inv["opens"] == 0

    # anyone can resolve the link to a name (no login)
    r = await client.get(f"{API}/presence/invite/{inv['token']}")
    assert r.status_code == 200 and r.json()["data"] == {"name": "Ayush Sharma", "greeting": "See you Sunday"}
    assert (await client.get(f"{API}/presence/invite/nope")).status_code == 404

    # opening the app from that link is recorded under the name
    body = {
        "token": inv["token"],
        "device_id": "device-ayush-0001",
        "path": "/",
        "standalone": False,
        "tz": "Asia/Kolkata",
    }
    r = await client.post(f"{API}/presence/open", json=body)
    assert r.status_code == 200 and r.json()["data"] == {"recorded": True, "name": "Ayush Sharma"}
    # a second open from the same device within minutes is not counted twice
    r = await client.post(f"{API}/presence/open", json=body)
    assert r.json()["data"]["recorded"] is False

    feed = (await client.get(f"{API}/admin/presence/recent", headers=ah)).json()["data"]
    assert feed[0]["name"] == "Ayush Sharma" and feed[0]["kind"] == "invite" and feed[0]["path"] == "/"
    stats = (await client.get(f"{API}/admin/presence/stats", headers=ah)).json()["data"]
    assert stats["today"] >= 1 and stats["online_now"] >= 1 and stats["alerts"] == "off"
    links = (await client.get(f"{API}/admin/invites", headers=ah)).json()["data"]
    assert links[0]["opens"] == 1 and links[0]["last_opened_at"] is not None

    # revoked links stop resolving
    r = await client.post(f"{API}/admin/invites/{inv['id']}/revoke", headers=ah)
    assert r.status_code == 200 and r.json()["data"]["revoked_at"] is not None
    assert (await client.get(f"{API}/presence/invite/{inv['token']}")).status_code == 404


async def test_signed_in_opens_use_the_account_name_and_anonymous_opens_are_counted(
    client: httpx.AsyncClient,
) -> None:
    p = await register(client, "Rahul Menon")
    r = await client.post(
        f"{API}/presence/open", headers=p.h, json={"device_id": "device-rahul-0001", "path": "/matches"}
    )
    assert r.status_code == 200 and r.json()["data"] == {"recorded": True, "name": "Rahul Menon"}
    r = await client.post(f"{API}/presence/open", json={"device_id": "device-anon-00001"})
    assert r.json()["data"] == {"recorded": True, "name": "Someone new"}


async def test_presence_admin_routes_need_the_admin_role(client: httpx.AsyncClient) -> None:
    p = await register(client, "Just A Player")
    for method, path in (
        ("GET", "/admin/presence/recent"),
        ("GET", "/admin/presence/stats"),
        ("GET", "/admin/invites"),
        ("POST", "/admin/invites/from-accounts"),
    ):
        r = await client.request(method, f"{API}{path}", headers=p.h)
        assert r.status_code == 403, (path, r.text)
    assert (await client.get(f"{API}/admin/presence/recent")).status_code == 401


async def test_bulk_links_cover_every_account_once(client: httpx.AsyncClient, container: Container) -> None:
    admin = await register(client, "Site Admin")
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    r = await client.post(f"{API}/auth/refresh", json={"refresh_token": admin.refresh})
    ah = {"Authorization": f"Bearer {r.json()['data']['access_token']}"}
    await register(client, "Player One")
    first = (await client.post(f"{API}/admin/invites/from-accounts", headers=ah)).json()["data"]
    assert first["created"] >= 2
    second = (await client.post(f"{API}/admin/invites/from-accounts", headers=ah)).json()["data"]
    assert second["created"] == 0 and second["existing"] >= first["created"]


async def test_an_anonymous_open_is_renamed_once_the_person_signs_up(
    client: httpx.AsyncClient, container: Container
) -> None:
    """The app reports its first open before sign-up; the same entry must carry the person's name afterwards."""
    device = "device-signup-0001"
    r = await client.post(f"{API}/presence/open", json={"device_id": device, "path": "/welcome"})
    assert r.json()["data"] == {"recorded": True, "name": "Someone new"}

    new = await register(client, "Fresh Signup")
    r = await client.post(f"{API}/presence/open", json={"device_id": device, "path": "/"}, headers=new.h)
    assert r.json()["data"] == {"recorded": True, "name": "Fresh Signup"}

    rows = [d async for d in container.mongo["app_opens"].find({"device_id": device})]
    assert len(rows) == 1  # renamed in place, not duplicated
    assert rows[0]["name"] == "Fresh Signup" and rows[0]["kind"] == "user" and str(rows[0]["user_id"]) == new.id

    # the same person again within the window is still deduplicated
    r = await client.post(f"{API}/presence/open", json={"device_id": device, "path": "/"}, headers=new.h)
    assert r.json()["data"]["recorded"] is False


async def admin_headers(client: httpx.AsyncClient, container: Container, name: str) -> dict[str, str]:
    admin = await register(client, name)
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    r = await client.post(f"{API}/auth/refresh", json={"refresh_token": admin.refresh})
    return {"Authorization": f"Bearer {r.json()['data']['access_token']}"}


async def test_the_city_of_an_open_is_kept_only_from_the_hosting_platform(
    client: httpx.AsyncClient, container: Container
) -> None:
    """City, region and country come from the platform's own headers, and only where the platform overwrites them.
    No address and no coordinates are stored."""
    ah = await admin_headers(client, container, "Place Admin")
    place = {
        "x-vercel-ip-city": "Greater%20Noida",
        "x-vercel-ip-country-region": "UP",
        "x-vercel-ip-country": "IN",
        "x-vercel-ip-latitude": "28.47",
        "x-vercel-ip-longitude": "77.50",
        "x-forwarded-for": "203.0.113.9",
    }
    opens = container.mongo["app_opens"]

    # not behind the platform: anyone could type these headers in, so they are ignored
    assert container.settings.trust_forwarded_for is False
    r = await client.post(f"{API}/presence/open", headers=place, json={"device_id": "device-place-0001"})
    assert r.status_code == 200, r.text
    row = await opens.find_one({"device_id": "device-place-0001"})
    assert row and row["city"] is None and row["country"] is None

    container.settings.trust_forwarded_for = True
    try:
        r = await client.post(f"{API}/presence/open", headers=place, json={"device_id": "device-place-0002"})
        assert r.status_code == 200, r.text
        row = await opens.find_one({"device_id": "device-place-0002"})
        assert row and (row["city"], row["region"], row["country"]) == ("Greater Noida", "UP", "IN")
        assert row["active_seconds"] == 0
        stored = " ".join(f"{k}={v}" for k, v in row.items())
        assert "203.0.113.9" not in stored and "28.47" not in stored and "77.50" not in stored

        # outside India the country stands in for the state; junk is dropped rather than stored
        abroad = {"x-vercel-ip-city": "Ashburn", "x-vercel-ip-country-region": "VA", "x-vercel-ip-country": "US"}
        await client.post(f"{API}/presence/open", headers=abroad, json={"device_id": "device-place-0003"})
        junk = {"x-vercel-ip-city": "%3Cscript%3Ealert(1)%3C/script%3E", "x-vercel-ip-country": "IN"}
        await client.post(f"{API}/presence/open", headers=junk, json={"device_id": "device-place-0004"})
        bad = await opens.find_one({"device_id": "device-place-0004"})
        assert bad and bad["city"] is None and bad["country"] == "IN"

        # someone who signs up a moment later keeps the place of that first open
        new = await register(client, "Placed Signup")
        await client.post(f"{API}/presence/open", headers={**new.h, **place}, json={"device_id": "device-place-0001"})
        row = await opens.find_one({"device_id": "device-place-0001"})
        assert row and row["name"] == "Placed Signup" and row["city"] == "Greater Noida"
    finally:
        container.settings.trust_forwarded_for = False

    feed = (await client.get(f"{API}/admin/presence/recent", headers=ah)).json()["data"]
    by_place = {e["place"] for e in feed}
    assert {"Greater Noida, UP", "Ashburn, US", "IN"} <= by_place


async def test_time_on_screen_adds_up_and_is_never_taken_on_trust(
    client: httpx.AsyncClient, container: Container
) -> None:
    opens = container.mongo["app_opens"]
    device = "device-timer-0001"
    # a device that never opened the app has no visit to add time to
    r = await client.post(f"{API}/presence/active", json={"device_id": device, "seconds": 30})
    assert r.status_code == 200 and r.json()["data"] == {"counted": 0}

    p = await register(client, "Timed Player")
    await client.post(f"{API}/presence/open", headers=p.h, json={"device_id": device, "path": "/"})
    # the visit began a moment ago: it cannot already hold an hour
    r = await client.post(f"{API}/presence/active", json={"device_id": device, "seconds": 3600})
    assert 0 < r.json()["data"]["counted"] <= 31

    # ten minutes in, a report adds its seconds; one report never adds more than two minutes
    from datetime import timedelta

    from app.common.types import utcnow

    await opens.update_one(
        {"device_id": device}, {"$set": {"at": utcnow() - timedelta(minutes=10), "active_seconds": 0}}
    )
    assert (await client.post(f"{API}/presence/active", json={"device_id": device, "seconds": 60})).json()["data"] == {
        "counted": 60
    }
    assert (await client.post(f"{API}/presence/active", json={"device_id": device, "seconds": 900})).json()["data"] == {
        "counted": 120
    }
    row = await opens.find_one({"device_id": device})
    assert row and row["active_seconds"] == 180 and row["last_active_at"] is not None

    # and a visit never holds more time than has passed since it began
    for _ in range(6):
        await client.post(f"{API}/presence/active", json={"device_id": device, "seconds": 120})
    row = await opens.find_one({"device_id": device})
    assert row and 600 <= row["active_seconds"] <= 640

    # malformed reports are refused
    assert (await client.post(f"{API}/presence/active", json={"device_id": device, "seconds": 0})).status_code == 422
    assert (await client.post(f"{API}/presence/active", json={"device_id": "x", "seconds": 5})).status_code == 422

    ah = await admin_headers(client, container, "Timer Admin")
    feed = (await client.get(f"{API}/admin/presence/recent", headers=ah)).json()["data"]
    assert next(e for e in feed if e["name"] == "Timed Player")["active_seconds"] == row["active_seconds"]


async def test_deleting_an_account_takes_the_name_and_place_off_its_opens(
    client: httpx.AsyncClient, container: Container
) -> None:
    p = await register(client, "Leaving Player")
    container.settings.trust_forwarded_for = True
    try:
        await client.post(
            f"{API}/presence/open",
            headers={
                **p.h,
                "x-vercel-ip-city": "Noida",
                "x-vercel-ip-country-region": "UP",
                "x-vercel-ip-country": "IN",
            },
            json={"device_id": "device-leaver-0001", "tz": "Asia/Kolkata"},
        )
    finally:
        container.settings.trust_forwarded_for = False
    row = await container.mongo["app_opens"].find_one({"device_id": "device-leaver-0001"})
    assert row and row["city"] == "Noida"
    r = await client.request("DELETE", f"{API}/users/me", headers=p.h, json={"confirm": "DELETE", "reason": "test"})
    assert r.status_code in (200, 204), r.text
    row = await container.mongo["app_opens"].find_one({"device_id": "device-leaver-0001"})
    assert row and row["name"] == "Deleted player" and "city" not in row and "tz" not in row
